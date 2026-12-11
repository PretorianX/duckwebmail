import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { sanitizeEmailHtml } from "./sanitizeEmailHtml";
import {
  SIGNATURE_STORAGE_KEY,
  SignatureTooLargeError,
  addSignature,
  composePlainText,
  defaultSignature,
  plainSignatureText,
  readSignatureSettings,
  setDefaultSignature,
  swapSignatureBlock
} from "./signatures";

describe("signatures", () => {
  beforeEach(() => {
    localStorage.removeItem(SIGNATURE_STORAGE_KEY);
  });

  afterEach(() => {
    localStorage.removeItem(SIGNATURE_STORAGE_KEY);
  });

  test("rejects a value over 4096 UTF-8 bytes and does not truncate", () => {
    const kept = addSignature({ name: "Keep", text: "short", html: "<p>ok</p>" });
    const wide = "é".repeat(2049);
    expect(new TextEncoder().encode(wide).length).toBe(4098);
    expect(wide.length).toBeLessThan(4096);

    expect(() => addSignature({ name: "Wide text", text: wide, html: "<p>ok</p>" })).toThrow(SignatureTooLargeError);
    expect(() => addSignature({ name: "Wide html", text: "short", html: wide })).toThrow(SignatureTooLargeError);

    const items = readSignatureSettings().items;
    expect(items).toEqual([kept]);
    expect(items[0]?.text).toBe("short");
    expect(items[0]?.html).not.toContain("é");
  });

  test("accepts each format at exactly 4096 UTF-8 bytes", () => {
    const text = "a".repeat(4096);
    const html = "b".repeat(4096);
    const saved = addSignature({ name: "Edge", text, html });
    expect(new TextEncoder().encode(saved.text).length).toBe(4096);
    expect(new TextEncoder().encode(saved.html).length).toBe(4096);
    expect(saved.text).toBe(text);
    expect(saved.html).toBe(html);
  });

  test("stores HTML separately and strips script and event handlers", () => {
    const html = '<p onclick="alert(1)" onmouseover="alert(2)">Hi</p><script>alert(1)</script>';
    const saved = addSignature({
      name: "Safe",
      text: "Plain line",
      html
    });
    expect(saved.text).toBe("Plain line");
    expect(saved.html).toBe(sanitizeEmailHtml(html));
    expect(saved.html.toLowerCase()).not.toContain("<script");
    expect(saved.html.toLowerCase()).not.toContain("onclick");
    expect(saved.html.toLowerCase()).not.toContain("onmouseover");
    expect(saved.html).toContain("Hi");
    const stored = JSON.parse(localStorage.getItem(SIGNATURE_STORAGE_KEY) ?? "{}") as {
      items: Array<{ text: string; html: string }>;
    };
    expect(stored.items[0]?.text).toBe("Plain line");
    expect(stored.items[0]?.html).toBe(saved.html);
  });

  test("puts the RFC 3676 separator on its own line before the signature text", () => {
    const text = plainSignatureText("Thanks\nAndrii");
    expect(text).toBe("-- \nThanks\nAndrii");
    expect(text.split("\n")[0]).toBe("-- ");

    const plain = composePlainText(
      '<p>Hello team</p><div data-signature="s1"><p><b>HTML sig</b></p></div>',
      "Thanks\nAndrii"
    );
    expect(plain).toBe("Hello team\n\n-- \nThanks\nAndrii");
    expect(plain).not.toContain("HTML sig");
  });

  test("saves more than one signature and marks one as the default", () => {
    const first = addSignature({ name: "One", text: "one", html: "<p>one</p>" });
    const second = addSignature({ name: "Two", text: "two", html: "<p>two</p>" });
    expect(readSignatureSettings().items.map((item) => item.id)).toEqual([first.id, second.id]);
    expect(defaultSignature()?.id).toBe(first.id);
    setDefaultSignature(second.id);
    expect(defaultSignature()?.id).toBe(second.id);
    expect(defaultSignature()?.name).toBe("Two");
  });

  test("replaces only the signature block", () => {
    const next = swapSignatureBlock('<p>Hello team</p><div data-signature="a"><p>Work</p></div>', {
      id: "b",
      html: "<p>Home</p>"
    });
    expect(next).toContain("Hello team");
    expect(next).toContain("Home");
    expect(next).not.toContain("Work");
    expect(next).toContain('data-signature="b"');
  });
});
