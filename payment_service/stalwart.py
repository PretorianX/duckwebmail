"""Create a Plus mailbox, or raise the quota on one that already exists."""

from __future__ import annotations

import base64
import json
import logging
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable

from payment_service.fields import PLUS_QUOTA_BYTES

logger = logging.getLogger("plus")

Call = Callable[[str, str, dict | list | None], tuple[int, bytes]]


class MailboxMissing(Exception):
    pass


class MailboxNotUpdated(Exception):
    pass


class StalwartDirectory:
    def __init__(self, call: Call, quota_bytes: int = PLUS_QUOTA_BYTES) -> None:
        self._call = call
        self.quota_bytes = quota_bytes

    def exists(self, mailbox: str) -> bool:
        status, _body = self._call("GET", _path(mailbox), None)
        return status == 200

    def create_plus(self, mailbox: str, password: str) -> None:
        payload = {
            "type": "individual",
            "name": mailbox,
            "description": mailbox,
            "secrets": [password],
            "emails": [mailbox],
            "roles": ["user"],
            "enabledPermissions": ["authenticate"],
            "disabledPermissions": [],
            "quota": self.quota_bytes,
        }
        status, body = self._call("POST", "/api/principal", payload)
        if status in (200, 201):
            return
        text = body.decode("utf-8", "replace").lower()
        if status == 409 or "already exists" in text or "duplicate" in text:
            self.grant_plus(mailbox)
            return
        logger.error("stalwart refused create %s status=%s", mailbox, status)
        raise MailboxNotUpdated(mailbox)

    def grant_plus(self, mailbox: str) -> None:
        payload = [
            {"action": "set", "field": "quota", "value": self.quota_bytes},
            {"action": "set", "field": "disabledPermissions", "value": []},
        ]
        status, _body = self._call("PATCH", _path(mailbox), payload)
        if status in (200, 204):
            return
        logger.error("stalwart refused plus %s status=%s", mailbox, status)
        raise MailboxNotUpdated(mailbox)


def _path(mailbox: str) -> str:
    return "/api/principal/" + urllib.parse.quote(mailbox, safe="")


def urllib_call(base_url: str, user: str, secret: str, timeout: float = 10) -> Call:
    root = base_url.rstrip("/")
    token = "Basic " + base64.b64encode(f"{user}:{secret}".encode("utf-8")).decode("ascii")

    def call(method: str, path: str, payload: dict | list | None) -> tuple[int, bytes]:
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(f"{root}{path}", data=data, method=method)
        request.add_header("Authorization", token)
        if data is not None:
            request.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read()

    return call
