import { afterEach, describe, expect, test, vi } from "vitest";

import { expandEventSourceUrl, JmapEventSourceClient } from "./eventSourcePush";

const TEMPLATE = "/jmap/eventsource/?types={types}&closeafter={closeafter}&ping={ping}";

interface ReaderController {
  push(chunk: string): void;
  fail(error: Error): void;
  end(): void;
  cancelCount: number;
}

function controllableStream(): { response: Response; reader: ReaderController } {
  const encoder = new TextEncoder();
  let pendingResolve: ((result: ReadableStreamReadResult<Uint8Array>) => void) | null = null;
  let pendingReject: ((error: Error) => void) | null = null;
  const queue: ReadableStreamReadResult<Uint8Array>[] = [];
  const errors: Error[] = [];
  const reader: ReaderController = {
    cancelCount: 0,
    push(chunk: string) {
      const result = { done: false as const, value: encoder.encode(chunk) };
      if (pendingResolve) {
        pendingResolve(result);
        pendingResolve = null;
        pendingReject = null;
        return;
      }
      queue.push(result);
    },
    fail(error: Error) {
      if (pendingReject) {
        pendingReject(error);
        pendingResolve = null;
        pendingReject = null;
        return;
      }
      errors.push(error);
    },
    end() {
      const result = { done: true as const, value: undefined };
      if (pendingResolve) {
        pendingResolve(result);
        pendingResolve = null;
        pendingReject = null;
        return;
      }
      queue.push(result);
    }
  };
  const body = {
    getReader() {
      return {
        read() {
          const queuedError = errors.shift();
          if (queuedError) return Promise.reject(queuedError);
          const next = queue.shift();
          if (next) return Promise.resolve(next);
          return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
            pendingResolve = resolve;
            pendingReject = reject;
          });
        },
        cancel() {
          reader.cancelCount += 1;
          return Promise.resolve();
        }
      };
    }
  };
  return {
    response: { ok: true, status: 200, body } as unknown as Response,
    reader
  };
}

async function flush(): Promise<void> {
  for (let step = 0; step < 8; step += 1) {
    await Promise.resolve();
  }
}

describe("expandEventSourceUrl", () => {
  test("encodes types, closeafter, and ping into a same-origin path", () => {
    expect(
      expandEventSourceUrl(TEMPLATE, {
        types: ["Email", "Mailbox"],
        closeafter: "state",
        ping: 30
      })
    ).toBe("/jmap/eventsource/?types=Email%2CMailbox&closeafter=state&ping=30");
  });

  test("encodes characters that would change the query", () => {
    const url = expandEventSourceUrl(TEMPLATE, {
      types: ["Email&x=1", "Mail box"],
      closeafter: "no",
      ping: 5
    });

    expect(url).toBe("/jmap/eventsource/?types=Email%26x%3D1%2CMail%20box&closeafter=no&ping=5");
    expect(url.startsWith("/")).toBe(true);
    expect(url.startsWith("//")).toBe(false);
  });

  test("rejects a backslash in the event source path", () => {
    expect(() =>
      expandEventSourceUrl("/\\evil.example/jmap/?types={types}&closeafter={closeafter}&ping={ping}", {
        types: ["Email"],
        closeafter: "no",
        ping: 1
      })
    ).toThrow(/same-origin path/);
    try {
      expandEventSourceUrl("/\\evil.example/jmap/?types={types}&closeafter={closeafter}&ping={ping}", {
        types: ["Email"],
        closeafter: "no",
        ping: 1
      });
    } catch (error) {
      expect(String(error)).not.toContain("evil.example");
    }
  });

  test.each(["//evil.example/jmap/?types={types}&closeafter={closeafter}&ping={ping}", "javascript:alert({types})", "jmap/eventsource"])(
    "rejects %s",
    (template) => {
      expect(() =>
        expandEventSourceUrl(template, { types: ["Email"], closeafter: "no", ping: 1 })
      ).toThrow(/same-origin path/);
      try {
        expandEventSourceUrl(template, { types: ["Email"], closeafter: "no", ping: 1 });
      } catch (error) {
        expect(String(error)).not.toContain("evil.example");
        expect(String(error)).not.toContain("javascript");
      }
    }
  );
});

describe("JmapEventSourceClient", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  test("fetches the expanded stream with the Authorization header", async () => {
    const stream = controllableStream();
    const fetchMock = vi.fn().mockResolvedValue(stream.response);
    vi.stubGlobal("fetch", fetchMock);
    const onOpen = vi.fn();
    const client = new JmapEventSourceClient({
      eventSourceUrl: TEMPLATE,
      authHeader: "Basic abc",
      onOpen
    });

    client.connect();
    await flush();

    expect(fetchMock).toHaveBeenCalledWith(
      "/jmap/eventsource/?types=Email%2CMailbox&closeafter=no&ping=30",
      expect.objectContaining({
        headers: {
          Authorization: "Basic abc",
          Accept: "text/event-stream"
        },
        signal: expect.any(AbortSignal)
      })
    );
    const calledUrl = String(fetchMock.mock.calls[0]?.[0]);
    expect(calledUrl).not.toContain("abc");
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(client.isConnected()).toBe(true);
    client.close();
  });

  test("parses a state event split across chunks and CRLF frames", async () => {
    const stream = controllableStream();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(stream.response));
    const onStateChange = vi.fn();
    const client = new JmapEventSourceClient({
      eventSourceUrl: TEMPLATE,
      authHeader: "Basic abc",
      dataTypes: ["Email"],
      closeafter: "state",
      ping: 5,
      onStateChange
    });
    client.connect();
    await flush();

    const payload = JSON.stringify({
      "@type": "StateChange",
      changed: { acc1: { Email: "s1" } }
    });
    stream.reader.push(`event: state\r\ndata: ${payload.slice(0, 12)}`);
    await flush();
    expect(onStateChange).not.toHaveBeenCalled();
    stream.reader.push(`${payload.slice(12)}\r\n\r\n: ping\r\n\r\n`);
    await flush();

    expect(onStateChange).toHaveBeenCalledTimes(1);
    expect(onStateChange.mock.calls[0]?.[0]).toMatchObject({
      "@type": "StateChange",
      changed: { acc1: { Email: "s1" } }
    });
    expect(client.metrics.stateChangesReceived).toBe(1);
    expect(client.metrics.lastChangeAt).not.toBeNull();
    client.close();
  });

  test.each(["__proto__", "constructor", "prototype"])(
    "drops a state event whose changed map uses %s",
    async (key) => {
      const stream = controllableStream();
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(stream.response));
      const onStateChange = vi.fn();
      const client = new JmapEventSourceClient({
        eventSourceUrl: TEMPLATE,
        authHeader: "Basic abc",
        onStateChange
      });
      client.connect();
      await flush();
      stream.reader.push(
        `event: state\ndata: {"@type":"StateChange","changed":{"acc1":{"${key}":"s1","Email":"s2"}}}\n\n`
      );
      await flush();
      expect(onStateChange).not.toHaveBeenCalled();
      expect(client.metrics.stateChangesReceived).toBe(0);
      client.close();
    }
  );

  test("stops a stream that grows past 262144 bytes and does not log the payload", async () => {
    const stream = controllableStream();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(stream.response));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onStateChange = vi.fn();
    const onConnectionFailure = vi.fn();
    const client = new JmapEventSourceClient({
      eventSourceUrl: TEMPLATE,
      authHeader: "Basic abc",
      onStateChange,
      onConnectionFailure,
      debug: true
    });
    client.connect();
    await flush();

    const marker = "PAYLOADMARKER";
    stream.reader.push(`data: ${marker}${"x".repeat(262_144)}\n\n`);
    await flush();

    expect(onStateChange).not.toHaveBeenCalled();
    expect(onConnectionFailure).toHaveBeenCalledWith(1);
    expect(stream.reader.cancelCount).toBeGreaterThan(0);
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toContain("262144");
    expect(logged).not.toContain(marker);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("Basic abc");
    client.close();
  });

  test("counts a failed response and reconnects with capped jitter", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503, body: null });
    vi.stubGlobal("fetch", fetchMock);
    const onConnectionFailure = vi.fn();
    const onError = vi.fn();
    const client = new JmapEventSourceClient({
      eventSourceUrl: TEMPLATE,
      authHeader: "Basic super-secret-token",
      onConnectionFailure,
      onError,
      debug: true
    });

    client.connect();
    await flush();
    expect(onConnectionFailure).toHaveBeenCalledWith(1);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(onError.mock.calls)).not.toContain("super-secret-token");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(849);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(onConnectionFailure).toHaveBeenLastCalledWith(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    client.close();
  });

  test("keeps reconnect jitter inside 30s after the cap", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503, body: null });
    vi.stubGlobal("fetch", fetchMock);
    const client = new JmapEventSourceClient({
      eventSourceUrl: TEMPLATE,
      authHeader: "Basic abc"
    });
    client.connect();
    await flush();

    const delays = [700, 1400, 2800, 5600, 11200, 21000, 21000];
    for (let index = 0; index < delays.length; index += 1) {
      await vi.advanceTimersByTimeAsync(delays[index]! - 1);
      expect(fetchMock).toHaveBeenCalledTimes(index + 1);
      await vi.advanceTimersByTimeAsync(1);
      await flush();
      expect(fetchMock).toHaveBeenCalledTimes(index + 2);
    }
    client.close();
  });

  test("resets consecutive failures after the stream opens", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const first = { ok: false, status: 503, body: null };
    const opened = controllableStream();
    const fetchMock = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(opened.response);
    vi.stubGlobal("fetch", fetchMock);
    const onConnectionFailure = vi.fn();
    const onOpen = vi.fn();
    const client = new JmapEventSourceClient({
      eventSourceUrl: TEMPLATE,
      authHeader: "Basic abc",
      onConnectionFailure,
      onOpen
    });

    client.connect();
    await flush();
    expect(onConnectionFailure).toHaveBeenCalledWith(1);
    await vi.advanceTimersByTimeAsync(1000);
    await flush();
    expect(onOpen).toHaveBeenCalledTimes(1);

    opened.reader.fail(new Error("read failed"));
    await flush();
    expect(onConnectionFailure).toHaveBeenCalledTimes(2);
    expect(onConnectionFailure).toHaveBeenLastCalledWith(1);
    client.close();
  });

  test("reconnectNow cancels the backoff and fetches immediately", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503, body: null });
    vi.stubGlobal("fetch", fetchMock);
    const client = new JmapEventSourceClient({
      eventSourceUrl: TEMPLATE,
      authHeader: "Basic abc"
    });
    client.connect();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(500);

    client.reconnectNow();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(500);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(500);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    client.close();
    const callsAfterClose = fetchMock.mock.calls.length;
    client.reconnectNow();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(callsAfterClose);
  });

  test("close aborts the fetch and does not count a failure", async () => {
    const fetchMock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    const onClose = vi.fn();
    const onConnectionFailure = vi.fn();
    const client = new JmapEventSourceClient({
      eventSourceUrl: TEMPLATE,
      authHeader: "Basic abc",
      onClose,
      onConnectionFailure
    });
    client.connect();
    await flush();
    expect(client.isConnected()).toBe(false);

    client.close();
    await flush();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConnectionFailure).not.toHaveBeenCalled();
    expect(client.isConnected()).toBe(false);
  });

  test("calls onClose when the server ends the stream", async () => {
    const stream = controllableStream();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(stream.response));
    const onClose = vi.fn();
    const client = new JmapEventSourceClient({
      eventSourceUrl: TEMPLATE,
      authHeader: "Basic abc",
      onClose
    });
    client.connect();
    await flush();
    stream.reader.end();
    await flush();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(client.isConnected()).toBe(false);
    client.close();
  });
});
