import { emailGetSummariesByIds, emailQueryWindow } from "./email";
import { getMailboxes, type JmapMailbox } from "./mailbox";
import { getMailboxListState } from "./messageListStore";

export type MailboxShellAuth = {
  apiUrl: string;
  authHeader: string;
  accountId: string;
};

const WARM_PAGE_SIZE = 50;

type InFlightEntry = {
  promise: Promise<void>;
  mailboxId: string | null;
};

const inFlight = new Map<string, InFlightEntry>();
const warmTokens = new Set<string>();

function shellKey(apiUrl: string, accountId: string): string {
  return `${apiUrl}|${accountId}`;
}

function warmTokenKey(apiUrl: string, accountId: string, mailboxId: string): string {
  return `${apiUrl}|${accountId}|${mailboxId}`;
}

function sortMailboxes(a: JmapMailbox, b: JmapMailbox): number {
  const rolePriority: Record<string, number> = {
    inbox: 0,
    drafts: 1,
    sent: 2,
    archive: 3,
    trash: 4,
    junk: 5,
    spam: 5
  };
  const roleA = (a.role ?? "").toLowerCase();
  const roleB = (b.role ?? "").toLowerCase();
  const priorityA = rolePriority[roleA] ?? 100;
  const priorityB = rolePriority[roleB] ?? 100;
  if (priorityA !== priorityB) return priorityA - priorityB;
  if (priorityA < 100 && priorityB < 100) {
    const sa = a.sortOrder ?? 0;
    const sb = b.sortOrder ?? 0;
    if (sa !== sb) return sa - sb;
    return a.name.localeCompare(b.name);
  }
  return a.name.localeCompare(b.name);
}

function pickDefaultMailboxId(mailboxes: JmapMailbox[]): string | null {
  const inbox = mailboxes.find((m) => (m.role ?? "").toLowerCase() === "inbox");
  if (inbox) return inbox.id;
  const sorted = [...mailboxes].sort(sortMailboxes);
  return sorted[0]?.id ?? null;
}

export function resetMailboxShellWarmupForTests(): void {
  inFlight.clear();
  warmTokens.clear();
}

export function grantMailboxShellWarm(apiUrl: string, accountId: string, mailboxId: string): void {
  warmTokens.add(warmTokenKey(apiUrl, accountId, mailboxId));
}

export function consumeMailboxShellWarm(apiUrl: string, accountId: string, mailboxId: string): boolean {
  const key = warmTokenKey(apiUrl, accountId, mailboxId);
  if (!warmTokens.has(key)) return false;
  warmTokens.delete(key);
  return true;
}

export function awaitMailboxShellWarmup(
  apiUrl: string,
  accountId: string,
  mailboxId?: string
): Promise<void> | null {
  const entry = inFlight.get(shellKey(apiUrl, accountId));
  if (!entry) return null;
  if (mailboxId && entry.mailboxId != null && entry.mailboxId !== mailboxId) return null;
  return entry.promise;
}

export function warmupMailboxShell(auth: MailboxShellAuth): Promise<void> {
  const key = shellKey(auth.apiUrl, auth.accountId);
  const existing = inFlight.get(key);
  if (existing) return existing.promise;

  const entry: InFlightEntry = { promise: Promise.resolve(), mailboxId: null };

  const run = (async () => {
    let mailboxId: string | null = null;
    try {
      const { mailboxes } = await getMailboxes({
        apiUrl: auth.apiUrl,
        authHeader: auth.authHeader,
        accountId: auth.accountId
      });
      mailboxId = pickDefaultMailboxId(mailboxes);
      entry.mailboxId = mailboxId;
      if (!mailboxId) return;

      const state = getMailboxListState(auth.apiUrl, auth.accountId, mailboxId, WARM_PAGE_SIZE);
      // Live controller already owns this mailbox — do not overwrite or re-grant.
      if (state.loading || state.lastRefreshAt > 0) return;

      state.loading = true;
      state.error = null;

      try {
        const queryResult = await emailQueryWindow({
          apiUrl: auth.apiUrl,
          authHeader: auth.authHeader,
          accountId: auth.accountId,
          mailboxId,
          position: 0,
          limit: WARM_PAGE_SIZE
        });
        const summaries = await emailGetSummariesByIds({
          apiUrl: auth.apiUrl,
          authHeader: auth.authHeader,
          accountId: auth.accountId,
          ids: queryResult.ids
        });

        // Recheck ownership: another operation may have taken control during the async calls.
        if (!state.loading || state.lastRefreshAt > 0) return;

        state.ids = queryResult.ids;
        state.queryState = queryResult.queryState;
        state.canCalculateChanges = queryResult.canCalculateChanges;
        state.loadedCount = queryResult.ids.length;
        state.hasMore =
          queryResult.ids.length === WARM_PAGE_SIZE &&
          (queryResult.total === undefined || state.loadedCount < queryResult.total);
        state.itemsById.clear();
        for (const summary of summaries) {
          state.itemsById.set(summary.id, summary);
        }
        state.lastRefreshAt = Date.now();
        state.loading = false;
        grantMailboxShellWarm(auth.apiUrl, auth.accountId, mailboxId);
      } catch {
        state.loading = false;
      }
    } catch {
      if (mailboxId) {
        const state = getMailboxListState(auth.apiUrl, auth.accountId, mailboxId, WARM_PAGE_SIZE);
        state.loading = false;
      }
    }
  })();

  entry.promise = run;
  inFlight.set(key, entry);
  void run.finally(() => {
    if (inFlight.get(key) === entry) inFlight.delete(key);
  });
  return run;
}
