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

You can set deployment defaults via environment variables (users can still override later in the UI):

- `VITE_DEFAULT_THEME`: `light` | `dark` | `system` (default: `system`)
- `VITE_DEFAULT_SCHEME`: `duck` | `pure-email` | `paper` | `mono` (default: `duck`)
- `VITE_LOGIN_BRANDING`: product name on login/header (default: `DuckWebmail`)
- `VITE_LOGIN_TAGLINE`: login subtitle
- `VITE_COPYRIGHT_HOLDER`: footer copyright host (default: `mail-duck.com`)
- `VITE_BRAND_MARK`: short glyph/emoji for chrome markers (default: duck emoji); set empty to hide when using a logo
- `VITE_BRAND_LOGO_URL`: optional image URL for login/header (preferred over mark when set)
- `VITE_FAVICON_URL`: optional favicon URL
- `VITE_DOCUMENT_TITLE`: `document.title` (defaults to branding name)

## Stalwart compatibility

This repository is designed and tested as an all-in-one webmail experience using the Stalwart server image configured in `docker-compose.yaml`. Other Stalwart versions/tags are not tested here.

## Disclaimer

This repository is provided **as is**, without warranty of any kind.

## Licensing

- Code is licensed under **MIT** (see `LICENSE`).
- The **DuckWebmail** name and branding are covered by the trademark policy (see `TRADEMARK.md`).
- Commercial licensing inquiries: `commercial@mail-duck.com`.


