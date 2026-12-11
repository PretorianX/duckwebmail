import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { SIGNATURE_STORAGE_KEY, addSignature, setDefaultSignature } from "../../../shared/signatures";
import { useCompose } from "./useCompose";

describe("new compose signature", () => {
  beforeEach(() => {
    localStorage.removeItem(SIGNATURE_STORAGE_KEY);
  });

  afterEach(() => {
    localStorage.removeItem(SIGNATURE_STORAGE_KEY);
  });

  test("shows the default signature in the body", () => {
    const other = addSignature({ name: "Other", text: "Other text", html: "<p>Other line</p>" });
    const main = addSignature({ name: "Main", text: "Main text", html: "<p>Main line</p>" });
    setDefaultSignature(main.id);

    const { result } = renderHook(() =>
      useCompose({
        auth: null,
        mailboxes: [],
        activeProfileName: "Ada",
        loadMessages: async () => {},
        loadMailboxes: async () => {}
      })
    );

    act(() => result.current.beginCompose({ body: "" }));

    expect(result.current.composeDraft.body).toContain("Main line");
    expect(result.current.composeDraft.body).toContain(`data-signature="${main.id}"`);
    expect(result.current.composeDraft.body).not.toContain("Other line");
    expect(result.current.composeDraft.body).not.toContain(other.id);
  });

  test("keeps a reply body and does not insert the default signature", () => {
    addSignature({ name: "Main", text: "Main text", html: "<p>Main line</p>" });
    const { result } = renderHook(() =>
      useCompose({
        auth: null,
        mailboxes: [],
        activeProfileName: "Ada",
        loadMessages: async () => {},
        loadMailboxes: async () => {}
      })
    );

    act(() => result.current.beginCompose({ body: "<p>Quoted message</p>" }));

    expect(result.current.composeDraft.body).toContain("Quoted message");
    expect(result.current.composeDraft.body).not.toContain("data-signature");
    expect(result.current.composeDraft.body).not.toContain("Main line");
  });
});
