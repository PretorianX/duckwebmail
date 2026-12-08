"""Check the personal details collected before Stripe."""

from __future__ import annotations

import re
from dataclasses import dataclass

from signup_service.reserved_localparts import is_reserved_local_part

DOMAINS = frozenset({"aelo.email", "aelomail.com"})
PLUS_QUOTA_BYTES = 25 * 1024 * 1024 * 1024

_LOCAL = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")
_SEPARATOR_RUN = re.compile(r"[._-]{2,}")
_TRAILING_SEPARATOR = re.compile(r"[._-]$")
_PHONE = re.compile(r"^\+[1-9][0-9]{7,14}$")
_EMAIL = re.compile(r"^[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9.-]+\.[a-z]{2,}$")
_CONTROL = re.compile(r"[\x00-\x1f]")


@dataclass(frozen=True)
class Person:
    mailbox: str
    given_name: str
    surname: str
    phone: str
    restoration_mailbox: str
    billing: str
    password: str | None


def classify(body: object) -> tuple[Person | None, str | None]:
    if not isinstance(body, dict):
        return None, "invalid_request"
    mailbox, mailbox_error = _mailbox(body.get("mailbox"))
    if mailbox_error:
        return None, mailbox_error
    given = _name(body.get("givenName"))
    surname = _name(body.get("surname"))
    if given is None or surname is None:
        return None, "invalid_name"
    phone = body.get("phone")
    if not isinstance(phone, str) or _PHONE.fullmatch(phone.strip()) is None:
        return None, "invalid_phone"
    restoration, restoration_error = _restoration(body.get("restorationMailbox"), mailbox)
    if restoration_error:
        return None, restoration_error
    billing = body.get("billing")
    if billing not in ("monthly", "annual"):
        return None, "invalid_billing"
    password = body.get("password")
    if password is not None and not isinstance(password, str):
        return None, "invalid_password"
    if isinstance(password, str) and password != "" and not _password_ok(password, mailbox):
        return None, "invalid_password"
    stored = password if isinstance(password, str) and password != "" else None
    assert mailbox is not None and restoration is not None
    return Person(mailbox, given, surname, phone.strip(), restoration, billing, stored), None


def _mailbox(value: object) -> tuple[str | None, str | None]:
    if not isinstance(value, str) or value.count("@") != 1:
        return None, "invalid_mailbox"
    local, domain = value.strip().lower().split("@", 1)
    if domain not in DOMAINS:
        return None, "invalid_mailbox"
    if is_reserved_local_part(local):
        return None, "reserved_local_part"
    if _LOCAL.fullmatch(local) is None or _SEPARATOR_RUN.search(local) or _TRAILING_SEPARATOR.search(local):
        return None, "invalid_mailbox"
    return f"{local}@{domain}", None


def _name(value: object) -> str | None:
    if not isinstance(value, str):
        return None
    text = value.strip()
    if not 1 <= len(text) <= 60 or _CONTROL.search(text):
        return None
    return text


def _restoration(value: object, mailbox: str | None) -> tuple[str | None, str | None]:
    if not isinstance(value, str):
        return None, "invalid_restoration"
    email = value.strip().lower()
    if _EMAIL.fullmatch(email) is None or email.count("@") != 1:
        return None, "invalid_restoration"
    domain = email.split("@", 1)[1]
    if domain in DOMAINS or domain.endswith(".aelo.email") or domain.endswith(".aelomail.com"):
        return None, "invalid_restoration"
    if mailbox is not None and email == mailbox:
        return None, "invalid_restoration"
    return email, None


def _password_ok(password: str, mailbox: str) -> bool:
    if not 10 <= len(password) <= 128:
        return False
    if not any("A" <= ch <= "Z" or "a" <= ch <= "z" for ch in password):
        return False
    if not any("0" <= ch <= "9" for ch in password):
        return False
    local = mailbox.split("@", 1)[0]
    lowered = password.lower()
    if lowered == local or lowered == mailbox:
        return False
    return True
