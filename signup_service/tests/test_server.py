import json
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer

from signup_service.server import SignupApp, make_handler
from signup_service.signup import DEFAULT_DOMAINS, RateLimiter


class Directory:
    def __init__(self):
        self.calls = []

    def create_mailbox(self, email, password):
        self.calls.append((email, password))


class SignupHttpTest(unittest.TestCase):
    def setUp(self):
        self.directory = Directory()
        app = SignupApp(self.directory, DEFAULT_DOMAINS, RateLimiter())
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), make_handler(app))
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/api/signup"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def test_post_creates_the_mailbox_and_get_does_not(self):
        status, body = self._open(
            "POST",
            {"localPart": "alex", "domain": "aelo.email", "password": "River-stone-1"},
        )
        self.assertEqual(status, 201)
        self.assertEqual(body, {"email": "alex@aelo.email"})
        self.assertEqual(self.directory.calls, [("alex@aelo.email", "River-stone-1")])

        status, body = self._open("GET", None)
        self.assertEqual(status, 405)
        self.assertEqual(body["error"], "method_not_allowed")
        self.assertEqual(len(self.directory.calls), 1)

    def _open(self, method, payload):
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(self.url, data=data, method=method)
        if data is not None:
            request.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(request, timeout=2) as response:
                return response.status, json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            return exc.code, json.loads(exc.read().decode("utf-8"))


if __name__ == "__main__":
    unittest.main()
