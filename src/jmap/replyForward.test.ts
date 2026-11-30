import { describe, expect, test } from "vitest";
import { buildForwardDraft, buildReplyDraft } from "./replyForward";

describe("buildReplyDraft", () => {
  test("quotes original text and sets thread headers", () => {
    const draft = buildReplyDraft({
      from: "Alice <alice@example.com>",
      to: "me@example.com",
      subject: "Hello",
      text: "Line one\nLine two",
      html: undefined,
      messageId: "<abc@example.com>",
      references: ["<prev@example.com>"],
      receivedAt: "2026-11-30T10:00:00.000Z"
    });

    expect(draft.to).toContain("alice@example.com");
    expect(draft.subject).toBe("Re: Hello");
    expect(draft.body).toContain("Line one");
    expect(draft.body).toContain("&gt; Line one");
    expect(draft.inReplyTo).toEqual(["<abc@example.com>"]);
    expect(draft.references).toEqual(["<prev@example.com>", "<abc@example.com>"]);
  });

  test("does not double Re: prefix", () => {
    const draft = buildReplyDraft({
      from: "a@b.c",
      to: "me@x.y",
      subject: "Re: Hello",
      text: "Hi",
      messageId: null,
      references: null,
      receivedAt: "2026-11-30T10:00:00.000Z"
    });
    expect(draft.subject).toBe("Re: Hello");
    expect(draft.inReplyTo).toEqual([]);
    expect(draft.references).toEqual([]);
  });
});

describe("buildForwardDraft", () => {
  test("wraps original content with forward header", () => {
    const draft = buildForwardDraft({
      from: "Alice <alice@example.com>",
      to: "me@example.com",
      subject: "Hello",
      text: "Body",
      html: "<p>Body</p>",
      messageId: "<abc@example.com>",
      references: null,
      receivedAt: "2026-11-30T10:00:00.000Z"
    });
    expect(draft.to).toBe("");
    expect(draft.subject).toBe("Fwd: Hello");
    expect(draft.body).toContain("Forwarded message");
    expect(draft.body).toContain("Body");
    expect(draft.inReplyTo).toEqual([]);
    expect(draft.references).toEqual([]);
  });
});
