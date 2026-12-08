import unittest

from signup_service.free_access import FREE_DISABLED_PERMISSIONS
from signup_service.signup import FREE_QUOTA_BYTES, AddressTaken, MailboxNotCreated
from signup_service.stalwart import StalwartDirectory


class StalwartDirectoryTest(unittest.TestCase):
    def test_posts_a_user_principal_with_the_password_and_free_quota(self):
        seen = {}

        def post(path, payload):
            seen["path"] = path
            seen["payload"] = payload
            return 200, b'{"id":"1"}'

        StalwartDirectory(post).create_mailbox("alex@aelo.email", "River-stone-1")
        self.assertEqual(seen["path"], "/api/principal")
        self.assertEqual(seen["payload"]["type"], "individual")
        self.assertEqual(seen["payload"]["name"], "alex@aelo.email")
        self.assertEqual(seen["payload"]["secrets"], ["River-stone-1"])
        self.assertEqual(seen["payload"]["emails"], ["alex@aelo.email"])
        self.assertEqual(seen["payload"]["roles"], ["user"])
        self.assertEqual(seen["payload"]["enabledPermissions"], ["authenticate"])
        self.assertEqual(seen["payload"]["disabledPermissions"], list(FREE_DISABLED_PERMISSIONS))
        self.assertIn("imapAuthenticate", seen["payload"]["disabledPermissions"])
        self.assertIn("pop3Authenticate", seen["payload"]["disabledPermissions"])
        self.assertIn("sieveAuthenticate", seen["payload"]["disabledPermissions"])
        self.assertIn("davCalGet", seen["payload"]["disabledPermissions"])
        self.assertNotIn("emailSend", seen["payload"]["disabledPermissions"])
        self.assertNotIn("jmapEmailGet", seen["payload"]["disabledPermissions"])
        self.assertNotIn("authenticate", seen["payload"]["disabledPermissions"])
        self.assertEqual(seen["payload"]["quota"], FREE_QUOTA_BYTES)

    def test_maps_a_duplicate_to_address_taken(self):
        directory = StalwartDirectory(lambda _path, _payload: (409, b"already exists"))
        with self.assertRaises(AddressTaken):
            directory.create_mailbox("alex@aelo.email", "River-stone-1")

    def test_maps_other_refusals_to_mailbox_not_created(self):
        directory = StalwartDirectory(lambda _path, _payload: (500, b"down"))
        with self.assertRaises(MailboxNotCreated):
            directory.create_mailbox("alex@aelo.email", "River-stone-1")


if __name__ == "__main__":
    unittest.main()
