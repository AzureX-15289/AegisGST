import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.auth import router as auth_router
from app.db import Base, get_db
from app.models import AuditEvent, CaInvite, Membership, Organization, User
from app.security import hash_password, verify_password


class AuthFlowTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.session_factory = sessionmaker(bind=self.engine)
        self.db: Session = self.session_factory()
        self.org = Organization(name="Client organization")
        self.owner = User(
            email="owner@example.com",
            password_hash=hash_password("OwnerPass123!"),
            account_type="client",
        )
        self.db.add_all([self.org, self.owner])
        self.db.flush()
        self.db.add(
            Membership(
                user_id=self.owner.id,
                org_id=self.org.id,
                role="owner",
                status="active",
            )
        )
        self.db.add(
            CaInvite(
                org_id=self.org.id,
                ca_email="new.ca@example.com",
                invite_code="AEGIS-8412",
                invited_by=self.owner.id,
                status="pending",
            )
        )
        self.db.commit()

        app = FastAPI()
        app.include_router(auth_router)

        def override_db():
            yield self.db

        app.dependency_overrides[get_db] = override_db
        self.client = TestClient(app)

    def tearDown(self):
        self.client.close()
        self.db.close()
        Base.metadata.drop_all(self.engine)
        self.engine.dispose()

    def test_ca_signup_links_pending_invites_without_creating_a_personal_org(self):
        signup = self.client.post(
            "/auth/signup",
            json={
                "email": "new.ca@example.com",
                "password": "CAAccountPass123!",
                "account_type": "ca",
            },
        )

        self.assertEqual(signup.status_code, 200, signup.text)
        ca_user = self.db.query(User).filter_by(email="new.ca@example.com").one()
        self.assertEqual(ca_user.account_type, "ca")
        self.assertRegex(ca_user.ca_code, r"^CA-NEWC-\d{4}$")
        self.assertEqual(
            self.db.query(Membership).filter_by(user_id=ca_user.id).count(),
            1,
        )
        self.assertEqual(
            self.db.query(CaInvite).filter_by(invite_code="AEGIS-8412").one().status,
            "accepted",
        )

        me = self.client.get("/auth/me")
        self.assertEqual(me.status_code, 200, me.text)
        self.assertEqual(me.json()["user"]["account_type"], "ca")
        self.assertEqual(me.json()["user"]["ca_code"], ca_user.ca_code)
        mismatch = self.client.post(
            "/auth/login",
            json={
                "email": "new.ca@example.com",
                "password": "CAAccountPass123!",
                "expected_account_type": "client",
            },
        )
        self.assertEqual(mismatch.status_code, 403)

    def test_demo_reset_code_is_single_use_and_updates_argon2_password(self):
        user = User(
            email="reset@example.com",
            password_hash=hash_password("InitialPass123!"),
            account_type="client",
        )
        self.db.add(user)
        self.db.commit()

        forgot = self.client.post(
            "/auth/forgot-password",
            json={"email": "reset@example.com"},
        )
        self.assertEqual(forgot.status_code, 200, forgot.text)
        code = forgot.json()["demo_reset_code"]
        self.assertRegex(code, r"^\d{6}$")

        reset = self.client.post(
            "/auth/reset-password",
            json={
                "email": "reset@example.com",
                "reset_code": code,
                "new_password": "ReplacementPass123!",
            },
        )
        self.assertEqual(reset.status_code, 200, reset.text)
        self.assertTrue(
            verify_password(user.password_hash, "ReplacementPass123!")
        )
        repeated = self.client.post(
            "/auth/reset-password",
            json={
                "email": "reset@example.com",
                "reset_code": code,
                "new_password": "AnotherPass123!",
            },
        )
        self.assertEqual(repeated.status_code, 400)
        self.assertEqual(
            self.db.query(AuditEvent)
            .filter_by(action="auth.password_reset_completed", org_id=None)
            .count(),
            1,
        )

    def test_ca_login_links_pending_invites_for_existing_accounts(self):
        ca_user = User(
            email="existing.ca@example.com",
            password_hash=hash_password("CAAccountPass123!"),
            account_type="ca",
        )
        self.db.add(ca_user)
        self.db.flush()
        self.db.add(
            CaInvite(
                org_id=self.org.id,
                ca_email=ca_user.email,
                invite_code="AEGIS-7251",
                invited_by=self.owner.id,
                status="pending",
            )
        )
        self.db.commit()

        login = self.client.post(
            "/auth/login",
            json={
                "email": ca_user.email,
                "password": "CAAccountPass123!",
                "expected_account_type": "ca",
            },
        )

        self.assertEqual(login.status_code, 200, login.text)
        membership = self.db.query(Membership).filter_by(
            user_id=ca_user.id, org_id=self.org.id
        ).one()
        self.assertEqual(membership.role, "ca_viewer")
        self.assertEqual(membership.status, "active")
        self.assertEqual(
            self.db.query(CaInvite)
            .filter_by(invite_code="AEGIS-7251")
            .one()
            .status,
            "accepted",
        )

    def test_profile_and_change_password_are_audited_for_unassigned_ca(self):
        ca_user = User(
            email="profile.ca@example.com",
            password_hash=hash_password("InitialPass123!"),
            account_type="ca",
        )
        self.db.add(ca_user)
        self.db.commit()
        self.client.post(
            "/auth/login",
            json={
                "email": ca_user.email,
                "password": "InitialPass123!",
                "expected_account_type": "ca",
            },
        )

        profile = self.client.patch("/auth/profile", json={"locale": "hi"})
        self.assertEqual(profile.status_code, 200, profile.text)
        self.assertEqual(profile.json()["locale"], "hi")

        changed = self.client.post(
            "/auth/change-password",
            json={
                "current_password": "InitialPass123!",
                "new_password": "UpdatedPass123!",
            },
        )
        self.assertEqual(changed.status_code, 200, changed.text)
        self.assertTrue(
            verify_password(ca_user.password_hash, "UpdatedPass123!")
        )
        self.assertEqual(
            self.db.query(AuditEvent)
            .filter_by(action="auth.password_changed", org_id=None)
            .count(),
            1,
        )

    def test_login_limit_is_scoped_to_ip_and_normalized_email(self):
        with patch("app.auth.verify_password", return_value=False):
            for _ in range(15):
                response = self.client.post(
                    "/auth/login",
                    json={
                        "email": "OWNER@example.com",
                        "password": "wrong-password",
                    },
                )
                self.assertEqual(response.status_code, 401, response.text)

            blocked = self.client.post(
                "/auth/login",
                json={
                    "email": "owner@example.com",
                    "password": "wrong-password",
                },
            )
            self.assertEqual(blocked.status_code, 429, blocked.text)
            self.assertIn("Retry-After", blocked.headers)

            another_account = self.client.post(
                "/auth/login",
                json={
                    "email": "another@example.com",
                    "password": "wrong-password",
                },
            )
            self.assertEqual(another_account.status_code, 401)


if __name__ == "__main__":
    unittest.main()
