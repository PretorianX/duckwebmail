"""HTTP adapter for Plus checkout and the Stripe webhook."""

from __future__ import annotations

import json
import time

from payment_service.checkout import RateLimiter, apply_webhook, public_order, start_checkout
from payment_service.stalwart import StalwartDirectory
from payment_service.store import OrderStore
from payment_service.stripe_api import StripeCheckout

MAX_CHECKOUT = 8192
MAX_WEBHOOK = 262144


class PaymentApp:
    def __init__(
        self,
        directory: StalwartDirectory,
        store: OrderStore,
        stripe: StripeCheckout,
        limiter: RateLimiter,
        public_url: str,
        webhook_secret: str,
    ) -> None:
        self.directory = directory
        self.store = store
        self.stripe = stripe
        self.limiter = limiter
        self.public_url = public_url
        self.webhook_secret = webhook_secret

    def handle(self, method: str, path: str, body: bytes, remote: str, signature: str) -> tuple[int, dict]:
        if path == "/api/plus/checkout":
            if method != "POST":
                return 405, {"error": "method_not_allowed"}
            try:
                payload = json.loads(body.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                return 400, {"error": "invalid_request"}
            return start_checkout(
                payload,
                remote,
                directory=self.directory,
                store=self.store,
                stripe=self.stripe,
                limiter=self.limiter,
                public_url=self.public_url,
            )
        if path == "/api/stripe/webhook":
            if method != "POST":
                return 405, {"error": "method_not_allowed"}
            return apply_webhook(
                body,
                signature,
                directory=self.directory,
                store=self.store,
                webhook_secret=self.webhook_secret,
                now=int(time.time()),
            )
        if method == "GET" and path.startswith("/api/plus/orders/"):
            order_id = path.removeprefix("/api/plus/orders/").strip("/")
            if not order_id or "/" in order_id:
                return 404, {"error": "not_found"}
            return public_order(self.store, order_id)
        return 404, {"error": "not_found"}
