import io
import unittest
from decimal import Decimal
from unittest.mock import patch
from uuid import UUID

from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.deps import current_user
from app.documents import router as documents_router
from app.invoices import router as invoices_router
from app.models import (
    AuditEvent,
    ComplianceFlag,
    Document,
    Invoice,
    Membership,
    Organization,
    User,
)
from app.rules_engine import _is_valid_gstin, evaluate_invoice, seed_rules


class RulesEngineTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.session_factory = sessionmaker(bind=self.engine)
        self.db = self.session_factory()
        self.user = User(email="owner@example.com", password_hash="hash")
        self.org = Organization(name="Test organization")
        self.db.add_all([self.user, self.org])
        self.db.flush()
        self.db.add(
            Membership(
                user_id=self.user.id,
                org_id=self.org.id,
                role="owner",
                status="active",
            )
        )
        self.document = Document(
            org_id=self.org.id,
            uploaded_by=self.user.id,
            filename="invoice.jpg",
            mime_type="image/jpeg",
            size_bytes=100,
            sha256="a" * 64,
        )
        self.db.add(self.document)
        self.db.flush()
        self.invoice = Invoice(
            document_id=self.document.id,
            org_id=self.org.id,
            vendor_name="Acme",
            vendor_gstin="27AAPFU0939F1ZV",
            invoice_no="INV-1",
            invoice_date="2026-01-01",
            taxable=Decimal("100.00"),
            cgst=Decimal("9.00"),
            sgst=Decimal("9.00"),
            igst=Decimal("0.00"),
            total=Decimal("118.00"),
            confidence_json="{}",
            status="pending_review",
        )
        self.db.add(self.invoice)
        self.db.flush()
        seed_rules(self.db)
        self.db.commit()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(self.engine)
        self.engine.dispose()

    def test_gstin_checksum_accepts_valid_and_rejects_changed_check_digit(self):
        self.assertTrue(_is_valid_gstin("27AAPFU0939F1ZV"))
        self.assertFalse(_is_valid_gstin("27AAPFU0939F1ZA"))
        self.assertFalse(_is_valid_gstin("27aapfu0939f1zv"))

    def test_tax_mismatch_uses_decimal_rounding_tolerance(self):
        self.invoice.total = Decimal("119.00")
        flags_at_tolerance = evaluate_invoice(self.db, self.invoice, self.user.id)
        self.assertNotIn(
            "GST-002", {flag.rule_id for flag in flags_at_tolerance}
        )

        self.invoice.total = Decimal("119.01")
        flags_over_tolerance = evaluate_invoice(self.db, self.invoice, self.user.id)
        mismatch = next(
            flag for flag in flags_over_tolerance if flag.rule_id == "GST-002"
        )
        self.assertEqual(mismatch.amount_at_risk, Decimal("1.01"))

    def test_conflicting_tax_split_risk_is_igst(self):
        self.invoice.cgst = Decimal("9.00")
        self.invoice.sgst = Decimal("0.00")
        self.invoice.igst = Decimal("5.00")
        self.invoice.total = Decimal("114.00")

        flags = evaluate_invoice(self.db, self.invoice, self.user.id)
        conflict = next(flag for flag in flags if flag.rule_id == "GST-003")

        self.assertEqual(conflict.amount_at_risk, Decimal("5.00"))

    def test_evaluation_emits_rule_citations_and_replaces_open_flags(self):
        self.invoice.vendor_gstin = "27AAPFU0939F1ZA"
        self.invoice.total = Decimal("60000.00")
        self.db.flush()

        first_flags = evaluate_invoice(self.db, self.invoice, self.user.id)
        self.db.commit()
        first_ids = {flag.id for flag in first_flags}

        self.assertEqual(
            {flag.rule_id for flag in first_flags},
            {"GST-001", "GST-002", "EWAY-001"},
        )
        self.assertTrue(all(flag.rule_version == "2026.1" for flag in first_flags))
        self.assertEqual(
            next(flag for flag in first_flags if flag.rule_id == "GST-002").amount_at_risk,
            Decimal("59882.00"),
        )
        first_audit_count = (
            self.db.query(AuditEvent)
            .filter_by(action="invoice.evaluated", entity_id=self.invoice.id)
            .count()
        )

        second_flags = evaluate_invoice(self.db, self.invoice, self.user.id)
        self.db.commit()
        open_flags = (
            self.db.query(ComplianceFlag)
            .filter_by(invoice_id=self.invoice.id, status="open")
            .all()
        )

        self.assertEqual(len(open_flags), len(second_flags))
        self.assertFalse(first_ids.intersection({flag.id for flag in open_flags}))
        self.assertEqual(
            self.db.query(AuditEvent)
            .filter_by(action="invoice.evaluated", entity_id=self.invoice.id)
            .count(),
            first_audit_count + 1,
        )
        latest_event = (
            self.db.query(AuditEvent)
            .filter_by(action="invoice.evaluated", entity_id=self.invoice.id)
            .order_by(AuditEvent.created_at.desc())
            .first()
        )
        self.assertEqual(
            len(latest_event.metadata_json["cleared_open_flags"]),
            len(first_flags),
        )

    def test_duplicate_rule_is_scoped_to_organization(self):
        duplicate = Invoice(
            document_id=self.document.id,
            org_id=self.org.id,
            vendor_name="Acme",
            vendor_gstin="27AAPFU0939F1ZV",
            invoice_no="inv-1",
            taxable=Decimal("100.00"),
            cgst=Decimal("9.00"),
            sgst=Decimal("9.00"),
            igst=Decimal("0.00"),
            total=Decimal("118.00"),
            confidence_json="{}",
            status="pending_review",
        )
        self.db.add(duplicate)
        self.db.flush()

        flags = evaluate_invoice(self.db, self.invoice, self.user.id)

        self.assertIn("DUP-001", {flag.rule_id for flag in flags})
        duplicate_flag = next(flag for flag in flags if flag.rule_id == "DUP-001")
        self.assertEqual(duplicate_flag.amount_at_risk, Decimal("18.00"))

    def test_audit_events_cannot_be_updated_or_deleted(self):
        audit_event = AuditEvent(
            org_id=self.org.id,
            actor_user_id=self.user.id,
            entity_type="invoice",
            entity_id=self.invoice.id,
            action="invoice.evaluated",
            metadata_json={},
        )
        self.db.add(audit_event)
        self.db.commit()

        audit_event.action = "invoice.changed"
        with self.assertRaisesRegex(ValueError, "append-only"):
            self.db.flush()
        self.db.rollback()

        persisted = self.db.get(AuditEvent, audit_event.id)
        self.assertIsNotNone(persisted)
        self.db.delete(persisted)
        with self.assertRaisesRegex(ValueError, "append-only"):
            self.db.flush()
        self.db.rollback()


class InvoiceApiTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.session_factory = sessionmaker(bind=self.engine)
        self.db: Session = self.session_factory()
        self.user = User(email="owner@example.com", password_hash="hash")
        self.org = Organization(name="API test organization")
        self.db.add_all([self.user, self.org])
        self.db.flush()
        self.db.add(
            Membership(
                user_id=self.user.id,
                org_id=self.org.id,
                role="owner",
                status="active",
            )
        )
        self.document = Document(
            org_id=self.org.id,
            uploaded_by=self.user.id,
            filename="api-invoice.jpg",
            mime_type="image/jpeg",
            size_bytes=100,
            sha256="b" * 64,
        )
        self.db.add(self.document)
        self.db.flush()
        self.invoice = Invoice(
            document_id=self.document.id,
            org_id=self.org.id,
            vendor_name="Acme",
            vendor_gstin="27AAPFU0939F1ZV",
            invoice_no="INV-1",
            invoice_date="2026-01-01",
            taxable=Decimal("100.00"),
            cgst=Decimal("9.00"),
            sgst=Decimal("9.00"),
            igst=Decimal("0.00"),
            total=Decimal("118.00"),
            confidence_json="{}",
            status="pending_review",
        )
        self.db.add(self.invoice)
        seed_rules(self.db)
        self.db.commit()

        app = FastAPI()
        app.include_router(invoices_router)
        app.include_router(documents_router)

        def override_db():
            yield self.db

        app.dependency_overrides[get_db] = override_db
        app.dependency_overrides[current_user] = lambda: self.user
        self.client = TestClient(app)

    def tearDown(self):
        self.client.close()
        self.db.close()
        Base.metadata.drop_all(self.engine)
        self.engine.dispose()

    def test_list_detail_and_confirm_invoice(self):
        self.invoice.vendor_gstin = "invalid"
        evaluate_invoice(self.db, self.invoice, self.user.id)
        self.db.commit()
        list_response = self.client.get(
            "/invoices", params={"org_id": str(self.org.id)}
        )
        self.assertEqual(list_response.status_code, 200)
        list_item = list_response.json()[0]
        self.assertEqual(list_item["id"], str(self.invoice.id))
        self.assertEqual(list_item["document_id"], str(self.document.id))
        self.assertEqual(list_item["total_amount_at_risk"], "18.00")
        self.assertEqual(list_item["open_flags_count"], 1)

        detail_response = self.client.get(
            f"/invoices/{self.invoice.id}", params={"org_id": str(self.org.id)}
        )
        self.assertEqual(detail_response.status_code, 200)
        detail = detail_response.json()
        self.assertEqual(detail["id"], str(self.invoice.id))
        self.assertEqual(detail["document_id"], str(self.document.id))
        self.assertEqual(detail["document"]["filename"], "api-invoice.jpg")
        self.assertIsNone(detail["document_url"])
        self.assertEqual(detail["flags"][0]["rule_id"], "GST-001")
        self.assertEqual(detail["flags"][0]["org_id"], str(self.org.id))
        self.assertEqual(detail["flags"][0]["invoice_id"], str(self.invoice.id))

        confirm_response = self.client.patch(
            f"/invoices/{self.invoice.id}/confirm",
            params={"org_id": str(self.org.id)},
            json={
                "vendor_name": "Acme Ltd",
                "vendor_gstin": "27AAPFU0939F1ZV",
                "invoice_no": "INV-1",
                "invoice_date": "2026-01-01",
                "taxable": "100.00",
                "cgst": "9.00",
                "sgst": "9.00",
                "igst": "0.00",
                "total": "118.00",
            },
        )
        self.assertEqual(confirm_response.status_code, 200)
        self.assertEqual(confirm_response.json()["status"], "confirmed")
        self.assertEqual(confirm_response.json()["flags"], [])
        self.assertEqual(
            self.db.query(AuditEvent)
            .filter_by(action="invoice.confirmed", entity_id=self.invoice.id)
            .count(),
            1,
        )

    def test_confirm_rejects_json_float_amounts(self):
        response = self.client.patch(
            f"/invoices/{self.invoice.id}/confirm",
            params={"org_id": str(self.org.id)},
            json={
                "vendor_name": "Acme",
                "vendor_gstin": "27AAPFU0939F1ZV",
                "invoice_no": "INV-1",
                "invoice_date": "2026-01-01",
                "taxable": 100.0,
                "cgst": "9.00",
                "sgst": "9.00",
                "igst": "0.00",
                "total": "118.00",
            },
        )

        self.assertEqual(response.status_code, 422)

    def test_confirm_rejects_invalid_gstin_checksum(self):
        response = self.client.patch(
            f"/invoices/{self.invoice.id}/confirm",
            params={"org_id": str(self.org.id)},
            json={
                "vendor_name": "Acme",
                "vendor_gstin": "27AAPFU0939F1ZA",
                "invoice_no": "INV-1",
                "invoice_date": "2026-01-01",
                "taxable": "100.00",
                "cgst": "9.00",
                "sgst": "9.00",
                "igst": "0.00",
                "total": "118.00",
            },
        )

        self.assertEqual(response.status_code, 422)
        validation_error = response.json()["detail"][0]
        self.assertEqual(validation_error["loc"], ["body", "vendor_gstin"])
        self.assertIn("correct checksum", validation_error["msg"])

    def test_upload_creates_evaluation_and_extraction_audit_events(self):
        image_bytes = io.BytesIO()
        Image.new("RGB", (20, 20), color="white").save(image_bytes, format="JPEG")
        extracted = {
            "vendor_name": "Acme",
            "vendor_gstin": "27AAPFU0939F1ZV",
            "invoice_no": "INV-UPLOAD",
            "invoice_date": "2026-01-01",
            "taxable": Decimal("100.00"),
            "cgst": Decimal("9.00"),
            "sgst": Decimal("9.00"),
            "igst": Decimal("0.00"),
            "total": Decimal("118.00"),
            "confidence": {},
        }

        with patch("app.documents.extract_invoice", return_value=extracted):
            response = self.client.post(
                "/documents/upload",
                params={"org_id": str(self.org.id)},
                files={
                    "file": (
                        "new-invoice.jpg",
                        image_bytes.getvalue(),
                        "image/jpeg",
                    )
                },
            )

        self.assertEqual(response.status_code, 200, response.text)
        invoice_id = response.json()["invoice_id"]
        actions = {
            event.action
            for event in self.db.query(AuditEvent)
            .filter_by(entity_id=UUID(invoice_id))
            .all()
        }
        self.assertEqual(
            actions,
            {"invoice.evaluated", "invoice.extracted"},
        )

    def test_reviewer_can_read_but_cannot_confirm_invoice(self):
        membership = self.db.query(Membership).filter_by(
            user_id=self.user.id, org_id=self.org.id
        ).one()
        membership.role = "reviewer"
        self.db.commit()

        list_response = self.client.get(
            "/invoices", params={"org_id": str(self.org.id)}
        )
        confirm_response = self.client.patch(
            f"/invoices/{self.invoice.id}/confirm",
            params={"org_id": str(self.org.id)},
            json={
                "vendor_name": "Acme",
                "vendor_gstin": "27AAPFU0939F1ZV",
                "invoice_no": "INV-1",
                "invoice_date": "2026-01-01",
                "taxable": "100.00",
                "cgst": "9.00",
                "sgst": "9.00",
                "igst": "0.00",
                "total": "118.00",
            },
        )

        self.assertEqual(list_response.status_code, 200)
        self.assertEqual(confirm_response.status_code, 403)


if __name__ == "__main__":
    unittest.main()
