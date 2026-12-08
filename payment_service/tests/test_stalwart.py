import unittest

from payment_service.fields import PLUS_QUOTA_BYTES
from payment_service.stalwart import StalwartDirectory


class StalwartPlusTest(unittest.TestCase):
    def test_grant_sets_the_plus_quota_and_clears_protocol_blocks(self) -> None:
        calls: list[tuple] = []

        def call(method: str, path: str, payload):
            calls.append((method, path, payload))
            return 200, b""

        StalwartDirectory(call).grant_plus("alex@aelo.email")
        method, path, payload = calls[0]
        self.assertEqual(method, "PATCH")
        self.assertEqual(path, "/api/principal/alex%40aelo.email")
        self.assertEqual(payload[0], {"action": "set", "field": "quota", "value": PLUS_QUOTA_BYTES})
        self.assertEqual(payload[1]["field"], "disabledPermissions")
        self.assertEqual(payload[1]["value"], [])

    def test_create_uses_the_plus_quota_and_no_disabled_protocols(self) -> None:
        calls: list[tuple] = []

        def call(method: str, path: str, payload):
            calls.append((method, path, payload))
            return 201, b""

        StalwartDirectory(call).create_plus("alex@aelo.email", "correct horse 1")
        method, path, payload = calls[0]
        self.assertEqual(method, "POST")
        self.assertEqual(path, "/api/principal")
        self.assertEqual(payload["quota"], PLUS_QUOTA_BYTES)
        self.assertEqual(payload["disabledPermissions"], [])
        self.assertEqual(payload["secrets"], ["correct horse 1"])
        self.assertNotIn("imapAuthenticate", payload["disabledPermissions"])
