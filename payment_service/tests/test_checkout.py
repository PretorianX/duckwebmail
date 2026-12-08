import hashlib
import hmac
import json
import tempfile
import unittest

from payment_service.checkout import RateLimiter, apply_webhook, start_checkout
from payment_service.stalwart import MailboxNotUpdated
from payment_service.store import OrderStore
from payment_service.stripe_api import StripeError, parse_event

PERSON = {
    "mailbox": "alex@aelo.email",
    "givenName": "Alex",
    "surname": "Martin",
    "phone": "+15551234567",
    "restorationMailbox": "alex@example.com",
    "billing": "annual",
    "password": "correct horse 1",
}


class Directory:
    def __init__(self, present: bool = False) -> None:
        self.present = present
        self.created: list[tuple[str, str]] = []
        self.granted: list[str] = []

    def exists(self, mailbox: str) -> bool:
        return self.present or any(item[0] == mailbox for item in self.created)

    def create_plus(self, mailbox: str, password: str) -> None:
        self.created.append((mailbox, password))
        self.present = True

    def grant_plus(self, mailbox: str) -> None:
        self.granted.append(mailbox)


class Stripe:
    def __init__(self, fail: bool = False) -> None:
        self.fail = fail
        self.orders = []

    def create_session(self, order, success_url: str, cancel_url: str):
        self.orders.append((order, success_url, cancel_url))
        if self.fail:
            raise StripeError("stripe_unavailable")
        return "cs_test", "https://checkout.stripe.com/c/pay/cs_test"


class CheckoutTest(unittest.TestCase):
    def setUp(self) -> None:
        self.directory = Directory()
        self.stripe = Stripe()
        self.store = OrderStore(tempfile.NamedTemporaryFile(suffix=".sqlite").name)

    def test_new_mailbox_opens_stripe_and_keeps_the_password(self) -> None:
        status, body = self._start()
        self.assertEqual(status, 201)
        self.assertEqual(body["url"], "https://checkout.stripe.com/c/pay/cs_test")
        order = self.stripe.orders[0][0]
        self.assertEqual(self.store.password_for(order.id), "correct horse 1")
        self.assertNotIn("password", json.dumps(order.__dict__))

    def test_missing_password_on_a_new_mailbox_does_not_open_stripe(self) -> None:
        status, body = self._start({**PERSON, "password": ""})
        self.assertEqual(status, 400)
        self.assertEqual(body["error"], "password_required")
        self.assertEqual(self.stripe.orders, [])

    def test_existing_mailbox_does_not_store_a_password(self) -> None:
        self.directory.present = True
        status, body = self._start()
        self.assertEqual(status, 201)
        order_id = body["orderId"]
        self.assertIsNone(self.store.password_for(order_id))

    def test_stripe_failure_removes_the_order(self) -> None:
        self.stripe.fail = True
        status, body = self._start()
        self.assertEqual(status, 503)
        self.assertEqual(body["error"], "stripe_unavailable")
        self.assertIsNone(self.store.get(self.stripe.orders[0][0].id))

    def test_paid_webhook_creates_the_mailbox_and_clears_the_password(self) -> None:
        _status, body = self._start()
        order_id = body["orderId"]
        payload, header = _signed(order_id)
        status, result = apply_webhook(
            payload,
            header,
            directory=self.directory,
            store=self.store,
            webhook_secret="whsec",
            now=1_700_000_000,
        )
        self.assertEqual(status, 200)
        self.assertEqual(result["status"], "paid")
        self.assertEqual(self.directory.created, [("alex@aelo.email", "correct horse 1")])
        self.assertIsNone(self.store.password_for(order_id))
        self.assertEqual(self.store.get(order_id).status, "paid")

    def test_paid_webhook_upgrades_an_existing_mailbox(self) -> None:
        self.directory.present = True
        _status, body = self._start()
        payload, header = _signed(body["orderId"])
        status, _result = apply_webhook(
            payload,
            header,
            directory=self.directory,
            store=self.store,
            webhook_secret="whsec",
            now=1_700_000_000,
        )
        self.assertEqual(status, 200)
        self.assertEqual(self.directory.granted, ["alex@aelo.email"])
        self.assertEqual(self.directory.created, [])

    def test_bad_signature_does_not_change_the_mailbox(self) -> None:
        _status, body = self._start()
        status, result = apply_webhook(
            _event(body["orderId"]),
            "t=1700000000,v1=bad",
            directory=self.directory,
            store=self.store,
            webhook_secret="whsec",
            now=1_700_000_000,
        )
        self.assertEqual(status, 400)
        self.assertEqual(result["error"], "invalid_signature")
        self.assertEqual(self.directory.created, [])

    def test_grant_failure_stays_pending(self) -> None:
        self.directory.present = True
        self.directory.grant_plus = _fail  # type: ignore[method-assign]
        _status, body = self._start()
        payload, header = _signed(body["orderId"])
        status, result = apply_webhook(
            payload,
            header,
            directory=self.directory,
            store=self.store,
            webhook_secret="whsec",
            now=1_700_000_000,
        )
        self.assertEqual(status, 500)
        self.assertEqual(result["error"], "mailbox_not_updated")
        self.assertEqual(self.store.get(body["orderId"]).status, "pending")

    def _start(self, body: dict | None = None):
        return start_checkout(
            PERSON if body is None else body,
            "203.0.113.8",
            directory=self.directory,
            store=self.store,
            stripe=self.stripe,
            limiter=RateLimiter(),
            public_url="https://webmail.aelomail.com",
        )


def _fail(_mailbox: str) -> None:
    raise MailboxNotUpdated("alex@aelo.email")


def _event(order_id: str) -> bytes:
    return json.dumps(
        {
            "type": "checkout.session.completed",
            "data": {"object": {"client_reference_id": order_id, "payment_status": "paid"}},
        }
    ).encode("utf-8")


def _signed(order_id: str, secret: str = "whsec", now: int = 1_700_000_000) -> tuple[bytes, str]:
    payload = _event(order_id)
    digest = hmac.new(secret.encode(), f"{now}.".encode() + payload, hashlib.sha256).hexdigest()
    return payload, f"t={now},v1={digest}"


class SignatureTest(unittest.TestCase):
    def test_accepts_a_current_v1_signature(self) -> None:
        payload = b'{"type":"checkout.session.completed"}'
        secret = "whsec_test"
        stamp = 1_700_000_000
        digest = hmac.new(secret.encode(), f"{stamp}.".encode() + payload, hashlib.sha256).hexdigest()
        event = parse_event(payload, f"t={stamp},v1={digest}", secret, stamp)
        self.assertEqual(event["type"], "checkout.session.completed")

    def test_rejects_an_old_signature(self) -> None:
        payload = b"{}"
        secret = "whsec_test"
        stamp = 1_700_000_000
        digest = hmac.new(secret.encode(), f"{stamp}.".encode() + payload, hashlib.sha256).hexdigest()
        self.assertIsNone(parse_event(payload, f"t={stamp},v1={digest}", secret, stamp + 301))
