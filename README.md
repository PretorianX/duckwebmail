# DuckWebmail

DuckWebmail is an all-in-one webmail UI designed to run alongside a JMAP-capable mail server (Stalwart is the reference server in this repository).

## Quick start (Docker Compose)

```bash
docker compose up --build
```

- UI: `http://localhost:8002`
- Stalwart Admin UI/API: `http://localhost:8080`
- Stalwart JMAP over HTTPS: `https://localhost:10443` (self-signed TLS by default)

## Production

For a production setup (nginx reverse proxy + Let’s Encrypt certbot, with `mail.<domain>`), see:

- `docs/production.md`
- `docker-compose.prod.yml`

## Configuration

You can set deployment defaults via environment variables (users can still override theme/scheme later in the UI; brand chrome stays env-driven):

- `VITE_DEFAULT_THEME`: `light` | `dark` | `system` (default: `system`)
- `VITE_DEFAULT_SCHEME`: `duck` | `pure-email` | `paper` | `mono` | `duck2` (compose default is often `duck2`)
- `VITE_LOGIN_BRANDING`: product name on login/header (default: `DuckWebmail`)
- `VITE_LOGIN_TAGLINE`: login subtitle
- `VITE_LOGIN_EMAIL_PLACEHOLDER`: login email field placeholder (default: i18n `e.g. duck@mail-duck.com`)
- `VITE_COPYRIGHT_HOLDER`: footer copyright host (default: `mail-duck.com`)
- `VITE_BRAND_MARK`: short glyph/emoji for chrome markers (default: duck emoji when unset; set empty to hide)
- `VITE_BRAND_LOGO_URL`: optional image URL for login/header (preferred over mark when set)
- `VITE_FAVICON_URL`: optional favicon URL
- `VITE_DOCUMENT_TITLE`: `document.title` (defaults to branding name)
- `VITE_AD_HREF`, `VITE_AD_TITLE`, `VITE_AD_BODY`: optional single ad (`href` must start with `https://`). Unset means no ad
- `VITE_AD_ITEMS`: optional JSON list of `{ title, body, href }`. Used when it contains at least one valid ad
- `VITE_AD_ROTATE_MS`: rotate delay for a list (default `30000`, minimum `5000`)
- `VITE_AD_HIDE_ABOVE_QUOTA_BYTES`: hide the ad when the mailbox octet quota is above this many bytes
- `VITE_FORCED_FOOTER_LABEL` and `VITE_FORCED_FOOTER_HREF`: footer link on sent mail. Both must be set. The href must start with `https://`. Unset means no footer.

### Brand customization

DuckWebmail is white-labelable without forking: set the `VITE_*` keys above in `.env` / compose for the deploy. Runtime production builds read them from `/__duckwebmail/env.js` (see `server.mjs`).

- Human + agent runbook (exact env semantics, Pure Email example, verify checklist, code touch map): **[`docs/brand-customization.md`](docs/brand-customization.md)**
- Example prod env template: [`.env.prod.example`](.env.prod.example)

Logo-only brands: set `VITE_BRAND_LOGO_URL` and `VITE_BRAND_MARK=` (empty). Do not bake customer names or assets into i18n or source defaults.

## Stalwart compatibility

This repository is designed and tested as an all-in-one webmail experience using the Stalwart server image configured in `docker-compose.yaml`. Other Stalwart versions/tags are not tested here.

## Disclaimer

This repository is provided **as is**, without warranty of any kind.

## Licensing

- Code is licensed under **MIT** (see `LICENSE`).
- The **DuckWebmail** name and branding are covered by the trademark policy (see `TRADEMARK.md`).
- Commercial licensing inquiries: `commercial@mail-duck.com`.


