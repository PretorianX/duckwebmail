import { describe, expect, test } from "vitest";
import { sanitizeEmailHtml } from "./sanitizeEmailHtml";

describe("sanitizeEmailHtml", () => {
  test("strips forms and scripts", () => {
    const html = sanitizeEmailHtml(
      '<p>Hi</p><form action="https://evil.test"><input name="pw" /><button>Go</button></form><script>alert(1)</script>'
    );
    expect(html).toContain("Hi");
    expect(html.toLowerCase()).not.toContain("<form");
    expect(html.toLowerCase()).not.toContain("<script");
  });

  test("blocks remote images by default and keeps cid/blob/data", () => {
    const html = sanitizeEmailHtml(
      '<img src="https://track.test/pixel.png" alt="x" /><img src="cid:abc" alt="y" /><img src="blob:https://local/1" alt="z" />',
      { allowRemoteImages: false }
    );
    expect(html).not.toMatch(/(?<![\w-])src=["']https:\/\/track\.test\/pixel\.png/i);
    expect(html).toContain('data-remote-src="https://track.test/pixel.png"');
    expect(html).toContain("cid:abc");
    expect(html).toContain("blob:https://local/1");
  });

  test("allows remote images when opted in", () => {
    const html = sanitizeEmailHtml('<img src="https://cdn.test/a.png" alt="a" />', {
      allowRemoteImages: true
    });
    expect(html).toContain("https://cdn.test/a.png");
  });
});
