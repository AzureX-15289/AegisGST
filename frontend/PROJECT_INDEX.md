
# AegisGST — Project Index

Single source of truth for what exists, what is missing, and the exact order to build it.

---

## 1. Backend

| File | Purpose | Status |
|---|---|---|
| `backend/app/__init__.py` | Loads `.env` on package import. | complete |
| `backend/app/db.py` | `engine`, `SessionLocal`, `Base`, `get_db()`. | complete |
| `backend/app/models.py` | Auth, CA invites, reset tokens, organizations, invoices, notices, supplier disputes, and audit models. | complete; CA Firewall |
| `backend/app/schemas.py` | Pydantic auth, profile, reset, invoice, notice, and dispute schemas. | complete; CA Firewall |
| `backend/app/validation.py` | Shared GSTIN format and checksum validation. | complete |
| `backend/app/security.py` | Argon2id hashing, session tokens. | complete |
| `backend/app/deps.py` | `current_user`, `require_role`, client/CA account guards. | complete; CA Firewall |
| `backend/app/auth.py` | Cookie auth, client/CA signup/login, profile, password change/reset, invite auto-linking, and per-IP/email login throttling. | complete; CA Firewall + Rate Shield |
| `backend/app/documents.py` | `POST /documents/upload` with dedup; Pillow loads only for image processing. | complete |
| `backend/app/rules_engine.py` | Versioned GST/E-way/reconciliation rules and invoice evaluation. | complete |
| `backend/app/invoices.py` | Membership-guarded invoice list, detail, and confirmation APIs. | complete |
| `backend/app/ledger.py` | Leak Ledger, GSTR-2B reconciliation, and supplier trust APIs. | complete |
| `backend/app/gemini.py` | Lazy-loaded extraction with multi-key rotation, Flash-to-Flash-Lite failover, 12-second calls, a 0.5-second retry backoff, and a 20-second total budget. | complete; Rate Shield |
| `backend/app/notices.py` | Membership-guarded notice triage, locale-scoped SHA-256 extraction cache, listing, approval, and audit events. | complete; Backend Layer 4 + Rate Shield |
| `backend/app/packs.py` | Audit-pack PDF generation and accountant organization overview. | complete; Backend Layer 4 |
| `backend/app/phase5.py` | Simulated GST filing, organization audit history, and idempotent demo data seeding. | complete; Phase 5 |
| `backend/app/ca.py` | CA assignments, invite redemption, sanitized client triage, and CA audit-pack delivery. | complete; CA Firewall |
| `backend/app/supplier_disputes.py` | Audited, human-reviewed supplier dispute drafts; normalizes supported phone formats to E.164. | complete; CA Firewall |
| `backend/app/main.py` | FastAPI app, idempotent account migrations, CORS/origin checks, startup rule seeding, and route mounting. | local Layers 3–5 + CA Firewall; redeploy required |
| `backend/api/index.py` | Vercel entry point. | complete |
| `backend/vercel.json` | Function config, `maxDuration: 300`. | complete |
| `backend/requirements.txt` | Python deps, including pure-Python `fpdf2` PDF generation. | complete |
| `backend/tests/test_gemini.py` | Extraction parsing, key/model failover, and notice-cache tests. | complete; Rate Shield |
| `backend/tests/test_notices_packs.py` | Notice/cache, audit-pack PDF, and accountant overview API tests. | complete |
| `backend/tests/test_phase5.py` | Filing simulation, audit-event access, and demo-seed API tests. | complete; Phase 5 |
| `backend/tests/test_auth_flows.py` | CA signup/invite linking, profile/password, one-time reset, and email-scoped login-limit tests. | complete; CA Firewall + Rate Shield |
| `backend/tests/test_ca_firewall.py` | CA data sanitization, access firewall, pack, dispute, and score tests. | complete; CA Firewall |
| `backend/.env.example` | Template. | complete |
| `backend/.env` | Local env (gitignored). | complete locally |
| `docker-compose.yml` | Postgres service. | complete |

Live backend: `https://aegis-gst-backend.vercel.app`
Last observed health check returned Vercel `FUNCTION_INVOCATION_FAILED`; runtime logs identified production `AUTH_PEPPER` startup validation failure. Verify after updating the Vercel environment and redeploying.

Vercel backend env vars: `DATABASE_URL`, `GEMINI_API_KEY`, a valid unique `AUTH_PEPPER`, `PYTHON_VERSION=3.12`, `ENVIRONMENT=production`, `EXTRACTION_CACHE_TTL_DAYS` (optional, default 60). Sessions use cryptographically random opaque tokens stored as hashes; no `SESSION_SECRET` is used.

### Backend Layer 4 — Notice triage, audit packs, and accountant overview

Progress: implemented locally. Notice upload validates PDF/JPEG/PNG files, uses
Gemini only to extract facts and prepare a localized explanation and human-review
draft, and appends triage/approval audit events. The audit-pack endpoint returns a
downloadable PDF containing open exposure, cited flags, supplier trust scores,
and recent audit history; it persists an `AuditPack` and `pack.generated` event.
The authenticated accountant overview returns active member organizations
ranked by deterministic Decimal exposure.

Verification: all 47 backend tests pass, including focused notice, PDF,
accountant-overview, simulated-filing, audit-event, and demo-seed API tests. The
lightweight API import smoke test also passes. Live deployment is still pending.

---

## 2. Frontend — what exists

| File | Purpose | Status |
|---|---|---|
| `frontend/package.json` | Next.js 16, TypeScript, Tailwind. | complete |
| `frontend/next.config.ts` | `cacheComponents: false`, `partialPrefetching: false`. | complete |
| `frontend/.env.local` | `NEXT_PUBLIC_API_URL=http://localhost:8000`. | complete locally |
| `frontend/app/layout.tsx` | Root layout renders children inside ThemeProvider, AuthProvider, and AppShell. | complete; Fintech UI |
| `frontend/app/globals.css` | Class-based light/dark tokens, ambient background, scrollbar, and compatibility color mapping. | complete; Fintech UI |
| `frontend/components/ui/Button.tsx` | Tactile indigo/secondary/danger buttons with stable inline loading spinner. | complete; Fintech UI |
| `frontend/components/ui/Input.tsx` | Labeled accessible input with validation, hints, and password visibility toggle. | complete; Fintech UI |
| `frontend/components/ui/Card.tsx` | Elevated card with optional icon, divider, title/subtitle/actions. | complete; Fintech UI |
| `frontend/components/ui/Modal.tsx` | Accessible light/dark modal. | complete; Fintech UI |
| `frontend/components/ui/LoadingSpinner.tsx` | Pulse-ring spinner with optional localized label. | complete; Fintech UI + i18n |
| `frontend/components/ui/ErrorBanner.tsx` | Dismissible light/dark error banner with localized actions. | complete; Fintech UI + i18n |
| `frontend/components/ui/Textarea.tsx` | Labeled, accessible multiline text input for editable notice replies. | complete |
| `frontend/components/ui/AnimatedNumber.tsx` | RequestAnimationFrame count-up for exposure and credit-readiness figures. | complete; motion |
| `frontend/components/AppShell.tsx` | Responsive client/CA navigation, mobile dock, six-locale selector, glossary, theme toggle, and account links. | complete; Fintech UI + i18n |
| `frontend/components/AppNavbar.tsx` | Retained legacy navbar; root layout now mounts `AppShell`. | superseded |
| `frontend/lib/authContext.tsx` | Cookie auth, synchronized locale persistence/provider, delayed cold-start notice, and client/CA route firewall. | complete; CA Firewall + i18n |
| `frontend/lib/themeContext.tsx` | System-aware, persistent class-based theme provider and toggle. | complete; Fintech UI |
| `frontend/lib/i18n.tsx` | English/Hindi UI phrase dictionaries, including supplier-phone guidance, regional English fallback, and localized GST glossary for en/hi/kn/ta/mr/te. | complete; full-app i18n |
| `frontend/lib/formatters.ts` | Locale-aware INR/date display helpers; money strings stay strings until formatting. | complete |
| `frontend/lib/apiClient.ts` | Cookie-authenticated typed client with 25-second standard and 90-second multipart timeouts, CA, reset, and dispute endpoints. | complete; CA Firewall |
| `frontend/components/auth/LoginForm.tsx` | Shared portal-aware client/CA login form. | complete; CA Firewall |
| `frontend/components/auth/SignupForm.tsx` | Shared client/CA signup and optional CA invite redemption. | complete; CA Firewall |
| `frontend/app/page.tsx` | Responsive, translated fintech landing page with ambient motion and client/CA entry points. | complete; Fintech UI + i18n |
| `frontend/app/login/page.tsx` | Client login route. | complete; CA Firewall |
| `frontend/app/signup/page.tsx` | Client signup route. | complete; CA Firewall |
| `frontend/app/ca/login/page.tsx` | CA portal login route. | complete; CA Firewall |
| `frontend/app/ca/signup/page.tsx` | CA signup and invite route. | complete; CA Firewall |
| `frontend/app/forgot-password/page.tsx` | Password-reset request and development code display. | complete; CA Firewall |
| `frontend/app/reset-password/page.tsx` | One-time reset-code password update form. | complete; CA Firewall |
| `frontend/app/account/page.tsx` | Profile, locale, password change, and CA invite redemption. | complete; CA Firewall + i18n |
| `frontend/app/dashboard/page.tsx` | Protected Leak Ledger with animated exposure, readiness gauge, MSME seeding, and reconciliation. | complete; Frontend Layers 3/5 + motion + i18n |
| `frontend/app/upload/page.tsx` | Protected invoice upload with client-side 1280px/JPEG 0.82 compression and localized review UI. | implemented; live Gemini gate pending |
| `frontend/app/invoices/page.tsx` | Protected, translated invoice list with risk summaries and status filters. | complete; Frontend Layer 2 + i18n |
| `frontend/app/invoices/[id]/page.tsx` | Translated rule review, validation, and WhatsApp dispute draft with phone normalization. | complete; Frontend Layer 2 + CA Firewall + i18n |
| `frontend/app/notices/page.tsx` | Prioritized notice queue with upload, editable replies, approval, and localized UI. | complete; Frontend Layer 4 + i18n |
| `frontend/app/pack/page.tsx` | Exposure and PDF pack, simulated filing receipt, audit trail, and translated UI. | complete; Frontend Layers 4 and 5 + i18n |
| `frontend/app/accountant/page.tsx` | CA-only ranked client triage with animated exposure/readiness, sanitized flags, and trust scores. | complete; CA Firewall + motion + i18n |
| `frontend/app/settings/page.tsx` | Owner-only CA assignment, invite-code display, and revocation. | complete; CA Firewall + i18n |

Frontend Vercel env vars: `NEXT_PUBLIC_API_URL=https://aegis-gst-backend.vercel.app`

Live frontend: `https://aegisgst.vercel.app`

---

## 3. File registry — what to add

### 3.1 Foundation

| File | Purpose |
|---|---|
| `frontend/types/contracts.ts` | Auth, invoice, ledger, supplier trust, notice, accountant, filing, audit, and demo response types. |
| `frontend/lib/apiClient.ts` | Typed API client with readable validation errors, bounded timeouts, and Phase 5 endpoints. |

### 3.2 Shared UI primitives

| File | Purpose |
|---|---|
| `frontend/components/ui/Button.tsx` | Button with variants + loading state. |
| `frontend/components/ui/Input.tsx` | Labeled input with error/hint. |
| `frontend/components/ui/Card.tsx` | Card container with title/subtitle/actions. |
| `frontend/components/ui/Modal.tsx` | Accessible modal. |
| `frontend/components/ui/LoadingSpinner.tsx` | Spinner with optional label. |
| `frontend/components/ui/ErrorBanner.tsx` | Dismissible error banner. |

### 3.3 Auth context

| File | Purpose |
|---|---|
| `frontend/lib/authContext.tsx` | `AuthProvider` + `useAuth()`. Calls `api.auth.me()` on mount. |

### 3.4 Updated wiring

| File | Change |
|---|---|
| `frontend/app/layout.tsx` | Wrap children in `<AuthProvider>`. |
| `frontend/app/page.tsx` | Replace inline fetch with `useAuth()`. |
| `frontend/app/login/page.tsx` | Replace inline fetch with `api.auth.login` + `refresh()`. |
| `frontend/app/signup/page.tsx` | Replace inline fetch with `api.auth.signup` + `refresh()`. |

### 3.5 New pages

| File | Purpose | Backend endpoints |
|---|---|---|
| `frontend/app/dashboard/page.tsx` | Organization dashboard with live risk queue and GSTR-2B reconciliation. | `GET /leak-ledger`, `POST /reconcile/gstr2b` |
| `frontend/app/upload/page.tsx` | Upload + extraction review. | `POST /documents/upload` |
| `frontend/app/invoices/page.tsx` | Invoice list, status filters, and risk totals. | `GET /invoices` |
| `frontend/app/invoices/[id]/page.tsx` | Rule flags and corrected-field confirmation. | `GET /invoices/{id}`, `PATCH /invoices/{id}/confirm` |
| `frontend/app/notices/page.tsx` | Notice list, PDF/image upload, deadline priority, editable reply approval. | `/notices`, `/notices/upload`, `/notices/{id}/approve` |
| `frontend/app/pack/page.tsx` | Return-prep and audit-pack summary with PDF download. | `/leak-ledger`, `/packs/generate` |
| `frontend/app/accountant/page.tsx` | Client exposure queue with one-click current-organization switching. | `/accountant/overview` |
| `frontend/app/settings/page.tsx` | Reserved shell. | — |

---

## 4. Step-by-step build order

Each step has a verify gate. Do not proceed if the gate fails.

### Step 1 — Land the foundation

1. Save `frontend/types/contracts.ts`.
2. Save `frontend/lib/apiClient.ts`.
3. Verify `npm run build` passes with no TypeScript errors. If it fails, the alias is wrong — check `tsconfig.json` `paths`.
4. Verify `frontend/.env.local` contains `NEXT_PUBLIC_API_URL=http://localhost:8000`.

Gate: `npm run build` succeeds locally.

Progress: `apiClient` applies a 90-second timeout to `FormData` requests and
keeps standard request timeouts at 25 seconds. The production build passes and
the local API URL is configured.

### Step 2 — Shared UI primitives

1. Create each file in `frontend/components/ui/`.
2. Verify `npm run build` still passes.

Gate: build succeeds; each primitive imports cleanly.

### Step 3 — Auth context

1. Create `frontend/lib/authContext.tsx`.
2. Update `frontend/app/layout.tsx` to mount `<AuthProvider>`.
3. Do NOT refactor pages yet.
4. Verify in the browser (`npm run dev`): landing page renders. If spinner forever, AuthProvider is not mounted correctly or `/auth/me` is failing due to CORS.

Gate: landing renders; network tab shows `GET /auth/me` returning 200 (logged in) or 401 (logged out).

Progress: the provider is mounted and the login/signup forms and root page use `apiClient`; no application page makes a raw `fetch()` call. Standard API calls time out after 25 seconds and multipart calls after 90 seconds; auth loading displays a wake-up message after 3 seconds. `refresh()` always clears loading in `finally` after success, 401, network error, or timeout.

### Step 4 — Refactor existing pages

1. `app/page.tsx` — replace inline fetch with `useAuth()`.
2. `app/login/page.tsx` — replace inline fetch with `api.auth.login`.
3. `app/signup/page.tsx` — replace inline fetch with `api.auth.signup`.
4. Verify in browser:
   - Sign up fresh user → redirected to `/` → shows "Hi, email".
   - Refresh → still logged in.
   - Log out → back to buttons.
   - Log in → works.

Gate: all four flows pass.

Progress: browser signup, login, reload/session persistence, logout, and protected-route redirect were verified against the local API.

### Step 5 — Dashboard

1. Create `frontend/app/dashboard/page.tsx`.
2. Verify: loads, shows current org, "Upload" CTA navigates to `/upload`.

Gate: dashboard reachable after login.

Progress: the authenticated dashboard displays the current organization and role, supports organization switching, and links to invoice review. The live Leak Ledger and GSTR-2B reconciliation flow are implemented under Frontend Layer 3. Protected pages show a redirect spinner instead of returning a blank page when the session is absent.

### Step 6 — Upload page

1. Create `frontend/app/upload/page.tsx`.
2. Use `api.vision.analyzeImage(currentOrg.org_id, file)`.
3. Verify end-to-end:
   - Upload a real bill image.
   - Response in up to 20s (first upload) or <100ms (repeat).
   - Extracted fields render next to the image.
   - Confidence `< 0.6` fields are highlighted amber.
   - Re-uploading the same image returns instantly with `duplicate: true`.

Gate: extraction works from the browser, not just Swagger.

Progress: upload validation, local preview, org-aware access, confidence review, duplicate messaging, and API error handling are implemented. The upload contract and org-scoped duplicate response were verified with a mocked extraction; no live Gemini request was made, so the Step 6 end-to-end gate remains pending.

### Frontend Layer 2 — Invoice list and deterministic rule review

Progress: complete. The protected invoice list supports All, Pending review, and Extraction confirmed filters and displays totals, open flag counts, and amount at risk. Invoice detail shows versioned rule citations and confidence-highlighted editable fields; confirmation stays disabled until text lengths, GSTIN format/checksum, and amount format/range validation pass, then records extraction review and re-evaluates rules. Confirmation does not clear remaining compliance flags, which remain active on the Leak Ledger. Typed API methods and the wire contract cover `GET /invoices`, `GET /invoices/{id}`, and `PATCH /invoices/{id}/confirm`. Monetary form values remain strings and are parsed only for display.

Verification: frontend production build and lint pass; invoice API response shapes are covered by backend tests. Live deployment and browser integration against production are not verified.

### Frontend Layer 3 — Live Leak Ledger and GSTR-2B reconciliation

Progress: complete locally. The typed API client supports loading the
organization's Leak Ledger, uploading a GSTR-2B CSV as multipart field `file`,
and retrieving supplier trust details. The dashboard shows an Indian-numbered
at-risk summary, ranked compliance findings with rule citations and supplier
trust scores, a review link per invoice, and a reconciliation modal with
matched/missing/mismatch/new-flag results. Successful reconciliation refreshes
the ledger. Only owners and accountants see the upload and reconciliation
actions; the API still enforces role permissions.

Verification: `npm run lint` and `npm run build` pass. Live browser/API
integration is not verified: the backend's last observed health check returned
Vercel `FUNCTION_INVOCATION_FAILED` due to production `AUTH_PEPPER` validation.
Restore the backend health and redeploy before claiming the production flow
works.

### Validation feedback

Progress: complete locally. The API client converts all FastAPI 422 issues into
plain-language messages, keeps field-to-message mappings for inline form
feedback, and avoids exposing internal request paths. Login, signup, invoice
confirmation, upload, and reconciliation surfaces show readable validation
feedback. Known invoice field length and amount-format limits are checked before
confirmation is sent.

### Frontend Layer 4 — Notice triage, audit packs, and accountant workspace

Progress: complete locally. The notice page uploads supported notice files,
prioritizes open notices by due date, displays countdowns and explanations, and
lets owners/accountants edit and approve persisted reply drafts. The pack page
shows live organization exposure and its evidence checklist before downloading
the generated PDF. The `/accountant` queue displays backend-ranked organizations
and switches the active organization before opening its dashboard. The shared
navbar and auth context provide en/hi/kn/ta/mr/te translations and a localized
GST glossary; canonical rule IDs remain unchanged.

Verification: `npm run lint` and `npm run build` pass. Backend approval
persistence and all 47 backend tests pass; live browser integration and
deployment are not verified.

### Phase 5 — Simulated filing, audit history, and MSME demo data

Progress: implemented locally. The dashboard offers owners/accountants an
idempotent "Load Sample MSME Data" action when the Leak Ledger has no open
issues; the seeded invoices produce deterministic flags totaling ₹34,500.00,
with supplier trust data and a sample ASMT-10 notice. The pack page can
simulate a filing, display its ARN and GSP disclaimer, and list the latest 50
organization-scoped audit events, refreshing the trail after a simulation.

Verification: all 47 backend tests, `npm run lint`, and `npm run build` pass.
Live browser integration and deployment are not verified.

### Rate Shield, browser compression, and full-app localization

Progress: implemented locally. Gemini accepts comma-separated API keys, rotates
keys across attempts, cascades from Flash to Flash Lite, caps each upstream
call at 12 seconds, uses a 0.5-second backoff for 429/503 responses, and stops
the combined retry/fallback loop at 20 seconds. Notice extraction uses a
persistent SHA-256 cache scoped to the source bytes and locale, while retaining
a distinct notice/audit record for every upload. Login throttling is scoped to
client IP plus normalized email (15 attempts per five minutes; process-local).
Invoice images are compressed in the browser to at most 1280px wide at JPEG
quality 0.82 before analysis.

English and Hindi UI dictionaries now cover the landing, authentication,
dashboard, upload, invoice, notice, audit-pack, account, settings, and CA
workspace screens. Kannada, Tamil, Marathi, and Telugu retain localized GST
glossary text and fall back to English for untranslated UI phrases. Rule IDs and
source records remain canonical. The shell includes locale selection, distinct
theme/account/settings controls, and animated number/status/gauge treatments.

Verification: all 49 backend tests pass; `npm run lint` and `npm run build` pass.
No live Gemini or browser-to-production integration has been exercised.

### Step 7 — Push and deploy

1. `git add frontend/ && git commit -m "frontend: foundation + auth + dashboard + upload"`.
2. `git push`.
3. Wait for Vercel builds (frontend + backend) to go green.
4. Verify on `https://aegisgst.vercel.app`:
   - Sign up → dashboard → upload → fields appear.
   - Cookie present in DevTools → Application → Cookies for `aegis-gst-backend.vercel.app`.

Gate: full flow works on the live URL.

### Step 8 — Remaining product surfaces

Only after Step 7 is fully green:

1. `/notices`, `/pack`, and `/accountant` workflows are implemented under
   Frontend Layer 4. `/settings` manages CA viewer assignments; `/account`
   manages profile and password flows. The invoice routes are implemented under
   Frontend Layer 2 and include manual WhatsApp dispute drafts.
2. CA route isolation, client data sanitization, and light/dark theme behavior
   are implemented locally.

Gate: routes exist; nothing regresses. Live deployment is not claimed.

---

## 5. Ground rules (do not break)

1. Never hard-code the backend URL. Use `process.env.NEXT_PUBLIC_API_URL` only, through `apiClient`.
2. Never attach `Authorization` headers. Auth is cookie-only via `credentials: "include"`.
3. Never set `Content-Type` on file uploads. The browser must add the multipart boundary.
4. `org_id` is a query parameter for `/documents/upload`, not a form field.
5. The file form field name is `file` — not `image`, not `document`, not `upload`.
6. Amounts from the backend are strings. Parse with `parseFloat` only at display time; keep them as strings in state.
7. `confidence` is a 0–1 float. `0` means "not extracted". Use `< 0.6` as review threshold.
8. Upload responses always include `duplicate` (`false` for new uploads, `true` for org-scoped duplicates).
9. Every protected page guards with `useAuth()`. Do not assume the user is present.
10. Every async action has try/catch. Every `ApiError` shows a message the user can read.

---

## 6. Current state summary

Previously verified:
- Backend signup / login / logout / me (via Swagger)
- Backend upload + extraction (via Swagger, once Gemini succeeds)

Currently blocked:
- The last observed backend health check at `https://aegis-gst-backend.vercel.app/health` returned Vercel `FUNCTION_INVOCATION_FAILED`; runtime logs identified production `AUTH_PEPPER` startup validation failure.

Not yet verified:
- Valid invoice extraction against Gemini has not been exercised from the browser.
- Production SMTP password-reset delivery has not been configured or verified.
- The new CA, password recovery, and supplier dispute workflows have not been
  deployed or exercised against the production backend.
- The frontend/backend changes in this worktree have not been deployed.

Available backend endpoints:
- `GET /invoices`, `GET /invoices/{id}`, and `PATCH /invoices/{id}/confirm` power Layer 2.
- `GET /leak-ledger`, `POST /reconcile/gstr2b`, and `GET /suppliers/{gstin}/trust` are implemented in Backend Layer 3.
- Notice triage, audit-pack generation, and accountant overview APIs power Frontend Layer 4.
- `POST /filings/simulate`, `GET /audit-events`, and `POST /demo/seed` power Phase 5.
- CA accounts, invites, sanitized client summaries, CA packs, account recovery,
  credit readiness, and WhatsApp dispute drafts are implemented locally.

Organization profile editing beyond CA access management is not implemented.
The new local backend/frontend work remains undeployed.