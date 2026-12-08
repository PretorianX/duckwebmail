"""Create one Stalwart individual from the admin API."""

from __future__ import annotations

import base64
import json
import logging
import urllib.error
import urllib.request
from collections.abc import Callable

from signup_service.free_access import FREE_DISABLED_PERMISSIONS
from signup_service.signup import FREE_QUOTA_BYTES, AddressTaken, MailboxNotCreated

logger = logging.getLogger("signup")

Post = Callable[[str, dict], tuple[int, bytes]]


class StalwartDirectory:
    def __init__(self, post: Post, quota_bytes: int = FREE_QUOTA_BYTES) -> None:
        self._post = post
        self.quota_bytes = quota_bytes

    def create_mailbox(self, email: str, password: str) -> None:
        payload = {
            "type": "individual",
            "name": email,
            "description": email,
            "secrets": [password],
            "emails": [email],
            "roles": ["user"],
            "enabledPermissions": ["authenticate"],
            "disabledPermissions": list(FREE_DISABLED_PERMISSIONS),
            "quota": self.quota_bytes,
        }
        try:
            status, body = self._post("/api/principal", payload)
        except OSError as exc:
            logger.error("stalwart unreachable for %s", email)
            raise MailboxNotCreated(email) from exc
        if status in (200, 201):
            return
        text = body.decode("utf-8", "replace").lower()
        if status == 409 or "already exists" in text or "duplicate" in text:
            logger.info("address taken %s", email)
            raise AddressTaken(email)
        logger.error("stalwart refused %s status=%s", email, status)
        raise MailboxNotCreated(email)


def urllib_post(base_url: str, user: str, secret: str, timeout: float = 10) -> Post:
    root = base_url.rstrip("/")
    token = _basic(user, secret)

    def post(path: str, payload: dict) -> tuple[int, bytes]:
        data = json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(f"{root}{path}", data=data, method="POST")
        request.add_header("Authorization", token)
        request.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read()

    return post


def _basic(user: str, secret: str) -> str:
    raw = f"{user}:{secret}".encode("utf-8")
    return "Basic " + base64.b64encode(raw).decode("ascii")
