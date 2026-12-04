

# AegisGST — Backend API Contract

Everything the frontend must know about the backend, in one place. Field names, query params, response shapes, and cookies are exact. Any deviation breaks the contract.

---

## Base URL

| Environment | Value |
|---|---|
| Local | `http://localhost:8000` |
| Production | `https://aegis-gst-backend.vercel.app` |

Read it in the frontend from `process.env.NEXT_PUBLIC_API_URL`. Set that variable in `frontend/.env.local` (local) and in the Vercel frontend project (production).

There is NO `/api` prefix. Routes are at the root: `/health`, `/auth/login`, `/documents/upload`, etc.

---

## Auth mechanism — HTTP-only cookie, NOT Bearer

- Login / signup set a cookie named `session` on the backend's origin.
- Cookie flags: `HttpOnly`, `Secure` (prod), `SameSite=None` (prod) / `SameSite=Lax` (local).
- JavaScript cannot read this cookie. There is no `Authorization` header. Do not attach a token manually.
- Every request that needs the user must include `credentials: "include"` in `fetch` options (or `withCredentials: true` in axios).
- If `credentials: "include"` is missing, the browser will not send the cookie and every authenticated route returns `401`.

The frontend `apiClient` always sets `credentials: "include"`. Application pages must use this client rather than calling `fetch()` directly.

The client applies a 25-second timeout to ordinary requests and a 90-second timeout to multipart requests. A caller-provided `AbortSignal` takes precedence. Timeout errors are shown as a retryable, human-readable message.

---

## CORS requirements

Backend CORS config in `backend/app/main.py`:

```
allow_origins = ["http://localhost:3000", "https://aegisgst.vercel.app"]
allow_credentials = True
allow_methods = ["*"]
allow_headers = ["*"]
```

Credentialed write requests (`POST`, `PUT`, `PATCH`, `DELETE`) also require an `Origin` in the allowlist. Requests from Vercel preview domains are rejected until their origins are explicitly added to the backend.

Implications:
- The frontend must run on `http://localhost:3000` locally, or `https://aegisgst.vercel.app` in production. Any other origin (including Vercel preview deployments like `xxx-git-branch.vercel.app`) will hit a CORS error on every request. To allow preview deployments, add their origins to `allow_origins` on the backend.
- Because `allow_credentials` is `True`, the browser requires `credentials: "include"` on every cross-origin request.
- Do not set `Content-Type: multipart/form-data` manually on file uploads — the browser must set it with the boundary.

---

## Error format

All non-2xx responses return a JSON body with a `detail` field:

```json
{ "detail": "human-readable message" }
```

For FastAPI validation errors (HTTP 422), `detail` is an array:

```json
{
  "detail": [
    { "loc": ["body", "email"], "msg": "value is not a valid email address", "type": "value_error.email" }
  ]
}
```

The `apiClient` normalizes both forms into a single `ApiError` with `.status` and a
human-readable `.message`. For validation responses, `.validationErrors` contains
every issue as `{ field, label, message }`, and `.fieldErrors` maps field names to
their readable messages. Technical locations such as `body.vendor_gstin` are not
shown to users. For example, an overlong GSTIN is presented as:

```text
Vendor GSTIN: GSTIN must be 15 characters or fewer.
```

Forms display those messages beside the matching input. Requests that do not have
a corresponding form still show the complete readable list in their error banner.

Status codes:

| Code | Meaning |
|---|---|
| 200 | OK |
| 400 | Bad input (not an image, file too large) |
| 401 | Not authenticated (no session cookie) |
| 403 | Authenticated but not a member of that org |
| 404 | Route not found or resource missing |
| 409 | Conflict (email already registered or resolved notice cannot be approved) |
| 422 | Request body failed validation |
| 429 | Login rate limit reached; check the `Retry-After` header |
| 500 | Unhandled server error |
| 502 | Upstream extraction provider failed |

---

## Endpoints

### `GET /health`

Public. No auth.

Response `200`:

```json
{ "status": "ok", "db": "ok" }
```

If the database is unavailable, the endpoint responds with `503` and `{ "detail": "database unavailable" }`.

---

### `GET /`

Public. No auth.

Response `200`:

```json
{ "status": "ok", "service": "AegisGST API" }
```

---

### `POST /auth/signup`

Public. Sets a `session` cookie on success.

Request body (`Content-Type: application/json`):

```json
{
  "email": "owner@example.com",
  "password": "min-8-chars",
  "account_type": "client",
  "org_name": "Sharma Steel"
}
```

`account_type` is `"client"` (default) or `"ca"`. Client accounts require
`org_name`; CA accounts omit it and receive a unique `ca_code`. Passwords must
contain at least 8 characters and email must be valid.

Response `200`:

```json
{ "ok": true }
```

Response `409`: `{ "detail": "email already registered" }`
Response `422`: validation array.

Client signup creates a user, organization, owner membership, session, and
cookie. CA signup creates a CA user without a personal organization, assigns a
unique code such as `CA-SHAR-4829`, and links pending invites addressed to that
email as `ca_viewer` memberships.

---

### `POST /auth/login`

Public. Sets a `session` cookie on success.

Request body (`Content-Type: application/json`):

```json
{
  "email": "owner@example.com",
  "password": "min-8-chars",
  "expected_account_type": "client"
}
```

`expected_account_type` is optional and may be `"client"` or `"ca"`. The
`/login` page sends `"client"` and `/ca/login` sends `"ca"`; a mismatch returns
`403` without creating a session.

Response `200`:

```json
{ "ok": true }
```

Response `401`: `{ "detail": "invalid email or password" }`
Response `429`: login attempts are rate-limited to 15 per five minutes for each
client-IP and lowercased-email pair. The response includes a `Retry-After` header.
This limiter is process-local; it is not shared across serverless instances.

Side effects: creates a new `sessions` row, overwrites `session` cookie.

---

### `POST /auth/logout`

Requires cookie. No body.

Response `200`:

```json
{ "ok": true }
```

Idempotent — calling without a cookie still returns 200.

---

### `GET /auth/me`

Requires cookie.

Response `200`:

```json
{
  "user": {
    "id": "91714a1b-f384-4845-a171-4fe2f7cc58ba",
    "email": "owner@example.com",
    "locale": "en",
    "account_type": "client",
    "ca_code": null
  },
  "memberships": [
    {
      "org_id": "fba26d0f-09c5-41a9-bea9-8c1a40e16320",
      "org_name": "Sharma Steel",
      "role": "owner"
    }
  ]
}
```

Response `401`: `{ "detail": "not authenticated" }` or `{ "detail": "session expired" }`

Notes:
- `user.id` and `memberships[].org_id` are UUID strings.
- `user.locale` is a string like `"en"` or `"hi"`. Default `"en"`.
- `role` is one of `"owner"`, `"accountant"`, `"reviewer"`, or `"ca_viewer"`.
- `account_type` is `"client"` or `"ca"`; `ca_code` is `null` for clients.

### `POST /auth/change-password`

Requires a session cookie. Body:

```json
{ "current_password": "current-value", "new_password": "at-least-8-chars" }
```

Verifies the current Argon2id hash, saves the new hash, and appends
`auth.password_changed`. An incorrect current password returns `400`.

### `PATCH /auth/profile`

Requires a session cookie. Body:

```json
{ "locale": "hi" }
```

`locale` is one of `en`, `hi`, `kn`, `ta`, `mr`, or `te`. Returns the updated
user object with `id`, `email`, `locale`, `account_type`, and nullable `ca_code`;
appends `auth.profile_updated`.

### `POST /auth/forgot-password` and `POST /auth/reset-password`

Forgot-password accepts `{ "email": "owner@example.com" }`. A six-digit code is
stored as a peppered SHA-256 digest and expires after 15 minutes. In local and
prototype environments, the response includes `demo_reset_code`; production
sends the code using configured `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`,
`SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, and optional `SMTP_USE_SSL=true`. Unknown
emails receive a generic `{ "ok": true }` response.

Reset-password accepts:

```json
{
  "email": "owner@example.com",
  "reset_code": "123456",
  "new_password": "at-least-8-chars"
}
```

The code is one-time-use. Invalid or expired codes return `400`; successful
resets update the Argon2id password hash and append
`auth.password_reset_completed`.

---

### `POST /documents/upload`

Requires cookie. Requires `owner` or `accountant` membership on the target org.

Query parameter (NOT a body field):

| Name | Type | Required |
|---|---|---|
| `org_id` | UUID string | yes |

The URL must be:

```
{baseUrl}/documents/upload?org_id={uuid}
```

Request body: `multipart/form-data`

| Field name | Value | Notes |
|---|---|---|
| `file` | the image file | JPG/PNG only. `Content-Type` must start with `image/`. Max 10 MB before compression. Backend compresses and re-encodes to JPEG server-side. |

Exactly one file. Form field name is `file` (not `image`, not `document`). Do not set `Content-Type` manually.

Example (vanilla fetch — the apiClient wraps this):

```ts
const formData = new FormData();
formData.append("file", file);
const res = await fetch(`${baseUrl}/documents/upload?org_id=${orgId}`, {
  method: "POST",
  credentials: "include",
  body: formData,
});
```

Response `200`:

```json
{
  "document_id": "b1c2...",
  "invoice_id": "d3e4...",
  "extracted": {
    "vendor_name": "Sharma Steel Pvt Ltd",
    "vendor_gstin": "27AABCS1234F1Z5",
    "invoice_no": "INV-2024-0042",
    "invoice_date": "2024-06-15",
    "taxable": "10000.00",
    "cgst": "900.00",
    "sgst": "900.00",
    "igst": null,
    "total": "11800.00"
  },
  "confidence": {
    "vendor_name": 0.98,
    "vendor_gstin": 0.92,
    "invoice_no": 0.95,
    "invoice_date": 0.90,
    "taxable": 0.88,
    "cgst": 0.85,
    "sgst": 0.85,
    "igst": 0.0,
    "total": 0.94
  },
  "status": "pending_review",
  "duplicate": false
}
```

Field notes:
- Every field in `extracted` is `string | null`. Amounts are strings with 2 decimal places (`str(Decimal)`). Parse with `parseFloat` only at display time.
- `extracted.igst` is `null` when CGST+SGST is used (intra-state).
- `confidence` values are floats in `[0, 1]`. `0` means "not extracted". Use `< 0.6` as a review threshold.
- `status` is always `"pending_review"` on creation.
- `duplicate` is `true` when the same normalized image was already uploaded to the same org, and `false` for a new upload.

Response `400`: invalid/non-JPEG/PNG image or file larger than 10 MB.
Response `401`: `{ "detail": "not authenticated" }`
Response `403`: `{ "detail": "forbidden" }`
Response `422`: missing `org_id` query param or missing `file` field.
Response `502`: `{ "detail": "extraction failed: <upstream reason>" }`

Performance:
- First upload of a new image: up to 20 s (bounded Gemini calls and retry/fallback).
- Re-upload of the same image (cache hit): <100 ms.
- Cache is Postgres-backed — survives Vercel cold starts.
- The browser compresses selected invoice images to at most 1280 pixels wide
  and JPEG quality 0.82 before calling the typed API client. The 10 MB limit is
  still checked against the selected file before compression.

Gemini extraction accepts comma-separated `GEMINI_API_KEY` values and rotates
keys across attempts. Each upstream call is capped at 12 seconds; retryable
HTTP 429/503 responses use a 0.5-second backoff. The combined key/model
retry-and-fallback loop has a 20-second deadline and cascades from
`gemini-3.8-flash` to `gemini-3.5-flash-lite`. The backend Vercel function is
configured with `maxDuration: 300`, leaving the extraction budget below the
platform function limit.

---

### `GET /invoices`

Requires a session cookie and active membership in the requested organization.
Owners, accountants, and reviewers may read invoices.

Query parameters:

| Name | Type | Required |
|---|---|---|
| `org_id` | UUID string | yes |
| `status` | `pending_review`, `confirmed`, or `rejected` | no |

Response `200` is an array of invoice summaries:

```json
[
  {
    "id": "d3e4...",
    "document_id": "b1c2...",
    "vendor_name": "Sharma Steel Pvt Ltd",
    "vendor_gstin": "27AABCS1234F1Z5",
    "invoice_no": "INV-2024-0042",
    "invoice_date": "2024-06-15",
    "total": "11800.00",
    "status": "pending_review",
    "created_at": "2026-01-02T10:30:00",
    "open_flags_count": 1,
    "total_amount_at_risk": "1800.00"
  }
]
```

`total` is a 2-decimal string or `null`; `total_amount_at_risk` is a 2-decimal
string. The count and risk sum include only open compliance flags.

---

### `GET /invoices/{invoice_id}?org_id={uuid}`

Requires a session cookie and active membership in the requested organization.
Owners, accountants, and reviewers may read invoice details. An invoice outside
the requested organization returns `404`.

Response `200` includes `id` (also returned as the compatibility alias
`invoice_id`), `org_id`, `document_id`, `status`, all `extracted` fields,
normalized `confidence`, `created_at`, and document metadata:

```json
{
  "id": "d3e4...",
  "invoice_id": "d3e4...",
  "org_id": "fba2...",
  "document_id": "b1c2...",
  "status": "pending_review",
  "extracted": {
    "vendor_name": "Sharma Steel Pvt Ltd",
    "vendor_gstin": "27AABCS1234F1Z5",
    "invoice_no": "INV-2024-0042",
    "invoice_date": "2024-06-15",
    "taxable": "10000.00",
    "cgst": "900.00",
    "sgst": "900.00",
    "igst": null,
    "total": "11800.00"
  },
  "confidence": {
    "vendor_name": 0.98,
    "vendor_gstin": 0.92,
    "invoice_no": 0.95,
    "invoice_date": 0.9,
    "taxable": 0.88,
    "cgst": 0.85,
    "sgst": 0.85,
    "igst": 0,
    "total": 0.94
  },
  "created_at": "2026-01-02T10:30:00",
  "document": {
    "document_id": "b1c2...",
    "filename": "invoice.jpg",
    "mime_type": "image/jpeg",
    "size_bytes": 12345,
    "created_at": "2026-01-02T10:30:00"
  },
  "document_url": null,
  "flags": []
}
```

`document_url` is currently `null`; document metadata is available but the API
does not yet expose a file-serving URL. Each entry in `flags` includes `id`,
`org_id`, `invoice_id`, `rule_id`, `rule_version`, `category`, rule title and
description, severity, `amount_at_risk` as a 2-decimal string, explanation,
status, and creation time.

---

### `PATCH /invoices/{invoice_id}/confirm?org_id={uuid}`

Requires a session cookie and active owner or accountant membership in the
requested organization.

The JSON body must include all nine `extracted` fields from the upload response.
Each field may be `null`; monetary values must be decimal strings with at most two
fractional digits within the supported invoice range. JSON numeric amounts are
rejected to avoid float-based rounding. A non-empty `vendor_gstin` must have a
valid 15-character GSTIN format and checksum; otherwise the API returns a
field-specific `422` validation error.

On success, the invoice fields are updated, status becomes `confirmed` to indicate
the extracted data was reviewed, compliance rules are re-evaluated, and an
append-only audit event is recorded. This is not a compliance approval: any
remaining flags stay open in the response and Leak Ledger. Response `200` has the
same shape as the invoice detail endpoint, including the updated `flags`.

---

### `GET /leak-ledger?org_id={uuid}`

Requires a session cookie and active membership in the requested organization.
Owners, accountants, and reviewers may read the ledger.

Returns all open compliance flags for the organization, sorted by descending
`amount_at_risk`. Amounts are decimal strings with two fractional digits.
`supplier_trust_score` is `null` when the invoice has no supplier GSTIN.

```json
{
  "total_at_risk": "1800.00",
  "active_issues_count": 1,
  "credit_readiness_score": 90,
  "items": [
    {
      "flag_id": "flag-uuid",
      "invoice_id": "invoice-uuid",
      "vendor_name": "Sharma Steel Pvt Ltd",
      "vendor_gstin": "27AABCS1234F1Z5",
      "supplier_trust_score": 88,
      "invoice_no": "INV-2024-0042",
      "category": "GST",
      "rule_id": "GST-001",
      "rule_version": "2026.1",
      "amount_at_risk": "1800.00",
      "explanation": "Supplier GSTIN has an invalid format or checksum.",
      "created_at": "2026-01-02T10:30:00"
    }
  ]
}
```

`credit_readiness_score` is a deterministic operational indicator from 0 to 100,
not a lender or credit-bureau rating. It starts at 100, subtracts 10 points per
open flag (maximum 60), and subtracts 4 points per complete ₹10,000 exposure
band (maximum 40).

---

### `POST /reconcile/gstr2b?org_id={uuid}`

Requires a session cookie and active owner or accountant membership in the
requested organization. Send `multipart/form-data` with a `file` field containing
a CSV. Header matching is case-insensitive and ignores spaces and punctuation.
Required columns are supplier GSTIN, invoice number, taxable value, and tax
(alternatively a `total` column representing total tax). Amounts are parsed as
decimal strings; tax differences of exactly `1.00` are within tolerance.

The endpoint compares pending-review and confirmed invoices by normalized supplier
GSTIN and invoice number. Every unmatched invoice or tax mismatch creates an open
`RECON-001` v`2026.1` flag. Re-uploading a reconciliation replaces the previous
open `RECON-001` flags for the organization’s in-scope invoices. It appends a
`reconciliation.gstr2b` audit event.

Response `200`:

```json
{
  "matched_count": 10,
  "missing_count": 1,
  "mismatch_count": 2,
  "new_flags_created": 3
}
```

---

### `GET /suppliers/{gstin}/trust`

Requires a valid session cookie. Returns the supplier’s trust score across all
organizations represented in invoice records. Returns `404` when no trust score
has been calculated for the GSTIN.

```json
{
  "gstin": "27AABCS1234F1Z5",
  "legal_name": "Sharma Steel Pvt Ltd",
  "score": 88,
  "mismatch_count": 1,
  "delayed_filings": 0,
  "businesses_affected": 2,
  "updated_at": "2026-01-02T10:30:00"
}
```

---

## Notice triage, audit packs, and accountant overview

### `POST /notices/upload?org_id={uuid}`

Requires a session cookie and active owner or accountant membership in the
requested organization. Send `multipart/form-data` with a `file` field containing
a PDF, JPEG, or PNG notice (maximum 20 MB). Do not set the multipart
`Content-Type` manually.

The backend uses Gemini to extract notice facts, provide a plain-language
explanation in the user's locale, and draft a reply for human review. The model
does not determine compliance status or deadlines; dates and demanded amounts
are parsed and stored as `date` and `Decimal`.
The original file bytes are SHA-256 deduplicated in the persistent extraction
cache, scoped by locale and prompt version. A cache hit skips image processing
and Gemini, but still creates a new notice record and `notice.triaged` audit
event for each upload.

Response `200`:

```json
{
  "id": "notice-uuid",
  "org_id": "organization-uuid",
  "notice_type": "ASMT-10",
  "reference_no": "REF-2026-01",
  "due_date": "2026-08-15",
  "amount_demanded": "1250.50",
  "plain_explanation": "A tax return needs clarification.",
  "draft_reply": "We are reviewing the notice.",
  "status": "open",
  "created_at": "2026-01-02T10:30:00"
}
```

`amount_demanded` is a two-decimal string. If the notice does not show an amount,
the API stores `"0.00"`; `due_date` and `reference_no` may be `null`. The backend
appends a `notice.triaged` audit event.

Response `400`: unsupported, empty, invalid, or oversized file.
Response `502`: notice extraction provider failed.

### `GET /notices?org_id={uuid}`

Requires an active owner, accountant, or reviewer membership. Returns the same
notice objects as the upload response, sorted by due date ascending; notices
without a due date are listed last.

### `PATCH /notices/{notice_id}/approve?org_id={uuid}`

Requires an active owner or accountant membership. Marks the notice `approved`
and appends a `notice.reply_approved` audit event. This records human approval
of the draft; it does not transmit a reply to the tax department. Send the
edited reply as JSON:

```json
{ "draft_reply": "The human-reviewed reply text." }
```

The backend saves this text before marking the notice approved. The body is
optional for compatibility with callers approving the original generated draft.
A resolved notice returns `409`.

### `POST /packs/generate?org_id={uuid}`

Requires a session cookie and active membership in the requested organization.
Returns a downloadable `application/pdf` attachment. The pack includes the
current open-flag exposure summary, open flags with rule/version citations,
supplier trust scores for suppliers appearing on the organization's invoices,
and up to 50 recent audit events. Generation records an `AuditPack` row and
appends `pack.generated` to the audit trail.

### `GET /accountant/overview`

Requires a session cookie. Returns each organization with an active membership
for the current user, ordered by descending open-flag exposure:

```json
[
  {
    "org_id": "organization-uuid",
    "org_name": "Sharma Steel",
    "role": "accountant",
    "total_at_risk": "1800.00",
    "open_flags_count": 1,
    "pending_invoices_count": 2
  }
]
```

`total_at_risk` is a two-decimal string; pending invoices include
`pending_review` invoices only.

---

## Frontend Layer 4 integration

The notice workspace uses `api.notices.list(orgId)`,
`api.notices.upload(orgId, file)`, and
`api.notices.approve(orgId, noticeId, draftReply)`. Uploads use multipart field
`file`; approval sends the edited `draft_reply` as JSON, which the backend
persists before appending the approval audit event.

`api.packs.download(orgId)` posts to `/packs/generate?org_id=...`, includes the
HTTP-only session cookie, reads the PDF response as a `Blob`, and initiates a
browser download. `api.accountant.overview()` returns organizations already
ranked by descending exposure; amounts remain strings until display formatting.

The shared locale switch supports English, Hindi, Kannada, Tamil, Marathi, and
Telugu. Owner-facing navigation and Layer 4 labels use a GST glossary dictionary
for GST, ITC, GSTIN, and GSTR-2B. Rule identifiers such as `GST-001` and
`RECON-001` remain canonical and are never translated.
The same locale context applies across landing, authentication, client, notice,
audit-pack, account, settings, and CA workspace pages. English and Hindi have
full UI phrase dictionaries; regional locales fall back to English for phrases
without a regional translation. Legal identifiers and source records are kept
canonical.

---

## CA Code Firewall, account recovery, and supplier disputes

Client-only routes reject CA accounts even when a CA knows an organization ID.
This firewall covers document uploads, invoice APIs, notices, the Leak Ledger,
GSTR-2B reconciliation, audit-pack generation, accountant overview, simulated
filing, and demo seeding. CA routes separately require `account_type="ca"` and
an active `ca_viewer` membership for the requested organization.

### Client owner CA access

- `POST /orgs/{org_id}/assign-ca` accepts `{ "identifier": "CA-SHAR-4829" }`
  or a CA email. Existing CA accounts are assigned immediately. Otherwise the
  response contains `status: "pending"`, an `invite_id`, and a shareable
  `AEGIS-####` invite code.
- `GET /orgs/{org_id}/assigned-cas` returns `assigned_cas` and
  `pending_invites`; owner membership is required.
- `DELETE /orgs/{org_id}/assign-ca/{target_id}` revokes an active CA membership
  or pending invite and appends `ca.revoked`.

The CA can redeem a pending invite via `POST /ca/redeem-invite` with
`{ "invite_code": "AEGIS-8492" }`. Invites addressed to an email are bound to
that email. Signup and login also auto-link pending invites matching the CA
account's email. All assignment and redemption actions are audited.

### CA workspace

- `GET /ca/clients` lists active assigned organizations by descending open
  exposure.
- `GET /ca/clients/{org_id}/summary` returns organization totals, credit
  readiness, sanitized open flags, and supplier trust scores. It omits
  `document_id`, document URLs, and raw OCR.
- `POST /ca/clients/{org_id}/pack` streams an `application/pdf` audit pack and
  appends `ca.pack_downloaded`.

### WhatsApp supplier dispute draft

`POST /invoices/{invoice_id}/supplier-disputes?org_id={uuid}` requires an owner
or accountant client membership and an open flag on that invoice. Body:

```json
{ "supplier_phone": "9876543210", "flag_id": "optional-flag-uuid" }
```

The API strips non-digits and normalizes 10-digit Indian mobile numbers,
0-prefixed Indian mobile numbers, and international numbers into E.164 format.
For example, `9876543210`, `09876543210`, and `+91 98765 43210` normalize to
`+919876543210`. The endpoint stores an audited `draft`, returns the factual
draft text and a `https://wa.me/` link, and does not send any message. A user
must open WhatsApp and explicitly choose to send it.

---

## Phase 5 — Simulated filing, audit events, and demo data

### `POST /filings/simulate?org_id={uuid}`

Requires a session cookie and active `owner` or `accountant` membership in the
organization. This endpoint does not submit a real GST return. It counts the
organization's open compliance flags and calculates their exposure with
`Decimal`, then appends a `filing.simulated` audit event containing the total
and flag count.

Response `200`:

```json
{
  "arn": "SIM-ARN-20261204-A1B2C3",
  "status": "simulated_filed",
  "open_flags_at_filing": 2,
  "disclaimer": "Simulated filing only. Real GST filing requires GSP licensing.",
  "filed_at": "2026-12-04T15:36:00+00:00"
}
```

The generated ARN is a simulation receipt only; no filing is sent to GSTN or a
GSP.

### `GET /audit-events?org_id={uuid}`

Requires an active organization membership. Returns the latest 50 audit events
for that organization, newest first. Each row includes `id`, `action`,
`entity_type`, `entity_id`, nullable `actor_user_id`, `metadata_json`, and
`created_at`. Events from other organizations are never included.

### `POST /demo/seed?org_id={uuid}`

Requires a session cookie and active `owner` or `accountant` membership. Seeds
two confirmed sample invoices and their versioned deterministic compliance
flags, with total exposure exactly `"34500.00"`. It also upserts supplier and
trust records for Sharma Steel, and adds a sample `ASMT-10` notice when the
sample notice is not already present. The Sharma Steel GSTIN
`27AABCS1234F1Z5` is synthetic and intentionally demonstrates GSTIN checksum
validation; it should not be treated as a real supplier.

Response `200`:

```json
{
  "seeded": true,
  "invoice_count": 2,
  "flag_count": 4,
  "total_at_risk": "34500.00",
  "sample_notice_exists": true
}
```

Seeding is idempotent per organization. A repeat returns `seeded: false` and
does not create duplicate invoices, flags, notices, or audit events. The first
seed appends `demo.seeded` after the invoice evaluation events.

## Frontend Phase 5 integration

`api.filings.simulate(orgId)` runs the simulation, `api.audit.list(orgId)`
loads the organization's latest 50 audit events, and `api.demo.seed(orgId)`
loads the sample MSME data. The dashboard offers the demo action to owners and
accountants when the Leak Ledger has no open issues. The audit-pack page shows
the simulated filing receipt and refreshes the audit trail after a simulation.

### Deterministic compliance rules

The backend seeds these rules at startup. Every generated flag includes its rule
identifier and version (`2026.1`); monetary calculations use decimal arithmetic.

| Rule | Category | Condition | Amount at risk |
|---|---|---|---|
| `GST-001` | GST | A present supplier GSTIN fails format/checksum validation. | `cgst + sgst + igst` |
| `GST-002` | GST | All monetary fields are present and `abs(taxable + cgst + sgst + igst - total) > 1.00`. | Absolute difference |
| `GST-003` | GST | `igst > 0` and either `cgst > 0` or `sgst > 0`. | `igst` |
| `DUP-001` | DUPLICATE | Same supplier GSTIN and invoice number exist on another invoice in the same organization. | `cgst + sgst + igst` |
| `EWAY-001` | EWAY | `total > 50000.00`. | `0.00` |
| `RECON-001` | GST | Supplier invoice is missing from GSTR-2B or reported tax differs by more than `1.00`. | `cgst + sgst + igst` |

Each evaluation clears previous open flags for that invoice, stores current flags,
and appends `invoice.evaluated`. Upload also appends `invoice.extracted`;
confirmation appends `invoice.confirmed`; GSTR-2B reconciliation appends
`reconciliation.gstr2b`. Invoice evaluations preserve reconciliation flags until
the next GSTR-2B reconciliation. Audit events cannot be updated or deleted through
ORM writes.

---

## Frontend Layer 3 integration

The dashboard uses `api.ledger.get(orgId)` to load the organization-scoped
Leak Ledger and display the rupee-risk summary, versioned rule citations, and
supplier trust scores. It uses `api.ledger.reconcileGstr2b(orgId, file)` to
submit a CSV as multipart field `file`; the browser supplies the multipart
boundary, and `org_id` remains a query parameter. After reconciliation, the
dashboard reloads the ledger so newly created flags are visible.

`api.suppliers.getTrust(gstin)` retrieves a supplier's full trust-score details.
Ledger amounts remain decimal strings in frontend state and are converted only
when formatted for display. The reconciliation controls are shown to owners and
accountants; backend authorization remains authoritative.

---

## Cookie summary

| Cookie | Set by | Cleared by | HttpOnly | SameSite (local) | SameSite (prod) | Secure (prod) |
|---|---|---|---|---|---|---|
| `session` | `/auth/signup`, `/auth/login` | `/auth/logout` | yes | `Lax` | `None` | yes |

The frontend never needs to read or set this cookie. It only needs `credentials: "include"` on requests.

---