# Realtime Webmail Events Implementation Plan

**Date:** 2026-12-09  
**Spec:** [2026-12-09-realtime-webmail-events-design.md](../specs/2026-12-09-realtime-webmail-events-design.md)  
**Branch:** `feat/realtime-webmail-events` (from `origin/main`)  
**Methodology:** Strict TDD (Red → Green → Refactor), Security-First, Parallel Wave Execution

---

## Wave 1 — Transport Hardening & JMAP Delta Primitives (Parallel, Zero File Overlap)

### Worker A: Transport, Auth Cookie Hardening, & Proxy Config
**Owned files:**
- `src/jmap/normalizeSession.ts`, `src/jmap/normalizeSession.test.ts`
- `src/jmap/webSocketAuth.ts`, `src/jmap/webSocketAuth.test.ts`
- `src/jmap/webSocketPush.ts`, `src/jmap/webSocketPush.test.ts`
- `src/jmap/eventSourcePush.ts`, `src/jmap/eventSourcePush.test.ts`
- `vite.config.local.ts`
- `nginx/host/webmail.mail-duck.com.conf`
- `nginx/conf.d/mail.conf.template`
- `src/nginx/realtimeProxy.test.ts`
- `scripts/verify-stalwart-jmap.sh`

**Verify:**  
`npx vitest run src/jmap/normalizeSession.test.ts src/jmap/webSocketAuth.test.ts src/jmap/webSocketPush.test.ts src/jmap/eventSourcePush.test.ts src/nginx/realtimeProxy.test.ts src/nginx/inviteReplyProxy.test.ts`

### Worker B: State Tracker, JMAP Delta RPCs, & PaginationController
**Owned files:**
- `src/jmap/stateTracker.ts`, `src/jmap/stateTracker.test.ts`
- `src/jmap/email.ts`, `src/jmap/email.test.ts`
- `src/jmap/mailbox.ts`, `src/jmap/mailbox.test.ts`
- `src/jmap/messageListStore.ts`
- `src/jmap/PaginationController.ts`, `src/jmap/PaginationController.test.ts`

**Verify:**  
`npx vitest run src/jmap/stateTracker.test.ts src/jmap/email.test.ts src/jmap/mailbox.test.ts src/jmap/PaginationController.test.ts`

### Wave 1 Checkpoint
`npm test && npm run lint`

---

## Wave 2 — Realtime Hub & UI Wiring (Sequential: Worker C → Worker D)

### Worker C: Realtime Manager, Cross-Tab Bus, & RealtimeContext
**Owned files:**
- `src/jmap/realtimeManager.ts`, `src/jmap/realtimeManager.test.ts`
- `src/realtime/crossTabBus.ts`, `src/realtime/crossTabBus.test.ts`
- `src/realtime/RealtimeContext.tsx`, `src/realtime/RealtimeContext.test.tsx`

**Verify:**  
`npx vitest run src/jmap/realtimeManager.test.ts src/realtime/crossTabBus.test.ts src/realtime/RealtimeContext.test.tsx`

### Worker D: App, MailPage, Hooks, NotificationHost, & Extended Modules
**Owned files:**
- `src/App.tsx`
- `src/routes/mail/hooks/useMailboxes.ts`
- `src/routes/mail/hooks/useQuotas.ts`
- `src/routes/mail/hooks/useMessages.ts`
- `src/routes/mail/hooks/useWebSocketPush.ts`, `src/routes/mail/hooks/useWebSocketPush.test.tsx`
- `src/routes/MailPage.tsx`, `src/routes/MailPage.test.tsx`
- `src/notifications/NotificationHost.tsx`, `src/notifications/NotificationHost.test.tsx`
- `src/routes/CalendarPage.tsx`, `src/routes/ContactsPage.tsx`, `src/routes/FiltersPage.tsx`

**Verify:**  
`npx vitest run src/routes/mail/hooks/useWebSocketPush.test.tsx src/notifications/NotificationHost.test.tsx src/routes/MailPage.test.tsx src/App.test.tsx`

---

## Wave 3 — Full Verification & Independent Security/TDD Audit

1. `npm test`
2. `npm run lint`
3. `npm run build`
4. **Worker E (Read-only Security & TDD Audit):** Review `git diff origin/main` against security checklist (cookie lifetime/injection, URL/template validation, 256 KiB buffer caps, prototype pollution, account isolation on sign-out, no credentials in logs/errors/BroadcastChannel, Nginx `Cookie` stripping + `proxy_buffering off`, TDD coverage).
5. Remediate any Medium/High findings with TDD tests and re-run `npm test && npm run lint && npm run build`.
