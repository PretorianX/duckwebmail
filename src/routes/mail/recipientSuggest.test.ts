import type { ContactRef } from "@pretorianx/mailduck-design-system";
import { describe, expect, test } from "vitest";

import { appendRecipient, replaceActiveRecipient, suggestRecipients } from "./recipientSuggest";

const contacts: ContactRef[] = [
  {
    id: "ada",
    bookId: "personal",
    kind: "individual",
    displayName: "Ada Lovelace",
    emails: [{ value: "ada@mail.test" }]
  },
  {
    id: "ned",
    bookId: "personal",
    kind: "individual",
    displayName: "Ned",
    emails: [{ value: "ned@example.test" }]
  },
  {
    id: "bob",
    bookId: "personal",
    kind: "individual",
    displayName: "Bob Baker",
    emails: [{ value: "bob@bakery.test" }]
  }
];

describe("suggestRecipients", () => {
  test("matches a display name from the first character", () => {
    expect(suggestRecipients(contacts, "v")).toEqual([
      { contactId: "ada", displayName: "Ada Lovelace", email: "ada@mail.test" }
    ]);
  });

  test("matches an email from the first character", () => {
    expect(suggestRecipients(contacts, "x")).toEqual([
      { contactId: "ned", displayName: "Ned", email: "ned@example.test" }
    ]);
  });

  test("returns no matches before the first character", () => {
    expect(suggestRecipients(contacts, "")).toEqual([]);
    expect(suggestRecipients(contacts, "bob@bakery.test, ")).toEqual([]);
  });

  test("skips an address that is already in the field", () => {
    expect(suggestRecipients(contacts, "ned@example.test, n")).toEqual([]);
  });
});

describe("recipient insert", () => {
  test("replaceActiveRecipient puts the chosen address in place of the typed text", () => {
    expect(replaceActiveRecipient("ad", "ada@mail.test")).toBe("ada@mail.test");
    expect(replaceActiveRecipient("bob@bakery.test, ad", "ada@mail.test")).toBe(
      "bob@bakery.test, ada@mail.test"
    );
    expect(replaceActiveRecipient("ada@mail.test, ad", "ada@mail.test")).toBe("ada@mail.test");
  });

  test("appendRecipient adds the chosen address and keeps a finished address", () => {
    expect(appendRecipient("", "ada@mail.test")).toBe("ada@mail.test");
    expect(appendRecipient("bob@bakery.test", "ada@mail.test")).toBe("bob@bakery.test, ada@mail.test");
    expect(appendRecipient("bob@bakery.test, ad", "ada@mail.test")).toBe("bob@bakery.test, ada@mail.test");
    expect(appendRecipient("ada@mail.test", "ada@mail.test")).toBe("ada@mail.test");
  });
});
