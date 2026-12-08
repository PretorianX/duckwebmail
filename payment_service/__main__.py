"""Run the Plus payment processor. Stripe and Stalwart credentials come from the environment."""

from __future__ import annotations

import logging
import os

from payment_service.checkout import RateLimiter
from payment_service.http import serve
from payment_service.server import PaymentApp
from payment_service.stalwart import StalwartDirectory, urllib_call
from payment_service.store import OrderStore
from payment_service.stripe_api import StripeCheckout, urllib_post


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
    secret = os.environ.get("STALWART_ADMIN_SECRET", "")
    stripe_secret = os.environ.get("STRIPE_SECRET_KEY", "")
    webhook_secret = os.environ.get("STRIPE_WEBHOOK_SECRET", "")
    monthly = os.environ.get("STRIPE_PRICE_MONTHLY", "")
    annual = os.environ.get("STRIPE_PRICE_ANNUAL", "")
    if not all((secret, stripe_secret, webhook_secret, monthly, annual)):
        raise SystemExit("Stripe and Stalwart credentials are required")
    base = os.environ.get("STALWART_ADMIN_URL", "http://stalwart-mail:8080")
    user = os.environ.get("STALWART_ADMIN_USER", "admin")
    public_url = os.environ.get("PUBLIC_WEBMAIL_URL", "https://webmail.aelomail.com")
    db_path = os.environ.get("PAYMENT_DB", "/var/lib/aelomail-payment/orders.sqlite")
    host = os.environ.get("PAYMENT_HOST", "0.0.0.0")
    port = int(os.environ.get("PAYMENT_PORT", "8092"))
    directory = StalwartDirectory(urllib_call(base, user, secret))
    stripe = StripeCheckout(stripe_secret, {"monthly": monthly, "annual": annual}, urllib_post())
    app = PaymentApp(directory, OrderStore(db_path), stripe, RateLimiter(), public_url, webhook_secret)
    logging.getLogger("plus").info("listening on %s:%s", host, port)
    serve(app, host, port)


if __name__ == "__main__":
    main()
