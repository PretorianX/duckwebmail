"""Decide whether a public signup may create one personal mailbox."""

from __future__ import annotations

import re
import threading
import time
from dataclasses import dataclass

from signup_service.reserved_localparts import is_reserved_local_part

DEFAULT_DOMAINS = frozenset({"aelo.email", "aelomail.com"})
FREE_QUOTA_BYTES = 2 * 1024 * 1024 * 1024

_LOCAL = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")
_SEPARATOR_RUN = re.compile(r"[._-]{2,}")
_TRAILING_SEPARATOR = re.compile(r"[._-]$")


class AddressTaken(Exception):
    pass


class MailboxNotCreated(Exception):
    pass


@dataclass(frozen=True)
class SignupRequest:
    email: str
    local_part: str
    domain: str
    password: str


class RateLimiter:
    """At most `limit` signup attempts from one address in one window."""

    def __init__(self, limit: int = 20, window_seconds: int = 3600) -> None:
        self.limit = limit
        self.window_seconds = window_seconds
        self._hits: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str, now: float) -> bool:
        with self._lock:
            recent = [stamp for stamp in self._hits.get(key, []) if now - stamp < self.window_seconds]
            if len(recent) >= self.limit:
                self._hits[key] = recent
                return False
            recent.append(now)
            self._hits[key] = recent
            return True


def _format_ok(local_part: str) -> bool:
    if _LOCAL.fullmatch(local_part) is None:
        return False
    if _SEPARATOR_RUN.search(local_part) or _TRAILING_SEPARATOR.search(local_part):
        return False
    return True


def _password_ok(password: str, local_part: str, domain: str) -> bool:
    if not isinstance(password, str) or not 10 <= len(password) <= 128:
        return False
    if not any("A" <= ch <= "Z" or "a" <= ch <= "z" for ch in password):
        return False
    if not any("0" <= ch <= "9" for ch in password):
        return False
    lowered = password.lower()
    if lowered == local_part or lowered == f"{local_part}@{domain}":
        return False
    return True


def classify(body: object, domains: frozenset[str]) -> tuple[SignupRequest | None, str | None]:
    if not isinstance(body, dict):
        return None, "invalid_request"
    local_raw = body.get("localPart")
    domain_raw = body.get("domain")
    password = body.get("password")
    if not isinstance(local_raw, str) or not isinstance(domain_raw, str) or not isinstance(password, str):
        return None, "invalid_request"
    local_part = local_raw.strip().lower()
    domain = domain_raw.strip().lower()
    if domain not in domains:
        return None, "invalid_domain"
    if is_reserved_local_part(local_part):
        return None, "reserved_local_part"
    if not _format_ok(local_part):
        return None, "invalid_local_part"
    if not _password_ok(password, local_part, domain):
        return None, "invalid_password"
    return SignupRequest(f"{local_part}@{domain}", local_part, domain, password), None


def register_mailbox(
    body: object,
    remote: str,
    *,
    directory,
    domains: frozenset[str] = DEFAULT_DOMAINS,
    limiter: RateLimiter | None = None,
    now: float | None = None,
) -> tuple[int, dict]:
    """Create one mailbox, or refuse. The password is never part of the result."""
    clock = time.time() if now is None else now
    gate = limiter if limiter is not None else RateLimiter()
    if not gate.allow(remote or "unknown", clock):
        return 429, {"error": "rate_limited"}
    request, error = classify(body, domains)
    if error or request is None:
        return 400, {"error": error or "invalid_request"}
    try:
        directory.create_mailbox(request.email, request.password)
    except AddressTaken:
        return 409, {"error": "address_taken"}
    except MailboxNotCreated:
        return 502, {"error": "mailbox_not_created"}
    return 201, {"email": request.email}
