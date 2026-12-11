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
| `VITE_AD_HREF` | Single ad link. Must start with `https://` | no ad |
| `VITE_AD_TITLE` | Single ad title | no ad |
| `VITE_AD_BODY` | Single ad text | no ad |
| `VITE_AD_ITEMS` | JSON array of `{ title, body, href }`. Wins when it has one valid item | single ad keys, else no ad |
| `VITE_AD_ROTATE_MS` | Rotate delay in ms when the list has more than one ad | `30000` (minimum `5000`) |
| `VITE_AD_HIDE_ABOVE_QUOTA_BYTES` | Hide the ad when the JMAP octet `hardLimit` is above this count | ad stays visible |
| `VITE_FORCED_FOOTER_LABEL` | Link text on every sent message | no footer |
| `VITE_FORCED_FOOTER_HREF` | Link URL. Must start with `https://` | no footer |

**Mark semantics (do not confuse):**

- Key **absent** / `undefined` → duck mark.
- Key **present and empty** (`VITE_BRAND_MARK=`) → no glyph (use with a logo for logo-only chrome).
- Compose files omit `VITE_BRAND_MARK` on purpose so an empty default does not wipe the duck.

Allowed schemes: `duck` | `pure-email` | `paper` | `mono` | `duck2` (see design-system / Settings).

### What a scheme controls

A scheme is more than an accent colour. `VITE_DEFAULT_SCHEME` selects all of the following for a deploy; a user can still pick another scheme in Settings.

| Layer | Where it lives | Applies to |
| --- | --- | --- |
| Scheme | `@pretorianx/mailduck-design-system` (`THEME_SCHEMES`) | CSS variables (light + dark), the styled theme, the font stack, and layout choices (`theme.layout`: icon-only or labeled module rail, flush or card workspace) |
| Scheme-scoped layout | Blocks headed "Pure Email scheme" at the end of the CSS modules, selector `body[data-scheme="pure-email"]` | Radii, weights, the bordered message-list card, flat message rows, sidebar order, storage meter, mobile folder drawer |
| App chrome variables | The `body[data-scheme='pure-email']` block in [`src/theme/GlobalStyle.ts`](../src/theme/GlobalStyle.ts) | Page font and size, profile button and menu weights |

`pure-email` is the calm green look (light and dark): labeled module rail with the theme switch at the bottom, content in a bordered card. Nothing else has to be set to get it: `VITE_DEFAULT_SCHEME=pure-email` is the switch. The other schemes keep the icon-only rail and the flush workspace.

Rules for extending it:

- Colours belong to the scheme in the design-system package, not in component CSS. Give dark mode a value for every colour variable that light mode sets.
- Put shape or layout that only one scheme wants under `body[data-scheme="<id>"]` in the same CSS module as the base rule. Do not change the base rule for one brand.
- Optional variables that only some schemes define are read with a fallback that keeps the old look, for example `var(--on-accent-color, #121620)`.
- Design-system components (module rail, bottom navigation, calendar, contacts, filters) follow the styled theme. Their layout is chosen by `theme.layout` in the design-system package, or by the `variant` / `workspace` props.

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

## Optional advertisement

The mailbox can show one generic ad. The copy comes only from deploy env. A default deploy leaves the keys empty, so the slot renders nothing.

Set either the three single-ad keys, or `VITE_AD_ITEMS`. Each `href` must start with `https://`. Items with a blank title, body, or non-https link are dropped. If the JSON list is empty or invalid, the single-ad keys are used.

When the list has more than one valid item, the slot rotates. `VITE_AD_ROTATE_MS` sets the delay. The default is 30 seconds. Values below 5 seconds become 5 seconds.

`VITE_AD_HIDE_ABOVE_QUOTA_BYTES` hides the ad when the JMAP `Quota/get` octet `hardLimit` is greater than that number. A missing quota, a missing threshold, or a limit at or below the threshold leaves the ad visible.

## Forced send footer

A deploy can add one footer to every sent message.

Set `VITE_FORCED_FOOTER_LABEL` and `VITE_FORCED_FOOTER_HREF`.

The HTML part is one link. The text part contains the label and the URL.

The footer is added at send time. A saved draft stays unchanged.

A blank value adds nothing. The href must start with `https://`.

A second send of the same compose keeps one footer.

Do not put a secret in these keys. `VITE_*` values reach the browser.

## Code touch map (only if extending the system)

| Change | Files |
| --- | --- |
| New deploy env key | [`src/config/deployEnv.ts`](../src/config/deployEnv.ts), [`server.mjs`](../server.mjs) `buildDeployEnvPayload`, [`.env.prod.example`](../.env.prod.example), this doc, README Configuration |
| Scheme palette, font or rail / workspace layout | `src/theme/schemes.ts` in `mailduck-design-system`, then bump the package version here |
| Scheme-only layout of this app | The "Pure Email scheme" blocks in the CSS modules, `src/theme/GlobalStyle.ts`, `src/theme/schemes.test.ts` |
| Where chrome renders | Login / Mail header / FolderTree / ProfileMenu / overlay via `BrandMark`; boot via `applyBrandChrome` in [`src/main.tsx`](../src/main.tsx) |
| About copy | i18n `about.title` / `about.description` with `{{name}}` — pass branding from env, do not bake a customer string into locales |

## Guardrails

- Prefer env over forking i18n or committing customer logos into the repo.
- Do not change compose **theme/scheme defaults** for a one-off brand; set `VITE_DEFAULT_SCHEME` in that brand’s `.env` only.
- Do not put secrets in `VITE_*` (they are exposed to the browser via `env.js`).
