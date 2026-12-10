import { JSDOM } from "jsdom";
import { afterEach, describe, expect, test, vi } from "vitest";

import { applyWsAuthCookie, expireWsAuthCookie, wsAuthCookieValue } from "./webSocketAuth";

describe("wsAuthCookieValue", () => {
  test("keeps the secret out of a URL and stores it as a cookie token", () => {
    expect(wsAuthCookieValue("Basic abc+def/==")).toBe("Basic_abc+def/==");
  });
});

describe("wsAuthCookieValue unsafe tokens", () => {
  test.each([
    ["Basic abc def", "space"],
    ["Basic abc;evil=1", "semicolon"],
    ["Basic abc\r\nSet-Cookie: x=1", "crlf"],
    ["Basic abc\ndef", "line feed"],
    ["Basic abc\tdef", "tab"],
    ["Basic abc\u0000def", "nul"],
    ["Basic abc\u007fdef", "delete"]
  ])("rejects a token with a %s", (authHeader) => {
    expect(() => wsAuthCookieValue(authHeader)).toThrow(/unsafe character/);
    try {
      wsAuthCookieValue(authHeader);
    } catch (error) {
      expect(String(error)).not.toContain("abc");
      expect(String(error)).not.toContain("evil");
      expect(String(error)).not.toContain("Set-Cookie");
    }
  });
});

describe("applyWsAuthCookie", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test("sets a /jmap cookie and does not put the secret in a URL", () => {
    const writes: string[] = [];
    vi.spyOn(Document.prototype, "cookie", "set").mockImplementation((value) => {
      writes.push(String(value));
    });

    applyWsAuthCookie("Basic abc");

    expect(writes).toEqual(["dwm_ws=Basic_abc; Max-Age=60; Path=/jmap; SameSite=Strict"]);
    expect(writes[0]).not.toContain("http");
  });

  test("does not write a cookie when the token can break out of the header", () => {
    const writes: string[] = [];
    vi.spyOn(Document.prototype, "cookie", "set").mockImplementation((value) => {
      writes.push(String(value));
    });

    expect(() => applyWsAuthCookie("Basic abc;evil=1")).toThrow(/unsafe character/);
    expect(writes).toEqual([]);
  });

  test("adds Secure on an https page", () => {
    const dom = new JSDOM("<!doctype html><html></html>", { url: "https://mail.example/inbox" });
    const writes: string[] = [];
    vi.stubGlobal("window", dom.window);
    vi.stubGlobal("document", dom.window.document);
    vi.spyOn(dom.window.Document.prototype, "cookie", "set").mockImplementation((value) => {
      writes.push(String(value));
    });

    applyWsAuthCookie("Basic abc");
    expireWsAuthCookie();

    expect(writes).toEqual([
      "dwm_ws=Basic_abc; Max-Age=60; Path=/jmap; SameSite=Strict; Secure",
      "dwm_ws=; Max-Age=0; Path=/jmap; SameSite=Strict; Secure"
    ]);
  });
});
