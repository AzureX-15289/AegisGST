AEGISGST FRONTEND RULES (MANDATORY):
1. Always read `frontend/PROJECT_INDEX.md`, `frontend/FRONTEND_BLUEPRINT.md`, and `frontend/API_CONTRACT.md` first before writing or editing code.
2. Follow the exact Step-by-Step Build Order in `frontend/PROJECT_INDEX.md`—never skip a verify gate.
3. Never attach Authorization headers; auth uses HTTP-only cookies via `credentials: "include"` inside `frontend/lib/apiClient.ts`.
4. Never write raw fetch() calls in pages—use `api` from `@/lib/apiClient` and types from `@/types/contracts`.
5. Keep monetary amounts as strings in state; parse with `parseFloat` only when displaying.
6. Use `<Input>`, `<Button>`, `<Card>`, `<LoadingSpinner>`, and `<ErrorBanner>` from `@/components/ui/`.
7. After completing any file, list the exact status updates for `frontend/PROJECT_INDEX.md`.
