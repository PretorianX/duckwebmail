import { describe, expect, test } from "vitest";

import { normalizeSession, type JmapSession } from "./normalizeSession";

function session(overrides: Partial<JmapSession> = {}): JmapSession {
  return {
    apiUrl: "https://mail.example/jmap",
    downloadUrl: "https://mail.example/jmap/download/{accountId}/{blobId}/{name}",
    uploadUrl: "https://mail.example/jmap/upload/{accountId}",
    accounts: { a: { name: "Duck" } },
    capabilities: {},
    ...overrides
  };
}

describe("normalizeSession", () => {
  test("keeps download and upload template braces", () => {
    const normalized = normalizeSession(session());

    expect(normalized.downloadUrl).toBe("/jmap/download/{accountId}/{blobId}/{name}");
    expect(normalized.uploadUrl).toBe("/jmap/upload/{accountId}");
    expect(normalized.apiUrl).toBe("/jmap");
  });

  test("keeps event source template braces in the query", () => {
    const normalized = normalizeSession(
      session({
        eventSourceUrl:
          "https://mail.example/jmap/eventsource/?types={types}&closeafter={closeafter}&ping={ping}"
      })
    );

    expect(normalized.eventSourceUrl).toBe(
      "/jmap/eventsource/?types={types}&closeafter={closeafter}&ping={ping}"
    );
  });

  test("restores percent-encoded event source template braces", () => {
    const normalized = normalizeSession(
      session({
        eventSourceUrl:
          "https://mail.example/jmap/eventsource/?types=%7Btypes%7D&closeafter=%7Bcloseafter%7D&ping=%7Bping%7D"
      })
    );

    expect(normalized.eventSourceUrl).toBe(
      "/jmap/eventsource/?types={types}&closeafter={closeafter}&ping={ping}"
    );
    expect(normalized.eventSourceUrl).not.toContain("%7B");
    expect(normalized.eventSourceUrl).not.toContain("%7D");
  });

  test("leaves eventSourceUrl unset when the session has none", () => {
    expect(normalizeSession(session()).eventSourceUrl).toBeUndefined();
  });

  test.each([
    ["javascript:alert(1)", "javascript"],
    ["JavaScript:alert(secret)", "javascript mixed case"],
    ["data:text/html,secret", "data"],
    ["vbscript:msgbox(secret)", "vbscript"],
    ["//evil.example/jmap", "protocol-relative"],
    ["https://mail.example//jmap", "path that serializes as protocol-relative"]
  ])("rejects an unsafe apiUrl (%s)", (apiUrl) => {
    expect(() => normalizeSession(session({ apiUrl }))).toThrow(/same-origin path/);
    try {
      normalizeSession(session({ apiUrl }));
    } catch (error) {
      expect(String(error)).not.toContain("secret");
      expect(String(error)).not.toContain("evil.example");
    }
  });

  test.each(["javascript:alert(1)", "data:text/html,hi", "vbscript:msg", "//evil.example/push"])(
    "rejects an unsafe eventSourceUrl (%s)",
    (eventSourceUrl) => {
      expect(() => normalizeSession(session({ eventSourceUrl }))).toThrow(/same-origin path/);
    }
  );

  test("rejects an unsafe websocket capability url", () => {
    expect(() =>
      normalizeSession(
        session({
          capabilities: {
            "urn:ietf:params:jmap:websocket": { url: "javascript:alert(1)" }
          }
        })
      )
    ).toThrow(/same-origin path/);
  });

  test.each([
    "/\\evil.example/jmap",
    "https://mail.example/\\evil.example/jmap",
    "https://mail.example/jmap\\@evil.example"
  ])("rejects a backslash in apiUrl (%s)", (apiUrl) => {
    expect(() => normalizeSession(session({ apiUrl }))).toThrow(/same-origin path/);
    try {
      normalizeSession(session({ apiUrl }));
    } catch (error) {
      expect(String(error)).not.toContain("evil.example");
    }
  });

  test("rejects a backslash in eventSourceUrl", () => {
    expect(() =>
      normalizeSession(session({ eventSourceUrl: "/\\evil.example/jmap/eventsource/?types={types}" }))
    ).toThrow(/same-origin path/);
  });

  test("rejects an unsafe download template", () => {
    expect(() => normalizeSession(session({ downloadUrl: "//evil.example/jmap/download/{blobId}" }))).toThrow(
      /same-origin path/
    );
  });

  test("normalizes a safe websocket capability url to a path", () => {
    const normalized = normalizeSession(
      session({
        capabilities: {
          "urn:ietf:params:jmap:websocket": { url: "https://mail.example/jmap/ws" }
        }
      })
    );

    expect(normalized.webSocketUrl).toBe("/jmap/ws");
  });
});
