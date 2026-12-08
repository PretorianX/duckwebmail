import unittest

from signup_service.reserved_localparts import NAMES, collapsed_names, is_reserved_local_part

RFC_2142 = (
    "postmaster",
    "hostmaster",
    "usenet",
    "news",
    "webmaster",
    "www",
    "uucp",
    "ftp",
    "abuse",
    "noc",
    "security",
)
BUSINESS = (
    "info",
    "sales",
    "support",
    "admin",
    "billing",
    "hr",
    "legal",
    "privacy",
    "contact",
    "hello",
    "office",
    "marketing",
    "jobs",
    "accounts",
    "newsletter",
    "noreply",
)
PERSONAL = ("alex", "maria", "john.doe", "sam-lee", "taylor92", "allen", "italy", "prince", "aelo")


class ReservedLocalPartsTest(unittest.TestCase):
    def test_rfc_and_mailer_daemon_are_named(self):
        named = set(NAMES)
        for name in RFC_2142:
            self.assertIn(name, named)
        self.assertIn("mailer-daemon", named)

    def test_role_addresses_are_reserved(self):
        for name in RFC_2142 + BUSINESS + ("no-reply", "do-not-reply", "mailer-daemon", "post.master"):
            self.assertTrue(is_reserved_local_part(name), name)
            self.assertTrue(is_reserved_local_part(name.upper()), name)

    def test_numbered_and_tagged_copies_are_reserved(self):
        for name in ("info2", "sales1", "admin+me", "support+eu", "info.desk", "alex.sales"):
            self.assertTrue(is_reserved_local_part(name), name)

    def test_personal_names_are_open(self):
        for name in PERSONAL:
            self.assertFalse(is_reserved_local_part(name), name)

    def test_collapsed_names_are_unique(self):
        self.assertEqual(len(collapsed_names()), len(set(collapsed_names())))


if __name__ == "__main__":
    unittest.main()
