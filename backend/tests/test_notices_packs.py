import unittest
from datetime import date
from decimal import Decimal
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.deps import current_user
from app.ledger import router as ledger_router
from app.models import (
    AuditEvent,
    AuditPack,
    ComplianceFlag,
    Document,
    Invoice,
    Membership,
    Notice,
    Organization,
    RuleLibrary,
    Supplier,
    TrustScore,
    User,
)
from app.notices import router as notices_router
from app.packs import router as packs_router
from app.rules_engine import seed_rules


class NoticeAndAuditPackApiTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(self.engine)
        self.session_factory = sessionmaker(bind=self.engine)
        self.db: Session = self.session_factory()
        self.user = User(
            email="accountant@example.com",
            password_hash="hash",
            locale="hi",
        )
        self.org = Organization(name="Primary organization")
        self.other_org = Organization(name="Other organization")
        self.db.add_all([self.user, self.org, self.other_org])
        self.db.flush()
        self.db.add_all(
            [
                Membership(
                    user_id=self.user.id,
                    org_id=self.org.id,
                    role="accountant",
                    status="active",
                ),
                Membership(
                    user_id=self.user.id,
                    org_id=self.other_org.id,
                    role="owner",
                    status="active",
                ),
            ]
        )
        seed_rules(self.db)
        self.db.commit()

        app = FastAPI()
        app.include_router(notices_router)
        app.include_router(packs_router)
        app.include_router(ledger_router)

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

    @property
    def org_id(self) -> str:
        return str(self.org.id)

    def _add_invoice_and_flag(
        self,
        org: Organization,
        invoice_no: str,
        amount_at_risk: Decimal,
    ) -> Invoice:
        document = Document(
            org_id=org.id,
            uploaded_by=self.user.id,
            filename=f"{invoice_no}.jpg",
            mime_type="image/jpeg",
            size_bytes=100,
            sha256=(invoice_no.encode().hex() * 64)[:64],
        )
        self.db.add(document)
        self.db.flush()
        invoice = Invoice(
            document_id=document.id,
            org_id=org.id,
            vendor_name="Supplier",
            vendor_gstin="27AAPFU0939F1ZV",
            invoice_no=invoice_no,
            taxable=Decimal("100.00"),
            cgst=Decimal("9.00"),
            sgst=Decimal("9.00"),
            igst=Decimal("0.00"),
            total=Decimal("118.00"),
            status="pending_review",
        )
        self.db.add(invoice)
        self.db.flush()
        rule = self.db.get(RuleLibrary, "RECON-001")
        self.db.add(
            ComplianceFlag(
                org_id=org.id,
                invoice_id=invoice.id,
                rule_id=rule.id,
                rule_version=rule.version,
                category=rule.category,
                amount_at_risk=amount_at_risk,
                explanation="Supplier invoice is missing from GSTR-2B.",
                status="open",
            )
        )
        return invoice

    def test_notice_upload_list_and_approve_are_audited(self):
        extracted = {
            "notice_type": "ASMT-10",
            "reference_no": "REF-2026-01",
            "due_date": date(2026, 8, 15),
            "amount_demanded": Decimal("1250.50"),
            "plain_explanation": "A tax return needs clarification.",
            "draft_reply": "We are reviewing the notice.",
        }
        with patch("app.notices.extract_notice", return_value=extracted) as extract:
            response = self.client.post(
                "/notices/upload",
                params={"org_id": self.org_id},
                files={"file": ("notice.pdf", b"%PDF-1.7\nnotice", "application/pdf")},
            )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["amount_demanded"], "1250.50")
        self.assertEqual(response.json()["status"], "open")
        extract.assert_called_once()
        self.assertEqual(extract.call_args.args[2], "hi")

        notice_id = response.json()["id"]
        list_response = self.client.get("/notices", params={"org_id": self.org_id})
        self.assertEqual(list_response.status_code, 200, list_response.text)
        self.assertEqual(list_response.json()[0]["id"], notice_id)

        approve_response = self.client.patch(
            f"/notices/{notice_id}/approve",
            params={"org_id": self.org_id},
            json={"draft_reply": "Updated reply for human review."},
        )
        self.assertEqual(approve_response.status_code, 200, approve_response.text)
        self.assertEqual(approve_response.json()["status"], "approved")
        self.assertEqual(
            approve_response.json()["draft_reply"],
            "Updated reply for human review.",
        )
        self.assertEqual(
            self.db.query(AuditEvent)
            .filter_by(org_id=self.org.id, action="notice.triaged")
            .count(),
            1,
        )

    def test_notice_upload_uses_cached_extraction_without_calling_gemini(self):
        extracted = {
            "notice_type": "DRC-01",
            "reference_no": "CACHED-REF",
            "due_date": date(2026, 8, 15),
            "amount_demanded": Decimal("800.00"),
            "plain_explanation": "Cached explanation.",
            "draft_reply": "Cached draft.",
        }
        with (
            patch("app.notices.get_cached_notice", return_value=extracted),
            patch("app.notices.extract_notice") as extract,
        ):
            response = self.client.post(
                "/notices/upload",
                params={"org_id": self.org_id},
                files={"file": ("notice.pdf", b"%PDF-1.7\nnotice", "application/pdf")},
            )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["reference_no"], "CACHED-REF")
        extract.assert_not_called()
        triage_audit = (
            self.db.query(AuditEvent)
            .filter_by(org_id=self.org.id, action="notice.triaged")
            .one()
        )
        self.assertEqual(triage_audit.metadata_json["locale"], "hi")

    def test_notice_upload_rejects_unsupported_file_types(self):
        response = self.client.post(
            "/notices/upload",
            params={"org_id": self.org_id},
            files={"file": ("notice.txt", b"notice", "text/plain")},
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.db.query(Notice).count(), 0)

    def test_notice_approval_without_body_keeps_generated_draft(self):
        notice = Notice(
            org_id=self.org.id,
            notice_type="DRC-01",
            amount_demanded=Decimal("0.00"),
            plain_explanation="Review this notice.",
            draft_reply="Original generated draft.",
            status="open",
        )
        self.db.add(notice)
        self.db.commit()

        response = self.client.patch(
            f"/notices/{notice.id}/approve",
            params={"org_id": self.org_id},
        )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["draft_reply"], "Original generated draft.")
        self.assertEqual(response.json()["status"], "approved")

    def test_audit_pack_pdf_persists_pack_and_audit_event(self):
        self._add_invoice_and_flag(self.org, "INV-1", Decimal("18.00"))
        self.db.add(Supplier(gstin="27AAPFU0939F1ZV", legal_name="Supplier"))
        self.db.add(
            TrustScore(
                gstin="27AAPFU0939F1ZV",
                score=84,
                mismatch_count=1,
                delayed_filings=0,
                businesses_affected=2,
            )
        )
        self.db.commit()

        response = self.client.post(
            "/packs/generate",
            params={"org_id": self.org_id},
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.headers["content-type"], "application/pdf")
        self.assertTrue(response.content.startswith(b"%PDF-"))

        pack = self.db.query(AuditPack).filter_by(org_id=self.org.id).one()
        self.assertEqual(pack.total_at_risk, Decimal("18.00"))
        self.assertEqual(pack.open_flags_count, 1)
        audit_event = (
            self.db.query(AuditEvent)
            .filter_by(org_id=self.org.id, action="pack.generated")
            .one()
        )
        self.assertEqual(audit_event.entity_id, pack.id)

    def test_accountant_overview_sorts_member_organizations_by_risk(self):
        self._add_invoice_and_flag(self.org, "INV-1", Decimal("18.00"))
        self._add_invoice_and_flag(self.other_org, "INV-2", Decimal("42.00"))
        self.db.commit()

        response = self.client.get("/accountant/overview")
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(
            [item["org_id"] for item in response.json()],
            [str(self.other_org.id), str(self.org.id)],
        )
        self.assertEqual(
            [item["total_at_risk"] for item in response.json()],
            ["42.00", "18.00"],
        )
        self.assertEqual(
            [item["open_flags_count"] for item in response.json()],
            [1, 1],
        )
        self.assertEqual(
            [item["pending_invoices_count"] for item in response.json()],
            [1, 1],
        )


if __name__ == "__main__":
    unittest.main()
