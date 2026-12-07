# Brand customization (agent runbook)

Skin DuckWebmail for a deploy brand **with env only**. Do not hardcode a customer name, logo, mark, favicon, or copyright into source or i18n defaults. OSS defaults stay DuckWebmail / duck mark / `mail-duck.com`.

**Done when:** the target brand’s name, scheme, copyright, mark/logo, favicon, and document title are set in deploy env (or `.env` / compose), and a cold load of login + `/mail` shows that chrome with no duck leftovers unless the brand kept the mark.

## When to use this doc

- Skin / white-label / Pure Email (or any customer) branding
- Change logo, favicon, brand mark, product name, footer copyright, or default color scheme for a deploy
- Review or extend `VITE_*` brand keys / `BrandMark` / `applyBrandChrome`

## Mechanism (read before editing)

| Layer | Role |
| --- | --- |
| Process env (`VITE_*`) | Source of truth for a deploy |
| [`server.mjs`](../server.mjs) → `/__duckwebmail/env.js` | Runtime inject into `window.__DUCKWEBMAIL_ENV__` (prod image) |
| Vite `import.meta.env` | Build-time fallback (dev / baked builds) |
| [`getDeployEnv`](../src/config/deployEnv.ts) | Window env wins over import.meta |
| [`BrandMark`](../src/shared/BrandMark.tsx) | Logo URL if set, else mark glyph; `markOnly` forces glyph (folders / overlay) |
| [`applyBrandChrome`](../src/shared/applyBrandChrome.ts) | Sets `document.title` + optional favicon on boot |

Theme/scheme persistence: users can override theme in Settings; `VITE_DEFAULT_*` only seeds first visit. Brand chrome (name, logo, mark, favicon, copyright) is always env-driven.

## Env keys (exact)

| Key | Effect | Default if unset |
| --- | --- | --- |
| `VITE_LOGIN_BRANDING` | Product name (login, header, About `{{name}}`) | i18n `login.brandingDefault` → `DuckWebmail` |
| `VITE_LOGIN_TAGLINE` | Login subtitle | i18n `login.taglineDefault` |
| `VITE_LOGIN_EMAIL_PLACEHOLDER` | Login email field placeholder | i18n `login.emailPlaceholder` |
| `VITE_COPYRIGHT_HOLDER` | Footer `© YEAR …` | `mail-duck.com` |
| `VITE_DEFAULT_THEME` | Seed theme preference | `system` |
| `VITE_DEFAULT_SCHEME` | Seed color scheme id | package default (compose often `duck2`) |
| `VITE_BRAND_MARK` | Glyph/emoji for chrome markers | `🦆` when **undefined** |
| `VITE_BRAND_LOGO_URL` | Image for login + header (wins over mark there) | none |
| `VITE_FAVICON_URL` | Upsert `<link rel="icon">` | leave `index.html` alone |
| `VITE_DOCUMENT_TITLE` | `document.title` | branding name, else `DuckWebmail` |

**Mark semantics (do not confuse):**

- Key **absent** / `undefined` → duck mark.
- Key **present and empty** (`VITE_BRAND_MARK=`) → no glyph (use with a logo for logo-only chrome).
- Compose files omit `VITE_BRAND_MARK` on purpose so an empty default does not wipe the duck.

Allowed schemes: `duck` | `pure-email` | `paper` | `mono` | `duck2` (see design-system / Settings).

## Steps: skin a deploy

1. **Choose values** for the brand (name, tagline, email placeholder, copyright host, scheme, logo URL and/or mark, favicon, document title).
2. **Write env** into the deploy surface that actually runs the UI:
   - Prod compose / host: `.env` next to `docker-compose.prod.yml` (see [`.env.prod.example`](../.env.prod.example)).
   - Dev compose: same keys under `webmail-ui.environment` in [`docker-compose.yaml`](../docker-compose.yaml) or project `.env`.
   - Local Vite without Docker: export the same `VITE_*` before `npm run dev` (build-time).
3. **Logo-only brands:** set `VITE_BRAND_LOGO_URL` and set `VITE_BRAND_MARK=` (empty). Folder/overlay markers use `markOnly` and will show nothing until a mark is set—acceptable for logo-only; add a small mark if those spots must stay filled.
4. **Restart / redeploy** the UI container (or restart Vite) so `/__duckwebmail/env.js` or Vite env reloads.
5. **Verify** cold load:
   - Login: name, tagline, email placeholder, logo or mark, footer copyright.
   - `/mail`: header name + logo/mark; folder active marker; profile header mark.
   - Tab title and favicon match env.
   - About title/description use the branding name.

### Pure Email example (exact block)

```bash
VITE_LOGIN_BRANDING=Pure Email
VITE_LOGIN_TAGLINE=Pure Email for your needs
VITE_LOGIN_EMAIL_PLACEHOLDER=e.g. yourmail@pure-email.com
VITE_COPYRIGHT_HOLDER=pure-email.com
VITE_DEFAULT_THEME=system
VITE_DEFAULT_SCHEME=pure-email
VITE_BRAND_MARK=
VITE_BRAND_LOGO_URL=https://cdn.example.com/pure-email-logo.svg
VITE_FAVICON_URL=https://cdn.example.com/favicon.ico
VITE_DOCUMENT_TITLE=Pure Email
```

Replace the two URLs with the real CDN (or same-origin static) assets. Prefer HTTPS. CSP allows `img-src 'self' data: blob: https:`.

## Code touch map (only if extending the system)

| Change | Files |
| --- | --- |
| New deploy env key | [`src/config/deployEnv.ts`](../src/config/deployEnv.ts), [`server.mjs`](../server.mjs) `buildDeployEnvPayload`, [`.env.prod.example`](../.env.prod.example), this doc, README Configuration |
| Where chrome renders | Login / Mail header / FolderTree / ProfileMenu / overlay via `BrandMark`; boot via `applyBrandChrome` in [`src/main.tsx`](../src/main.tsx) |
| About copy | i18n `about.title` / `about.description` with `{{name}}` — pass branding from env, do not bake a customer string into locales |

## Guardrails

- Prefer env over forking i18n or committing customer logos into the repo.
- Do not change compose **theme/scheme defaults** for a one-off brand; set `VITE_DEFAULT_SCHEME` in that brand’s `.env` only.
- Do not put secrets in `VITE_*` (they are exposed to the browser via `env.js`).
