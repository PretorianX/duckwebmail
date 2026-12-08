"""Create a Stripe Checkout session and check the webhook signature."""

from __future__ import annotations

import hashlib
import hmac
import json
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable

from payment_service.store import Order

Post = Callable[[str, bytes, dict[str, str]], tuple[int, bytes]]
TOLERANCE_SECONDS = 300


class StripeError(Exception):
    pass


class StripeCheckout:
    def __init__(self, secret: str, prices: dict[str, str], post: Post) -> None:
        self._secret = secret
        self._prices = prices
        self._post = post

    def create_session(self, order: Order, success_url: str, cancel_url: str) -> tuple[str, str]:
        price = self._prices.get(order.billing, "")
        if not self._secret or not price:
            raise StripeError("stripe_unavailable")
        fields = {
            "mode": "subscription",
            "success_url": success_url,
            "cancel_url": cancel_url,
            "client_reference_id": order.id,
            "customer_email": order.restoration_mailbox,
            "line_items[0][price]": price,
            "line_items[0][quantity]": "1",
            "metadata[order_id]": order.id,
            "metadata[mailbox]": order.mailbox,
            "metadata[given_name]": order.given_name,
            "metadata[surname]": order.surname,
            "metadata[phone]": order.phone,
            "metadata[restoration_mailbox]": order.restoration_mailbox,
            "metadata[billing]": order.billing,
        }
        body = urllib.parse.urlencode(fields).encode("utf-8")
        status, raw = self._post(
            "/v1/checkout/sessions",
            body,
            {
                "Authorization": f"Bearer {self._secret}",
                "Content-Type": "application/x-www-form-urlencoded",
                "Idempotency-Key": order.id,
            },
        )
        if status not in (200, 201):
            raise StripeError("stripe_unavailable")
        payload = json.loads(raw.decode("utf-8"))
        session_id = payload.get("id")
        url = payload.get("url")
        if not isinstance(session_id, str) or not isinstance(url, str) or not url:
            raise StripeError("stripe_unavailable")
        return session_id, url


def parse_event(payload: bytes, header: str, secret: str, now: int) -> dict | None:
    parts: dict[str, list[str]] = {}
    for item in header.split(","):
        if "=" not in item:
            continue
        key, value = item.split("=", 1)
        parts.setdefault(key.strip(), []).append(value.strip())
    timestamps = parts.get("t", [])
    signatures = parts.get("v1", [])
    if not timestamps or not signatures or not secret:
        return None
    try:
        stamp = int(timestamps[0])
    except ValueError:
        return None
    if abs(now - stamp) > TOLERANCE_SECONDS:
        return None
    signed = timestamps[0].encode("ascii") + b"." + payload
    expected = hmac.new(secret.encode("utf-8"), signed, hashlib.sha256).hexdigest()
    if not any(hmac.compare_digest(expected, sig) for sig in signatures):
        return None
    try:
        event = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    return event if isinstance(event, dict) else None


def urllib_post(timeout: float = 15) -> Post:
    def post(path: str, body: bytes, headers: dict[str, str]) -> tuple[int, bytes]:
        request = urllib.request.Request(f"https://api.stripe.com{path}", data=body, method="POST")
        for key, value in headers.items():
            request.add_header(key, value)
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read()

    return post
