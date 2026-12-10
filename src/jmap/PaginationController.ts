/**
 * Pagination controller for incremental JMAP email list loading.
 * Manages query state, windowed fetching, and consistency via queryChanges.
 */

import * as emailApi from "./email";
import type { JmapEmailSummary } from "./email";
import {
  clearMailboxListStatesForAccount,
  getMailboxListState,
  updateMailboxListState,
  type MailboxListState
} from "./messageListStore";
import { awaitMailboxShellWarmup, consumeMailboxShellWarm } from "./mailboxShellWarmup";

export interface SyncChangesResult {
  arrived: JmapEmailSummary[];
  autoInserted: boolean;
  updatedIds: string[];
  removedIds: string[];
  newEmailState?: string;
}

export interface PaginationControllerOptions {
  apiUrl: string;
  authHeader: string;
  accountId: string;
  pageSize: number;
  query?: string;
  includeBody?: boolean;
  debug?: boolean;
}

export interface PaginationControllerState {
  mailboxId: string | null;
  ids: string[];
  itemsById: Map<string, JmapEmailSummary>;
  loadedCount: number;
  hasMore: boolean;
  loading: boolean;
  loadingNext: boolean;
  error: string | null;
  errorNext: string | null;
  total: number | null;
  pendingNewCount: number;
  canCalculateChanges: boolean;
}

export class PaginationController {
  private options: PaginationControllerOptions;
  private currentMailboxId: string | null = null;

  constructor(options: PaginationControllerOptions) {
    this.options = options;
  }

  private log(...args: unknown[]): void {
    if (this.options.debug) {
      console.log("[PaginationController]", ...args);
    }
  }

  /**
   * Initialize query for a mailbox. Resets state and loads the first page.
   */
  async initQuery(mailboxId: string): Promise<void> {
    if (this.currentMailboxId === mailboxId) {
      // Already initialized for this mailbox
      return;
    }

    const emptySearch = !(this.options.query ?? "").trim();
    if (emptySearch) {
      const inFlight = awaitMailboxShellWarmup(this.options.apiUrl, this.options.accountId, mailboxId);
      if (inFlight) await inFlight;

      const warm = getMailboxListState(
        this.options.apiUrl,
        this.options.accountId,
        mailboxId,
        this.options.pageSize
      );

      if (consumeMailboxShellWarm(this.options.apiUrl, this.options.accountId, mailboxId)) {
        if (!warm.loading && !warm.error && warm.lastRefreshAt > 0) {
          this.currentMailboxId = mailboxId;
          this.log(`[initQuery] Reusing warmed shell for mailbox ${mailboxId}`);
          return;
        }
      }
    } else {
      // Consume token without reusing: search query invalidates the unfiltered warm data
      consumeMailboxShellWarm(this.options.apiUrl, this.options.accountId, mailboxId);
    }

    this.currentMailboxId = mailboxId;
    const startTime = performance.now();

    const state = getMailboxListState(
      this.options.apiUrl,
      this.options.accountId,
      mailboxId,
      this.options.pageSize
    );

    // Reset state
    state.ids = [];
    state.itemsById.clear();
    state.loadedCount = 0;
    state.hasMore = true;
    state.loading = true;
    state.error = null;
    state.queryState = undefined;
    state.canCalculateChanges = undefined;
    state.pendingNewIds = [];
    state.emailState = undefined;
    state.stale = false;
    state.lastRefreshAt = 0;

    try {
      this.log(`[initQuery] Loading first page for mailbox ${mailboxId}`);

      const queryResult = await emailApi.emailQueryWindow({
        apiUrl: this.options.apiUrl,
        authHeader: this.options.authHeader,
        accountId: this.options.accountId,
        mailboxId,
        query: this.options.query,
        includeBody: this.options.includeBody,
        position: 0,
        limit: this.options.pageSize
      });

      const summaries = await emailApi.emailGetSummariesByIds({
        apiUrl: this.options.apiUrl,
        authHeader: this.options.authHeader,
        accountId: this.options.accountId,
        ids: queryResult.ids
      });
      rememberSummaryState(state, summaries);

      // Update state
      state.ids = queryResult.ids;
      state.queryState = queryResult.queryState;
      state.canCalculateChanges = queryResult.canCalculateChanges;
      state.loadedCount = queryResult.ids.length;
      state.hasMore = queryResult.ids.length === this.options.pageSize && (queryResult.total === undefined || state.loadedCount < queryResult.total);
      state.loading = false;
      state.lastRefreshAt = Date.now();

      // Store summaries
      for (const summary of summaries) {
        state.itemsById.set(summary.id, summary);
      }

      const duration = Math.round(performance.now() - startTime);
      this.log(`[initQuery] Loaded ${queryResult.ids.length} items in ${duration}ms`, {
        queryState: queryResult.queryState,
        total: queryResult.total,
        canCalculateChanges: queryResult.canCalculateChanges
      });
    } catch (err) {
      state.loading = false;
      state.error = err instanceof Error ? err.message : "Failed to load messages";
      this.log(`[initQuery] Error:`, err);
      throw err;
    }
  }

  /**
   * Load the next page of messages. Appends to existing list.
   */
  async loadNextPage(): Promise<void> {
    if (!this.currentMailboxId) {
      throw new Error("Cannot load next page: no mailbox initialized");
    }

    const state = getMailboxListState(
      this.options.apiUrl,
      this.options.accountId,
      this.currentMailboxId,
      this.options.pageSize
    );

    if (state.loadingNext || !state.hasMore) {
      return;
    }

    state.loadingNext = true;
    state.errorNext = null;
    const startTime = performance.now();

    try {
      this.log(`[loadNextPage] Loading page at position ${state.loadedCount}`);

      const queryResult = await emailApi.emailQueryWindow({
        apiUrl: this.options.apiUrl,
        authHeader: this.options.authHeader,
        accountId: this.options.accountId,
        mailboxId: this.currentMailboxId,
        query: this.options.query,
        includeBody: this.options.includeBody,
        position: state.loadedCount,
        limit: this.options.pageSize
      });

      if (queryResult.ids.length === 0) {
        state.hasMore = false;
        state.loadingNext = false;
        this.log(`[loadNextPage] No more items`);
        return;
      }

      const summaries = await emailApi.emailGetSummariesByIds({
        apiUrl: this.options.apiUrl,
        authHeader: this.options.authHeader,
        accountId: this.options.accountId,
        ids: queryResult.ids
      });
      rememberSummaryState(state, summaries);

      // Append IDs
      state.ids.push(...queryResult.ids);
      state.loadedCount = state.ids.length;
      state.hasMore = queryResult.ids.length === this.options.pageSize && (queryResult.total === undefined || state.loadedCount < queryResult.total);

      // Store summaries
      for (const summary of summaries) {
        state.itemsById.set(summary.id, summary);
      }

      const duration = Math.round(performance.now() - startTime);
      this.log(`[loadNextPage] Loaded ${queryResult.ids.length} more items in ${duration}ms`, {
        totalLoaded: state.loadedCount,
        hasMore: state.hasMore
      });
    } catch (err) {
      state.errorNext = err instanceof Error ? err.message : "Failed to load more messages";
      this.log(`[loadNextPage] Error:`, err);
      throw err;
    } finally {
      state.loadingNext = false;
    }
  }

  /**
   * Refresh the head of the list to detect new messages.
   * Keeps new rows pending unless the caller is at the top or the list is empty.
   */
  async refreshHead(opts?: { isAtTop?: boolean }): Promise<JmapEmailSummary[]> {
    const result = await this.syncChanges({ isAtTop: opts?.isAtTop ?? false });
    return result.arrived;
  }

  /**
   * Apply Email/queryChanges and Email/changes, or requery the loaded window.
   */
  async syncChanges(opts?: { isAtTop?: boolean; emailState?: string }): Promise<SyncChangesResult> {
    const empty = emptySyncResult();
    if (!this.currentMailboxId) return empty;

    const state = getMailboxListState(
      this.options.apiUrl,
      this.options.accountId,
      this.currentMailboxId,
      this.options.pageSize
    );
    if (typeof opts?.emailState === "string") state.emailState = opts.emailState;
    if (!state.queryState) return empty;

    const isAtTop = opts?.isAtTop ?? false;
    try {
      if (state.canCalculateChanges) {
        try {
          return await this.syncByChanges(state, isAtTop);
        } catch (err) {
          if (!isCannotCalculateChanges(err)) throw err;
          this.log(`[syncChanges] Server cannot calculate changes`);
        }
      }
      return await this.syncByWindow(state, isAtTop);
    } catch (err) {
      this.log(`[syncChanges] Error:`, err);
      return empty;
    }
  }

  private async syncByChanges(state: MailboxListState, isAtTop: boolean): Promise<SyncChangesResult> {
    if (!this.currentMailboxId || !state.queryState) return emptySyncResult();

    const changes = await emailApi.emailQueryChanges({
      apiUrl: this.options.apiUrl,
      authHeader: this.options.authHeader,
      accountId: this.options.accountId,
      mailboxId: this.currentMailboxId,
      query: this.options.query,
      includeBody: this.options.includeBody,
      queryState: state.queryState
    });

    let updated: string[] = [];
    let destroyed: string[] = [];
    const emailChanges = readEmailExport("emailChanges") as typeof emailApi.emailChanges | undefined;
    if (state.emailState && typeof emailChanges === "function") {
      let since = state.emailState;
      let page = 0;
      let finished = false;
      while (page < 10) {
        const delta = await emailChanges({
          apiUrl: this.options.apiUrl,
          authHeader: this.options.authHeader,
          accountId: this.options.accountId,
          sinceState: since
        });
        page += 1;
        if (delta.newState === since) return this.syncByWindow(state, isAtTop);
        updated = updated.concat(delta.updated);
        destroyed = destroyed.concat(delta.destroyed);
        if (!delta.hasMoreChanges) {
          state.emailState = delta.newState;
          finished = true;
          break;
        }
        since = delta.newState;
      }
      if (!finished) return this.syncByWindow(state, isAtTop);
    }

    const destroyedSet = new Set(destroyed);
    const addedIdSet = new Set(changes.added.map((item) => item.id));
    const trulyRemoved = [
      ...changes.removed.filter((id) => !addedIdSet.has(id) || destroyedSet.has(id)),
      ...destroyed
    ];
    const reAddedInPlace = changes.removed.filter((id) => addedIdSet.has(id) && !destroyedSet.has(id));
    const trulyRemovedSet = new Set(trulyRemoved);
    const patchIds = Array.from(
      new Set([...updated, ...reAddedInPlace].filter((id) => state.itemsById.has(id) && !trulyRemovedSet.has(id)))
    );
    const updatedIds = await this.patchMutableProps(state, patchIds);
    const removedIds = removeListedIds(state, trulyRemoved);

    const added = changes.added.filter((item) => !destroyedSet.has(item.id));
    const qualified = qualifyAdded(state, added);
    const arrived = await this.storeSummaries(
      state,
      qualified.map((item) => item.id)
    );

    const auto = isAtTop || state.ids.length === 0;
    const autoInserted = qualified.length > 0 && auto ? insertAdded(state, qualified) : false;
    if (qualified.length > 0 && !auto) {
      mergePendingIds(
        state,
        qualified.map((item) => item.id)
      );
    }

    state.queryState = changes.newQueryState;
    state.loadedCount = state.ids.length;
    state.lastRefreshAt = Date.now();
    this.log(`[syncChanges] ${arrived.length} arrived, ${removedIds.length} removed`);

    return {
      arrived,
      autoInserted,
      updatedIds,
      removedIds,
      newEmailState: state.emailState
    };
  }

  private async syncByWindow(state: MailboxListState, isAtTop: boolean): Promise<SyncChangesResult> {
    if (!this.currentMailboxId) return emptySyncResult();

    const limit = Math.max(this.options.pageSize, state.ids.length);
    const queryResult = await emailApi.emailQueryWindow({
      apiUrl: this.options.apiUrl,
      authHeader: this.options.authHeader,
      accountId: this.options.accountId,
      mailboxId: this.currentMailboxId,
      query: this.options.query,
      includeBody: this.options.includeBody,
      position: 0,
      limit
    });

    const windowIds = queryResult.ids;
    const windowSet = new Set(windowIds);
    const removedIds = removeListedIds(
      state,
      state.ids.filter((id) => !windowSet.has(id))
    );
    const newIds = windowIds.filter((id) => !state.ids.includes(id));
    const arrived = await this.storeSummaries(state, newIds);
    const auto = isAtTop || state.ids.length === 0;
    if (auto) {
      const visible = new Set(windowIds);
      state.pendingNewIds = state.pendingNewIds.filter((id) => !visible.has(id));
      state.ids = [...windowIds];
    } else if (newIds.length > 0) {
      mergePendingIds(state, newIds);
    }

    state.queryState = queryResult.queryState;
    state.canCalculateChanges = queryResult.canCalculateChanges;
    state.loadedCount = state.ids.length;
    const updatedIds = await this.patchMutableProps(state, [...state.ids]);
    state.lastRefreshAt = Date.now();

    return {
      arrived,
      autoInserted: auto && newIds.length > 0,
      updatedIds,
      removedIds,
      newEmailState: state.emailState
    };
  }

  private async storeSummaries(state: MailboxListState, ids: string[]): Promise<JmapEmailSummary[]> {
    if (ids.length === 0) return [];
    const summaries = await emailApi.emailGetSummariesByIds({
      apiUrl: this.options.apiUrl,
      authHeader: this.options.authHeader,
      accountId: this.options.accountId,
      ids
    });
    for (const summary of summaries) state.itemsById.set(summary.id, summary);
    rememberSummaryState(state, summaries);
    return summaries;
  }

  private async patchMutableProps(state: MailboxListState, ids: string[]): Promise<string[]> {
    const emailGetMutableProps = readEmailExport("emailGetMutableProps") as
      | typeof emailApi.emailGetMutableProps
      | undefined;
    if (ids.length === 0 || typeof emailGetMutableProps !== "function") return [];
    try {
      const props = await emailGetMutableProps({
        apiUrl: this.options.apiUrl,
        authHeader: this.options.authHeader,
        accountId: this.options.accountId,
        ids
      });
      if (typeof props.state === "string") state.emailState = props.state;
      const updatedIds: string[] = [];
      for (const item of props.list) {
        const existing = state.itemsById.get(item.id);
        if (!existing) continue;
        const next: JmapEmailSummary = { ...existing };
        if (item.keywords !== undefined) next.keywords = item.keywords;
        if (item.mailboxIds !== undefined) next.mailboxIds = item.mailboxIds;
        state.itemsById.set(item.id, next);
        updatedIds.push(item.id);
      }
      return updatedIds;
    } catch (err) {
      this.log(`[syncChanges] Mutable props failed:`, err);
      return [];
    }
  }

  /**
   * Apply pending new messages to the list, preserving scroll position.
   * @param _anchorId - ID of the first visible item to anchor scroll on (reserved for future scroll anchoring)
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  applyPendingNewMessages(_anchorId: string | null): void {
    if (!this.currentMailboxId) {
      return;
    }

    const state = getMailboxListState(
      this.options.apiUrl,
      this.options.accountId,
      this.currentMailboxId,
      this.options.pageSize
    );

    if (state.pendingNewIds.length === 0) {
      return;
    }

    const count = state.pendingNewIds.length;

    // Insert new IDs at the head
    state.ids.unshift(...state.pendingNewIds);
    state.loadedCount = state.ids.length;
    state.pendingNewIds = [];

    this.log(`[applyPendingNewMessages] Applied ${count} new messages`);
  }

  /**
   * Reset controller for a new mailbox. Saves scroll offset and switches active mailbox.
   */
  reset(mailboxId: string | null): void {
    if (this.currentMailboxId && this.currentMailboxId !== mailboxId) {
      // Save scroll offset for previous mailbox
      updateMailboxListState(
        this.options.apiUrl,
        this.options.accountId,
        this.currentMailboxId,
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        (_state) => {
          // Scroll offset will be saved by the UI component
        }
      );
    }

    this.currentMailboxId = mailboxId;
  }

  /**
   * Get current controller state.
   */
  getState(): PaginationControllerState | null {
    if (!this.currentMailboxId) {
      return null;
    }

    const state = getMailboxListState(
      this.options.apiUrl,
      this.options.accountId,
      this.currentMailboxId,
      this.options.pageSize
    );

    return {
      mailboxId: this.currentMailboxId,
      ids: [...state.ids],
      itemsById: new Map(state.itemsById),
      loadedCount: state.loadedCount,
      hasMore: state.hasMore,
      loading: state.loading,
      loadingNext: state.loadingNext ?? false,
      error: state.error,
      errorNext: state.errorNext ?? null,
      total: null, // Will be computed from queryState if needed
      pendingNewCount: state.pendingNewIds.length,
      canCalculateChanges: state.canCalculateChanges ?? false
    };
  }

  /**
   * Update an item in the store (e.g., after marking read/unread).
   */
  updateItem(emailId: string, updater: (item: JmapEmailSummary) => JmapEmailSummary): void {
    if (!this.currentMailboxId) {
      return;
    }

    updateMailboxListState(
      this.options.apiUrl,
      this.options.accountId,
      this.currentMailboxId,
      (state) => {
        const item = state.itemsById.get(emailId);
        if (item) {
          state.itemsById.set(emailId, updater(item));
        }
      }
    );
  }

  /**
   * Remove an item from the list (e.g., after delete/move).
   */
  removeItem(emailId: string): void {
    if (!this.currentMailboxId) {
      return;
    }

    updateMailboxListState(
      this.options.apiUrl,
      this.options.accountId,
      this.currentMailboxId,
      (state) => {
        const index = state.ids.indexOf(emailId);
        if (index >= 0) {
          state.ids.splice(index, 1);
          state.loadedCount = state.ids.length;
        }
        state.itemsById.delete(emailId);
      }
    );
  }

  /**
   * Clear all cached states for the current account.
   */
  clearCache(): void {
    clearMailboxListStatesForAccount(this.options.apiUrl, this.options.accountId);
  }
}

function emptySyncResult(): SyncChangesResult {
  return { arrived: [], autoInserted: false, updatedIds: [], removedIds: [] };
}

function readEmailExport(name: string): unknown {
  try {
    return (emailApi as Record<string, unknown>)[name];
  } catch {
    return undefined;
  }
}

function isCannotCalculateChanges(err: unknown): boolean {
  const ctor = readEmailExport("JmapCannotCalculateChangesError");
  return typeof ctor === "function" && err instanceof ctor;
}

function rememberSummaryState(state: MailboxListState, summaries: readonly JmapEmailSummary[]): void {
  const read = readEmailExport("emailSummaryListState") as typeof emailApi.emailSummaryListState | undefined;
  if (typeof read !== "function") return;
  const seeded = read(summaries);
  if (typeof seeded === "string") state.emailState = seeded;
}

function removeListedIds(state: MailboxListState, ids: string[]): string[] {
  const removed: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const inIds = state.ids.includes(id);
    const inPending = state.pendingNewIds.includes(id);
    const inItems = state.itemsById.has(id);
    if (!inIds && !inPending && !inItems) continue;
    if (inIds) state.ids = state.ids.filter((item) => item !== id);
    if (inPending) state.pendingNewIds = state.pendingNewIds.filter((item) => item !== id);
    state.itemsById.delete(id);
    removed.push(id);
  }
  state.loadedCount = state.ids.length;
  return removed;
}

function mergePendingIds(state: MailboxListState, ids: string[]): void {
  const seen = new Set(state.pendingNewIds);
  for (const id of ids) {
    if (seen.has(id) || state.ids.includes(id)) continue;
    state.pendingNewIds.push(id);
    seen.add(id);
  }
}

function qualifyAdded(
  state: MailboxListState,
  added: Array<{ id: string; position?: number; index?: number }>
): Array<{ id: string; position: number }> {
  const length = state.ids.length;
  const seen = new Set<string>();
  const qualified: Array<{ id: string; position: number }> = [];
  for (const item of added) {
    if (seen.has(item.id) || state.ids.includes(item.id)) continue;
    const position =
      typeof item.position === "number"
        ? item.position
        : typeof item.index === "number"
          ? item.index
          : -1;
    const inRange = length === 0 || position === 0 || (position > 0 && position <= length);
    if (!inRange) continue;
    seen.add(item.id);
    qualified.push({ id: item.id, position });
  }
  return qualified;
}

function insertAdded(state: MailboxListState, added: Array<{ id: string; position: number }>): boolean {
  if (added.length === 0) return false;
  const inserted = new Set(added.map((item) => item.id));
  state.pendingNewIds = state.pendingNewIds.filter((id) => !inserted.has(id));

  if (state.ids.length === 0) {
    state.ids.push(...added.map((item) => item.id));
    state.loadedCount = state.ids.length;
    return true;
  }

  const heads = added.filter((item) => item.position === 0);
  const mids = added.filter((item) => item.position > 0).sort((a, b) => a.position - b.position);
  if (heads.length > 0) state.ids.unshift(...heads.map((item) => item.id));
  for (const item of mids) {
    state.ids.splice(Math.min(item.position, state.ids.length), 0, item.id);
  }
  state.loadedCount = state.ids.length;
  return true;
}

