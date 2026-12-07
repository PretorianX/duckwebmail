import { afterEach, describe, expect, test, vi } from "vitest";

import { applyWsAuthCookie, wsAuthCookieValue } from "./webSocketAuth";

describe("wsAuthCookieValue", () => {
  test("keeps the secret out of a URL and stores it as a cookie token", () => {
    expect(wsAuthCookieValue("Basic abc+def/==")).toBe("Basic_abc+def/==");
  });
});

describe("applyWsAuthCookie", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("sets a /jmap cookie and does not put the secret in a URL", () => {
    const writes: string[] = [];
    vi.spyOn(Document.prototype, "cookie", "set").mockImplementation((value) => {
      writes.push(String(value));
    });

    applyWsAuthCookie("Basic abc");

    expect(writes).toEqual([expect.stringContaining("dwm_ws=Basic_abc")]);
    expect(writes[0]).toContain("Path=/jmap");
    expect(writes[0]).not.toContain("http");
  });
});
