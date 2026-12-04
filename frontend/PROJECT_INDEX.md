
# AegisGST — Project Index

Single source of truth for what exists, what is missing, and the exact order to build it.

---

## 1. Backend

| File | Purpose | Status |
|---|---|---|
| `backend/app/__init__.py` | Loads `.env` on package import. | complete |
| `backend/app/db.py` | `engine`, `SessionLocal`, `Base`, `get_db()`. | complete |
| `backend/app/models.py` | Auth, organization, document, invoice, rule, compliance flag, and audit models. | complete |
| `backend/app/schemas.py` | Pydantic schemas. | complete |
| `backend/app/security.py` | Argon2id hashing, session tokens. | complete |
| `backend/app/deps.py` | `current_user`, `require_role`. | complete |
| `backend/app/auth.py` | `/auth/*` endpoints, cookie handling. | complete |
| `backend/app/documents.py` | `POST /documents/upload` with dedup. | complete |
| `backend/app/rules_engine.py` | Versioned deterministic GST/E-way rules and invoice evaluation. | complete |
| `backend/app/invoices.py` | Membership-guarded invoice list, detail, and confirmation APIs. | complete |
| `backend/app/gemini.py` | Extraction with fallback models, TTL cache. | complete |
| `backend/app/main.py` | FastAPI app, CORS/origin checks, startup rule seeding, and route mounting. | local changes verified; not redeployed |
| `backend/api/index.py` | Vercel entry point. | complete |
| `backend/vercel.json` | Function config, `maxDuration: 300`. | complete |
| `backend/requirements.txt` | Python deps. | complete |
| `backend/.env.example` | Template. | complete |
| `backend/.env` | Local env (gitignored). | complete locally |
| `docker-compose.yml` | Postgres service. | complete |

Live backend: `https://aegis-gst-backend.vercel.app`
Health: `curl.exe https://aegis-gst-backend.vercel.app/health` → `{"status":"ok","db":"ok"}`

Vercel backend env vars: `DATABASE_URL`, `GEMINI_API_KEY`, `AUTH_PEPPER`, `PYTHON_VERSION=3.12`, `ENVIRONMENT=production`, `EXTRACTION_CACHE_TTL_DAYS` (optional, default 60). Sessions use cryptographically random opaque tokens stored as hashes; no `SESSION_SECRET` is used.

---

## 2. Frontend — what exists

| File | Purpose | Status |
|---|---|---|
| `frontend/package.json` | Next.js 16, TypeScript, Tailwind. | complete |
| `frontend/next.config.ts` | `cacheComponents: false`, `partialPrefetching: false`. | complete |
| `frontend/.env.local` | `NEXT_PUBLIC_API_URL=http://localhost:8000`. | complete locally |
| `frontend/app/layout.tsx` | Root layout with `AuthProvider` mounted. | complete |
| `frontend/app/globals.css` | Tailwind entry. | complete |
| `frontend/components/ui/Button.tsx` | Button with variants + loading state. | complete |
| `frontend/components/ui/Input.tsx` | Labeled input with error/hint. | complete |
| `frontend/components/ui/Card.tsx` | Card container with title/subtitle/actions. | complete |
| `frontend/components/ui/Modal.tsx` | Accessible modal. | complete |
| `frontend/components/ui/LoadingSpinner.tsx` | Spinner with optional label. | complete |
| `frontend/components/ui/ErrorBanner.tsx` | Dismissible error banner. | complete |
| `frontend/lib/authContext.tsx` | Auth state and cookie-session actions. | complete |
| `frontend/app/page.tsx` | Auth-aware landing page. | complete |
| `frontend/app/login/page.tsx` | Login form using `apiClient`. | complete |
| `frontend/app/signup/page.tsx` | Signup form using `apiClient`. | complete |
| `frontend/app/dashboard/page.tsx` | Protected dashboard with upload and invoice actions. | complete |
| `frontend/app/upload/page.tsx` | Protected invoice upload and extraction review. | implemented; live Gemini gate pending |
| `frontend/app/invoices/page.tsx` | Protected invoice list with status filters and risk summaries. | complete; Frontend Layer 2 |
| `frontend/app/invoices/[id]/page.tsx` | Protected rule review and invoice confirmation form. | complete; Frontend Layer 2 |

Frontend Vercel env vars: `NEXT_PUBLIC_API_URL=https://aegis-gst-backend.vercel.app`

Live frontend: `https://aegisgst.vercel.app`

---

## 3. File registry — what to add

### 3.1 Foundation

| File | Purpose |
|---|---|
| `frontend/types/contracts.ts` | Auth, upload, invoice, and compliance response types. |
| `frontend/lib/apiClient.ts` | Centralized typed API client, including invoice endpoints. |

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
| `frontend/app/dashboard/page.tsx` | Organization dashboard with upload and invoice links. | `useAuth` |
| `frontend/app/upload/page.tsx` | Upload + extraction review. | `POST /documents/upload` |
| `frontend/app/invoices/page.tsx` | Invoice list, status filters, and risk totals. | `GET /invoices` |
| `frontend/app/invoices/[id]/page.tsx` | Rule flags and corrected-field confirmation. | `GET /invoices/{id}`, `PATCH /invoices/{id}/confirm` |
| `frontend/app/notices/page.tsx` | Reserved shell. | — |
| `frontend/app/pack/page.tsx` | Reserved shell. | — |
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

Progress: the provider is mounted, the landing renders, and the browser receives `401` from the local API when signed out. The login/signup forms and root page now use `apiClient`; no application page makes a raw `fetch()` call.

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

Progress: the authenticated dashboard displays the current org and role, has upload and invoice actions, and includes the Leak Ledger placeholder. The upload CTA navigates to `/upload`; multiple-org selection and owner/accountant permissions are supported. Invoice history links to the implemented `/invoices` route.

### Step 6 — Upload page

1. Create `frontend/app/upload/page.tsx`.
2. Use `api.vision.analyzeImage(currentOrg.org_id, file)`.
3. Verify end-to-end:
   - Upload a real bill image.
   - Response in 3–45s (first upload) or <100ms (repeat).
   - Extracted fields render next to the image.
   - Confidence `< 0.6` fields are highlighted amber.
   - Re-uploading the same image returns instantly with `duplicate: true`.

Gate: extraction works from the browser, not just Swagger.

Progress: upload validation, local preview, org-aware access, confidence review, duplicate messaging, and API error handling are implemented. The upload contract and org-scoped duplicate response were verified with a mocked extraction; no live Gemini request was made, so the Step 6 end-to-end gate remains pending.

### Frontend Layer 2 — Invoice list and deterministic rule review

Progress: complete. The protected invoice list supports All, Pending review, and Confirmed filters and displays totals, open flag counts, and amount at risk. Invoice detail shows versioned rule citations and confidence-highlighted editable fields; owner/accountant confirmation re-evaluates rules and refreshes the displayed flags. Typed API methods and the wire contract cover `GET /invoices`, `GET /invoices/{id}`, and `PATCH /invoices/{id}/confirm`. Monetary form values remain strings and are parsed only for display.

Verification: frontend production build and lint pass; invoice API response shapes are covered by backend tests. Live deployment and browser integration against production are not verified.

### Step 7 — Push and deploy

1. `git add frontend/ && git commit -m "frontend: foundation + auth + dashboard + upload"`.
2. `git push`.
3. Wait for Vercel builds (frontend + backend) to go green.
4. Verify on `https://aegisgst.vercel.app`:
   - Sign up → dashboard → upload → fields appear.
   - Cookie present in DevTools → Application → Cookies for `aegis-gst-backend.vercel.app`.

Gate: full flow works on the live URL.

### Step 8 — Remaining reserved shells

Only after Step 7 is fully green:

1. Create empty shells for `/notices`, `/pack`, and `/settings` — each a `<Card>Coming soon.</Card>`. The invoice routes are now implemented as Frontend Layer 2.
2. Reserves routes so future work just fills them in.

Gate: routes exist; nothing regresses.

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

Working today (verify before adding):
- Backend health: `https://aegis-gst-backend.vercel.app/health` → `{"status":"ok","db":"ok"}`
- Backend signup / login / logout / me (via Swagger)
- Backend upload + extraction (via Swagger, once Gemini succeeds)

Not yet verified or implemented:
- Valid invoice extraction against Gemini has not been exercised from the browser.
- `/notices`, `/pack`, `/settings`, and accountant pages remain unimplemented; Step 8 remains behind the deploy gate.
- The frontend/backend changes in this worktree have not been deployed.

Available backend endpoints:
- `GET /invoices`, `GET /invoices/{id}`, and `PATCH /invoices/{id}/confirm` power Frontend Layer 2.

Blocked on backend:
- `GET /notices`, `POST /packs/generate`, `PATCH /orgs/{id}`, and `GET /leak-ledger` are not implemented.