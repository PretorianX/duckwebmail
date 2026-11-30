import { emailGetSummariesByIds, emailQueryWindow } from "./email";
import { getMailboxes, type JmapMailbox } from "./mailbox";
import { getMailboxListState } from "./messageListStore";

export type MailboxShellAuth = {
  apiUrl: string;
  authHeader: string;
  accountId: string;
};

const WARM_PAGE_SIZE = 50;

const inFlight = new Map<string, Promise<void>>();

function shellKey(apiUrl: string, accountId: string): string {
  return `${apiUrl}|${accountId}`;
}

function pickDefaultMailboxId(mailboxes: JmapMailbox[]): string | null {
  const inbox = mailboxes.find((m) => (m.role ?? "").toLowerCase() === "inbox");
  if (inbox) return inbox.id;
  return mailboxes[0]?.id ?? null;
}

export function resetMailboxShellWarmupForTests(): void {
  inFlight.clear();
}

export function awaitMailboxShellWarmup(apiUrl: string, accountId: string): Promise<void> | null {
  return inFlight.get(shellKey(apiUrl, accountId)) ?? null;
}

export function warmupMailboxShell(auth: MailboxShellAuth): Promise<void> {
  const key = shellKey(auth.apiUrl, auth.accountId);
  const existing = inFlight.get(key);
  if (existing) return existing;

  const run = (async () => {
    let mailboxId: string | null = null;
    try {
      const { mailboxes } = await getMailboxes({
        apiUrl: auth.apiUrl,
        authHeader: auth.authHeader,
        accountId: auth.accountId
      });
      mailboxId = pickDefaultMailboxId(mailboxes);
      if (!mailboxId) return;

      const state = getMailboxListState(auth.apiUrl, auth.accountId, mailboxId, WARM_PAGE_SIZE);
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

  inFlight.set(key, run);
  void run.finally(() => {
    if (inFlight.get(key) === run) inFlight.delete(key);
  });
  return run;
}
