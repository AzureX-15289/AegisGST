// lib/apiClient.ts
// Centralized, typed API client for the AegisGST backend.
// Uses HTTP-only cookies for auth — every request sets credentials: "include".
// There is no Bearer token. Do not add an Authorization header.
//
// Usage:
//   import { api } from "@/lib/apiClient";
//   const me = await api.auth.me();                       // throws ApiError on 4xx/5xx
//   const res = await api.vision.analyzeImage(orgId, file);

import type {
  AuthLogoutResponse,
  AuthOkResponse,
  ExtractedInvoiceFields,
  HealthResponse,
  ImageAnalysisResponse,
  InvoiceDetailResponse,
  InvoiceStatus,
  InvoiceSummary,
  LoginRequest,
  MeResponse,
  RootResponse,
  SignupRequest,
} from "@/types/contracts";
import type { ApiErrorBody } from "@/types/contracts";

// ---------------------------------------------------------------------------
// ApiError
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  public readonly status: number;
  public readonly body: ApiErrorBody | null;
  public readonly url: string;

  constructor(status: number, message: string, body: ApiErrorBody | null, url: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
    this.url = url;
  }

  /** Validation errors (HTTP 422) return an array; other errors return a string. */
  get detail(): string | ApiErrorBody["detail"] | null {
    return this.body?.detail ?? null;
  }

  isUnauthorized(): boolean {
    return this.status === 401;
  }

  isForbidden(): boolean {
    return this.status === 403;
  }

  isValidation(): boolean {
    return this.status === 422;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isValidationBody(body: unknown): body is ApiErrorBody & { detail: unknown[] } {
  return (
    typeof body === "object" &&
    body !== null &&
    "detail" in body &&
    Array.isArray((body as { detail: unknown }).detail)
  );
}

function extractErrorMessage(status: number, body: unknown): string {
  if (isValidationBody(body)) {
    const first = body.detail[0] as { msg?: string; loc?: unknown[] } | undefined;
    const loc = Array.isArray(first?.loc) ? first.loc.join(".") : "body";
    return `Validation error at ${loc}: ${first?.msg ?? "invalid input"}`;
  }
  if (
    typeof body === "object" &&
    body !== null &&
    "detail" in body &&
    typeof (body as { detail: unknown }).detail === "string"
  ) {
    return (body as { detail: string }).detail;
  }
  return `Request failed with status ${status}`;
}

// ---------------------------------------------------------------------------
// ApiClient
// ---------------------------------------------------------------------------

class ApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    // Trim trailing slash so callers can build paths without worrying about //.
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  // -------------------------------------------------------------------------
  // Core request method
  // -------------------------------------------------------------------------

  private async request<T>(
    path: string,
    init?: RequestInit & { json?: unknown },
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const { json, ...requestInit } = init ?? {};

    const headers = new Headers(requestInit.headers);

    let body: BodyInit | undefined = requestInit.body ?? undefined;

    if (json !== undefined) {
      headers.set("Content-Type", "application/json");
      body = JSON.stringify(json);
    }

    const res = await fetch(url, {
      ...requestInit,
      method: requestInit.method ?? "GET",
      headers,
      body,
      credentials: "include", // required for cookie auth — do not remove
      cache: "no-store",
    });

    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { detail: text };
      }
    }

    if (!res.ok) {
      throw new ApiError(
        res.status,
        extractErrorMessage(res.status, parsed),
        parsed as ApiErrorBody | null,
        url
      );
    }

    return parsed as T;
  }

  // -------------------------------------------------------------------------
  // Auth
  // -------------------------------------------------------------------------

  readonly auth = {
    signup: (body: SignupRequest): Promise<AuthOkResponse> =>
      this.request<AuthOkResponse>("/auth/signup", {
        method: "POST",
        json: body,
      }),

    login: (body: LoginRequest): Promise<AuthOkResponse> =>
      this.request<AuthOkResponse>("/auth/login", {
        method: "POST",
        json: body,
      }),

    logout: (): Promise<AuthLogoutResponse> =>
      this.request<AuthLogoutResponse>("/auth/logout", {
        method: "POST",
      }),

    me: (): Promise<MeResponse> => this.request<MeResponse>("/auth/me"),
  };

  // -------------------------------------------------------------------------
  // Vision / documents
  // -------------------------------------------------------------------------

  readonly vision = {
    /**
     * Upload an image for extraction by the backend's vision agent.
     *
     * @param orgId  UUID of the organization the invoice belongs to.
     *               Sent as a query parameter (?org_id=...), NOT in the form body.
     * @param file   Image file (JPG or PNG, <= 10 MB).
     *
     * The form field name for the file is exactly `file` — do not rename.
     * Do not set Content-Type manually — the browser sets the multipart boundary.
     */
    analyzeImage: (orgId: string, file: File): Promise<ImageAnalysisResponse> => {
      const formData = new FormData();
      formData.append("file", file);
      return this.request<ImageAnalysisResponse>(
        `/documents/upload?org_id=${encodeURIComponent(orgId)}`,
        {
          method: "POST",
          body: formData,
        }
      );
    },
  };

  // -------------------------------------------------------------------------
  // Invoices
  // -------------------------------------------------------------------------

  readonly invoices = {
    list: (
      orgId: string,
      status?: InvoiceStatus,
    ): Promise<InvoiceSummary[]> => {
      const query = new URLSearchParams({ org_id: orgId });
      if (status) query.set("status", status);
      return this.request<InvoiceSummary[]>(`/invoices?${query.toString()}`);
    },

    getById: (
      orgId: string,
      invoiceId: string,
    ): Promise<InvoiceDetailResponse> => {
      const query = new URLSearchParams({ org_id: orgId });
      return this.request<InvoiceDetailResponse>(
        `/invoices/${encodeURIComponent(invoiceId)}?${query.toString()}`,
      );
    },

    confirm: (
      orgId: string,
      invoiceId: string,
      body: ExtractedInvoiceFields,
    ): Promise<InvoiceDetailResponse> => {
      const query = new URLSearchParams({ org_id: orgId });
      return this.request<InvoiceDetailResponse>(
        `/invoices/${encodeURIComponent(invoiceId)}/confirm?${query.toString()}`,
        {
          method: "PATCH",
          json: body,
        },
      );
    },
  };

  // -------------------------------------------------------------------------
  // Health
  // -------------------------------------------------------------------------

  readonly system = {
    health: (): Promise<HealthResponse> => this.request<HealthResponse>("/health"),
    root: (): Promise<RootResponse> => this.request<RootResponse>("/"),
  };
}

// ---------------------------------------------------------------------------
// Singleton export
// ---------------------------------------------------------------------------

const baseUrl = process.env.NEXT_PUBLIC_API_URL;
if (!baseUrl?.trim()) {
  // Throws at module load if the env var is not set — a missing base URL
  // silently misroutes every request, so failing loudly is the correct behavior.
  throw new Error(
    "NEXT_PUBLIC_API_URL is not set. Add it to frontend/.env.local and to the Vercel frontend project."
  );
}

export const api = new ApiClient(baseUrl);
