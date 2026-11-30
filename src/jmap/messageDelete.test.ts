import { describe, expect, test } from "vitest";
import { chooseMessageDeleteAction, resolveTrashMailboxId } from "./messageDelete";

describe("resolveTrashMailboxId", () => {
  test("prefers role trash", () => {
    expect(
      resolveTrashMailboxId([
        { id: "inbox", role: "inbox", name: "Inbox" },
        { id: "trash1", role: "trash", name: "Deleted Items" }
      ])
    ).toBe("trash1");
  });

  test("falls back to Deleted Items name", () => {
    expect(
      resolveTrashMailboxId([
        { id: "inbox", role: "inbox", name: "Inbox" },
        { id: "del", role: null, name: "Deleted Items" }
      ])
    ).toBe("del");
  });
});

describe("chooseMessageDeleteAction", () => {
  test("moves to trash when not already there", () => {
    expect(chooseMessageDeleteAction({ folderId: "inbox", trashMailboxId: "trash" })).toBe("move");
  });

  test("destroys when already in trash or trash unknown", () => {
    expect(chooseMessageDeleteAction({ folderId: "trash", trashMailboxId: "trash" })).toBe("destroy");
    expect(chooseMessageDeleteAction({ folderId: "inbox", trashMailboxId: null })).toBe("destroy");
  });
});
