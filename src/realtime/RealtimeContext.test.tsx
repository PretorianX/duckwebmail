import { act, render, screen } from "@testing-library/react";
import { useEffect, useState } from "react";
import { beforeEach, afterEach, describe, expect, test, vi } from "vitest";

import * as emailApi from "../jmap/email";
import * as messageListStore from "../jmap/messageListStore";
import type { JmapSession } from "../jmap/normalizeSession";
import { clearAllStates, getServerState, recordServerState } from "../jmap/stateTracker";
import { RealtimeProvider, useRealtime, useRealtimeStatus, useRealtimeSubscription } from "./RealtimeContext";
import { accountChannelKey } from "./crossTabBus";

const harness = vi.hoisted(() => ({
  auth: null as null | {
    authHeader: string;
    accountId: string;
    session: JmapSession;
  }
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ activeAuth: harness.auth })
}));

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 3;
  static last: MockWebSocket | null = null;
  static constructed = 0;
  static sockets: MockWebSocket[] = [];

  url: string;
  readyState = MockWebSocket.CONNECTING;
  closedWith: { code?: number; reason?: string } | null = null;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.last = this;
    MockWebSocket.constructed += 1;
    MockWebSocket.sockets.push(this);
  }

  send(payload: string) {
    this.sent.push(payload);
  }

  close(code?: number, reason?: string) {
    this.readyState = MockWebSocket.CLOSED;
    this.closedWith = { code, reason };
    this.onclose?.({ code: code ?? 1000, reason: reason ?? "" });
  }

  triggerOpen() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  triggerMessage(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}

function makeAuth(accountId: string) {
  const session: JmapSession = {
    apiUrl: "/jmap",
    downloadUrl: "/download",
    uploadUrl: "/upload",
    webSocketUrl: "/jmap/ws",
    accounts: {
      [accountId]: {
        name: accountId,
        accountCapabilities: { "urn:ietf:params:jmap:mail": {} }
      }
    },
    capabilities: { "urn:ietf:params:jmap:mail": {} }
  };
  return { authHeader: "Basic abc", accountId, session };
}

function StatusProbe() {
  const status = useRealtimeStatus();
  return <div data-testid="status">{status}</div>;
}

function OutsideProbe() {
  const api = useRealtime();
  useRealtimeSubscription(["Email"], () => {});
  const status = useRealtimeStatus();
  return (
    <div>
      <div data-testid="status">{status}</div>
      <button type="button" onClick={() => api.publishLocalMutation({ kind: "email", action: "seen", emailId: "e1" })}>
        publish
      </button>
    </div>
  );
}

beforeEach(() => {
  clearAllStates();
  harness.auth = null;
  MockWebSocket.last = null;
  MockWebSocket.constructed = 0;
  MockWebSocket.sockets = [];
  vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("no network")));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearAllStates();
  messageListStore.clearAllMailboxListStates();
  const locks = Object.getOwnPropertyDescriptor(Navigator.prototype, "locks");
  if (locks) delete (Navigator.prototype as unknown as { locks?: unknown }).locks;
});

describe("RealtimeProvider", () => {
  test("uses a no-op realtime api outside the provider", () => {
    render(<OutsideProbe />);

    expect(screen.getByTestId("status")).toHaveTextContent("offline");
    expect(() => screen.getByRole("button", { name: "publish" }).click()).not.toThrow();
    expect(MockWebSocket.constructed).toBe(0);
  });

  test("opens one websocket for the active account and reports connected", () => {
    harness.auth = makeAuth("acc-1");
    render(
      <RealtimeProvider>
        <StatusProbe />
      </RealtimeProvider>
    );

    expect(MockWebSocket.constructed).toBe(1);
    expect(MockWebSocket.last?.url).not.toContain("abc");
    expect(screen.getByTestId("status")).toHaveTextContent("connecting");

    act(() => {
      MockWebSocket.last?.triggerOpen();
    });
    expect(screen.getByTestId("status")).toHaveTextContent("connected");
  });

  test("clears that account and closes the socket when auth goes away", () => {
    harness.auth = makeAuth("acc-1");
    const { rerender } = render(
      <RealtimeProvider>
        <StatusProbe />
      </RealtimeProvider>
    );
    recordServerState("/jmap", "acc-1", "Email", "s1");
    recordServerState("/jmap", "acc-2", "Email", "keep");

    harness.auth = null;
    rerender(
      <RealtimeProvider>
        <StatusProbe />
      </RealtimeProvider>
    );

    expect(getServerState("/jmap", "acc-1", "Email")).toBeUndefined();
    expect(getServerState("/jmap", "acc-2", "Email")).toBe("keep");
    expect(MockWebSocket.sockets[0]?.closedWith).not.toBeNull();
    expect(screen.getByTestId("status")).toHaveTextContent("offline");
  });

  test("clears the previous account when the active account changes", () => {
    harness.auth = makeAuth("acc-1");
    const { rerender } = render(
      <RealtimeProvider>
        <div />
      </RealtimeProvider>
    );
    recordServerState("/jmap", "acc-1", "Mailbox", "old");
    recordServerState("/jmap", "acc-2", "Mailbox", "next");

    harness.auth = makeAuth("acc-2");
    rerender(
      <RealtimeProvider>
        <div />
      </RealtimeProvider>
    );

    expect(getServerState("/jmap", "acc-1", "Mailbox")).toBeUndefined();
    expect(getServerState("/jmap", "acc-2", "Mailbox")).toBe("next");
    expect(MockWebSocket.constructed).toBe(2);
    expect(MockWebSocket.sockets[0]?.closedWith).not.toBeNull();
    expect(MockWebSocket.sockets[1]?.closedWith).toBeNull();
  });

  test("delivers one coalesced batch to a subscription and keeps a single subscription across rerenders", async () => {
    vi.useFakeTimers();
    harness.auth = makeAuth("acc-1");
    const seen: string[][] = [];
    function Page() {
      const [tick, setTick] = useState(0);
      useRealtimeSubscription(["Email"], (batch) => {
        seen.push([...batch.dirtyTypes]);
      });
      return (
        <button type="button" onClick={() => setTick((value) => value + 1)}>
          {tick}
        </button>
      );
    }
    render(
      <RealtimeProvider>
        <Page />
      </RealtimeProvider>
    );
    act(() => {
      MockWebSocket.last?.triggerOpen();
    });
    act(() => {
      screen.getByRole("button").click();
    });

    act(() => {
      MockWebSocket.last?.triggerMessage({
        "@type": "StateChange",
        changed: { "acc-1": { Email: "s1", Mailbox: "m1" } }
      });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    expect(seen).toEqual([["Email"]]);
  });

  test("shares a local mutation with another tab of the same account", async () => {
    harness.auth = makeAuth("user@example.com");
    const names: string[] = [];
    const NativeChannel = globalThis.BroadcastChannel;
    class RecordingChannel extends NativeChannel {
      constructor(name: string) {
        super(name);
        names.push(name);
      }
    }
    vi.stubGlobal("BroadcastChannel", RecordingChannel);
    const seen: string[] = [];
    function Receiver() {
      const { subscribeLocalMutation } = useRealtime();
      useEffect(() => subscribeLocalMutation((mutation) => seen.push(mutation.action)), [subscribeLocalMutation]);
      return null;
    }
    function Sender() {
      const { publishLocalMutation } = useRealtime();
      return (
        <button
          type="button"
          onClick={() => publishLocalMutation({ kind: "email", action: "seen", emailId: "e9" })}
        >
          send
        </button>
      );
    }
    render(
      <>
        <RealtimeProvider>
          <Receiver />
        </RealtimeProvider>
        <RealtimeProvider>
          <Sender />
        </RealtimeProvider>
      </>
    );

    act(() => {
      screen.getByRole("button", { name: "send" }).click();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(seen).toEqual(["seen"]);
    expect(names).toContain(`duckwebmail:rt:${accountChannelKey("/jmap", "user@example.com")}`);
    expect(names.join(" ")).not.toContain("user@example.com");
  });

  test("does not open a socket before this tab becomes the realtime leader", () => {
    const pending: Array<() => void> = [];
    Object.defineProperty(Navigator.prototype, "locks", {
      configurable: true,
      get: () => ({
        request: (_name: string, _options: unknown, callback: () => Promise<void>) => {
          pending.push(() => {
            void callback();
          });
          return Promise.resolve();
        }
      })
    });
    harness.auth = makeAuth("acc-1");
    render(
      <RealtimeProvider>
        <StatusProbe />
      </RealtimeProvider>
    );

    expect(MockWebSocket.constructed).toBe(0);
    expect(screen.getByTestId("status")).toHaveTextContent("offline");

    act(() => {
      pending[0]?.();
    });
    expect(MockWebSocket.constructed).toBe(1);
  });

  test("clears mailbox, list, and body caches when the account signs out", () => {
    const listSpy = vi.spyOn(emailApi, "clearEmailListCacheForAccount");
    const mailboxSpy = vi.spyOn(messageListStore, "clearMailboxListStatesForAccount");
    const emailRecord = emailApi as unknown as { clearEmailBodyCacheForAccount?: (...args: unknown[]) => void };
    const bodySpy =
      typeof emailRecord.clearEmailBodyCacheForAccount === "function"
        ? vi.spyOn(emailRecord, "clearEmailBodyCacheForAccount")
        : null;
    harness.auth = makeAuth("acc-1");
    const { rerender } = render(
      <RealtimeProvider>
        <StatusProbe />
      </RealtimeProvider>
    );
    const stale = messageListStore.getMailboxListState("/jmap", "acc-1", "inbox", 50);
    stale.queryState = "stale";
    const keep = messageListStore.getMailboxListState("/jmap", "acc-2", "inbox", 50);
    keep.queryState = "keep";

    harness.auth = null;
    rerender(
      <RealtimeProvider>
        <StatusProbe />
      </RealtimeProvider>
    );

    expect(messageListStore.getMailboxListState("/jmap", "acc-1", "inbox", 50).queryState).toBeUndefined();
    expect(messageListStore.getMailboxListState("/jmap", "acc-2", "inbox", 50).queryState).toBe("keep");
    expect(listSpy).toHaveBeenCalledWith({ apiUrl: "/jmap", accountId: "acc-1" });
    expect(mailboxSpy).toHaveBeenCalledWith("/jmap", "acc-1");
    expect(bodySpy?.mock.calls).toEqual([[{ apiUrl: "/jmap", accountId: "acc-1" }]]);
  });

  test("relays a leader StateChange and connection status to the follower tab", async () => {
    installLeaderLock();
    harness.auth = makeAuth("acc-1");
    const leaderBatches: Array<{ types: string[]; emailState?: string; source: string }> = [];
    const followerBatches: Array<{ types: string[]; emailState?: string; source: string }> = [];

    function TabProbe({
      name,
      onBatch
    }: {
      name: string;
      onBatch: (batch: { types: string[]; emailState?: string; source: string }) => void;
    }) {
      const status = useRealtimeStatus();
      useRealtimeSubscription(["Email"], (batch) => {
        onBatch({ types: [...batch.dirtyTypes], emailState: batch.states.Email, source: batch.source });
      });
      return <div data-testid={`status-${name}`}>{status}</div>;
    }

    render(
      <>
        <RealtimeProvider>
          <TabProbe name="leader" onBatch={(batch) => leaderBatches.push(batch)} />
        </RealtimeProvider>
        <RealtimeProvider>
          <TabProbe name="follower" onBatch={(batch) => followerBatches.push(batch)} />
        </RealtimeProvider>
      </>
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(MockWebSocket.constructed).toBe(1);
    act(() => {
      MockWebSocket.last?.triggerOpen();
    });
    act(() => {
      MockWebSocket.last?.triggerMessage({
        "@type": "StateChange",
        changed: { "acc-1": { Email: "s1", Mailbox: "m1" } }
      });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });

    expect(leaderBatches).toEqual([{ types: ["Email"], emailState: "s1", source: "ws" }]);
    expect(followerBatches).toEqual([{ types: ["Email"], emailState: "s1", source: "ws" }]);
    expect(screen.getByTestId("status-leader")).toHaveTextContent("connected");
    expect(screen.getByTestId("status-follower")).toHaveTextContent("connected");
  });
});

function installLeaderLock(): void {
  type Job = {
    signal?: AbortSignal;
    callback: () => Promise<unknown> | unknown;
    resolve: (value: unknown) => void;
    reject: (reason: unknown) => void;
  };
  const queue: Job[] = [];
  let active: Job | null = null;

  const drop = (job: Job, reason: unknown) => {
    const index = queue.indexOf(job);
    if (index >= 0) queue.splice(index, 1);
    job.reject(reason);
  };

  const pump = () => {
    if (active) return;
    const job = queue.shift();
    if (!job) return;
    if (job.signal?.aborted) {
      job.reject(new DOMException("The operation was aborted.", "AbortError"));
      pump();
      return;
    }
    active = job;
    Promise.resolve()
      .then(() => job.callback())
      .then(
        (value) => {
          active = null;
          job.resolve(value);
          pump();
        },
        (reason: unknown) => {
          active = null;
          job.reject(reason);
          pump();
        }
      );
  };

  const locks = {
    request(_name: string, optionsOrCallback: unknown, maybeCallback?: unknown) {
      const options = typeof optionsOrCallback === "function" ? {} : (optionsOrCallback as { signal?: AbortSignal });
      const callback = (typeof optionsOrCallback === "function" ? optionsOrCallback : maybeCallback) as () =>
        | Promise<unknown>
        | unknown;
      return new Promise((resolve, reject) => {
        const job: Job = { signal: options.signal, callback, resolve, reject };
        if (options.signal) {
          options.signal.addEventListener(
            "abort",
            () => {
              if (active === job) return;
              drop(job, new DOMException("The operation was aborted.", "AbortError"));
            },
            { once: true }
          );
        }
        queue.push(job);
        pump();
      });
    }
  };

  Object.defineProperty(Navigator.prototype, "locks", {
    configurable: true,
    get: () => locks
  });
}
