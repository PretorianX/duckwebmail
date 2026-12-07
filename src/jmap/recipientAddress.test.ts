import { describe, expect, test } from "vitest";

import { draftCreatedOnlyForThisSend, findInvalidRecipient, friendlySendError } from "./recipientAddress";

describe("findInvalidRecipient", () => {
  test("rejects a token that is not an email address", () => {
    expect(findInvalidRecipient("not-an-email")).toBe("not-an-email");
  });

  test("accepts a bare address and a name-plus-address token", () => {
    expect(findInvalidRecipient("ada@mail.test")).toBeNull();
    expect(findInvalidRecipient("Ada <ada@mail.test>")).toBeNull();
  });

  test("ignores empty input", () => {
    expect(findInvalidRecipient("  ")).toBeNull();
  });
});

describe("friendlySendError", () => {
  test("hides the Stalwart mailbox text", () => {
    const raw =
      'invalidProperties: Invalid e-mail address "not-an-email". The "From" address must be a real mailbox/domain configured in Stalwart (create it in the admin UI).';
    const message = friendlySendError(raw);
    expect(message).toBe("Invalid recipient address. Check the To, Cc, and Bcc fields.");
    expect(message.toLowerCase()).not.toContain("stalwart");
    expect(message).not.toContain("From");
  });
});

describe("draftCreatedOnlyForThisSend", () => {
  test("is true only when send created the draft", () => {
    expect(draftCreatedOnlyForThisSend(null)).toBe(true);
    expect(draftCreatedOnlyForThisSend("draft-1")).toBe(false);
  });
});
