# AegisGST — Frontend Blueprint

Page-by-page sitemap, what each page calls, and the shared UI + auth primitives that every page will use.

---

## 1. Sitemap

| Route | Auth required | Purpose | Backend calls |
|---|---|---|---|
| `/` | optional | Landing. Logged in → "Hi, email + org list"; logged out → Log in / Sign up buttons. | `GET /auth/me` |
| `/login` | no | Login form. | `POST /auth/login` |
| `/signup` | no | Signup form. | `POST /auth/signup` |
| `/dashboard` | yes | Owner home with live Leak Ledger, upload and reconciliation actions, and one-click MSME demo data when no issues are open. | `GET /auth/me`, `GET /leak-ledger`, `POST /reconcile/gstr2b`, `POST /demo/seed` |
| `/upload` | yes | Upload a bill + review extracted fields side-by-side with the image. | `POST /documents/upload?org_id=` |
| `/invoices` | yes | List of invoices for the current org. | `GET /invoices?org_id=` (planned) |
| `/invoices/[id]` | yes | Invoice detail with confidence-highlighted fields. | `GET /invoices/{id}` (planned) |
| `/notices` | yes | Prioritized notices, deadlines, editable reply drafts, and approval. | `GET /notices?org_id=`, `POST /notices/upload`, `PATCH /notices/{id}/approve` |
| `/pack` | yes | Current exposure, evidence checklist, PDF download, simulated filing receipt, and append-only audit trail. | `GET /leak-ledger`, `POST /packs/generate`, `POST /filings/simulate`, `GET /audit-events` |
| `/settings` | yes | Org settings. | `PATCH /orgs/{org_id}` (planned) |
| `/accountant` | yes | Multi-client CA triage queue ranked by exposure. | `GET /accountant/overview` |

The organization settings route still awaits a backend endpoint.

---

## 2. Global auth state

Backend uses an HTTP-only cookie. The frontend cannot read it — it asks the backend "who am I?" via `GET /auth/me` with `credentials: "include"`.

### AuthProvider (`lib/authContext.tsx`)

```ts
interface AuthContextValue {
  user: MeUser | null;
  memberships: MeMembership[];
  currentOrg: MeMembership | null;      // first membership, or user-selected
  loading: boolean;                     // true while /auth/me is in flight
  slowWakeup: boolean;                  // true after 3s of session loading
  refresh: () => Promise<boolean>;      // re-fetch /auth/me; false if unauthenticated
  setCurrentOrg: (orgId: Uuid) => void; // switch active org
  logout: () => Promise<void>;          // calls api.auth.logout, clears state
}
```

Behavior:
1. On mount, calls `api.auth.me()` with `credentials: "include"`. The request times out after 25 seconds so Vercel cold starts up to 20 seconds can complete without leaving the app on a loading spinner indefinitely.
2. If 200 → sets `user`, `memberships`, picks `memberships[0]` as `currentOrg`, `loading = false`.
3. If 401 → `user = null`, `loading = false`. Does not throw.
4. Any other error or timeout → global banner with a retry action, but no crash or endless loading state.
5. `logout()` calls `api.auth.logout()`, then `refresh()`.
6. `refresh()` is exposed so pages can call it after signup/login.
7. `refresh()` always clears `loading` in `finally`, including when the session request fails.
8. If auth is still loading after 3 seconds, set `slowWakeup` and show "Waking up compliance server (first load takes ~15s)..."; clear that state when loading finishes.

Mount `AuthProvider` in `app/layout.tsx` outside all page components.
The provider also exposes the selected locale, translation helper, and
GST glossary; the shared navbar offers English, Hindi, Kannada, Tamil, Marathi,
and Telugu.

### Page guard pattern

Client component pattern (`"use client"`):

```tsx
const { user, loading } = useAuth();
useEffect(() => {
  if (!loading && !user) router.replace("/login");
}, [loading, user, router]);
if (loading) return <LoadingSpinner />;
if (!user) return <LoadingSpinner label="Redirecting to login..." />;
```

---

## 3. Reusable UI primitives

Create under `frontend/components/ui/`.

### `Button.tsx`

```ts
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md";
  loading?: boolean;   // shows spinner + disables
  fullWidth?: boolean;
}
```

Behavior: `loading` disables the button, replaces label with a spinner, keeps original width.

### `Input.tsx`

```ts
interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  required?: boolean;   // adds asterisk to label
}
```

Behavior: renders `<label>`, `<input>`, error text (red) if `error`, hint text (gray) otherwise.

### `Card.tsx`

```ts
interface CardProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;   // right-aligned in header
  children: React.ReactNode;
  className?: string;
}
```

### `Modal.tsx`

```ts
interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg";
}
```

Behavior: fixed overlay, focuses modal, ESC closes, click outside closes, traps tab focus. Uses a portal.

### `LoadingSpinner.tsx`

```ts
interface LoadingSpinnerProps {
  size?: "sm" | "md" | "lg";
  label?: string;   // optional caption below spinner
}
```

### `ErrorBanner.tsx`

```ts
interface ErrorBannerProps {
  message: string;
  onDismiss?: () => void;
  onRetry?: () => void;
}
```

Behavior: red banner, dismiss button, optional "Try again" that calls `onRetry`.

### Usage rules

- Every form uses `<Input>` and `<Button>` — no raw `<input>` or `<button>` in page files.
- Every list page wraps content in `<Card>`.
- Every async action that can fail uses `try/catch` and surfaces errors through `<ErrorBanner>` (or form-level error `<p>` for validations).
- Every async page shows `<LoadingSpinner>` while `loading === true`. Never a blank screen.

---

## 4. Page-by-page spec

### `/` — Landing

- Auth: optional. Does not redirect.
- Fetch: `api.auth.me()` via AuthProvider.
- Logged out: heading "AegisGST", tagline "The shield between your business and the paperwork", `<Button href="/login">Log in</Button>` + `<Button href="/signup">Sign up</Button>`.
- Logged in: "Hi, {email}", list of org cards (`org_name`, `role`), `<Button onClick={logout}>Log out</Button>`, `<Button href="/dashboard">Go to dashboard</Button>`.
- States: loading → spinner. Error → banner.

### `/login`

- Auth: public. If already logged in, redirect to `/`.
- Submit: `api.auth.login({ email, password })`.
- Success: `await refresh()`; redirect only if the session is verified.
- Failure: `ApiError` message → red text below form. 401 → "Invalid email or password." 422 → readable field-level messages.
- Fields: `email` (required, type=email), `password` (required, type=password).

### `/signup`

- Auth: public. If already logged in, redirect to `/`.
- Submit: `api.auth.signup({ email, password, org_name })`.
- Success: same as login — verify with `refresh()` then `router.push("/")`.
- Failure: 409 → "This email is already registered. Try logging in." 422 → readable field-level messages.
- Fields: `org_name` (required), `email` (required), `password` (required, min 8).

### `/dashboard`

- Auth: required.
- Fetch: from AuthProvider — `currentOrg`, `user`.
- UI:
  - Header: "Welcome back, {email}".
  - Org card: `org_name` + `role` badge.
  - Live Leak Ledger with at-risk total, prioritized compliance findings, and supplier trust scores.
  - "Upload a bill" link to `/upload`, "View invoices" link to `/invoices`, and GSTR-2B reconciliation for owners and accountants.
- When the ledger has no open issues, owners and accountants can load the idempotent sample MSME invoices, deterministic flags, supplier trust, and notice; refresh the ledger after seeding.
- Actions: "Log out" button.

### `/invoices/[id]`

- Auth: required. Load the invoice and its current compliance flags for the selected organization.
- Editable extracted fields show validation errors as the user edits them.
- Keep confirmation disabled while any field fails the API's length, GSTIN format/checksum, amount-format, or amount-range validation. Null values remain allowed where the API contract allows them.
- Submission revalidates the fields before calling `PATCH /invoices/{id}/confirm`; the backend remains the final validator. Confirmation records review of extracted data only. Open compliance flags remain active and are re-evaluated, but do not independently block confirmation.

### `/upload`

- Auth: required.
- Org source: `currentOrg` from AuthProvider. If null, redirect to `/dashboard`.
- Upload access requires the selected organization role to be `owner` or `accountant`.
- Flow:
  1. File input (accept `image/*`) → preview thumbnail.
  2. `<Button onClick={handleUpload} loading={uploading}>Extract</Button>`.
  3. `handleUpload` calls `api.vision.analyzeImage(currentOrg.org_id, file)`.
  4. On success: `<Card>` with two columns — image left, extracted fields right. Fields with `confidence < 0.6` get an amber highlight.
  5. On `duplicate: true`: banner "This bill has already been uploaded for this org." Still show the fields.
  6. On `ApiError`: `<ErrorBanner>` with the message. 502 → "Could not read this bill. Try another image or retry."
- After success: "Back to dashboard" and "Upload another" buttons.
- Notes:
  - Do NOT set `Content-Type: multipart/form-data` manually — the apiClient does it correctly.
  - Do NOT send `org_id` in the form body — the apiClient adds it to the query string.

### `/invoices`, `/invoices/[id]`, `/notices`, `/pack`, `/accountant`, `/settings`

- Invoice pages are implemented under Frontend Layer 2. The notice triage,
  audit-pack, and accountant overview workflows are implemented under Frontend
  Layer 4. `/settings` still awaits a backend organization-settings endpoint.

### Phase 5 — Demo data, simulated filing, and audit history

- The dashboard offers "Load Sample MSME Data" to owners/accountants only when
  the Leak Ledger has no open issues. It refreshes the ledger after the
  idempotent seed request and reports request errors visibly.
- The pack page provides "Simulate GST Filing" for owners/accountants. Show the
  returned ARN, open-flag count, filing timestamp, and the GSP-licensing
  disclaimer; this is a simulation and never submits a real return.
- The pack page lists the latest 50 organization-scoped audit events in
  descending time order, including actor, entity, and expandable JSON metadata.
  Refresh the list after simulated filing so the appended event is visible.

---

## 5. Styling conventions

- Tailwind is already set up.
- Base font stack and colors match the current `app/globals.css`. Do not override globals per page.
- The app uses a fixed light color scheme: `#f8fafc` background and `#0f172a` foreground.
- `app/layout.tsx` (root) sets `<html>` / `<body>` and mounts `AuthProvider`.
- Default page padding: `p-8` inside a `max-w-*` container. Adjust per page.
- Every page must be usable on mobile — Tailwind responsive classes (`md:`, `lg:`).

---

## 6. Error handling conventions

- Every async action in a page: `try/catch`, catch `ApiError`, show message.
- For HTTP 422 responses, display every validation issue in simple language. Show a field-specific message beside its input when available; do not expose raw Pydantic locations such as `body.vendor_gstin`.
- Validate known input limits before submit where possible, and keep server-side validation as the final authority.
- Every state-changing action (upload, save, login) disables the submit button while in flight.
- Never `alert()`. Use `<ErrorBanner>` or inline error text.
- Never swallow errors silently. If the user cannot act on it, still show a dismissible banner.

---

## 7. Build order

See `PROJECT_INDEX.md` §"Step-by-step build order". Each step depends on the previous.

---
