import unittest

from pydantic import ValidationError

from app.schemas import SignupRequest
from app.security import verify_password


class AuthValidationTests(unittest.TestCase):
    def test_signup_rejects_blank_organization_name(self):
        with self.assertRaises(ValidationError):
            SignupRequest(
                email="owner@example.com",
                password="AuditPass123!",
                org_name="   ",
            )

    def test_malformed_password_hash_is_not_an_internal_error(self):
        self.assertFalse(verify_password("not-an-argon2-hash", "AuditPass123!"))


if __name__ == "__main__":
    unittest.main()
