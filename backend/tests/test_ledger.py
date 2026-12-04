import unittest
from decimal import Decimal

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.deps import current_user
from app.ledger import recalculate_supplier_trust, router as ledger_router
from app.models import (
    AuditEvent,
    ComplianceFlag,
    Document,
    Invoice,
    Membership,
    Organization,
    TrustScore,
    User,
)
from app.rules_engine import evaluate_invoice, seed_rules


class LedgerApiTests(unittest.TestCase):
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
        self.org = Organization(name="Primary organization")
        self.other_org = Organization(name="Second organization")
        self.db.add_all([self.user, self.org, self.other_org])
        self.db.flush()
        self.db.add(
            Membership(
                user_id=self.user.id,
                org_id=self.org.id,
                role="owner",
                status="active",
            )
        )
        self.gstin = "27AAPFU0939F1ZV"
        self.matched_invoice = self._add_invoice(
            self.org, "INV-1", Decimal("100.00"), Decimal("9.00"), Decimal("9.00")
        )
        self.mismatch_invoice = self._add_invoice(
            self.org, "INV-2", Decimal("10.00"), Decimal("2.00"), Decimal("0.00")
        )
        self.missing_invoice = self._add_invoice(
            self.org, "INV-3", Decimal("20.00"), Decimal("3.00"), Decimal("0.00")
        )
        self._add_invoice(
            self.other_org, "INV-4", Decimal("1.00"), Decimal("0.18"), Decimal("0.00")
        )
        seed_rules(self.db)
        self.db.flush()
        evaluate_invoice(self.db, self.matched_invoice, self.user.id)
        self.db.commit()

        app = FastAPI()
        app.include_router(ledger_router)

        def override_db():
            yield self.db

        app.dependency_overrides[get_db] = override_db
        app.dependency_overrides[current_user] = lambda: self.user
        self.client = TestClient(app)

    def _add_invoice(
        self,
        org: Organization,
        invoice_no: str,
        taxable: Decimal,
        cgst: Decimal,
        sgst: Decimal,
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
            vendor_name="Acme Supplier",
            vendor_gstin=self.gstin,
            invoice_no=invoice_no,
            taxable=taxable,
            cgst=cgst,
            sgst=sgst,
            igst=Decimal("0.00"),
            total=taxable + cgst + sgst,
            confidence_json="{}",
            status="pending_review",
        )
        self.db.add(invoice)
        self.db.flush()
        return invoice

    def tearDown(self):
        self.client.close()
        self.db.close()
        Base.metadata.drop_all(self.engine)
        self.engine.dispose()

    @property
    def org_id(self) -> str:
        return str(self.org.id)

    def _reconcile(self, content: str):
        return self.client.post(
            "/reconcile/gstr2b",
            params={"org_id": self.org_id},
            files={"file": ("statement.csv", content.encode(), "text/csv")},
        )

    def test_reconciliation_creates_cited_flags_and_updates_ledger_and_trust(self):
        response = self._reconcile(
            "GSTIN,Invoice No,Taxable Value,Total\n"
            f"{self.gstin.lower()},inv-1,100.00,18.00\n"
            f"{self.gstin},INV-2,10.00,0.99\n"
        )

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(
            response.json(),
            {
                "matched_count": 1,
                "missing_count": 1,
                "mismatch_count": 1,
                "new_flags_created": 2,
            },
        )
        flags = (
            self.db.query(ComplianceFlag)
            .filter_by(org_id=self.org.id, rule_id="RECON-001", status="open")
            .all()
        )
        self.assertEqual(len(flags), 2)
        self.assertTrue(all(flag.rule_version == "2026.1" for flag in flags))
        self.assertTrue(all("RECON-001 v2026.1" in flag.explanation for flag in flags))

        ledger_response = self.client.get(
            "/leak-ledger", params={"org_id": self.org_id}
        )
        self.assertEqual(ledger_response.status_code, 200)
        ledger = ledger_response.json()
        self.assertEqual(ledger["total_at_risk"], "5.00")
        self.assertEqual(ledger["active_issues_count"], 2)
        self.assertEqual(
            [item["amount_at_risk"] for item in ledger["items"]],
            ["3.00", "2.00"],
        )
        self.assertTrue(
            all(item["supplier_trust_score"] == 76 for item in ledger["items"])
        )

        trust_response = self.client.get(
            f"/suppliers/{self.gstin.lower()}/trust"
        )
        self.assertEqual(trust_response.status_code, 200)
        trust = trust_response.json()
        self.assertEqual(trust["score"], 76)
        self.assertEqual(trust["mismatch_count"], 2)
        self.assertEqual(trust["businesses_affected"], 2)
        self.assertEqual(trust["legal_name"], "Acme Supplier")

        audit = (
            self.db.query(AuditEvent)
            .filter_by(action="reconciliation.gstr2b", org_id=self.org.id)
            .one()
        )
        self.assertEqual(audit.metadata_json["rule_id"], "RECON-001")
        self.assertEqual(audit.metadata_json["new_flags_created"], 2)
        self.assertEqual(len(audit.metadata_json["created_open_flags"]), 2)

        evaluate_invoice(self.db, self.mismatch_invoice, self.user.id)
        self.db.commit()
        preserved_reconciliation_flag = (
            self.db.query(ComplianceFlag)
            .filter_by(
                invoice_id=self.mismatch_invoice.id,
                rule_id="RECON-001",
                status="open",
            )
            .one()
        )
        self.assertEqual(preserved_reconciliation_flag.rule_version, "2026.1")

        score = self.db.get(TrustScore, self.gstin)
        score.delayed_filings = 1
        recalculate_supplier_trust(self.db, self.gstin)
        self.db.commit()
        self.assertEqual(score.score, 68)

    def test_next_reconciliation_replaces_stale_open_flags(self):
        first = self._reconcile(
            "gstin,invoice_no,taxable,tax\n"
            f"{self.gstin},INV-1,100.00,18.00\n"
            f"{self.gstin},INV-2,10.00,1.00\n"
        )
        self.assertEqual(first.status_code, 200, first.text)
        self.assertEqual(
            first.json(),
            {
                "matched_count": 2,
                "missing_count": 1,
                "mismatch_count": 0,
                "new_flags_created": 1,
            },
        )

        second = self._reconcile(
            "gstin,invoice_no,taxable,tax\n"
            f"{self.gstin},INV-1,100.00,18.00\n"
            f"{self.gstin},INV-2,10.00,2.00\n"
            f"{self.gstin},INV-3,20.00,3.00\n"
        )
        self.assertEqual(second.status_code, 200, second.text)
        self.assertEqual(
            second.json(),
            {
                "matched_count": 3,
                "missing_count": 0,
                "mismatch_count": 0,
                "new_flags_created": 0,
            },
        )
        self.assertEqual(
            self.db.query(ComplianceFlag)
            .filter_by(org_id=self.org.id, rule_id="RECON-001", status="open")
            .count(),
            0,
        )
        trust = self.db.get(TrustScore, self.gstin)
        self.assertEqual(trust.score, 100)
        self.assertEqual(trust.mismatch_count, 0)
        audits = (
            self.db.query(AuditEvent)
            .filter_by(action="reconciliation.gstr2b", org_id=self.org.id)
            .order_by(AuditEvent.created_at.asc())
            .all()
        )
        self.assertEqual(len(audits), 2)
        self.assertEqual(len(audits[1].metadata_json["cleared_open_flags"]), 1)

    def test_reconciliation_rejects_bad_headers_and_reviewer_writes(self):
        invalid = self._reconcile("supplier,invoice,value\nA,B,1\n")
        self.assertEqual(invalid.status_code, 400)

        membership = self.db.query(Membership).filter_by(
            user_id=self.user.id, org_id=self.org.id
        ).one()
        membership.role = "reviewer"
        self.db.commit()
        forbidden = self._reconcile(
            "gstin,invoice_no,taxable,tax\n"
            f"{self.gstin},INV-1,100.00,18.00\n"
        )
        self.assertEqual(forbidden.status_code, 403)


if __name__ == "__main__":
    unittest.main()
