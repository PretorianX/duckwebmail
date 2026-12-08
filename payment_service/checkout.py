"""Open Stripe Checkout, then create or upgrade the mailbox after payment."""

from __future__ import annotations

import threading
import time
import uuid

from payment_service.fields import classify
from payment_service.stalwart import MailboxNotUpdated, StalwartDirectory
from payment_service.store import Order, OrderStore
from payment_service.stripe_api import StripeCheckout, StripeError, parse_event


class RateLimiter:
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


def start_checkout(
    body: object,
    remote: str,
    *,
    directory: StalwartDirectory,
    store: OrderStore,
    stripe: StripeCheckout,
    limiter: RateLimiter,
    public_url: str,
    now: float | None = None,
) -> tuple[int, dict]:
    moment = time.time() if now is None else now
    if not limiter.allow(remote, moment):
        return 429, {"error": "rate_limited"}
    person, error = classify(body)
    if person is None:
        return 400, {"error": error}
    exists = directory.exists(person.mailbox)
    if not exists and person.password is None:
        return 400, {"error": "password_required"}
    order = Order(
        id=str(uuid.uuid4()),
        mailbox=person.mailbox,
        given_name=person.given_name,
        surname=person.surname,
        phone=person.phone,
        restoration_mailbox=person.restoration_mailbox,
        billing=person.billing,
        status="pending",
        stripe_session_id=None,
    )
    store.save(order, None if exists else person.password)
    root = public_url.rstrip("/")
    try:
        session_id, url = stripe.create_session(
            order,
            f"{root}/plus/return?order={order.id}",
            f"{root}/plus?order={order.id}",
        )
    except StripeError:
        store.delete(order.id)
        return 503, {"error": "stripe_unavailable"}
    store.attach_session(order.id, session_id)
    return 201, {"orderId": order.id, "url": url}


def apply_webhook(
    payload: bytes,
    signature: str,
    *,
    directory: StalwartDirectory,
    store: OrderStore,
    webhook_secret: str,
    now: int,
) -> tuple[int, dict]:
    event = parse_event(payload, signature, webhook_secret, now)
    if event is None:
        return 400, {"error": "invalid_signature"}
    if event.get("type") != "checkout.session.completed":
        return 200, {"status": "ignored"}
    session = event.get("data", {}).get("object", {})
    if not isinstance(session, dict):
        return 400, {"error": "invalid_request"}
    if session.get("payment_status") != "paid":
        return 200, {"status": "unpaid"}
    order_id = session.get("client_reference_id")
    if not isinstance(order_id, str) or not order_id:
        return 400, {"error": "invalid_request"}
    order = store.get(order_id)
    if order is None:
        return 500, {"error": "order_missing"}
    if order.status == "paid":
        return 200, {"status": "paid"}
    try:
        _fulfill(directory, store, order)
    except MailboxNotUpdated:
        return 500, {"error": "mailbox_not_updated"}
    store.mark_paid(order.id)
    return 200, {"status": "paid"}


def _fulfill(directory: StalwartDirectory, store: OrderStore, order: Order) -> None:
    if directory.exists(order.mailbox):
        directory.grant_plus(order.mailbox)
        return
    password = store.password_for(order.id)
    if not password:
        raise MailboxNotUpdated(order.mailbox)
    directory.create_plus(order.mailbox, password)


def public_order(store: OrderStore, order_id: str) -> tuple[int, dict]:
    order = store.get(order_id)
    if order is None:
        return 404, {"error": "not_found"}
    return 200, {"status": order.status, "mailbox": order.mailbox}
