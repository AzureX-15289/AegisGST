# AegisGST

### The Shield Between Your Business and the Paperwork

**Live Demo:** [https://aegisgst.vercel.app](https://aegisgst.vercel.app)

AegisGST is a mobile-friendly, pre-filing GST compliance and owner-accountant collaboration platform for Indian micro-enterprises.

It ingests purchase invoices, GST notices, and GSTR-2B CSVs through camera capture, file upload, or CSV import, extracts structured fields using Google Gemini, validates them through a deterministic Python compliance engine, and surfaces issues as a **Leak Ledger** ranked by exact rupee exposure.

Most compliance software helps businesses file returns.  
AegisGST helps businesses discover what is wrong *before* filing.

The AI reads unstructured documents and explains notices.  
The deterministic engine performs every tax calculation, GSTIN checksum validation, and GSTR-2B reconciliation.

> **We automate the paperwork, not the accountability.**

**Status:** Hackathon prototype. Pre-filing verification, GSTR-2B reconciliation, notice explanation, and Audit Pack PDF export are live. Final return filing remains strictly with the business owner or Chartered Accountant.

> **Note for Evaluators:** The live prototype runs on free-tier cloud hosting and the free-tier Gemini API. On the first request, the server may take 15 to 30 seconds to wake up (please wait a few seconds and refresh once if needed), and invoice or notice extraction may take a few seconds due to free-tier API limits.

---

## Why We Built This

India's micro-enterprises spend an enormous amount of time navigating compliance workflows that create little direct business value.

Invoices arrive in bags, WhatsApp chats, PDFs, and paper bundles. Input Tax Credit (ITC) is put at risk when suppliers omit GSTINs, miscalculate tax, or fail to report invoices in GSTR-2B. Notices arrive long after the underlying issue occurred, and consignments risk being held at checkpoints over missing e-way bill checks.

The result is predictable:

- Hours spent collecting and organizing paperwork (15 to 20 hrs/month)
- High filing overhead (₹1,500 to ₹3,000 per filing and 8 to 12% profit impact)
- At-risk or delayed Input Tax Credit
- Late fees, penalties, and reconciliation disputes
- Constant back-and-forth between business owners and accountants

Existing accounting software largely assumes data is already clean. Cleaning, validating, reconciling, and understanding raw bills before filing is the hard part. That is the problem AegisGST solves.

---

## What AegisGST Does

AegisGST operates upstream of return filing:

```text
Purchase Bills (Camera / PDF) & GSTR-2B CSV
    ↓
AI Extraction (Google Gemini)
    ↓
Deterministic Validation (GST-001, GST-002, EWAY-001)
    ↓
GSTR-2B Reconciliation (RECON-001, ₹1.00 tolerance)
    ↓
Risk Quantification (Credit-Readiness & Supplier Trust Scores)
    ↓
Human Review & Notice Explanation (ASMT-10, DRC-01, GSTR-3A)
    ↓
CA Portal & Audit Pack PDF
    ↓
Filing (Owner / CA)
```

Instead of generic alerts, every issue is quantified by rupee exposure so the owner and accountant know what to fix first.

---

## Two Experiences, One Compliance Record

### Owner Workspace
Built for business owners who care about cash flow, not tax jargon:

- Snap or upload purchase bills directly from mobile or desktop
- Track **Credit-Readiness Score (0-100)** and total **ITC at Risk**
- Review flagged bills and **Missing** GSTR-2B entries
- Edit extracted fields and automatically re-run all compliance checks
- Decode `ASMT-10`, `DRC-01`, and `GSTR-3A` notices in plain language
- Switch seamlessly between **English** and **Hindi**

### CA Portal & Audit Pack
Built for Chartered Accountants and tax practitioners managing client workspaces:

- Receive pre-sorted exception queues instead of raw bags of bills
- Inspect **Supplier Trust Scores** and GSTR-2B reconciliation summaries
- Export a structured **Audit Pack PDF** (`fpdf2`) or print a formal legal pack
- Review an append-only audit trail (`AuditEvent`) of every extraction, edit, and reconciliation

---

## Flagship Features

### Leak Ledger
Most compliance tools ask *"What is wrong?"* AegisGST answers *"What is wrong, how much ITC is at risk, and what should be fixed first?"* Every flagged item carries rule citations, rupee exposure, and resolution status.

### Supplier Trust Score
AegisGST scores supplier filing reliability using reconciliation history:

```text
Supplier Trust Score = 100 - (12 × mismatches) - (8 × delayed_filings)
```

Habitual non-compliant suppliers become visible before a tax notice arrives.

---

## The AI Boundary

AegisGST follows a strict design principle: **Language models are never responsible for compliance outcomes.**

| AI Handles (Google Gemini) | Deterministic Python Engine Handles |
|----------------------------|-------------------------------------|
| Invoice OCR & Field Extraction | 15-Char GSTIN Checksum (`GST-001`) |
| Notice Decoding (`ASMT-10`, `DRC-01`, `GSTR-3A`) | Tax Total Verification (`GST-002`) |
| Plain-Language Explanations | ₹50,000+ E-Way Bill Flag (`EWAY-001`) |
| | GSTR-2B Matching, ₹1.00 Tolerance (`RECON-001`) |
| | Credit-Readiness & Supplier Trust Scoring |

All monetary calculations use Python `Decimal`, never floating-point arithmetic.

---

## Tech Stack

- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4 (deployed on Vercel)
- **Backend:** Python, FastAPI, SQLAlchemy
- **Database:** PostgreSQL
- **AI:** Google Gemini API (`gemini-2.5-flash` / `gemini-2.5-flash-lite`)
- **PDF Generation:** `fpdf2` (`AuditPackPDF`) + browser print legal layout
- **Auth & Security:** Argon2 (`argon2-cffi`) + pepper, SHA-256 database-backed `HttpOnly` session cookies (`SameSite=None; Secure` in production), login rate limiting, organization-scoped RBAC (`owner` / `ca`), and append-only `AuditEvent` logging
- **Localization:** English (default) and Hindi (`@/lib/i18n`)

---

## Scope

### Included in v1 Prototype
- Mobile-friendly camera, PDF, and image bill upload
- AI extraction with human edit and automatic rule re-evaluation
- Deterministic GST rules (`GST-001`, `GST-002`, `EWAY-001`, `RECON-001`)
- GSTR-2B CSV bulk reconciliation and Missing Bills detection
- Credit-Readiness Score and Supplier Trust Score
- Plain-language GST notice explainer (`ASMT-10`, `DRC-01`, `GSTR-3A`)
- CA Portal, Audit Pack PDF export, and append-only audit trail
- English and Hindi UI support

### Intentionally Out of Scope (v1)
- Direct GSTN portal return filing (filing stays with the owner or CA)
- Live NIC e-way bill generation (`EWAY-001` flags ₹50,000+ bills for verification)
- TDS return preparation
- WhatsApp bot ingestion and native mobile apps

---

## Roadmap

- **Near Term:** Multi-file batch / WhatsApp bill intake, fuzzy invoice-number normalization, and live GSTIN status checks
- **Mid Term:** Automated GSTR-2B sync via licensed GST Suvidha Provider (GSP) APIs
- **Long Term:** Turning verified compliance history into an MSME credit-readiness signal for working-capital lending

---

**AegisGST**  
*The Shield Between Your Business and the Paperwork.*  
Built by [Shaurya Singh](https://github.com/AzureX-15289)
