import unittest

from payment_service.fields import classify

PERSON = {
    "mailbox": "alex@aelo.email",
    "givenName": "Alex",
    "surname": "Martin",
    "phone": "+15551234567",
    "restorationMailbox": "alex@example.com",
    "billing": "annual",
    "password": "correct horse 1",
}


class FieldsTest(unittest.TestCase):
    def test_accepts_a_new_plus_mailbox(self) -> None:
        person, error = classify(PERSON)
        self.assertIsNone(error)
        assert person is not None
        self.assertEqual(person.mailbox, "alex@aelo.email")
        self.assertEqual(person.restoration_mailbox, "alex@example.com")
        self.assertEqual(person.password, "correct horse 1")

    def test_rejects_a_short_name(self) -> None:
        body = {**PERSON, "givenName": " "}
        _person, error = classify(body)
        self.assertEqual(error, "invalid_name")

    def test_rejects_a_phone_without_a_country_code(self) -> None:
        _person, error = classify({**PERSON, "phone": "5551234567"})
        self.assertEqual(error, "invalid_phone")

    def test_rejects_a_restoration_mailbox_on_aelo(self) -> None:
        _person, error = classify({**PERSON, "restorationMailbox": "backup@aelomail.com"})
        self.assertEqual(error, "invalid_restoration")

    def test_rejects_the_same_address_as_restoration(self) -> None:
        _person, error = classify({**PERSON, "restorationMailbox": "Alex@aelo.email"})
        self.assertEqual(error, "invalid_restoration")

    def test_rejects_a_role_address(self) -> None:
        _person, error = classify({**PERSON, "mailbox": "info@aelo.email"})
        self.assertEqual(error, "reserved_local_part")

    def test_rejects_a_weak_password(self) -> None:
        _person, error = classify({**PERSON, "password": "short"})
        self.assertEqual(error, "invalid_password")
