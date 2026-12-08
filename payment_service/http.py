"""Serve the Plus payment processor."""

from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from payment_service.server import MAX_CHECKOUT, MAX_WEBHOOK, PaymentApp


def make_handler(app: PaymentApp):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def do_GET(self) -> None:  # noqa: N802
            self._reply(*app.handle("GET", self._path(), b"", self._remote(), ""))

        def do_POST(self) -> None:  # noqa: N802
            path = self._path()
            length = int(self.headers.get("Content-Length", "0") or "0")
            limit = MAX_WEBHOOK if path == "/api/stripe/webhook" else MAX_CHECKOUT
            if length > limit:
                self._reply(413, {"error": "invalid_request"})
                return
            body = self.rfile.read(length) if length else b""
            signature = self.headers.get("Stripe-Signature", "")
            self._reply(*app.handle("POST", path, body, self._remote(), signature))

        def _path(self) -> str:
            return self.path.split("?", 1)[0]

        def _remote(self) -> str:
            forwarded = self.headers.get("X-Real-IP", "").strip()
            return forwarded or self.client_address[0]

        def _reply(self, status: int, payload: dict) -> None:
            raw = json_bytes(payload)
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, fmt: str, *args) -> None:
            return

    return Handler


def json_bytes(payload: dict) -> bytes:
    return json.dumps(payload).encode("utf-8")


def serve(app: PaymentApp, host: str, port: int) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer((host, port), make_handler(app))
    server.serve_forever()
