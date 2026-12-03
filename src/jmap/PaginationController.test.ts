import { describe, it, expect, vi, beforeEach } from "vitest";

import { PaginationController } from "./PaginationController";
import * as email from "./email";
import * as mailboxShellWarmup from "./mailboxShellWarmup";
import { clearAllMailboxListStates, getMailboxListState } from "./messageListStore";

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
    mailboxShellWarmup.resetMailboxShellWarmupForTests();
  });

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
});


