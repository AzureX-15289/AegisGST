import unittest
from decimal import Decimal

from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.ca import router as ca_router
from app.db import Base, get_db
from app.deps import current_user
from app.ledger import calculate_credit_readiness_score, router as ledger_router
from app.models import (
    AuditEvent,
    ComplianceFlag,
    Document,
    Invoice,
    Membership,
    Organization,
    RuleLibrary,
    Supplier,
    SupplierDispute,
    TrustScore,
    User,
)
from app.supplier_disputes import SupplierDisputeRequest, router as dispute_router
from app.rules_engine import seed_rules


class CaFirewallTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.session_factory = sessionmaker(bind=self.engine)
        self.db: Session = self.session_factory()
        self.owner = User(
            email="owner@example.com",
            password_hash="hash",
            account_type="client",
        )
        self.ca = User(
            email="ca@example.com",
            password_hash="hash",
            account_type="ca",
            ca_code="CA-CA@E-4829",
        )
        self.org = Organization(name="Client organization")
        self.db.add_all([self.owner, self.ca, self.org])
        self.db.flush()
        self.db.add_all(
            [
                Membership(
                    user_id=self.owner.id,
                    org_id=self.org.id,
                    role="owner",
                    status="active",
                ),
                Membership(
                    user_id=self.ca.id,
                    org_id=self.org.id,
                    role="ca_viewer",
                    status="active",
                ),
            ]
        )
        seed_rules(self.db)
        self.invoice = self._add_invoice()
        self.db.commit()
        self.current_user = self.owner

        app = FastAPI()
        app.include_router(ca_router)
        app.include_router(ledger_router)
        app.include_router(dispute_router)

        def override_db():
            yield self.db

        app.dependency_overrides[get_db] = override_db
        app.dependency_overrides[current_user] = lambda: self.current_user
        self.client = TestClient(app)

    def tearDown(self):
        self.client.close()
        self.db.close()
        Base.metadata.drop_all(self.engine)
        self.engine.dispose()

    def _add_invoice(self) -> Invoice:
        document = Document(
            org_id=self.org.id,
            uploaded_by=self.owner.id,
            filename="invoice.jpg",
            mime_type="image/jpeg",
            size_bytes=100,
            sha256="d" * 64,
        )
        self.db.add(document)
        self.db.flush()
        invoice = Invoice(
            document_id=document.id,
            org_id=self.org.id,
            vendor_name="Acme Supplier",
            vendor_gstin="27AAPFU0939F1ZV",
            invoice_no="INV-100",
            total=Decimal("1180.00"),
            status="confirmed",
        )
        self.db.add(invoice)
        self.db.flush()
        rule = self.db.get(RuleLibrary, "RECON-001")
        self.db.add(
            ComplianceFlag(
                org_id=self.org.id,
                invoice_id=invoice.id,
                rule_id=rule.id,
                rule_version=rule.version,
                category=rule.category,
                amount_at_risk=Decimal("180.00"),
                explanation="Tax details need supplier confirmation.",
                status="open",
            )
        )
        self.db.add(
            Supplier(
                gstin="27AAPFU0939F1ZV",
                legal_name="Acme Supplier",
            )
        )
        self.db.add(
            TrustScore(
                gstin="27AAPFU0939F1ZV",
                score=82,
                mismatch_count=1,
                delayed_filings=0,
                businesses_affected=1,
            )
        )
        return invoice

    def test_ca_summary_is_sanitized_and_pack_is_audited(self):
        self.current_user = self.ca

        response = self.client.get(f"/ca/clients/{self.org.id}/summary")

        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        self.assertEqual(payload["total_at_risk"], "180.00")
        self.assertEqual(payload["flags"][0]["rule_id"], "RECON-001")
        self.assertNotIn("document_id", response.text)
        self.assertNotIn("document_url", response.text)
        self.assertNotIn("raw_ocr", response.text)

        pack_response = self.client.post(f"/ca/clients/{self.org.id}/pack")

        self.assertEqual(pack_response.status_code, 200, pack_response.text)
        self.assertEqual(pack_response.headers["content-type"], "application/pdf")
        self.assertTrue(pack_response.content.startswith(b"%PDF"))
        self.assertEqual(
            self.db.query(AuditEvent)
            .filter_by(org_id=self.org.id, action="ca.pack_downloaded")
            .count(),
            1,
        )

    def test_ca_accounts_cannot_call_client_ledger_endpoints(self):
        self.current_user = self.ca
        response = self.client.get("/leak-ledger", params={"org_id": str(self.org.id)})
        self.assertEqual(response.status_code, 403)

    def test_owner_can_assign_and_revoke_ca_by_code(self):
        response = self.client.post(
            f"/orgs/{self.org.id}/assign-ca",
            json={"identifier": self.ca.ca_code},
        )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["status"], "assigned")
        revoke_response = self.client.delete(
            f"/orgs/{self.org.id}/assign-ca/{self.ca.id}"
        )
        self.assertEqual(revoke_response.status_code, 200, revoke_response.text)
        self.assertEqual(
            self.db.query(Membership)
            .filter_by(user_id=self.ca.id, org_id=self.org.id)
            .one()
            .status,
            "revoked",
        )

    def test_supplier_dispute_is_a_manual_draft_and_audited(self):
        response = self.client.post(
            f"/invoices/{self.invoice.id}/supplier-disputes",
            params={"org_id": str(self.org.id)},
            json={"supplier_phone": "9876543210"},
        )

        self.assertEqual(response.status_code, 200, response.text)
        payload = response.json()
        self.assertEqual(payload["status"], "draft")
        self.assertIn("https://wa.me/919876543210?text=", payload["whatsapp_url"])
        self.assertIn("RECON-001", payload["draft_message"])
        self.assertEqual(self.db.query(SupplierDispute).count(), 1)
        self.assertEqual(
            self.db.query(SupplierDispute).one().supplier_phone,
            "+919876543210",
        )
        self.assertEqual(
            self.db.query(AuditEvent)
            .filter_by(org_id=self.org.id, action="supplier_dispute.drafted")
            .count(),
            1,
        )

    def test_supplier_dispute_phone_formats_normalize_to_e164(self):
        examples = (
            ("9876543210", "+919876543210"),
            ("09876543210", "+919876543210"),
            ("+91 98765 43210", "+919876543210"),
            ("44 1234 567890", "+441234567890"),
        )
        for supplied, expected in examples:
            with self.subTest(supplied=supplied):
                request = SupplierDisputeRequest(supplier_phone=supplied)
                self.assertEqual(request.supplier_phone, expected)

        with self.assertRaises(ValidationError):
            SupplierDisputeRequest(supplier_phone="12345")

    def test_credit_readiness_score_is_deterministic(self):
        self.assertEqual(
            calculate_credit_readiness_score(2, Decimal("20000.00")),
            72,
        )
        self.assertEqual(
            calculate_credit_readiness_score(0, Decimal("0.00")),
            100,
        )


if __name__ == "__main__":
    unittest.main()
