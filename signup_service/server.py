"""HTTP adapter for POST /api/signup."""

from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from signup_service.signup import register_mailbox

MAX_BODY = 4096


class SignupApp:
    def __init__(self, directory, domains, limiter) -> None:
        self.directory = directory
        self.domains = domains
        self.limiter = limiter

    def handle(self, method: str, path: str, body: bytes, remote: str) -> tuple[int, dict]:
        if path != "/api/signup":
            return 404, {"error": "not_found"}
        if method == "GET":
            return 405, {"error": "method_not_allowed"}
        if method != "POST":
            return 405, {"error": "method_not_allowed"}
        try:
            payload = json.loads(body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return 400, {"error": "invalid_request"}
        return register_mailbox(
            payload,
            remote,
            directory=self.directory,
            domains=self.domains,
            limiter=self.limiter,
        )


def make_handler(app: SignupApp):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def do_GET(self) -> None:  # noqa: N802
            self._reply(*app.handle("GET", self.path.split("?", 1)[0], b"", self._remote()))

        def do_POST(self) -> None:  # noqa: N802
            path = self.path.split("?", 1)[0]
            length = int(self.headers.get("Content-Length", "0") or "0")
            if length > MAX_BODY:
                self._reply(413, {"error": "invalid_request"})
                return
            body = self.rfile.read(length) if length else b""
            self._reply(*app.handle("POST", path, body, self._remote()))

        def _remote(self) -> str:
            forwarded = self.headers.get("X-Real-IP", "").strip()
            return forwarded or self.client_address[0]

        def _reply(self, status: int, payload: dict) -> None:
            raw = json.dumps(payload).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, fmt: str, *args) -> None:
            return

    return Handler


def serve(app: SignupApp, host: str, port: int) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer((host, port), make_handler(app))
    server.serve_forever()
