# Login mailbox shell warmup

## Intent

As soon as auth exists (sign-in success or session rehydrate), warm the folder list and default mailbox first page so `/mail` paints from cache instead of waiting on cold JMAP after mount.

## Why

Today `getMailboxes` and the message list only start after `MailPage` mounts. Auth already has a usable `AuthState` earlier; those round-trips can overlap login navigate / “Restoring session…”.

## Goals

- Warm folders via existing `mailboxCache` (`getMailboxes`).
- Warm default-folder first page into `messageListStore` so `PaginationController` does not refetch when already warm.
- Dedupe in-flight warmups so MailPage cannot double-fetch the same shell.
- Fire-and-forget from auth (do not block sign-in / rehydrate UI on mailbox RPCs). Failures stay silent; MailPage still loads normally.

## Non-goals

- No durable / IndexedDB last-visit shell.
- No preload before credentials succeed.
- No body preload here (separate path).
- No change to compose theme or branding.

## Approaches considered

1. **Warm caches the moment auth exists** (chosen) — small, reuses module caches/store.
2. Durable last-visit shell — deferred.
3. Warm only inside Continue handler — narrower; skips rehydrate.

## Design

1. Add `src/jmap/mailboxShellWarmup.ts` with `warmupMailboxShell(auth)`:
   - In-flight map keyed by `apiUrl|accountId`.
   - `await getMailboxes(...)` (fills `mailboxCache`).
   - `pickDefaultFolderId` (same helper MailPage uses; inbox else first).
   - First page via `emailQueryWindow` + `emailGetSummariesByIds` with **pageSize 50** (desktop; mobile 30 still benefits from seeded ids).
   - Write results into `messageListStore` (`loading` true while in flight).
2. Call `void warmupMailboxShell(auth)` from `AuthContext` after each successful session in `signIn` and after each successful rehydrate profile.
3. Teach `PaginationController.initQuery` (empty search only): if store already has `loadedCount > 0` and not `loading`, reuse; if `loading`, await the shared in-flight warmup promise for that account then reuse / fall through.
4. Tests: warmup fills mailbox + list store; second call shares in-flight; `initQuery` skips network when warm; auth triggers warmup on sign-in/rehydrate (mocked).

## Builder calls

- Warm pageSize fixed at 50.
- Warmup errors swallowed (log only if debug elsewhere; no user toast).
- Clear / ignore warmup on sign-out via existing account clear if present; otherwise next auth key differs.
