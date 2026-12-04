import unittest
from datetime import datetime, timedelta
from decimal import Decimal

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.deps import current_user
from app.models import (
    AuditEvent,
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
from app.phase5 import DEMO_NOTICE_REFERENCE, DEMO_SUPPLIER_GSTIN, router
from app.rules_engine import seed_rules


class Phase5ApiTests(unittest.TestCase):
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
            email="owner@example.com",
            password_hash="hash",
            locale="en",
        )
        self.org = Organization(name="Primary organization")
        self.other_org = Organization(name="Other organization")
        self.db.add_all([self.user, self.org, self.other_org])
        self.db.flush()
        self.membership = Membership(
            user_id=self.user.id,
            org_id=self.org.id,
            role="owner",
            status="active",
        )
        self.db.add(self.membership)
        seed_rules(self.db)
        self.db.commit()

        app = FastAPI()
        app.include_router(router)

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

    def _add_flag(self, amount_at_risk: Decimal, invoice_no: str) -> None:
        document = Document(
            org_id=self.org.id,
            uploaded_by=self.user.id,
            filename=f"{invoice_no}.jpg",
            mime_type="image/jpeg",
            size_bytes=100,
            sha256=f"{invoice_no.encode().hex():0<64}"[:64],
        )
        self.db.add(document)
        self.db.flush()
        invoice = Invoice(
            document_id=document.id,
            org_id=self.org.id,
            vendor_name="Demo Supplier",
            vendor_gstin="27AAPFU0939F1ZV",
            invoice_no=invoice_no,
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
                amount_at_risk=amount_at_risk,
                explanation="Sample open compliance flag.",
                status="open",
            )
        )

    def test_simulated_filing_is_decimal_audited_and_disclaimed(self):
        self._add_flag(Decimal("125.40"), "SIM-001")
        self._add_flag(Decimal("874.60"), "SIM-002")
        self.db.commit()

        response = self.client.post(
            "/filings/simulate",
            params={"org_id": self.org_id},
        )

        self.assertEqual(response.status_code, 200, response.text)
        result = response.json()
        self.assertRegex(result["arn"], r"^SIM-ARN-\d{8}-[0-9A-F]{6}$")
        self.assertEqual(result["status"], "simulated_filed")
        self.assertEqual(result["open_flags_at_filing"], 2)
        self.assertEqual(
            result["disclaimer"],
            "Simulated filing only. Real GST filing requires GSP licensing.",
        )
        self.assertTrue(result["filed_at"])

        audit_event = (
            self.db.query(AuditEvent)
            .filter_by(org_id=self.org.id, action="filing.simulated")
            .one()
        )
        self.assertEqual(audit_event.metadata_json["total_at_risk"], "1000.00")
        self.assertEqual(audit_event.metadata_json["open_flags_count"], 2)
        self.assertEqual(audit_event.metadata_json["arn"], result["arn"])

    def test_audit_events_are_scoped_ordered_and_limited_to_fifty(self):
        start = datetime(2026, 1, 1)
        events = [
            AuditEvent(
                org_id=self.org.id,
                actor_user_id=self.user.id,
                entity_type="test",
                entity_id=self.org.id,
                action=f"event-{index:02}",
                metadata_json={"index": index},
                created_at=start + timedelta(seconds=index),
            )
            for index in range(51)
        ]
        events.append(
            AuditEvent(
                org_id=self.other_org.id,
                actor_user_id=self.user.id,
                entity_type="test",
                entity_id=self.other_org.id,
                action="other-org-event",
                metadata_json={},
                created_at=start + timedelta(days=1),
            )
        )
        self.db.add_all(events)
        self.db.commit()

        response = self.client.get(
            "/audit-events",
            params={"org_id": self.org_id},
        )

        self.assertEqual(response.status_code, 200, response.text)
        result = response.json()
        self.assertEqual(len(result), 50)
        self.assertEqual(result[0]["action"], "event-50")
        self.assertEqual(result[-1]["action"], "event-01")
        self.assertTrue(all(item["entity_type"] == "test" for item in result))
        self.assertEqual(result[0]["metadata_json"], {"index": 50})

    def test_demo_seed_totals_exactly_and_is_idempotent(self):
        response = self.client.post("/demo/seed", params={"org_id": self.org_id})

        self.assertEqual(response.status_code, 200, response.text)
        first_result = response.json()
        self.assertEqual(
            first_result,
            {
                "seeded": True,
                "invoice_count": 2,
                "flag_count": 4,
                "total_at_risk": "34500.00",
                "sample_notice_exists": True,
            },
        )

        flags = self.db.query(ComplianceFlag).filter_by(org_id=self.org.id).all()
        self.assertEqual(
            sum((flag.amount_at_risk for flag in flags), Decimal("0.00")),
            Decimal("34500.00"),
        )
        self.assertEqual(
            {flag.rule_id for flag in flags},
            {"GST-001", "GST-002", "EWAY-001"},
        )
        self.assertEqual({flag.rule_version for flag in flags}, {"2026.1"})
        self.assertEqual(self.db.query(Invoice).filter_by(org_id=self.org.id).count(), 2)
        self.assertEqual(
            self.db.query(Notice)
            .filter_by(org_id=self.org.id, reference_no=DEMO_NOTICE_REFERENCE)
            .count(),
            1,
        )
        supplier = self.db.get(Supplier, DEMO_SUPPLIER_GSTIN)
        trust = self.db.get(TrustScore, DEMO_SUPPLIER_GSTIN)
        self.assertEqual(supplier.legal_name, "Sharma Steel")
        self.assertIsNotNone(trust)
        self.assertEqual(trust.businesses_affected, 1)
        self.assertEqual(
            self.db.query(AuditEvent)
            .filter_by(org_id=self.org.id, action="demo.seeded")
            .count(),
            1,
        )

        repeated = self.client.post(
            "/demo/seed",
            params={"org_id": self.org_id},
        )

        self.assertEqual(repeated.status_code, 200, repeated.text)
        self.assertFalse(repeated.json()["seeded"])
        self.assertEqual(repeated.json()["total_at_risk"], "34500.00")
        self.assertEqual(self.db.query(Invoice).filter_by(org_id=self.org.id).count(), 2)
        self.assertEqual(self.db.query(ComplianceFlag).filter_by(org_id=self.org.id).count(), 4)

    def test_write_endpoints_require_owner_or_accountant(self):
        self.membership.role = "reviewer"
        self.db.commit()

        filing_response = self.client.post(
            "/filings/simulate",
            params={"org_id": self.org_id},
        )
        seed_response = self.client.post(
            "/demo/seed",
            params={"org_id": self.org_id},
        )

        self.assertEqual(filing_response.status_code, 403)
        self.assertEqual(seed_response.status_code, 403)
        self.assertEqual(self.db.query(AuditEvent).count(), 0)

    def test_audit_events_require_organization_membership(self):
        response = self.client.get(
            "/audit-events",
            params={"org_id": str(self.other_org.id)},
        )

        self.assertEqual(response.status_code, 403)


if __name__ == "__main__":
    unittest.main()
