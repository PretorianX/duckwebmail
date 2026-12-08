import unittest

from signup_service.signup import FREE_QUOTA_BYTES, AddressTaken, MailboxNotCreated, RateLimiter, register_mailbox


class Directory:
    def __init__(self, error=None):
        self.error = error
        self.calls = []

    def create_mailbox(self, email, password):
        self.calls.append((email, password))
        if self.error:
            raise self.error


def register(body, directory, remote="203.0.113.8", limiter=None):
    return register_mailbox(body, remote, directory=directory, limiter=limiter, now=1_000.0)


class SignupTest(unittest.TestCase):
    def test_creates_the_mailbox_with_the_chosen_password(self):
        directory = Directory()
        status, body = register(
            {"localPart": "Alex", "domain": "aelo.email", "password": "River-stone-1"},
            directory,
        )
        self.assertEqual(status, 201)
        self.assertEqual(body, {"email": "alex@aelo.email"})
        self.assertEqual(directory.calls, [("alex@aelo.email", "River-stone-1")])
        self.assertNotIn("password", body)

    def test_refuses_a_missing_password(self):
        directory = Directory()
        status, body = register({"localPart": "alex", "domain": "aelo.email", "password": ""}, directory)
        self.assertEqual((status, body["error"]), (400, "invalid_password"))
        self.assertEqual(directory.calls, [])

    def test_refuses_a_password_that_is_the_address(self):
        directory = Directory()
        status, _body = register(
            {"localPart": "alex", "domain": "aelomail.com", "password": "alex@aelomail.com"},
            directory,
        )
        self.assertEqual(status, 400)
        self.assertEqual(directory.calls, [])

    def test_refuses_reserved_names_before_creating(self):
        directory = Directory()
        for local in ("postmaster", "info", "no-reply", "sales1", "info.desk"):
            status, body = register(
                {"localPart": local, "domain": "aelomail.com", "password": "River-stone-1"},
                directory,
            )
            self.assertEqual((local, status, body["error"]), (local, 400, "reserved_local_part"))
        self.assertEqual(directory.calls, [])

    def test_refuses_a_domain_that_is_not_ours(self):
        directory = Directory()
        status, body = register(
            {"localPart": "alex", "domain": "example.com", "password": "River-stone-1"},
            directory,
        )
        self.assertEqual(body["error"], "invalid_domain")
        self.assertEqual(status, 400)
        self.assertEqual(directory.calls, [])

    def test_reports_an_address_that_is_taken(self):
        directory = Directory(error=AddressTaken("alex@aelo.email"))
        status, body = register(
            {"localPart": "alex", "domain": "aelo.email", "password": "River-stone-1"},
            directory,
        )
        self.assertEqual((status, body), (409, {"error": "address_taken"}))

    def test_reports_a_mail_server_failure_without_a_second_attempt(self):
        directory = Directory(error=MailboxNotCreated("down"))
        status, body = register(
            {"localPart": "alex", "domain": "aelo.email", "password": "River-stone-1"},
            directory,
        )
        self.assertEqual((status, body, len(directory.calls)), (502, {"error": "mailbox_not_created"}, 1))

    def test_stops_a_burst_from_one_address(self):
        directory = Directory()
        limiter = RateLimiter(limit=2, window_seconds=3600)
        payload = {"localPart": "alex", "domain": "aelo.email", "password": "River-stone-1"}
        self.assertEqual(register(payload, directory, limiter=limiter)[0], 201)
        payload["localPart"] = "maria"
        self.assertEqual(register(payload, directory, limiter=limiter)[0], 201)
        payload["localPart"] = "sam"
        status, body = register(payload, directory, limiter=limiter)
        self.assertEqual((status, body["error"], len(directory.calls)), (429, "rate_limited", 2))

    def test_free_quota_is_two_gibibytes(self):
        self.assertEqual(FREE_QUOTA_BYTES, 2147483648)


if __name__ == "__main__":
    unittest.main()
