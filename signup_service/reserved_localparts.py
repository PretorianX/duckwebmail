"""Role addresses a person must not register.

The same names are in src/signup/reservedNames.ts
and in aelomail/src/signup/reservedNames.ts.
RFC 2142, RFC 5321 mailer-daemon, and common business role names.
"""

from __future__ import annotations

NAMES = (
    "abuse",
    "accounting",
    "accounts",
    "admin",
    "administrator",
    "alert",
    "alerts",
    "all",
    "anonymous",
    "billing",
    "board",
    "booking",
    "bookings",
    "bounce",
    "bounces",
    "career",
    "careers",
    "ceo",
    "cfo",
    "ciso",
    "complaint",
    "complaints",
    "compliance",
    "contact",
    "contacts",
    "coo",
    "copyright",
    "cto",
    "customercare",
    "customerservice",
    "customersupport",
    "daemon",
    "demo",
    "devnull",
    "directors",
    "dkim",
    "dmca",
    "dmarc",
    "do-not-reply",
    "donotreply",
    "dpo",
    "e-mail",
    "email",
    "enquiries",
    "enquiry",
    "everyone",
    "feedback",
    "finance",
    "founder",
    "founders",
    "fraud",
    "ftp",
    "guest",
    "hello",
    "help",
    "helpdesk",
    "hiring",
    "hostmaster",
    "hr",
    "inbox",
    "info",
    "inform",
    "information",
    "inquiries",
    "inquiry",
    "invoice",
    "invoices",
    "investors",
    "it",
    "itsupport",
    "job",
    "jobs",
    "legal",
    "list",
    "listmaster",
    "listserv",
    "mail",
    "mailbox",
    "mailer-daemon",
    "majordomo",
    "management",
    "marketing",
    "media",
    "news",
    "newsletter",
    "newsletters",
    "nobody",
    "noc",
    "no-reply",
    "noreply",
    "notification",
    "notifications",
    "null",
    "office",
    "operations",
    "ops",
    "order",
    "orders",
    "owner",
    "partners",
    "payment",
    "payments",
    "payroll",
    "phishing",
    "postmaster",
    "pr",
    "press",
    "privacy",
    "reception",
    "recruiting",
    "recruitment",
    "reservations",
    "root",
    "safety",
    "sales",
    "security",
    "service",
    "services",
    "shop",
    "spam",
    "spf",
    "ssl",
    "ssladmin",
    "sslwebmaster",
    "staff",
    "store",
    "subscribe",
    "support",
    "sysadmin",
    "system",
    "team",
    "tech",
    "techsupport",
    "test",
    "trust",
    "unsubscribe",
    "updates",
    "usenet",
    "user",
    "users",
    "uucp",
    "webmaster",
    "www",
)


def collapse(value: str) -> str:
    return "".join(ch for ch in value.lower() if ch not in "._-")


RESERVED = frozenset(collapse(name) for name in NAMES)


def collapsed_names() -> list[str]:
    return sorted(RESERVED)


def _digits(rest: str) -> bool:
    return bool(rest) and rest.isascii() and rest.isdigit()


def _matches(collapsed: str) -> bool:
    if collapsed in RESERVED:
        return True
    for name in RESERVED:
        if collapsed.startswith(name) and _digits(collapsed[len(name):]):
            return True
    return False


def is_reserved_local_part(value: str) -> bool:
    """True for a role address, a dotted or dashed evasion, or a numbered copy."""
    base = value.strip().lower().split("+", 1)[0]
    if _matches(collapse(base)):
        return True
    for token in base.replace("_", ".").replace("-", ".").split("."):
        if token and _matches(collapse(token)):
            return True
    return False
