import { beforeEach, describe, expect, test, vi } from "vitest";

import * as email from "./email";
import * as mailbox from "./mailbox";
import { clearAllMailboxListStates, getMailboxListState } from "./messageListStore";
import {
  awaitMailboxShellWarmup,
  consumeMailboxShellWarm,
  resetMailboxShellWarmupForTests,
  warmupMailboxShell
} from "./mailboxShellWarmup";

const auth = {
  apiUrl: "https://example.com/jmap",
  authHeader: "Basic dGVzdDp0ZXN0",
  accountId: "acc1"
};

describe("mailboxShellWarmup", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    clearAllMailboxListStates();
    resetMailboxShellWarmupForTests();
  });

  test("warmupMailboxShell loads mailboxes and seeds default folder first page into messageListStore", async () => {
    vi.spyOn(mailbox, "getMailboxes").mockResolvedValue({
      mailboxes: [
        { id: "archive", name: "Archive", role: "archive" },
        { id: "inbox", name: "Inbox", role: "inbox" }
      ]
    });
    vi.spyOn(email, "emailQueryWindow").mockResolvedValue({
      ids: ["e1", "e2"],
      queryState: "qs1",
      total: 2,
      canCalculateChanges: true
    });
    vi.spyOn(email, "emailGetSummariesByIds").mockResolvedValue([
      { id: "e1", subject: "One" },
      { id: "e2", subject: "Two" }
    ]);

    await warmupMailboxShell(auth);

    const state = getMailboxListState(auth.apiUrl, auth.accountId, "inbox", 50);
    expect(state.ids).toEqual(["e1", "e2"]);
    expect(state.loadedCount).toBe(2);
    expect(state.loading).toBe(false);
    expect(state.itemsById.get("e1")?.subject).toBe("One");
    expect(state.queryState).toBe("qs1");
    expect(state.lastRefreshAt).toBeGreaterThan(0);
    expect(email.emailQueryWindow).toHaveBeenCalledWith(
      expect.objectContaining({ mailboxId: "inbox", limit: 50, position: 0 })
    );
    expect(consumeMailboxShellWarm(auth.apiUrl, auth.accountId, "inbox")).toBe(true);
    expect(consumeMailboxShellWarm(auth.apiUrl, auth.accountId, "inbox")).toBe(false);
  });

  test("concurrent warmupMailboxShell shares one in-flight run", async () => {
    let resolveMailboxes!: (value: { mailboxes: mailbox.JmapMailbox[] }) => void;
    const mailboxesPromise = new Promise<{ mailboxes: mailbox.JmapMailbox[] }>((resolve) => {
      resolveMailboxes = resolve;
    });
    const getMailboxesSpy = vi.spyOn(mailbox, "getMailboxes").mockReturnValue(mailboxesPromise);
    vi.spyOn(email, "emailQueryWindow").mockResolvedValue({
      ids: [],
      queryState: "qs",
      total: 0,
      canCalculateChanges: true
    });
    vi.spyOn(email, "emailGetSummariesByIds").mockResolvedValue([]);

    const a = warmupMailboxShell(auth);
    const b = warmupMailboxShell(auth);
    expect(getMailboxesSpy).toHaveBeenCalledTimes(1);

    resolveMailboxes({ mailboxes: [{ id: "inbox", name: "Inbox", role: "inbox" }] });
    await Promise.all([a, b]);
    expect(getMailboxesSpy).toHaveBeenCalledTimes(1);
  });

  test("warmupMailboxShell swallows fetch errors", async () => {
    vi.spyOn(mailbox, "getMailboxes").mockRejectedValue(new Error("boom"));
    await expect(warmupMailboxShell(auth)).resolves.toBeUndefined();
  });

  test("awaitMailboxShellWarmup returns the in-flight promise while running", async () => {
    let resolveMailboxes!: (value: { mailboxes: mailbox.JmapMailbox[] }) => void;
    const mailboxesPromise = new Promise<{ mailboxes: mailbox.JmapMailbox[] }>((resolve) => {
      resolveMailboxes = resolve;
    });
    vi.spyOn(mailbox, "getMailboxes").mockReturnValue(mailboxesPromise);
    vi.spyOn(email, "emailQueryWindow").mockResolvedValue({
      ids: [],
      queryState: "qs",
      total: 0,
      canCalculateChanges: true
    });
    vi.spyOn(email, "emailGetSummariesByIds").mockResolvedValue([]);

    const running = warmupMailboxShell(auth);
    const awaited = awaitMailboxShellWarmup(auth.apiUrl, auth.accountId);
    expect(awaited).toBe(running);

    resolveMailboxes({ mailboxes: [{ id: "inbox", name: "Inbox", role: "inbox" }] });
    await running;
    expect(awaitMailboxShellWarmup(auth.apiUrl, auth.accountId)).toBeNull();
  });
});
