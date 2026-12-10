import { describe, it, expect, vi, beforeEach } from "vitest";

import { PaginationController } from "./PaginationController";
import * as email from "./email";
import * as mailboxShellWarmup from "./mailboxShellWarmup";
import { clearAllMailboxListStates, getMailboxListState, markOtherMailboxesStale } from "./messageListStore";
import { clearAllStates } from "./stateTracker";

describe("PaginationController", () => {
  const opts = {
    apiUrl: "https://example.com/jmap",
    authHeader: "Basic dGVzdDp0ZXN0",
    accountId: "account-123",
    pageSize: 2,
    debug: false
  };

  const summaries: Record<string, { id: string; subject: string }> = {
    id0: { id: "id0", subject: "Test 0" },
    id1: { id: "id1", subject: "Test 1" },
    id2: { id: "id2", subject: "Test 2" },
    id3: { id: "id3", subject: "Test 3" },
    id4: { id: "id4", subject: "Test 4" }
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    clearAllMailboxListStates();
    clearAllStates();
    mailboxShellWarmup.resetMailboxShellWarmupForTests();
  });

  async function loadMailbox(
    controller: PaginationController,
    ids: string[],
    canCalculateChanges = true
  ): Promise<void> {
    vi.spyOn(email, "emailQueryWindow").mockResolvedValueOnce({
      ids,
      queryState: "qs1",
      total: ids.length,
      canCalculateChanges
    });
    vi.spyOn(email, "emailGetSummariesByIds").mockImplementation(async ({ ids: requested }: { ids: string[] }) =>
      requested.map((id) => summaries[id] as email.JmapEmailSummary)
    );
    await controller.initQuery("mailbox-1");
  }

  it("loadNextPage appends ids and merges item details", async () => {
    const controller = new PaginationController(opts);

    const querySpy = vi.spyOn(email, "emailQueryWindow");
    querySpy
      .mockResolvedValueOnce({ ids: ["id1", "id2"], queryState: "qs1", total: 4, canCalculateChanges: true })
      .mockResolvedValueOnce({ ids: ["id3", "id4"], queryState: "qs1", total: 4, canCalculateChanges: true });

    vi.spyOn(email, "emailGetSummariesByIds").mockImplementation(async ({ ids }: { ids: string[] }) => ids.map((id) => summaries[id]));

    await controller.initQuery("mailbox-1");
    await controller.loadNextPage();

    const state = controller.getState();
    expect(state?.ids).toEqual(["id1", "id2", "id3", "id4"]);
    expect(state?.loadedCount).toBe(4);
    expect(state?.itemsById.get("id4")?.subject).toBe("Test 4");
  });

  it("refreshHead sets pending without applying, then applyPendingNewMessages inserts at head", async () => {
    const controller = new PaginationController(opts);

    vi.spyOn(email, "emailQueryWindow").mockResolvedValueOnce({
      ids: ["id1", "id2"],
      queryState: "qs1",
      total: 2,
      canCalculateChanges: true
    });
    vi.spyOn(email, "emailGetSummariesByIds").mockImplementation(async ({ ids }: { ids: string[] }) => ids.map((id) => summaries[id]));

    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [{ id: "id0", position: 0 }],
      removed: [],
      total: 3
    });

    await controller.initQuery("mailbox-1");
    const arrived = await controller.refreshHead();
    expect(arrived).toEqual([summaries.id0]);

    let state = controller.getState();
    expect(state?.pendingNewCount).toBe(1);
    expect(state?.ids).toEqual(["id1", "id2"]);

    controller.applyPendingNewMessages(null);
    state = controller.getState();
    expect(state?.ids[0]).toBe("id0");
    expect(state?.pendingNewCount).toBe(0);
  });

  it("refreshHead reports the first message in an empty mailbox", async () => {
    const controller = new PaginationController(opts);

    vi.spyOn(email, "emailQueryWindow").mockResolvedValueOnce({
      ids: [],
      queryState: "qs1",
      total: 0,
      canCalculateChanges: true
    });
    vi.spyOn(email, "emailGetSummariesByIds").mockImplementation(async ({ ids }: { ids: string[] }) => ids.map((id) => summaries[id]));
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [{ id: "id0", position: 0 }],
      removed: [],
      total: 1
    });

    await controller.initQuery("mailbox-1");
    const arrived = await controller.refreshHead();
    expect(arrived).toEqual([summaries.id0]);
  });

  it("removeItem removes the id from ids and itemsById", async () => {
    const controller = new PaginationController(opts);

    vi.spyOn(email, "emailQueryWindow").mockResolvedValueOnce({
      ids: ["id1", "id2"],
      queryState: "qs1",
      total: 2,
      canCalculateChanges: true
    });
    vi.spyOn(email, "emailGetSummariesByIds").mockImplementation(async ({ ids }: { ids: string[] }) => ids.map((id) => summaries[id]));

    await controller.initQuery("mailbox-1");
    controller.removeItem("id2");

    const state = controller.getState();
    expect(state?.ids).toEqual(["id1"]);
    expect(state?.itemsById.has("id2")).toBe(false);
  });

  it("hasMore=false stops loadNextPage calls", async () => {
    const controller = new PaginationController(opts);
    const querySpy = vi.spyOn(email, "emailQueryWindow");

    querySpy.mockResolvedValueOnce({ ids: ["id1"], queryState: "qs1", total: 1, canCalculateChanges: true });
    vi.spyOn(email, "emailGetSummariesByIds").mockImplementation(async ({ ids }: { ids: string[] }) => ids.map((id) => summaries[id]));

    await controller.initQuery("mailbox-1");
    await controller.loadNextPage();

    // Only initQuery call should have happened
    expect(querySpy).toHaveBeenCalledTimes(1);
  });

  it("initQuery reuses warm store once when a warm token was granted", async () => {
    const state = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    state.ids = ["id1", "id2"];
    state.loadedCount = 2;
    state.loading = false;
    state.lastRefreshAt = Date.now();
    state.itemsById.set("id1", summaries.id1 as email.JmapEmailSummary);
    state.itemsById.set("id2", summaries.id2 as email.JmapEmailSummary);
    mailboxShellWarmup.grantMailboxShellWarm(opts.apiUrl, opts.accountId, "mailbox-1");

    const querySpy = vi.spyOn(email, "emailQueryWindow");
    const first = new PaginationController(opts);
    await first.initQuery("mailbox-1");
    expect(querySpy).not.toHaveBeenCalled();
    expect(first.getState()?.ids).toEqual(["id1", "id2"]);

    // Token is one-shot: a later controller must refetch (reload / remount / search clear).
    querySpy.mockResolvedValue({
      ids: ["id3"],
      queryState: "qs2",
      total: 1,
      canCalculateChanges: true
    });
    vi.spyOn(email, "emailGetSummariesByIds").mockResolvedValue([summaries.id3 as email.JmapEmailSummary]);
    const second = new PaginationController(opts);
    await second.initQuery("mailbox-1");
    expect(querySpy).toHaveBeenCalled();
    expect(second.getState()?.ids).toEqual(["id3"]);
  });

  it("initQuery reuses empty warm mailbox without refetch", async () => {
    const state = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    state.ids = [];
    state.loadedCount = 0;
    state.loading = false;
    state.lastRefreshAt = Date.now();
    mailboxShellWarmup.grantMailboxShellWarm(opts.apiUrl, opts.accountId, "mailbox-1");

    const querySpy = vi.spyOn(email, "emailQueryWindow");
    const controller = new PaginationController(opts);
    await controller.initQuery("mailbox-1");

    expect(querySpy).not.toHaveBeenCalled();
    expect(controller.getState()?.ids).toEqual([]);
  });

  it("initQuery reuses pageSize-50 warm shell when controller pageSize is 30", async () => {
    const warm = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", 50);
    warm.ids = ["id1", "id2"];
    warm.loadedCount = 2;
    warm.loading = false;
    warm.lastRefreshAt = Date.now();
    warm.itemsById.set("id1", summaries.id1 as email.JmapEmailSummary);
    mailboxShellWarmup.grantMailboxShellWarm(opts.apiUrl, opts.accountId, "mailbox-1");

    const querySpy = vi.spyOn(email, "emailQueryWindow");
    const controller = new PaginationController({ ...opts, pageSize: 30 });
    await controller.initQuery("mailbox-1");

    expect(querySpy).not.toHaveBeenCalled();
    expect(controller.getState()?.ids).toEqual(["id1", "id2"]);
  });

  it("initQuery does not reuse a prior normal load without a warm token", async () => {
    const state = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    state.ids = ["id1", "id2"];
    state.loadedCount = 2;
    state.loading = false;
    state.lastRefreshAt = Date.now();

    const querySpy = vi.spyOn(email, "emailQueryWindow").mockResolvedValue({
      ids: ["id3"],
      queryState: "qs-fresh",
      total: 1,
      canCalculateChanges: true
    });
    vi.spyOn(email, "emailGetSummariesByIds").mockResolvedValue([summaries.id3 as email.JmapEmailSummary]);

    const controller = new PaginationController(opts);
    await controller.initQuery("mailbox-1");

    expect(querySpy).toHaveBeenCalled();
    expect(controller.getState()?.ids).toEqual(["id3"]);
  });

  it("initQuery refetches after search results were written into the store", async () => {
    const state = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    state.ids = ["id3"];
    state.loadedCount = 1;
    state.loading = false;
    state.lastRefreshAt = Date.now();
    state.itemsById.set("id3", summaries.id3 as email.JmapEmailSummary);

    const querySpy = vi.spyOn(email, "emailQueryWindow").mockResolvedValue({
      ids: ["id1", "id2"],
      queryState: "qs-full",
      total: 2,
      canCalculateChanges: true
    });
    vi.spyOn(email, "emailGetSummariesByIds").mockImplementation(async ({ ids }: { ids: string[] }) =>
      ids.map((id) => summaries[id] as email.JmapEmailSummary)
    );

    const controller = new PaginationController(opts);
    await controller.initQuery("mailbox-1");

    expect(querySpy).toHaveBeenCalled();
    expect(controller.getState()?.ids).toEqual(["id1", "id2"]);
  });

  it("initQuery awaits in-flight shell warmup then reuses without refetch", async () => {
    let resolveWarm!: () => void;
    const warmPromise = new Promise<void>((resolve) => {
      resolveWarm = resolve;
    });
    vi.spyOn(mailboxShellWarmup, "awaitMailboxShellWarmup").mockReturnValue(warmPromise);

    const querySpy = vi.spyOn(email, "emailQueryWindow");
    const controller = new PaginationController(opts);
    const init = controller.initQuery("mailbox-1");

    const state = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    state.ids = ["id1"];
    state.loadedCount = 1;
    state.loading = false;
    state.lastRefreshAt = Date.now();
    state.itemsById.set("id1", summaries.id1 as email.JmapEmailSummary);
    mailboxShellWarmup.grantMailboxShellWarm(opts.apiUrl, opts.accountId, "mailbox-1");
    resolveWarm();
    await init;

    expect(querySpy).not.toHaveBeenCalled();
    expect(controller.getState()?.ids).toEqual(["id1"]);
  });

  it("initQuery does not reuse warm shell when a search query is active", async () => {
    const state = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    state.ids = ["id1", "id2"];
    state.loadedCount = 2;
    state.loading = false;
    state.lastRefreshAt = Date.now();
    mailboxShellWarmup.grantMailboxShellWarm(opts.apiUrl, opts.accountId, "mailbox-1");

    const querySpy = vi.spyOn(email, "emailQueryWindow").mockResolvedValue({
      ids: ["id3"],
      queryState: "qs-search",
      total: 1,
      canCalculateChanges: true
    });
    vi.spyOn(email, "emailGetSummariesByIds").mockResolvedValue([summaries.id3 as email.JmapEmailSummary]);

    const controller = new PaginationController({ ...opts, query: "x" });
    await controller.initQuery("mailbox-1");

    expect(querySpy).toHaveBeenCalled();
    expect(controller.getState()?.ids).toEqual(["id3"]);
  });

  it("markOtherMailboxesStale marks sibling mailboxes and skips the active account prefix", () => {
    getMailboxListState(opts.apiUrl, "acc", "inbox", opts.pageSize);
    getMailboxListState(opts.apiUrl, "acc", "sent", opts.pageSize);
    getMailboxListState(opts.apiUrl, "acc-2", "inbox", opts.pageSize);

    markOtherMailboxesStale(opts.apiUrl, "acc", "inbox");

    expect(getMailboxListState(opts.apiUrl, "acc", "inbox", opts.pageSize).stale).not.toBe(true);
    expect(getMailboxListState(opts.apiUrl, "acc", "sent", opts.pageSize).stale).toBe(true);
    expect(getMailboxListState(opts.apiUrl, "acc-2", "inbox", opts.pageSize).stale).not.toBe(true);
  });

  it("initQuery stores the email state attached to the summary list", async () => {
    vi.spyOn(email, "emailSummaryListState").mockReturnValue("seeded-email");
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);

    expect(getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize).emailState).toBe("seeded-email");
  });

  it("refreshHead does not call emailChanges when the list has no email state", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);
    const changesSpy = vi.spyOn(email, "emailChanges").mockResolvedValue({
      oldState: "missing",
      newState: "next",
      hasMoreChanges: false,
      created: [],
      updated: [],
      destroyed: []
    });
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [],
      removed: [],
      total: 2
    });

    await controller.refreshHead();

    expect(changesSpy).not.toHaveBeenCalled();
  });

  it("syncChanges merges pending ids and does not replace them", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);
    const stored = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    stored.pendingNewIds = ["id9", "id0"];
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [{ id: "id0", position: 0 }],
      removed: [],
      total: 3
    });

    const result = await controller.syncChanges();

    expect(result.autoInserted).toBe(false);
    expect(result.arrived).toEqual([summaries.id0]);
    expect(stored.pendingNewIds).toEqual(["id9", "id0"]);
    expect(stored.ids).toEqual(["id1", "id2"]);
  });

  it("syncChanges inserts head ids in order and splices a mid-list move when the reader is at the top", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [
        { id: "id0", position: 0 },
        { id: "id4", position: 1 },
        { id: "id3", position: 2 }
      ],
      removed: [],
      total: 5
    });

    const result = await controller.syncChanges({ isAtTop: true });

    expect(result.autoInserted).toBe(true);
    expect(getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize).ids).toEqual([
      "id0",
      "id4",
      "id3",
      "id1",
      "id2"
    ]);
    expect(result.arrived.map((item) => item.id)).toEqual(["id0", "id4", "id3"]);
  });

  it("syncChanges inserts the first message when the mailbox is empty", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, []);
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [{ id: "id0", position: 0 }],
      removed: [],
      total: 1
    });

    const result = await controller.syncChanges();

    expect(result.autoInserted).toBe(true);
    expect(getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize).ids).toEqual(["id0"]);
    expect(getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize).pendingNewIds).toEqual([]);
  });

  it("syncChanges patches loaded keywords and removes destroyed ids from the list and pending ids", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);
    const stored = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    stored.emailState = "email-1";
    stored.pendingNewIds = ["id2"];
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [],
      removed: [],
      total: 2
    });
    vi.spyOn(email, "emailChanges").mockResolvedValueOnce({
      oldState: "email-1",
      newState: "email-2",
      hasMoreChanges: false,
      created: [],
      updated: ["id1", "id2"],
      destroyed: ["id2"]
    });
    const propsSpy = vi.spyOn(email, "emailGetMutableProps").mockResolvedValueOnce({
      state: "email-3",
      list: [{ id: "id1", keywords: { $seen: true }, mailboxIds: { "mailbox-1": true } }]
    });

    const result = await controller.syncChanges({ emailState: "email-1" });

    expect(propsSpy).toHaveBeenCalledWith(expect.objectContaining({ ids: ["id1"] }));
    expect(result.updatedIds).toEqual(["id1"]);
    expect(result.removedIds).toEqual(["id2"]);
    expect(result.newEmailState).toBe("email-3");
    expect(stored.ids).toEqual(["id1"]);
    expect(stored.pendingNewIds).toEqual([]);
    expect(stored.itemsById.has("id2")).toBe(false);
    expect(stored.itemsById.get("id1")?.keywords).toEqual({ $seen: true });
    expect(stored.itemsById.get("id1")?.mailboxIds).toEqual({ "mailbox-1": true });
  });

  it("syncChanges pages Email/changes while hasMoreChanges is true", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);
    const stored = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [],
      removed: [],
      total: 2
    });
    const changesSpy = vi.spyOn(email, "emailChanges");
    changesSpy
      .mockResolvedValueOnce({
        oldState: "email-1",
        newState: "email-2",
        hasMoreChanges: true,
        created: [],
        updated: ["id1"],
        destroyed: []
      })
      .mockResolvedValueOnce({
        oldState: "email-2",
        newState: "email-3",
        hasMoreChanges: false,
        created: [],
        updated: [],
        destroyed: ["id2"]
      });
    vi.spyOn(email, "emailGetMutableProps").mockResolvedValueOnce({
      list: [{ id: "id1", keywords: { $seen: true } }]
    });

    const result = await controller.syncChanges({ emailState: "email-1" });

    expect(changesSpy).toHaveBeenCalledTimes(2);
    expect(changesSpy).toHaveBeenNthCalledWith(1, expect.objectContaining({ sinceState: "email-1" }));
    expect(changesSpy).toHaveBeenNthCalledWith(2, expect.objectContaining({ sinceState: "email-2" }));
    expect(result.removedIds).toEqual(["id2"]);
    expect(result.updatedIds).toEqual(["id1"]);
    expect(stored.emailState).toBe("email-3");
    expect(stored.ids).toEqual(["id1"]);
  });

  it("syncChanges requeries the window when Email/changes makes no progress", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);
    const stored = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [],
      removed: [],
      total: 2
    });
    const changesSpy = vi.spyOn(email, "emailChanges").mockResolvedValueOnce({
      oldState: "email-1",
      newState: "email-1",
      hasMoreChanges: true,
      created: [],
      updated: ["id1"],
      destroyed: ["id2"]
    });
    const querySpy = vi.spyOn(email, "emailQueryWindow").mockResolvedValueOnce({
      ids: ["id1", "id2"],
      queryState: "qs-window",
      total: 2,
      canCalculateChanges: true
    });
    vi.spyOn(email, "emailGetMutableProps").mockResolvedValue({ list: [] });

    await controller.syncChanges({ emailState: "email-1" });

    expect(changesSpy).toHaveBeenCalledTimes(1);
    expect(querySpy).toHaveBeenCalled();
    expect(stored.ids).toEqual(["id1", "id2"]);
    expect(stored.queryState).toBe("qs-window");
    expect(stored.emailState).toBe("email-1");
  });

  it("syncChanges requeries the window after 10 Email/changes pages that still have more", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);
    const stored = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [],
      removed: [],
      total: 2
    });
    const changesSpy = vi.spyOn(email, "emailChanges").mockImplementation(async (params) => {
      const page = Number(String(params.sinceState).split("-")[1] ?? "1");
      return {
        oldState: params.sinceState,
        newState: `email-${page + 1}`,
        hasMoreChanges: true,
        created: [],
        updated: ["id1"],
        destroyed: []
      };
    });
    const querySpy = vi.spyOn(email, "emailQueryWindow").mockResolvedValueOnce({
      ids: ["id1", "id2"],
      queryState: "qs-window",
      total: 2,
      canCalculateChanges: true
    });
    vi.spyOn(email, "emailGetMutableProps").mockResolvedValue({ list: [] });

    await controller.syncChanges({ emailState: "email-1" });

    expect(changesSpy).toHaveBeenCalledTimes(10);
    expect(querySpy).toHaveBeenCalled();
    expect(stored.ids).toEqual(["id1", "id2"]);
    expect(stored.emailState).toBe("email-1");
  });

  it("syncChanges removes query removals from pending ids", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);
    const stored = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    stored.pendingNewIds = ["id1", "id9"];
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [],
      removed: ["id1"],
      total: 1
    });

    const result = await controller.syncChanges();

    expect(result.removedIds).toEqual(["id1"]);
    expect(stored.ids).toEqual(["id2"]);
    expect(stored.pendingNewIds).toEqual(["id9"]);
  });

  it("syncChanges falls back to a window diff when changes cannot be calculated", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);
    vi.spyOn(email, "emailQueryChanges").mockRejectedValueOnce(new email.JmapCannotCalculateChangesError());
    const querySpy = vi.spyOn(email, "emailQueryWindow");
    querySpy.mockResolvedValueOnce({
      ids: ["id0", "id1"],
      queryState: "qs2",
      total: 2,
      canCalculateChanges: false
    });
    vi.spyOn(email, "emailGetMutableProps").mockResolvedValue({ state: "win-1", list: [] });

    const result = await controller.syncChanges();
    const stored = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);

    expect(querySpy).toHaveBeenLastCalledWith(expect.objectContaining({ position: 0, limit: 2 }));
    expect(result.autoInserted).toBe(false);
    expect(result.removedIds).toEqual(["id2"]);
    expect(stored.ids).toEqual(["id1"]);
    expect(stored.pendingNewIds).toEqual(["id0"]);
    expect(result.newEmailState).toBe("win-1");
  });

  it("syncChanges auto-inserts a window diff at the top and requests the loaded length", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"], false);
    const stored = getMailboxListState(opts.apiUrl, opts.accountId, "mailbox-1", opts.pageSize);
    stored.ids.push("id3", "id4");
    stored.loadedCount = 4;
    const querySpy = vi.spyOn(email, "emailQueryWindow");
    querySpy.mockResolvedValueOnce({
      ids: ["id0", "id1", "id3", "id4"],
      queryState: "qs2",
      total: 4,
      canCalculateChanges: false
    });
    vi.spyOn(email, "emailGetMutableProps").mockResolvedValue({
      state: "win-2",
      list: [{ id: "id1", keywords: { $seen: true } }]
    });

    const result = await controller.syncChanges({ isAtTop: true });

    expect(querySpy).toHaveBeenLastCalledWith(expect.objectContaining({ position: 0, limit: 4 }));
    expect(result.autoInserted).toBe(true);
    expect(stored.ids).toEqual(["id0", "id1", "id3", "id4"]);
    expect(stored.pendingNewIds).toEqual([]);
    expect(result.removedIds).toContain("id2");
    expect(stored.itemsById.get("id1")?.keywords).toEqual({ $seen: true });
    expect(result.updatedIds).toEqual(["id1"]);
  });

  it("refreshHead inserts at the head when isAtTop is true", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [{ id: "id0", position: 0 }],
      removed: [],
      total: 3
    });

    const arrived = await controller.refreshHead({ isAtTop: true });

    expect(arrived).toEqual([summaries.id0]);
    expect(controller.getState()?.ids).toEqual(["id0", "id1", "id2"]);
    expect(controller.getState()?.pendingNewCount).toBe(0);
  });

  it("syncChanges accepts RFC 8620 added items using index instead of position", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [{ id: "id0", index: 0 } as unknown as { id: string; position: number }],
      removed: [],
      total: 3
    });

    const result = await controller.syncChanges({ isAtTop: true });

    expect(result.arrived).toEqual([summaries.id0]);
    expect(result.autoInserted).toBe(true);
    expect(controller.getState()?.ids).toEqual(["id0", "id1", "id2"]);
  });

  it("syncChanges keeps an item in place when Email/queryChanges lists it in both removed and added", async () => {
    const controller = new PaginationController(opts);
    await loadMailbox(controller, ["id1", "id2"]);
    vi.spyOn(email, "emailQueryChanges").mockResolvedValueOnce({
      newQueryState: "qs2",
      added: [{ id: "id1", index: 0 } as unknown as { id: string; position: number }],
      removed: ["id1"],
      total: 2
    });
    vi.spyOn(email, "emailGetMutableProps").mockResolvedValueOnce({
      state: "e2",
      list: [{ id: "id1", keywords: { $seen: true, $flagged: true } }]
    });

    const result = await controller.syncChanges({ isAtTop: true });

    expect(result.removedIds).toEqual([]);
    expect(result.arrived).toEqual([]);
    expect(result.updatedIds).toEqual(["id1"]);
    expect(controller.getState()?.ids).toEqual(["id1", "id2"]);
    expect(controller.getState()?.itemsById.get("id1")?.keywords).toEqual({ $seen: true, $flagged: true });
  });
});


