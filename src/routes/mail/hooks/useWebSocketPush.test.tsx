import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { useWebSocketPush } from "./useWebSocketPush";

type Batch = {
  accountId: string;
  dirtyTypes: Set<string>;
  states: Record<string, string>;
  source: "ws";
};

const pushClient = vi.hoisted(() => vi.fn(function MockJmapPushClient() {
  return {
    connect: vi.fn(),
    close: vi.fn(),
    recordRefresh: vi.fn(),
    isConnected: () => true,
    metrics: {
      connectionOpenedAt: null,
      stateChangesReceived: 0,
      refreshesTriggered: 0,
      lastChangeAt: null
    }
  };
}));

const emailApi = vi.hoisted(() => ({
  clearEmailListCacheForAccount: vi.fn()
}));

const listStore = vi.hoisted(() => ({
  markOtherMailboxesStale: vi.fn()
}));

const realtime = vi.hoisted(() => {
  const subscribers: Array<{ types: string[]; handler: { current: (batch: Batch) => void } }> = [];
  let localHandler: ((mutation: { kind: string; action: string; emailId?: string; mailboxId?: string }) => void) | null = null;
  return {
    subscribers,
    localHandler: () => localHandler,
    setLocalHandler: (handler: typeof localHandler) => {
      localHandler = handler;
    }
  };
});

vi.mock("../../../jmap/webSocketPush", () => ({
  JmapPushClient: pushClient,
  stateChangeAffectsAccount: vi.fn()
}));

vi.mock("../../../jmap/email", () => ({
  clearEmailListCacheForAccount: emailApi.clearEmailListCacheForAccount
}));

vi.mock("../../../jmap/messageListStore", () => ({
  markOtherMailboxesStale: listStore.markOtherMailboxesStale
}));

vi.mock("../../../realtime/RealtimeContext", async () => {
  const React = await import("react");
  return {
    useRealtime: () => ({
      status: "connected",
      subscribe: () => () => {},
      publishLocalMutation: vi.fn(),
      subscribeLocalMutation: (handler: (mutation: { kind: string; action: string }) => void) => {
        realtime.setLocalHandler(handler);
        return () => realtime.setLocalHandler(null);
      }
    }),
    useRealtimeStatus: () => "connected",
    useRealtimeSubscription: (types: string[], handler: (batch: Batch) => void) => {
      const handlerRef = React.useRef(handler);
      handlerRef.current = handler;
      const typesKey = types.join("\0");
      React.useEffect(() => {
        const entry = { types: typesKey.length === 0 ? [] : typesKey.split("\0"), handler: handlerRef };
        realtime.subscribers.push(entry);
        return () => {
          const index = realtime.subscribers.indexOf(entry);
          if (index >= 0) realtime.subscribers.splice(index, 1);
        };
      }, [typesKey]);
    }
  };
});

const auth = {
  session: { apiUrl: "/jmap", webSocketUrl: "/jmap/ws/" },
  authHeader: "Basic x",
  accountId: "acc"
};

function emit(types: string[]) {
  const batch: Batch = {
    accountId: "acc",
    dirtyTypes: new Set(types),
    states: Object.fromEntries(types.map((typeName) => [typeName, "s2"])),
    source: "ws"
  };
  for (const subscriber of realtime.subscribers) {
    if (!types.some((typeName) => subscriber.types.includes(typeName))) continue;
    subscriber.handler.current(batch);
  }
}

function renderPush(overrides?: {
  syncMailboxesDelta?: () => Promise<void>;
  syncRealtimeChanges?: () => Promise<unknown>;
  refreshHead?: () => Promise<readonly unknown[]>;
  refreshQuotasSilent?: () => void;
  folderId?: string;
}) {
  const loadMailboxes = vi.fn(async () => {});
  const refreshHead = overrides?.refreshHead ?? vi.fn(async () => []);
  const syncMailboxesDelta = overrides && "syncMailboxesDelta" in overrides
    ? overrides.syncMailboxesDelta
    : vi.fn(async () => {});
  const syncRealtimeChanges = overrides && "syncRealtimeChanges" in overrides
    ? overrides.syncRealtimeChanges
    : vi.fn(async () => ({
      arrived: [],
      autoInserted: false,
      updatedIds: [],
      removedIds: []
    }));
  const refreshQuotasSilent = overrides?.refreshQuotasSilent ?? vi.fn();
  renderHook(() =>
    useWebSocketPush({
      auth,
      folderIdRef: { current: overrides && "folderId" in overrides ? overrides.folderId ?? "" : "box-1" },
      folderRoleRef: { current: "inbox" },
      loadMailboxes,
      refreshHead,
      syncMailboxesDelta,
      syncRealtimeChanges,
      refreshQuotasSilent
    })
  );
  return { loadMailboxes, refreshHead, syncMailboxesDelta, syncRealtimeChanges, refreshQuotasSilent };
}

describe("useWebSocketPush realtime subscription", () => {
  beforeEach(() => {
    pushClient.mockClear();
    emailApi.clearEmailListCacheForAccount.mockClear();
    listStore.markOtherMailboxesStale.mockClear();
    realtime.subscribers.splice(0, realtime.subscribers.length);
    realtime.setLocalHandler(null);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  test("subscribes to Email, Mailbox, and Quota without a private WebSocket", () => {
    renderPush();
    expect(pushClient).not.toHaveBeenCalled();
    expect(realtime.subscribers).toHaveLength(1);
    expect(realtime.subscribers[0]?.types).toEqual(["Email", "Mailbox", "Quota"]);
  });

  test("an Email batch clears the list cache, marks other folders stale, syncs messages, and refreshes quotas", () => {
    const { syncRealtimeChanges, refreshQuotasSilent, loadMailboxes, refreshHead } = renderPush();
    emit(["Email"]);

    expect(emailApi.clearEmailListCacheForAccount).toHaveBeenCalledWith({ apiUrl: "/jmap", accountId: "acc" });
    expect(listStore.markOtherMailboxesStale).toHaveBeenCalledWith("/jmap", "acc", "box-1");
    expect(syncRealtimeChanges).toHaveBeenCalledOnce();
    expect(refreshQuotasSilent).toHaveBeenCalledOnce();
    expect(refreshHead).not.toHaveBeenCalled();
    expect(loadMailboxes).not.toHaveBeenCalled();
  });

  test("an Email batch falls back to refreshHead when delta sync is absent", () => {
    const refreshHead = vi.fn(async () => []);
    const { syncMailboxesDelta } = renderPush({
      refreshHead,
      syncRealtimeChanges: undefined
    });
    emit(["Email"]);

    expect(refreshHead).toHaveBeenCalledOnce();
    expect(syncMailboxesDelta).not.toHaveBeenCalled();
  });

  test("a Mailbox batch runs mailbox delta sync and does not reload the message list", () => {
    const { syncMailboxesDelta, syncRealtimeChanges, loadMailboxes, refreshQuotasSilent } = renderPush();
    emit(["Mailbox"]);

    expect(syncMailboxesDelta).toHaveBeenCalledOnce();
    expect(syncRealtimeChanges).not.toHaveBeenCalled();
    expect(loadMailboxes).not.toHaveBeenCalled();
    expect(refreshQuotasSilent).not.toHaveBeenCalled();
    expect(emailApi.clearEmailListCacheForAccount).not.toHaveBeenCalled();
  });

  test("a Mailbox batch falls back to a silent mailbox reload", () => {
    const loadMailboxes = vi.fn(async () => {});
    renderHook(() =>
      useWebSocketPush({
        auth,
        folderIdRef: { current: "box-1" },
        folderRoleRef: { current: "inbox" },
        loadMailboxes,
        refreshHead: vi.fn(async () => [])
      })
    );
    emit(["Mailbox"]);

    expect(loadMailboxes).toHaveBeenCalledWith({ force: true, silent: true });
  });

  test("a Quota batch only refreshes quotas", () => {
    const { refreshQuotasSilent, syncMailboxesDelta, syncRealtimeChanges } = renderPush();
    emit(["Quota"]);

    expect(refreshQuotasSilent).toHaveBeenCalledOnce();
    expect(syncMailboxesDelta).not.toHaveBeenCalled();
    expect(syncRealtimeChanges).not.toHaveBeenCalled();
    expect(emailApi.clearEmailListCacheForAccount).not.toHaveBeenCalled();
  });

  test("a combined burst keeps Email, Mailbox, and Quota work", () => {
    const { syncMailboxesDelta, syncRealtimeChanges, refreshQuotasSilent } = renderPush();
    emit(["Email", "Mailbox", "Quota"]);

    expect(syncMailboxesDelta).toHaveBeenCalledOnce();
    expect(syncRealtimeChanges).toHaveBeenCalledOnce();
    expect(emailApi.clearEmailListCacheForAccount).toHaveBeenCalledOnce();
    expect(listStore.markOtherMailboxesStale).toHaveBeenCalledOnce();
    expect(refreshQuotasSilent.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  test("a cross-tab email mutation syncs the open list", () => {
    const { syncRealtimeChanges } = renderPush();
    realtime.localHandler()?.({ kind: "email", action: "read", emailId: "m1", mailboxId: "box-1" });
    expect(syncRealtimeChanges).toHaveBeenCalledOnce();
    expect(emailApi.clearEmailListCacheForAccount).toHaveBeenCalledOnce();
  });

  test("a cross-tab mailbox mutation syncs folders", () => {
    const { syncMailboxesDelta, syncRealtimeChanges } = renderPush();
    realtime.localHandler()?.({ kind: "mailbox", action: "rename", mailboxId: "box-1" });
    expect(syncMailboxesDelta).toHaveBeenCalledOnce();
    expect(syncRealtimeChanges).not.toHaveBeenCalled();
  });

  test("does nothing when auth is missing", () => {
    const syncRealtimeChanges = vi.fn(async () => ({}));
    renderHook(() =>
      useWebSocketPush({
        auth: null,
        folderIdRef: { current: "box-1" },
        folderRoleRef: { current: "inbox" },
        loadMailboxes: vi.fn(async () => {}),
        syncRealtimeChanges
      })
    );
    emit(["Email", "Mailbox", "Quota"]);
    expect(syncRealtimeChanges).not.toHaveBeenCalled();
    expect(pushClient).not.toHaveBeenCalled();
  });
});
