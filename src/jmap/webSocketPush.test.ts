import { describe, expect, test, vi, beforeEach, afterEach } from "vitest";

import { JmapPushClient, reconnectBackoffMs, stateChangeAffects, stateChangeAffectsAccount } from "./webSocketPush";

const cookieWrites: string[] = [];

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
  cookieExpiredBeforeSend = false;

  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;

  constructor(url: string, protocols?: string | string[]) {
    this.url = url;
    this.protocols = protocols;
    MockWebSocket.last = this;
    MockWebSocket.constructed += 1;
  }

  send(payload: string) {
    if (this.sent.length === 0) {
      this.cookieExpiredBeforeSend = cookieWrites.some((value) => value.includes("Max-Age=0"));
    }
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

  triggerRaw(data: unknown) {
    this.onmessage?.({ data });
  }
}

function spyCookies() {
  cookieWrites.length = 0;
  vi.spyOn(Document.prototype, "cookie", "set").mockImplementation((value) => {
    cookieWrites.push(String(value));
  });
}

beforeEach(() => {
  MockWebSocket.last = null;
  MockWebSocket.constructed = 0;
  cookieWrites.length = 0;
  vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("JmapPushClient", () => {
  test("connect() opens a websocket with jmap subprotocol and sends WebSocketPushEnable on open", () => {
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc"
    });

    client.connect();
    const ws = MockWebSocket.last;
    expect(ws).not.toBeNull();
    expect(ws?.protocols).toEqual(["jmap"]);
    expect(ws?.url).toContain("/jmap/ws");
    expect(ws?.url).not.toContain("auth=");
    expect(ws?.url).not.toContain("abc");

    ws!.triggerOpen();

    expect(ws!.sent.length).toBeGreaterThanOrEqual(1);
    const enable = JSON.parse(ws!.sent[0] ?? "{}") as Record<string, unknown>;
    expect(enable["@type"]).toBe("WebSocketPushEnable");
    expect(enable.dataTypes).toEqual(["Email", "Mailbox"]);
  });

  test("handles StateChange messages and updates metrics + invokes callback", () => {
    const onStateChange = vi.fn();
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc",
      onStateChange
    });

    client.connect();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();

    ws.triggerMessage({
      "@type": "StateChange",
      changed: { acc1: { Email: "s1" } }
    });

    expect(onStateChange).toHaveBeenCalledTimes(1);
    expect(client.metrics.stateChangesReceived).toBe(1);
    expect(client.metrics.lastChangeAt).not.toBeNull();
  });

  test("schedules reconnect after unexpected close", () => {
    vi.useFakeTimers();
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc"
    });

    client.connect();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();

    // Unexpected close triggers reconnect scheduling.
    ws.onclose?.({ code: 1006, reason: "abnormal" });

    // Reconnect is scheduled via setTimeout.
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    vi.runOnlyPendingTimers();
  });

  test("close() sends WebSocketPushDisable when open, then closes socket", () => {
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc"
    });

    client.connect();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();

    client.close();

    expect(ws.sent.some((p) => p.includes("WebSocketPushDisable"))).toBe(true);
    expect(ws.closedWith?.code).toBe(1000);
  });

  test("expires the handshake cookie inside onopen and applies it again before the next socket", () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    spyCookies();
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc"
    });

    client.connect();
    const first = MockWebSocket.last!;
    expect(cookieWrites).toEqual(["dwm_ws=Basic_abc; Max-Age=60; Path=/jmap; SameSite=Strict"]);
    expect(MockWebSocket.constructed).toBe(1);

    first.triggerOpen();

    expect(cookieWrites[1]).toBe("dwm_ws=; Max-Age=0; Path=/jmap; SameSite=Strict");
    expect(first.cookieExpiredBeforeSend).toBe(true);

    first.onclose?.({ code: 1006, reason: "drop" });
    vi.advanceTimersByTime(1000);

    expect(MockWebSocket.constructed).toBe(2);
    expect(cookieWrites[2]).toBe("dwm_ws=Basic_abc; Max-Age=60; Path=/jmap; SameSite=Strict");
    client.close();
    expect(cookieWrites.at(-1)).toBe("dwm_ws=; Max-Age=0; Path=/jmap; SameSite=Strict");
  });

  test("sends Core/echo on the default interval and closes when the reply is late", () => {
    vi.useFakeTimers();
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc"
    });
    client.connect();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();

    vi.advanceTimersByTime(44_999);
    expect(ws.sent.some((line) => line.includes("Core/echo"))).toBe(false);

    vi.advanceTimersByTime(1);
    const echo = JSON.parse(ws.sent.find((line) => line.includes("Core/echo")) ?? "{}") as {
      "@type": string;
      id: string;
      using: string[];
      methodCalls: [string, { ping: string }, string][];
    };
    expect(echo["@type"]).toBe("Request");
    expect(echo.using).toEqual(["urn:ietf:params:jmap:core"]);
    expect(echo.methodCalls).toEqual([["Core/echo", { ping: echo.id }, "e0"]]);
    expect(echo.id.length).toBeGreaterThan(0);

    vi.advanceTimersByTime(9_999);
    expect(ws.closedWith).toBeNull();
    vi.advanceTimersByTime(1);
    expect(ws.closedWith).not.toBeNull();
    client.close();
  });

  test("closes when Core/echo gets a response for a different id", () => {
    vi.useFakeTimers();
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc",
      heartbeatIntervalMs: 1000,
      heartbeatTimeoutMs: 400
    });
    client.connect();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();
    vi.advanceTimersByTime(1000);
    ws.triggerMessage({ "@type": "Response", id: "other-id" });
    vi.advanceTimersByTime(400);
    expect(ws.closedWith).not.toBeNull();
    client.close();
  });

  test("keeps the socket open when Core/echo returns the same id", () => {
    vi.useFakeTimers();
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc",
      heartbeatIntervalMs: 1000,
      heartbeatTimeoutMs: 400
    });
    client.connect();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();
    vi.advanceTimersByTime(1000);
    const echo = JSON.parse(ws.sent.find((line) => line.includes("Core/echo")) ?? "{}") as { id: string };
    ws.triggerMessage({
      "@type": "Response",
      id: echo.id,
      methodResponses: [["Core/echo", { ping: echo.id }, "e0"]]
    });
    vi.advanceTimersByTime(400);
    expect(ws.closedWith).toBeNull();
    client.close();
  });

  test("sends the last pushState when the socket reconnects", () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc"
    });
    client.connect();
    const first = MockWebSocket.last!;
    first.triggerOpen();
    const firstEnable = JSON.parse(first.sent[0] ?? "{}") as Record<string, unknown>;
    expect(firstEnable.pushState).toBeUndefined();

    first.triggerMessage({
      "@type": "StateChange",
      changed: { acc1: { Email: "s1" } },
      pushState: "push-1"
    });
    first.onclose?.({ code: 1006, reason: "drop" });
    vi.advanceTimersByTime(1000);

    const second = MockWebSocket.last!;
    second.triggerOpen();
    const enable = JSON.parse(second.sent[0] ?? "{}") as Record<string, unknown>;
    expect(enable["@type"]).toBe("WebSocketPushEnable");
    expect(enable.pushState).toBe("push-1");
    client.close();
  });

  test("counts one failure when the socket errors and closes before open", () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const onConnectionFailure = vi.fn();
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc",
      onConnectionFailure
    });

    client.connect();
    const ws = MockWebSocket.last!;
    ws.onerror?.(new Event("error"));
    ws.onclose?.({ code: 1006, reason: "down" });

    expect(onConnectionFailure).toHaveBeenCalledTimes(1);
    expect(onConnectionFailure).toHaveBeenCalledWith(1);

    vi.advanceTimersByTime(1000);
    MockWebSocket.last!.triggerOpen();
    MockWebSocket.last!.onclose?.({ code: 1006, reason: "drop" });
    expect(onConnectionFailure).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1000);
    MockWebSocket.last!.onclose?.({ code: 1006, reason: "down" });
    expect(onConnectionFailure).toHaveBeenLastCalledWith(1);
    client.close();
  });

  test("reconnects with capped jitter and does not stop after five failures", () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc"
    });
    client.connect();
    MockWebSocket.last!.onclose?.({ code: 1006, reason: "down" });
    vi.advanceTimersByTime(699);
    expect(MockWebSocket.constructed).toBe(1);
    vi.advanceTimersByTime(1);
    expect(MockWebSocket.constructed).toBe(2);
    client.close();
  });

  test("caps the reconnect delay at 30s and keeps trying past five failures", () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc"
    });
    client.connect();

    const delays = [850, 1700, 3400, 6800, 13600, 25500];
    for (let attempt = 0; attempt < delays.length; attempt += 1) {
      MockWebSocket.last!.onclose?.({ code: 1006, reason: "down" });
      const delay = delays[attempt]!;
      vi.advanceTimersByTime(delay - 1);
      expect(MockWebSocket.constructed).toBe(attempt + 1);
      vi.advanceTimersByTime(1);
      expect(MockWebSocket.constructed).toBe(attempt + 2);
    }

    expect(MockWebSocket.constructed).toBe(7);
    client.close();
  });

  test("applies jitter only after the 30s cap", () => {
    expect(reconnectBackoffMs(0, 0)).toBe(700);
    expect(reconnectBackoffMs(0, 1)).toBe(1000);
    expect(reconnectBackoffMs(5, 0)).toBe(21000);
    expect(reconnectBackoffMs(5, 1)).toBe(30000);
    expect(reconnectBackoffMs(6, 0)).toBe(21000);
    expect(reconnectBackoffMs(6, 1)).toBe(30000);
    expect(reconnectBackoffMs(8, 0.5)).toBe(25500);
  });

  test("counts three heartbeat timeouts as connection failures", () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const onConnectionFailure = vi.fn();
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc",
      heartbeatIntervalMs: 1000,
      heartbeatTimeoutMs: 400,
      onConnectionFailure
    });
    client.connect();

    const delays = [850, 1700, 3400];
    for (let index = 0; index < delays.length; index += 1) {
      MockWebSocket.last!.triggerOpen();
      vi.advanceTimersByTime(1400);
      expect(onConnectionFailure).toHaveBeenLastCalledWith(index + 1);
      vi.advanceTimersByTime(delays[index]!);
    }

    expect(onConnectionFailure).toHaveBeenCalledTimes(3);
    client.close();
  });

  test("reconnectNow cancels the backoff and opens a socket immediately", () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc"
    });
    client.connect();
    MockWebSocket.last!.onclose?.({ code: 1006, reason: "down" });
    expect(MockWebSocket.constructed).toBe(1);

    client.reconnectNow();

    expect(MockWebSocket.constructed).toBe(2);
    expect(vi.getTimerCount()).toBe(0);

    MockWebSocket.last!.triggerOpen();
    client.reconnectNow();
    expect(MockWebSocket.constructed).toBe(2);

    client.close();
    client.reconnectNow();
    expect(MockWebSocket.constructed).toBe(2);
  });

  test("closes an oversized text frame without logging the payload", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onStateChange = vi.fn();
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc",
      onStateChange,
      debug: true
    });
    client.connect();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();

    const marker = "PAYLOADMARKER";
    ws.triggerRaw(`${marker}${"x".repeat(262_144)}`);

    expect(onStateChange).not.toHaveBeenCalled();
    expect(ws.closedWith).not.toBeNull();
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toContain("262144");
    expect(logged).not.toContain(marker);
    expect(logged).not.toContain("xxx");
    client.close();
  });

  test("accepts a frame of exactly 262144 bytes", () => {
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc"
    });
    client.connect();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();
    ws.triggerRaw("x".repeat(262_144));
    expect(ws.closedWith).toBeNull();
    client.close();
  });

  test("closes a multibyte frame whose utf-8 size is over 262144", () => {
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc"
    });
    client.connect();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();
    ws.triggerRaw("é".repeat(131_073));
    expect(ws.closedWith).not.toBeNull();
    client.close();
  });

  test("closes an oversized binary frame", () => {
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc"
    });
    client.connect();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();
    ws.triggerRaw(new Uint8Array(262_145).buffer);
    expect(ws.closedWith).not.toBeNull();
    client.close();
  });

  test.each(["__proto__", "constructor", "prototype"])(
    "ignores a StateChange whose changed map uses %s",
    (key) => {
      const onStateChange = vi.fn();
      const client = new JmapPushClient({
        webSocketUrl: "/jmap/ws",
        authHeader: "Basic abc",
        onStateChange
      });
      client.connect();
      const ws = MockWebSocket.last!;
      ws.triggerOpen();
      ws.triggerRaw(
        `{"@type":"StateChange","changed":{"${key}":{"Email":"s1"},"acc1":{"Mailbox":"m1"}}}`
      );
      expect(onStateChange).not.toHaveBeenCalled();
      client.close();
    }
  );

  test.each(["__proto__", "constructor", "prototype"])(
    "ignores a StateChange whose account map uses %s",
    (key) => {
      const onStateChange = vi.fn();
      const client = new JmapPushClient({
        webSocketUrl: "/jmap/ws",
        authHeader: "Basic abc",
        onStateChange
      });
      client.connect();
      const ws = MockWebSocket.last!;
      ws.triggerOpen();
      ws.triggerRaw(`{"@type":"StateChange","changed":{"acc1":{"${key}":"s1","Email":"s2"}}}`);
      expect(onStateChange).not.toHaveBeenCalled();
      client.close();
    }
  );

  test("ignores a StateChange with a null or array changed map", () => {
    const onStateChange = vi.fn();
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic abc",
      onStateChange
    });
    client.connect();
    const ws = MockWebSocket.last!;
    ws.triggerOpen();
    ws.triggerMessage({ "@type": "StateChange", changed: null });
    ws.triggerMessage({ "@type": "StateChange", changed: ["Email"] });
    expect(onStateChange).not.toHaveBeenCalled();
    client.close();
  });

  test("does not treat inherited keys as changed data types", () => {
    const accountChanges = Object.create({ Email: "inherited" }) as Record<string, string>;
    accountChanges.Mailbox = "own";
    const change = {
      "@type": "StateChange" as const,
      changed: { acc1: accountChanges }
    };

    expect(stateChangeAffects(change, "Email")).toBe(false);
    expect(stateChangeAffects(change, "Mailbox")).toBe(true);
    expect(stateChangeAffectsAccount(change, "acc1", "Email")).toBe(false);
    expect(stateChangeAffectsAccount(change, "acc1", "Mailbox")).toBe(true);
  });

  test("does not log the auth header", () => {
    const logs: unknown[] = [];
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args);
    });
    const client = new JmapPushClient({
      webSocketUrl: "/jmap/ws",
      authHeader: "Basic super-secret-token",
      debug: true
    });
    client.connect();
    MockWebSocket.last!.triggerOpen();
    MockWebSocket.last!.triggerMessage({
      "@type": "StateChange",
      changed: { acc1: { Email: "s1" } }
    });

    expect(JSON.stringify(logs)).not.toContain("super-secret-token");
    client.close();
  });
});


