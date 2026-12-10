import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { JmapSession } from "./normalizeSession";
import { JmapRealtimeManager, selectRealtimeDataTypes, type RealtimeChangeBatch } from "./realtimeManager";
import { clearAllStates, recordLocalMutationState } from "./stateTracker";

const MAIL = "urn:ietf:params:jmap:mail";
const QUOTA = "urn:ietf:params:jmap:quota";
const SUBMISSION = "urn:ietf:params:jmap:submission";
const CALENDARS = "urn:ietf:params:jmap:calendars";

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static last: MockWebSocket | null = null;
  static constructed = 0;

  url: string;
  protocols?: string | string[];
  readyState = MockWebSocket.CONNECTING;
  sent: string[] = [];
  closedWith: { code?: number; reason?: string } | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(url: string, protocols?: string | string[]) {
    this.url = url;
    this.protocols = protocols;
    MockWebSocket.last = this;
    MockWebSocket.constructed += 1;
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

  triggerError() {
    this.onerror?.(new Event("error"));
  }

  triggerClose(code = 1006) {
    this.readyState = MockWebSocket.CLOSED;
    this.closedWith = { code, reason: "" };
    this.onclose?.({ code, reason: "" });
  }
}

const managers: JmapRealtimeManager[] = [];

function session(overrides: Partial<JmapSession> = {}): JmapSession {
  return {
    apiUrl: "/jmap",
    downloadUrl: "/download",
    uploadUrl: "/upload",
    accounts: {
      acc: { name: "Ada", accountCapabilities: { [MAIL]: {} } }
    },
    capabilities: { [MAIL]: {} },
    webSocketUrl: "/jmap/ws",
    eventSourceUrl: "/jmap/event/?types={types}&closeafter={closeafter}&ping={ping}",
    ...overrides
  };
}

function createManager(
  overrides: Partial<ConstructorParameters<typeof JmapRealtimeManager>[0]> = {}
): JmapRealtimeManager {
  const manager = new JmapRealtimeManager({
    apiUrl: "/jmap",
    accountId: "acc",
    authHeader: "Basic abc",
    session: session(),
    ...overrides
  });
  managers.push(manager);
  return manager;
}

function stateChange(changed: Record<string, Record<string, string>>) {
  return { "@type": "StateChange", changed };
}

function failHandshake() {
  const ws = MockWebSocket.last;
  if (!ws) throw new Error("expected a websocket");
  ws.triggerError();
  if (ws.readyState !== MockWebSocket.CLOSED) ws.triggerClose();
}

beforeEach(() => {
  clearAllStates();
  MockWebSocket.last = null;
  MockWebSocket.constructed = 0;
  vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("no network")));
});

const hiddenDescriptor =
  Object.getOwnPropertyDescriptor(Document.prototype, "hidden") ??
  Object.getOwnPropertyDescriptor(document, "hidden");

afterEach(() => {
  for (const manager of managers) manager.stop();
  managers.length = 0;
  if (hiddenDescriptor) Object.defineProperty(document, "hidden", hiddenDescriptor);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  clearAllStates();
});

describe("selectRealtimeDataTypes", () => {
  test("keeps Email and Mailbox and the types both sides advertise", () => {
    const value = session({
      capabilities: { [MAIL]: {}, [QUOTA]: {}, [CALENDARS]: {} },
      accounts: {
        acc: {
          name: "Ada",
          accountCapabilities: { [MAIL]: {}, [QUOTA]: {}, [SUBMISSION]: {} }
        }
      }
    });

    expect(selectRealtimeDataTypes(value, "acc")).toEqual(["Email", "Mailbox", "Quota"]);
    expect(selectRealtimeDataTypes(session({ capabilities: {}, accounts: {} }), "missing")).toEqual([
      "Email",
      "Mailbox"
    ]);
  });
});

describe("JmapRealtimeManager", () => {
  test("starts offline, then connects a websocket whose enable list matches the account", () => {
    const statuses: string[] = [];
    const manager = createManager({ onStatusChange: (status) => statuses.push(status) });

    expect(manager.getStatus()).toBe("offline");
    manager.start();
    const ws = MockWebSocket.last;
    expect(ws).not.toBeNull();
    expect(ws?.url).not.toContain("abc");
    expect(manager.getStatus()).toBe("connecting");

    ws?.triggerOpen();
    const enable = JSON.parse(ws?.sent[0] ?? "{}") as { dataTypes?: string[] };

    expect(enable.dataTypes).toEqual(["Email", "Mailbox"]);
    expect(manager.getStatus()).toBe("connected");
    expect(statuses).toEqual(["connecting", "connected"]);
  });

  test("coalesces a burst into one batch and keeps the latest state per type", async () => {
    vi.useFakeTimers();
    const batches: RealtimeChangeBatch[] = [];
    const manager = createManager({ onStateChange: (batch) => batches.push(batch) });
    manager.start();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();

    ws.triggerMessage(stateChange({ acc: { Email: "s1" } }));
    ws.triggerMessage(stateChange({ acc: { Email: "s2", Mailbox: "m1" } }));
    await vi.advanceTimersByTimeAsync(299);
    expect(batches).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);

    expect(batches).toHaveLength(1);
    expect([...(batches[0]?.dirtyTypes ?? [])].sort()).toEqual(["Email", "Mailbox"]);
    expect(batches[0]?.states).toEqual({ Email: "s2", Mailbox: "m1" });
    expect(batches[0]?.source).toBe("ws");
    expect(batches[0]?.accountId).toBe("acc");
  });

  test("drops other accounts and self-echo types before the batch is emitted", async () => {
    vi.useFakeTimers();
    const batches: RealtimeChangeBatch[] = [];
    const manager = createManager({ onStateChange: (batch) => batches.push(batch) });
    recordLocalMutationState("/jmap", "acc", "Email", "echo");
    manager.start();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();

    ws.triggerMessage(stateChange({ other: { Email: "foreign" } }));
    ws.triggerMessage(stateChange({ acc: { Email: "echo" } }));
    await vi.advanceTimersByTimeAsync(300);
    expect(batches).toHaveLength(0);

    ws.triggerMessage(stateChange({ other: { Mailbox: "foreign" }, acc: { Email: "echo", Mailbox: "m9" } }));
    await vi.advanceTimersByTimeAsync(300);

    expect(batches).toHaveLength(1);
    expect([...(batches[0]?.dirtyTypes ?? [])]).toEqual(["Mailbox"]);
    expect(batches[0]?.states).toEqual({ Mailbox: "m9" });
  });

  test("filters a subscriber to its types and stops after unsubscribe", async () => {
    vi.useFakeTimers();
    const seen: string[][] = [];
    const manager = createManager();
    const unsubscribe = manager.subscribe(["Mailbox"], (batch) => {
      seen.push([...batch.dirtyTypes]);
    });
    manager.start();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();

    ws.triggerMessage(stateChange({ acc: { Email: "s1", Mailbox: "m1" } }));
    await vi.advanceTimersByTimeAsync(300);
    unsubscribe();
    ws.triggerMessage(stateChange({ acc: { Mailbox: "m2" } }));
    await vi.advanceTimersByTimeAsync(300);

    expect(seen).toEqual([["Mailbox"]]);
  });

  test("delivers a change that arrives while a subscriber flush is still running", async () => {
    vi.useFakeTimers();
    const manager = createManager({ coalesceMs: 20 });
    const seen: string[][] = [];
    let releaseFirst: (() => void) | null = null;
    manager.subscribe(["Email", "Mailbox"], (batch) => {
      seen.push([...batch.dirtyTypes]);
      if (!releaseFirst) {
        return new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
      }
    });
    manager.start();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();

    ws.triggerMessage(stateChange({ acc: { Email: "s1" } }));
    await vi.advanceTimersByTimeAsync(20);
    expect(seen).toEqual([["Email"]]);

    ws.triggerMessage(stateChange({ acc: { Mailbox: "m1" } }));
    releaseFirst?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual([["Email"]]);
    await vi.advanceTimersByTimeAsync(20);

    expect(seen).toEqual([["Email"], ["Mailbox"]]);
  });

  test("fails over to the event source after three websocket handshake failures", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const fetchMock = vi.fn().mockRejectedValue(new Error("sse down"));
    vi.stubGlobal("fetch", fetchMock);
    const manager = createManager();
    manager.start();

    failHandshake();
    expect(manager.getStatus()).toBe("reconnecting");
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    failHandshake();
    await vi.advanceTimersByTimeAsync(2000);
    failHandshake();

    expect(MockWebSocket.constructed).toBe(3);
    expect(manager.getStatus()).toBe("fallback-sse");
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string> }];
    expect(url.startsWith("/jmap/event/")).toBe(true);
    expect(url).not.toContain("abc");
    expect(init.headers.Authorization).toBe("Basic abc");
    expect(init.headers.Accept).toBe("text/event-stream");

    const constructed = MockWebSocket.constructed;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(MockWebSocket.constructed).toBe(constructed);
  });

  test("promotes a websocket probe that opens during event-source mode", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    let signal: AbortSignal | undefined;
    const fetchMock = vi.fn((_url: string, init?: { signal?: AbortSignal }) => {
      signal = init?.signal;
      const stream = new ReadableStream<Uint8Array>({
        start() {}
      });
      return Promise.resolve(new Response(stream, { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const manager = createManager({ wsProbeIntervalMs: 5_000 });
    manager.start();
    failHandshake();
    await vi.advanceTimersByTimeAsync(1000);
    failHandshake();
    await vi.advanceTimersByTimeAsync(2000);
    failHandshake();
    await vi.advanceTimersByTimeAsync(0);
    expect(manager.getStatus()).toBe("fallback-sse");

    await vi.advanceTimersByTimeAsync(4_999);
    expect(MockWebSocket.constructed).toBe(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(MockWebSocket.constructed).toBe(4);
    MockWebSocket.last?.triggerOpen();

    expect(manager.getStatus()).toBe("connected");
    expect(signal?.aborted).toBe(true);
  });

  test("reads an event-source state change after the websocket fails over", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    let send: (chunk: string) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            send = (chunk: string) => {
              const stream = new ReadableStream<Uint8Array>({
                start(controller) {
                  controller.enqueue(new TextEncoder().encode(chunk));
                }
              });
              resolve(new Response(stream, { status: 200 }));
            };
          })
      )
    );
    const batches: RealtimeChangeBatch[] = [];
    const manager = createManager({ onStateChange: (batch) => batches.push(batch) });
    manager.start();
    failHandshake();
    await vi.advanceTimersByTimeAsync(1000);
    failHandshake();
    await vi.advanceTimersByTimeAsync(2000);
    failHandshake();
    await vi.advanceTimersByTimeAsync(0);

    send(`event: state\ndata: ${JSON.stringify(stateChange({ acc: { Email: "from-sse" } }))}\n\n`);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(300);

    expect(batches).toHaveLength(1);
    expect(batches[0]?.source).toBe("sse");
    expect(batches[0]?.states.Email).toBe("from-sse");
  });

  test("polls after three event-source failures and then stops calling fetch", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const fetchMock = vi.fn().mockRejectedValue(new Error("sse down"));
    vi.stubGlobal("fetch", fetchMock);
    const batches: RealtimeChangeBatch[] = [];
    const manager = createManager({
      session: session({ webSocketUrl: undefined }),
      pollVisibleMs: 1_000,
      coalesceMs: 0,
      onStateChange: (batch) => batches.push(batch)
    });
    manager.subscribe(["Email"], () => {});
    manager.start();
    expect(manager.getStatus()).toBe("fallback-sse");

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(2_000);
    await vi.advanceTimersByTimeAsync(0);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(manager.getStatus()).toBe("polling");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(batches.map((batch) => batch.source)).toEqual(["poll"]);
    expect([...(batches[0]?.dirtyTypes ?? [])]).toEqual(["Email"]);

    const calls = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  test("polls on the visible interval when neither push url exists", async () => {
    vi.useFakeTimers();
    const batches: RealtimeChangeBatch[] = [];
    const manager = createManager({
      session: session({ webSocketUrl: undefined, eventSourceUrl: undefined }),
      onStateChange: (batch) => batches.push(batch)
    });
    manager.subscribe(["Quota"], () => {});
    manager.start();

    expect(manager.getStatus()).toBe("polling");
    expect(MockWebSocket.constructed).toBe(0);
    await vi.advanceTimersByTimeAsync(15_299);
    expect(batches).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);

    expect(batches).toHaveLength(1);
    expect(batches[0]?.source).toBe("poll");
    expect([...(batches[0]?.dirtyTypes ?? [])]).toEqual(["Quota"]);
  });

  test("uses the hidden poll interval after the document becomes hidden", async () => {
    vi.useFakeTimers();
    let hidden = false;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    const batches: RealtimeChangeBatch[] = [];
    const manager = createManager({
      session: session({ webSocketUrl: undefined, eventSourceUrl: undefined }),
      pollVisibleMs: 100,
      pollHiddenMs: 500,
      coalesceMs: 0,
      onStateChange: (batch) => batches.push(batch)
    });
    manager.subscribe(["Email"], () => {});
    manager.start();

    await vi.advanceTimersByTimeAsync(100);
    expect(batches).toHaveLength(1);
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(100);
    expect(batches).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(400);

    expect(batches).toHaveLength(2);
    expect(batches[1]?.source).toBe("poll");
  });

  test("goes offline, then wakes and reconnects when the browser is online again", async () => {
    vi.useFakeTimers();
    const batches: RealtimeChangeBatch[] = [];
    const manager = createManager({
      coalesceMs: 10,
      onStateChange: (batch) => batches.push(batch)
    });
    manager.subscribe(["Email"], () => {});
    manager.start();
    MockWebSocket.last?.triggerOpen();
    expect(manager.getStatus()).toBe("connected");

    window.dispatchEvent(new Event("offline"));
    expect(manager.getStatus()).toBe("offline");

    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(10);

    expect(manager.getStatus()).toBe("connected");
    expect(batches.map((batch) => batch.source)).toEqual(["wake"]);
    expect([...(batches[0]?.dirtyTypes ?? [])]).toEqual(["Email"]);
  });

  test("wakes when a hidden document becomes visible", async () => {
    vi.useFakeTimers();
    let hidden = true;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    const batches: RealtimeChangeBatch[] = [];
    const manager = createManager({ coalesceMs: 5, onStateChange: (batch) => batches.push(batch) });
    manager.subscribe(["Mailbox"], () => {});
    manager.start();
    MockWebSocket.last?.triggerOpen();
    hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(5);

    expect(batches.map((batch) => batch.source)).toEqual(["wake"]);
    expect([...(batches[0]?.dirtyTypes ?? [])]).toEqual(["Mailbox"]);
  });

  test("reconnectNow opens a socket immediately and cancels the delayed reconnect", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const manager = createManager();
    manager.start();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();
    ws.triggerClose(1006);
    expect(manager.getStatus()).toBe("reconnecting");

    const constructed = MockWebSocket.constructed;
    manager.reconnectNow();
    expect(MockWebSocket.constructed).toBe(constructed + 1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(MockWebSocket.constructed).toBe(constructed + 1);
  });

  test("stop closes the socket and ignores a later wake", async () => {
    vi.useFakeTimers();
    const batches: RealtimeChangeBatch[] = [];
    const manager = createManager({ coalesceMs: 5, onStateChange: (batch) => batches.push(batch) });
    manager.subscribe(["Email"], () => {});
    manager.start();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();
    manager.stop();

    expect(ws.closedWith).not.toBeNull();
    expect(manager.getStatus()).toBe("offline");
    window.dispatchEvent(new Event("online"));
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(50);
    expect(batches).toHaveLength(0);
  });

  test("debug logs omit the auth header", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    const manager = createManager({ debug: true, authHeader: "Basic super-secret-token" });
    manager.start();
    MockWebSocket.last?.triggerOpen();

    const text = spy.mock.calls.map((call) => call.map(String).join(" ")).join("\n");
    expect(text).not.toContain("super-secret-token");
    expect(text).not.toContain("Basic");
  });
});
