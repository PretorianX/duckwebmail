# Login Mailbox Shell Warmup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** As soon as auth exists, warm folder list + default mailbox first page so `/mail` hits warm caches/store instead of cold JMAP.

**Architecture:** New `warmupMailboxShell` fills existing `mailboxCache` and seeds `messageListStore` via the same RPCs `PaginationController` uses (`emailQueryWindow` + `emailGetSummariesByIds`), with an in-flight map for dedupe. Auth fires it after sign-in/rehydrate; `initQuery` reuses or awaits that warm state for empty search.

**Tech Stack:** TypeScript, Vitest, existing JMAP client modules, React AuthContext.

**Spec:** `docs/superpowers/specs/2026-11-30-login-mailbox-shell-warmup-design.md`

## Global Constraints

- Do not use `listEmailSummariesInMailbox` / `emailListCache` for this path.
- Warm pageSize is fixed at **50**.
- Warmup is fire-and-forget from auth; errors must not surface to the user or fail sign-in/rehydrate.
- No durable/offline shell; no body preload in this plan.
- Keep modules modular; `jmap/` must not import from `routes/`.

## Review Focus

- Sign-in still succeeds when warmup JMAP calls throw — expect auth set, no thrown error to UI.
- Concurrent `warmupMailboxShell` + `initQuery` for the same account — expect a single pair of query/get network calls.
- Warm with pageSize 50 then `initQuery` with pageSize 30 (mobile) — expect reuse without refetch when ids already loaded.
- Empty mailbox (zero ids) after warm — expect `initQuery` still treats store as warm and skips refetch.
- Active search query on controller — expect `initQuery` always fetches (never reuse warm shell).

---

## File structure

| File | Role |
|------|------|
| `src/jmap/mailboxShellWarmup.ts` | `warmupMailboxShell`, in-flight map, `awaitMailboxShellWarmup` |
| `src/jmap/mailboxShellWarmup.test.ts` | Warmup + dedupe + store seeding tests |
| `src/jmap/PaginationController.ts` | Reuse / await warm shell in `initQuery` |
| `src/jmap/PaginationController.test.ts` | Skip-network / await-in-flight cases |
| `src/auth/AuthContext.tsx` | `void warmupMailboxShell(...)` after successful session |
| `src/auth/AuthContext.test.tsx` | Assert warmup invoked; sign-in ok if warmup fails |

### Task 1: `warmupMailboxShell` module

**Files:**
- Create: `src/jmap/mailboxShellWarmup.ts`
- Create: `src/jmap/mailboxShellWarmup.test.ts`
- Modify: none yet

**Interfaces:**
- Consumes: `getMailboxes` from `./mailbox`; `emailQueryWindow`, `emailGetSummariesByIds` from `./email`; `getMailboxListState` from `./messageListStore`
- Produces:
  - `export type MailboxShellAuth = { apiUrl: string; authHeader: string; accountId: string }`
  - `export function warmupMailboxShell(auth: MailboxShellAuth): Promise<void>`
  - `export function awaitMailboxShellWarmup(apiUrl: string, accountId: string): Promise<void> | null` — returns in-flight promise or `null` if none
  - `export function resetMailboxShellWarmupForTests(): void` — clears in-flight map (test only)

- [ ] **Step 1: Write the failing tests** in `src/jmap/mailboxShellWarmup.test.ts`

```ts
test("warmupMailboxShell loads mailboxes and seeds default folder first page into messageListStore", async () => { /* spy getMailboxes → inbox id "inbox"; spy emailQueryWindow/emailGetSummariesByIds; after await warmupMailboxShell(auth), getMailboxListState(api, acc, "inbox", 50) has ids/items/loadedCount, loading false */ });

test("concurrent warmupMailboxShell shares one in-flight run", async () => { /* slow getMailboxes; call warmup twice without awaiting; expect getMailboxes called once */ });

test("warmupMailboxShell swallows fetch errors", async () => { /* getMailboxes rejects; await expect(warmupMailboxShell(auth)).resolves.toBeUndefined() */ });

test("awaitMailboxShellWarmup returns the in-flight promise while running", async () => { /* start warmup; expect awaitMailboxShellWarmup(api, acc) to be same promise; after settle, null */ });
```

Default-folder pick (inline in module, same rules as `pickDefaultFolderId`): inbox role, else first mailbox. Do not import from `routes/`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- --run src/jmap/mailboxShellWarmup.test.ts`  
Expected: FAIL (module missing or exports missing)

- [ ] **Step 3: Implement `warmupMailboxShell` in `src/jmap/mailboxShellWarmup.ts`**

Signature and behavior pinned by tests/spec: in-flight key `apiUrl|accountId`; set store `loading` true before query; pageSize **50**; on success fill ids/items/`queryState`/`hasMore`/`loadedCount`/`lastRefreshAt`, `loading` false; on error set `loading` false and resolve (no throw); clear in-flight map entry in `finally`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- --run src/jmap/mailboxShellWarmup.test.ts`  
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/jmap/mailboxShellWarmup.ts src/jmap/mailboxShellWarmup.test.ts
git commit -m "$(cat <<'EOF'
feat(jmap): add mailbox shell warmup for post-auth cache priming

EOF
)"
```

### Task 2: `PaginationController.initQuery` reuses warm shell

**Files:**
- Modify: `src/jmap/PaginationController.ts` (`initQuery`)
- Modify: `src/jmap/PaginationController.test.ts`

**Interfaces:**
- Consumes: `awaitMailboxShellWarmup` from `./mailboxShellWarmup`; existing `getMailboxListState`
- Produces: unchanged public `initQuery(mailboxId: string): Promise<void>` behavior with warm reuse

- [ ] **Step 1: Write the failing tests** in `src/jmap/PaginationController.test.ts`

```ts
test("initQuery reuses warm store and skips network when empty search already loaded", async () => { /* seed getMailboxListState with ids; spy emailQueryWindow; initQuery; expect spy not called */ });

test("initQuery awaits in-flight shell warmup then reuses without refetch", async () => { /* leave store loading=true; mock awaitMailboxShellWarmup to resolve after seeding store; expect one wait then no emailQueryWindow */ });

test("initQuery does not reuse warm shell when a search query is active", async () => { /* seed store; controller options.query = "x"; expect emailQueryWindow called */ });
```

Also cover Review Focus: pageSize 30 controller against store warmed at 50 with ids — reuse, no refetch; empty ids with `loadedCount === 0` but `lastRefreshAt > 0` / explicit warm marker — prefer: treat warm as `!loading && lastRefreshAt > 0 && !options.query` (so empty mailbox skips refetch). Pin that in a test.

- [ ] **Step 2: Run the new tests to verify they fail**

Run: `npm test -- --run src/jmap/PaginationController.test.ts`  
Expected: FAIL on new cases (always refetch)

- [ ] **Step 3: Implement reuse/await branch at start of `initQuery`**

For empty `query` only: if `awaitMailboxShellWarmup` returns a promise, await it; then if store `!loading && lastRefreshAt > 0`, set `currentMailboxId` and return without reset/fetch. Otherwise keep existing reset+fetch path.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- --run src/jmap/PaginationController.test.ts`  
Expected: PASS (existing + new)

- [ ] **Step 5: Commit**

```bash
git add src/jmap/PaginationController.ts src/jmap/PaginationController.test.ts
git commit -m "$(cat <<'EOF'
feat(jmap): reuse warmed mailbox shell in PaginationController

EOF
)"
```

### Task 3: Trigger warmup from AuthContext

**Files:**
- Modify: `src/auth/AuthContext.tsx`
- Modify: `src/auth/AuthContext.test.tsx`

**Interfaces:**
- Consumes: `warmupMailboxShell({ apiUrl: session.apiUrl, authHeader, accountId })`
- Produces: unchanged `signIn` / rehydrate public API

- [ ] **Step 1: Write the failing tests** in `src/auth/AuthContext.test.tsx`

```ts
test("signIn kicks off mailbox shell warmup", async () => { /* mock warmupMailboxShell; sign in; expect warmup called with apiUrl/accountId/authHeader */ });

test("rehydrate kicks off mailbox shell warmup for restored sessions", async () => { /* seed sessionStorage auth header; mock session fetch; mock warmup; expect warmup called after rehydrating false */ });

test("signIn still succeeds when warmupMailboxShell rejects", async () => { /* warmup mock returns rejected promise but voided; authed yes */ });
```

Note: production call is `void warmupMailboxShell(...)` so a rejecting promise must not become an unhandled rejection — implementer should `.catch(() => {})` or ensure warmup never rejects (Task 1 already resolves on error). Prefer Task 1 never-rejects; test still asserts auth succeeds if mock rejects and caller voids with catch.

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- --run src/auth/AuthContext.test.tsx`  
Expected: FAIL (warmup not called)

- [ ] **Step 3: Wire `void warmupMailboxShell(...)` in `signIn` after auth state is set, and in rehydrate after each successful profile session**

Use `session.apiUrl`, `authHeader`, `accountId` from the just-fetched auth. Do not await.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- --run src/auth/AuthContext.test.tsx`  
Expected: PASS

- [ ] **Step 5: Full verification + commit**

Run: `npm test -- --run && npm run lint`  
Expected: all green

```bash
git add src/auth/AuthContext.tsx src/auth/AuthContext.test.tsx
git commit -m "$(cat <<'EOF'
feat(auth): warm mailbox shell after sign-in and rehydrate

EOF
)"
```
