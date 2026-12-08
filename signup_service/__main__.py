"""Run the mailbox signup service. Stalwart admin credentials come from the environment."""

from __future__ import annotations

import logging
import os

from signup_service.server import SignupApp, serve
from signup_service.signup import DEFAULT_DOMAINS, FREE_QUOTA_BYTES, RateLimiter
from signup_service.stalwart import StalwartDirectory, urllib_post


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    secret = os.environ.get("STALWART_ADMIN_SECRET", "")
    if not secret:
        raise SystemExit("STALWART_ADMIN_SECRET is required")
    base = os.environ.get("STALWART_ADMIN_URL", "http://stalwart-mail:8080")
    user = os.environ.get("STALWART_ADMIN_USER", "admin")
    domains = _domains(os.environ.get("SIGNUP_DOMAINS", ""))
    quota = int(os.environ.get("SIGNUP_QUOTA_BYTES", str(FREE_QUOTA_BYTES)))
    host = os.environ.get("SIGNUP_HOST", "0.0.0.0")
    port = int(os.environ.get("SIGNUP_PORT", "8091"))
    directory = StalwartDirectory(urllib_post(base, user, secret), quota_bytes=quota)
    app = SignupApp(directory, domains, RateLimiter())
    logging.getLogger("signup").info("listening on %s:%s", host, port)
    serve(app, host, port)


def _domains(raw: str) -> frozenset[str]:
    names = {part.strip().lower() for part in raw.split(",") if part.strip()}
    return frozenset(names) if names else DEFAULT_DOMAINS


if __name__ == "__main__":
    main()
