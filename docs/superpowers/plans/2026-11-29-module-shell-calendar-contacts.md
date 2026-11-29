# duckwebmail Module Shell + Calendar/Contacts Stubs

> **For agentic workers:** Use TDD. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Add authenticated `/calendar` and `/contacts` stub pages plus a shared module `NavRail` shell so users can switch Mail / Calendar / Contacts.

**Architecture:** Thin stub pages (EmptyState-style local UI or DS components if already available in installed `@pretorianx/mailduck-design-system`). Shared `ModuleShell` wraps children with `NavRail` navigating between modules. Mail page optionally wrapped later; stubs must work first.

**Tech Stack:** React 18, react-router-dom 7, Vitest, existing i18n.

**Specs:**  
`mailduck_portal/mailduck-design-system/docs/superpowers/specs/2026-11-29-webmail-calendar-storybook-design.md`  
`…/2026-11-29-webmail-addressbook-storybook-design.md`

## Global Constraints

- Do not edit `changelog.md`.
- No CalDAV/CardDAV protocol in this plan.
- Prefer DS `NavRail` from `@pretorianx/mailduck-design-system` if export exists; else a minimal local rail matching DS API shape for easy swap.
- Do not commit unless orchestrator asks.
- Conventional commits later: `feat(shell): …`

## Review Focus

- Unauthenticated visit to `/calendar` or `/contacts` redirects via `RequireAuth` like `/mail`.
- NavRail selection navigates without full remount of auth provider.
- Active rail item matches current path.
- i18n keys exist for en at minimum.

---

### Task 1: i18n keys

**Files:** `src/i18n/locales/en.json` (+ es/uk/ru if present with same keys)

Keys under `nav.mail`, `nav.calendar`, `nav.contacts`, `calendar.stubTitle`, `calendar.stubDescription`, `contacts.stubTitle`, `contacts.stubDescription`.

- [ ] **Step 1:** Add keys (en required; mirror to other locales).

---

### Task 2: `ModuleShell` + NavRail

**Files:**
- Create: `src/shared/ModuleShell.tsx`
- Create: `src/shared/ModuleShell.test.tsx`

**Interfaces:**
```ts
export function ModuleShell(props: {
  active: 'mail' | 'calendar' | 'contacts';
  children: React.ReactNode;
}): JSX.Element;
```

Uses `useNavigate`; items call `navigate('/mail'|'/calendar'|'/contacts')`. Layout: flex row, rail 56px, children flex 1 minWidth 0.

- [ ] **Step 1:** Test: renders children; three buttons/roles for modules.
- [ ] **Step 2–4:** Implement with DS `NavRail` if importable, else local buttons with aria-labels from i18n.

---

### Task 3: Stub pages

**Files:**
- Create: `src/routes/CalendarPage.tsx`, `CalendarPage.test.tsx`
- Create: `src/routes/ContactsPage.tsx`, `ContactsPage.test.tsx`

Each wraps content in `ModuleShell` with matching `active`, shows title + description from i18n (stub placeholder).

- [ ] **Step 1:** Tests find stub titles.
- [ ] **Step 2–4:** Implement → pass.

---

### Task 4: Routes

**Files:**
- Modify: `src/App.tsx`
- Modify: `src/App.test.tsx` or add route tests if App test exists

- [ ] **Step 1:** Add `/calendar` and `/contacts` with `RequireAuth` like mail.
- [ ] **Step 2:** Test (or extend) that routes render under auth mock.
- [ ] **Step 3:** Run `npm test -- --run src/shared/ModuleShell src/routes/CalendarPage src/routes/ContactsPage`.

---

### Task 5 (optional stretch): Wire MailPage into ModuleShell

Only if low-risk: wrap `MailPage` return in `ModuleShell active="mail"`. Skip if MailPage layout conflicts heavily — leave a TODO comment in ModuleShell.

---

## Self-review

- F1/C1 from specs only; calendar views/forms deferred until DS package bump.
