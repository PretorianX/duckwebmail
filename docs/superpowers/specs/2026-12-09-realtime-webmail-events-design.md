# Realtime Webmail Events (JMAP Push, Delta Sync, & Cross-Tab Coordination)

**Date:** 2026-12-09  
**Status:** Approved for implementation (TDD, Security-First)  
**Scope:** Phases 1 + 2 + 3 (Resilient Transport & Proxy Hardening, Full JMAP Delta Sync & Flicker-Free UI, Cross-Tab Coordination & Extended Modules)

---

## 1. Context & Current Gaps

DuckWebmail is a stateless React/TypeScript/Vite SPA talking directly to a Stalwart JMAP server behind Nginx (`webmail-ui` + `nginx` + `stalwart-mail`). A partial RFC 8887 WebSocket push client exists today, but realtime updates break under normal usage and miss most non-arrival mailbox actions:

1. **Idle disconnects & permanent reconnect death:** Nginx closes idle `/jmap/ws` connections after `300s`, while `JmapPushClient` sends no keepalive/heartbeat. `maxReconnectAttempts = 5` exhausts in ~26s and permanently disables realtime until page reload. There are no `online`/`visibilitychange` hooks or `pushState` catch-up, and `vite.config.local.ts` overrides `/jmap/ws` without copying the `proxyReqWs` cookie-to-`Authorization` rewrite from `vite.config.ts`.
2. **Duplicate WebSockets & cookie teardown race:** `NotificationHost.tsx` (`["Email"]`) and `useWebSocketPush.ts` (`["Email", "Mailbox"]`) each open an independent `JmapPushClient`. Unmounting `MailPage` calls `close()` → `expireWsAuthCookie()`, deleting `dwm_ws` while `NotificationHost` is still active.
3. **Debounce closure drops `Mailbox` or `Email` events:** In `useWebSocketPush.ts`, a second `StateChange` arriving within 800ms clears the pending timer and schedules a closure containing only the latest frame's flags—silently dropping whichever type arrived first.
4. **Non-arrival email actions never sync (`Email/changes` missing):** `PaginationController` only calls `Email/queryChanges`. Toggling `$seen` (read/unread), `$flagged` (star), or other keywords from another device/tab/Sieve rule does not change `inMailbox` membership or `receivedAt` sort order, so the open list never updates.
5. **Broken list diffing & lost messages:** `state.pendingNewIds = newIds` overwrites instead of merging (losing earlier unapplied arrivals), and the `!canCalculateChanges` fallback only detects `newIds` while ignoring remote deletes/moves.
6. **UI flicker, manual banner friction, and stale accordion state:** Every `Mailbox` push runs `loadMailboxes({ force: true })` → `setMailboxesLoading(true)`, unmounting `FolderTree` and flashing a spinner. New emails never auto-insert even when scrolled to the top or when the folder is empty, "New messages" click reads stale `controllerState.ids`, and remotely deleted/moved emails are not evicted from `expandedMessageIds`, `messageBodies` (leaking blob `objectUrls`), `messageAttachments`, `rowActionsMessageId`, or `VariableSizeList` row heights.
7. **Self-echo storms & unsubscribed modules:** Local `Email/set` and `Mailbox/set` mutations discard `newState`, causing duplicate refetches. `useQuotas.ts` never updates on push, and `NotificationHost.tsx` polls calendar every 60s instead of using `CalendarEvent` push.
8. **No fallback transport & broken `eventSourceUrl` normalization:** `normalizeSession.ts` passes `eventSourceUrl` through `toPathOnly` instead of `toPathOnlyPreserveTemplate`, percent-encoding `{types}`, `{closeafter}`, `{ping}`.

---

## 2. Decision & Alternatives

### Chosen Decision: Unified JMAP-Native Realtime Sync Engine
- **Primary transport:** RFC 8887 WebSocket (`/jmap/ws`) with `Core/echo` 45s heartbeat (10s timeout), `pushState` resume, and capped jittered exponential backoff (`1s → 30s`, unbounded).
- **Secondary transport:** RFC 8620 `eventSourceUrl` via `fetch()` `ReadableStream` SSE client (`Accept: text/event-stream`, native `Authorization` header, no cookie required), automatic failover after 3 consecutive WS failures with periodic 5m WS probe.
- **Tertiary transport:** Adaptive visibility-aware polling (`15s` visible / `60s` hidden) when both WS and SSE fail.
- **Delta reconciliation:** Batched `Email/changes` + `Email/queryChanges` + `Mailbox/changes` + `Email/get` (mutable properties / new IDs only), plus `stateTracker` self-echo suppression.
- **Cross-tab coordination:** `BroadcastChannel` for instant local mutation sync across tabs + `navigator.locks` leader election (with graceful fallback when unavailable) so N tabs share 1 connection.

### Alternatives Considered (Not Chosen as Primary)
1. **`fetch()`-streamed JMAP SSE (`eventSourceUrl`) only:** Avoids `dwm_ws` cookie, but is unidirectional (no `Core/echo` ping-pong or future RPC-over-WS) and can be buffered by some corporate proxies/AVs. Kept as automatic secondary fallback.
2. **Stateful BFF Realtime Gateway (Node/Go + Redis):** Unnecessary operational complexity (session store, sticky scaling, credential handling) when Stalwart natively implements RFC 8887 and RFC 8620 push.
3. **Short-interval HTTP polling only:** 5–10s lag, constant idle server load, and mobile battery drain. Kept only as tertiary degraded mode.

---

## 3. Security-First Threat Model & Controls

1. **Credential hygiene:** Never place credentials, `authHeader`, or tokens in URLs, query strings, `BroadcastChannel` names/payloads, `console.log`, or thrown error messages.
2. **`dwm_ws` cookie minimization & header injection defense:**
   - `wsAuthCookieValue` must reject any token containing whitespace, `;`, `\r`, `\n`, or control characters.
   - `applyWsAuthCookie` sets `Path=/jmap; SameSite=Strict; Max-Age=60` (+ `; Secure` on `https:`).
   - `JmapPushClient` calls `applyWsAuthCookie` immediately before `new WebSocket(...)` and calls `expireWsAuthCookie()` immediately inside `ws.onopen` (limiting cookie lifetime to the handshake window) as well as on `close()` / `signOut()`.
   - Nginx `/jmap/ws` strips `Cookie` before forwarding to Stalwart (`proxy_set_header Cookie "";`).
3. **URL & template safety:**
   - `normalizeSession.ts` must reject `javascript:`, `data:`, `vbscript:`, and protocol-relative `//host` URLs; only same-origin relative paths starting with `/` (and not `//`) are returned.
   - `expandEventSourceUrl` must `encodeURIComponent` template parameters (`types`, `closeafter`, `ping`) and enforce the same relative `/` (non-`//`) path guard.
4. **Frame & stream DoS / prototype-pollution bounds:**
   - Cap incoming WS messages and SSE event buffers at `256 KiB` (`262_144` bytes). Close/reset stream if exceeded.
   - Parse JSON defensively; reject prototype-pollution keys (`__proto__`, `constructor`, `prototype`) in `StateChange.changed` and `BroadcastChannel` payloads using `Object.prototype.hasOwnProperty` / `Object.keys` checks and `Map` / `Object.create(null)` storage.
   - Strictly validate incoming `StateChange` and `BroadcastChannel` schemas before acting on them.
5. **Account & profile isolation:**
   - Filter all `StateChange` frames strictly by `auth.accountId`.
   - `BroadcastChannel` uses a non-reversible deterministic hash (`accountChannelKey(apiUrl, accountId)`)—never raw email/credentials—and validates `accountKey` + ignores self `tabId`.
   - On `signOut` or profile switch, immediately close active transport, cancel timers, and wipe `stateTracker` and cached mailbox/message states for that account.
6. **Thundering-herd protection:**
   - Mandatory ±30% randomized jitter on all reconnect backoff delays + Web Locks single-connection leader election.

---

## 4. Interface Contracts

### 4.1 `src/jmap/stateTracker.ts`
- `recordServerState(apiUrl: string, accountId: string, dataType: string, state: string): void`
- `getServerState(apiUrl: string, accountId: string, dataType: string): string | undefined`
- `recordLocalMutationState(apiUrl: string, accountId: string, dataType: string, newState: string): void`
- `isSelfEcho(apiUrl: string, accountId: string, dataType: string, incomingState: string | undefined): boolean`
- `clearAccountStates(apiUrl: string, accountId: string): void`
- `clearAllStates(): void`
- Bounded self-echo history (max 20 recent states per `apiUrl|accountId|dataType`). Safe against `__proto__`/`constructor`/`prototype` keys.

### 4.2 `src/jmap/webSocketPush.ts`
- `JmapPushClientOptions` adds:
  - `heartbeatIntervalMs?: number` (default `45_000`)
  - `heartbeatTimeoutMs?: number` (default `10_000`)
  - `onConnectionFailure?: (consecutiveFailures: number) => void`
- `JmapPushClient`:
  - Sends `Core/echo` (`{ "@type": "Request", id, using: ["urn:ietf:params:jmap:core"], methodCalls: [["Core/echo", { ping: id }, "e0"]] }`) every `heartbeatIntervalMs`; closes socket (triggering reconnect) if no matching `Response` arrives within `heartbeatTimeoutMs`.
  - Tracks `lastPushState` from `StateChange.pushState` and sends `pushState` in `WebSocketPushEnable` on reconnect.
  - Expires `dwm_ws` cookie in `ws.onopen` and re-applies in `connect()`.
  - Unbounded capped exponential backoff (`1000ms` base, `30000ms` cap) with ±30% jitter; exposes `reconnectNow(): void`.
  - Enforces `MAX_FRAME_BYTES = 262_144` and prototype-pollution-safe `isStateChange`.

### 4.3 `src/jmap/eventSourcePush.ts`
- `expandEventSourceUrl(template: string, params: { types: string[]; closeafter: "state" | "no"; ping: number }): string`
- `JmapEventSourceClient`:
  - Same callback shape (`webSocketUrl`/not used → `eventSourceUrl`, `authHeader`, `dataTypes`, `onStateChange`, `onOpen`, `onClose`, `onError`, `onConnectionFailure`, `debug`).
  - Uses `fetch(url, { headers: { Authorization: authHeader, Accept: "text/event-stream" }, signal })` + `ReadableStream` chunked UTF-8 SSE parser, `262_144` byte buffer cap, parses `event: state` + `data:` lines, handles `AbortController` on `close()`, capped jittered backoff, `reconnectNow()`.

### 4.4 `src/jmap/email.ts`
- `export class JmapCannotCalculateChangesError extends Error`
- `emailChanges(params: { apiUrl: string; authHeader: string; accountId: string; sinceState: string; maxChanges?: number }): Promise<{ oldState: string; newState: string; hasMoreChanges: boolean; created: string[]; updated: string[]; destroyed: string[] }>`
- `emailGetMutableProps(params: { apiUrl: string; authHeader: string; accountId: string; ids: string[] }): Promise<{ state?: string; list: Array<{ id: string; keywords?: Record<string, boolean>; mailboxIds?: Record<string, boolean> }> }>`
- `emailGetSummariesWithState(params: { apiUrl: string; authHeader: string; accountId: string; ids: string[] }): Promise<{ state?: string; list: JmapEmailSummary[] }>`
- `emailGetSummariesByIds` preserves its exact `Promise<JmapEmailSummary[]>` return type while recording `state` in `stateTracker`.
- `markEmailAsRead`, `markEmailAsUnread`, `setEmailStarred`, `destroyEmail`, `moveEmailToMailbox` extract `newState` from `Email/set` and call `recordLocalMutationState(..., "Email", newState)`.

### 4.5 `src/jmap/mailbox.ts`
- `getMailboxes` returns `{ mailboxes: JmapMailbox[]; sessionState?: string; state?: string }` and records `state` in `stateTracker`.
- `mailboxChanges(params: { apiUrl: string; authHeader: string; accountId: string; sinceState: string }): Promise<{ oldState: string; newState: string; hasMoreChanges: boolean; created: string[]; updated: string[]; destroyed: string[]; updatedProperties: string[] | null; changedMailboxes: JmapMailbox[] }>` (single batched JMAP request: `Mailbox/changes` + back-referenced `Mailbox/get` for `/created` and `/updated`; throws `JmapCannotCalculateChangesError` on `cannotCalculateChanges`).
- `createMailbox`, `renameMailbox`, `moveMailbox`, `deleteMailbox` record `newState` in `stateTracker`.

### 4.6 `src/jmap/messageListStore.ts` & `src/jmap/PaginationController.ts`
- `MailboxListState` adds `stale?: boolean` and `emailState?: string`.
- `markOtherMailboxesStale(apiUrl: string, accountId: string, activeMailboxId: string): void`.
- `PaginationController.syncChanges(opts?: { isAtTop?: boolean; emailState?: string }): Promise<SyncChangesResult>` where:
  ```ts
  export interface SyncChangesResult {
    arrived: JmapEmailSummary[];
    autoInserted: boolean;
    updatedIds: string[];
    removedIds: string[];
    newEmailState?: string;
  }
  ```
  - Merges & deduplicates `pendingNewIds` instead of overwriting.
  - Auto-inserts at head when `opts?.isAtTop || state.ids.length === 0`; inserts mid-list moves at `added.position` when inside loaded range.
  - Fetches `emailGetMutableProps` for `Email/changes` `updated[] ∩ itemsById` and patches `keywords`/`mailboxIds` in place (safely guarded if mocks omit new helpers).
  - Removes `removed`/`destroyed` IDs from `ids`, `itemsById`, and `pendingNewIds`, returning them in `removedIds`.
  - Falls back to full-window diff (detecting additions, removals, and keyword updates) when `!canCalculateChanges` or `JmapCannotCalculateChangesError`.
- `refreshHead(opts?: { isAtTop?: boolean })` delegates to `syncChanges({ isAtTop: opts?.isAtTop ?? false })` and returns `arrived` (preserving existing test contracts).

### 4.7 `src/jmap/realtimeManager.ts`, `src/realtime/crossTabBus.ts`, `src/realtime/RealtimeContext.tsx`
- `RealtimeConnectionState = "connecting" | "connected" | "fallback-sse" | "polling" | "reconnecting" | "offline"`
- `JmapRealtimeManager`:
  - Single session-scoped manager with WS → SSE (after 3 consecutive WS failures, 5m WS probe) → adaptive polling (`15s` visible / `60s` hidden).
  - Capability-filtered `dataTypes`: intersects `["Email", "Mailbox", "Quota", "EmailSubmission", "CalendarEvent", "ContactCard", "SieveScript"]` with session/account capabilities (always includes `"Email"` and `"Mailbox"`).
  - Accumulating 300ms coalescer (`dirtyTypes: Set<string>`, `latestStates: Record<string, string>`) with `isSelfEcho` filtering and serialized flush (`pendingRerun`).
  - `online`/`offline` and `visibilitychange` listeners trigger immediate reconnect & catch-up.
- `crossTabBus.ts`:
  - `accountChannelKey(apiUrl, accountId)` deterministic non-reversible hash.
  - Runtime schema validation + prototype-key rejection + `tabId` deduplication.
  - `acquireRealtimeLeadership(accountKey, onLeaderChange)` via `navigator.locks` (with graceful single-tab fallback).
- `RealtimeContext.tsx`:
  - `RealtimeProvider`, `useRealtime`, `useRealtimeSubscription(types, handler)`, `useRealtimeStatus`.
  - Safe no-op default context outside `<RealtimeProvider>` so isolated component tests never throw.
