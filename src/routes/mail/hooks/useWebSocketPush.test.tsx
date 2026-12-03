import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { useWebSocketPush } from "./useWebSocketPush";

const clients = vi.hoisted(() => [] as Array<{ onStateChange?: (change: unknown) => void }>);

vi.mock("../../../jmap/webSocketPush", () => ({
  JmapPushClient: vi.fn(function MockJmapPushClient(options: { onStateChange?: (change: unknown) => void }) {
    const client = {
      connect: vi.fn(),
      close: vi.fn(),
      recordRefresh: vi.fn(),
      isConnected: () => true,
      metrics: {
        connectionOpenedAt: null,
        stateChangesReceived: 0,
        refreshesTriggered: 0,
        lastChangeAt: null
      },
      onStateChange: options.onStateChange
    };
    clients.push(client);
    return client;
  }),
  stateChangeAffectsAccount: (
    change: { changed?: Record<string, Record<string, string>> },
    accountId: string,
    dataType: string
  ) => Boolean(change.changed?.[accountId] && dataType in change.changed[accountId])
}));

class FakeNotification {
  static permission: NotificationPermission = "granted";
  static created: Array<{ title: string; body?: string }> = [];

  constructor(title: string, options?: { body?: string }) {
    FakeNotification.created.push({ title, body: options?.body });
  }
}

const arrived = [
  {
    id: "m1",
    from: [{ name: "Ada Lovelace", email: "ada@example.com" }],
    subject: "Hello",
    preview: "secret preview",
    text: "secret text"
  }
];

function renderPush(folderRole: string) {
  const refreshHead = vi.fn(async () => arrived);
  renderHook(() =>
    useWebSocketPush({
      auth: {
        session: { apiUrl: "/jmap", webSocketUrl: "/jmap/ws/" },
        authHeader: "Basic x",
        accountId: "acc"
      },
      folderIdRef: { current: "box-1" },
      folderRoleRef: { current: folderRole },
      loadMailboxes: vi.fn(async () => {}),
      refreshHead
    })
  );
  return { refreshHead };
}

async function emitEmailChange() {
  const client = clients[clients.length - 1];
  client.onStateChange?.({ "@type": "StateChange", changed: { acc: { Email: "s2" } } });
  await vi.advanceTimersByTimeAsync(800);
}

describe("useWebSocketPush new mail", () => {
  beforeEach(() => {
    clients.length = 0;
    FakeNotification.created = [];
    FakeNotification.permission = "granted";
    localStorage.clear();
    localStorage.setItem("duckwebmail:notifications", "on");
    vi.stubGlobal("Notification", FakeNotification);
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("shows a notification when a new inbox message arrives in the background", async () => {
    const { refreshHead } = renderPush("inbox");
    await emitEmailChange();

    expect(refreshHead).toHaveBeenCalledOnce();
    expect(FakeNotification.created).toEqual([{ title: "Ada Lovelace", body: "Hello" }]);
    expect(JSON.stringify(FakeNotification.created)).not.toContain("secret");
  });

  test("does not show when the tab is focused or the folder is not the inbox", async () => {
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    renderPush("inbox");
    await emitEmailChange();

    renderPush("archive");
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    await emitEmailChange();

    expect(FakeNotification.created).toEqual([]);
  });
});
