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
  AssignedCasResponse,
  AuthLogoutResponse,
  AuthOkResponse,
  ApiFieldValidationError,
  AccountantOrgSummary,
  AuditEventItem,
  CaAssignmentResponse,
  CaClientDetail,
  CaClientSummary,
  ChangePasswordRequest,
  DemoSeedResponse,
  ExtractedInvoiceFields,
  ForgotPasswordResponse,
  FilingSimulationResponse,
  Gstr2bReconcileResponse,
  HealthResponse,
  ImageAnalysisResponse,
  InvoiceDetailResponse,
  InvoiceStatus,
  InvoiceSummary,
  LeakLedgerResponse,
  LoginRequest,
  MeResponse,
  NoticeItem,
  NoticeReplyApproval,
  ProfileUpdateRequest,
  RootResponse,
  ResetPasswordRequest,
  SignupRequest,
  SupplierDisputeResponse,
  SupplierTrustResponse,
  MeUser,
} from "@/types/contracts";
import type { ApiErrorBody } from "@/types/contracts";

// ---------------------------------------------------------------------------
// ApiError
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  public readonly status: number;
  public readonly body: ApiErrorBody | null;
  public readonly url: string;
  public readonly validationErrors: ApiFieldValidationError[];
  public readonly fieldErrors: Record<string, string>;

  constructor(status: number, message: string, body: ApiErrorBody | null, url: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
    this.url = url;
    this.validationErrors = getValidationErrors(body);
    this.fieldErrors = this.validationErrors.reduce<Record<string, string>>(
      (fieldErrors, issue) => {
        fieldErrors[issue.field] = fieldErrors[issue.field]
          ? `${fieldErrors[issue.field]} ${issue.message}`
          : issue.message;
        return fieldErrors;
      },
      {},
    );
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

const validationFieldLabels: Record<string, string> = {
  email: "Email",
  password: "Password",
  org_name: "Business name",
  org_id: "Organization",
  vendor_name: "Vendor name",
  vendor_gstin: "Vendor GSTIN",
  invoice_no: "Invoice number",
  invoice_date: "Invoice date",
  taxable: "Taxable amount",
  cgst: "CGST",
  sgst: "SGST",
  igst: "IGST",
  total: "Total",
  file: "File",
};

function getValidationErrors(body: unknown): ApiFieldValidationError[] {
  if (!isValidationBody(body)) return [];

  return body.detail.flatMap((rawIssue) => {
    if (typeof rawIssue !== "object" || rawIssue === null) return [];
    const issue = rawIssue as {
      loc?: unknown;
      msg?: unknown;
      type?: unknown;
      ctx?: Record<string, unknown>;
    };
    if (!Array.isArray(issue.loc) || typeof issue.msg !== "string") return [];

    const location = issue.loc.filter(
      (part): part is string | number =>
        (typeof part === "string" || typeof part === "number") &&
        !["body", "query", "path", "header", "cookie"].includes(String(part)),
    );
    const field = location.map(String).join(".") || "request";
    const fieldName = [...location].reverse().find(
      (part): part is string => typeof part === "string",
    );
    const label = fieldName
      ? validationFieldLabels[fieldName] ??
        fieldName
          .replace(/[_-]+/g, " ")
          .replace(/\b\w/g, (letter) => letter.toUpperCase())
      : "Request";

    return [{
      field,
      label,
      message: formatValidationMessage(
        fieldName ?? "",
        String(issue.type ?? ""),
        issue.msg,
        issue.ctx,
      ),
    }];
  });
}

function formatValidationMessage(
  field: string,
  type: string,
  rawMessage: string,
  context?: Record<string, unknown>,
): string {
  if (type === "missing") return "This field is required.";
  if (type === "string_too_long") {
    const maxLength = context?.max_length;
    if (field === "vendor_gstin") {
      return "GSTIN must be 15 characters or fewer.";
    }
    return typeof maxLength === "number"
      ? `Use no more than ${maxLength} characters.`
      : "This value is too long.";
  }
  if (type === "string_too_short") {
    const minLength = context?.min_length;
    return typeof minLength === "number"
      ? `Enter at least ${minLength === 1 ? "one character" : `${minLength} characters`}.`
      : "This value is too short.";
  }
  if (field === "email") return "Enter a valid email address.";
  if (type === "string_pattern_mismatch" && isAmountField(field)) {
    return "Enter a valid amount with up to 2 decimal places.";
  }
  if (type === "string_pattern_mismatch") {
    return "Check the format and try again.";
  }
  if (type === "string_type") return "Enter this value as text.";
  if (type === "int_parsing") return "Enter a whole number.";
  if (type === "float_parsing") return "Enter a valid number.";
  if (type === "uuid_parsing") return "Choose a valid organization.";
  if (type === "literal_error" || type === "enum") {
    return "Choose one of the available options.";
  }
  if (type === "json_invalid") {
    return "We could not read the submitted information. Please check the form and try again.";
  }
  if (type === "extra_forbidden") {
    return "Remove this unexpected field and try again.";
  }
  if (
    type === "model_type" ||
    type === "model_attributes_type" ||
    type === "dict_type"
  ) {
    return "Check the format of the submitted information.";
  }
  if (type === "date_parsing" || type === "datetime_parsing") {
    return "Enter a valid date.";
  }

  const message = rawMessage
    .replace(/^(?:Value error|Assertion error),?\s*/i, "")
    .replace(/^String should be /i, "Use ")
    .replace(/^Input should be /i, "Enter ");
  if (field === "password" && /at least 8 characters/i.test(message)) {
    return "Use at least 8 characters.";
  }
  if (/amount exceeds the supported invoice range/i.test(message)) {
    return "This amount is outside the supported invoice range.";
  }
  if (/not a valid email address/i.test(message)) {
    return "Enter a valid email address.";
  }
  return message || "Check this value and try again.";
}

function isAmountField(field: string) {
  return ["taxable", "cgst", "sgst", "igst", "total"].includes(field);
}

function extractErrorMessage(status: number, body: unknown): string {
  if (isValidationBody(body)) {
    const errors = getValidationErrors(body);
    if (errors.length > 0) {
      return `Please check the following: ${errors
        .map((issue) => `${issue.label}: ${issue.message}`)
        .join(" ")}`;
    }
    return "Some information is missing or invalid. Please check the form and try again.";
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

const AUTH_SESSION_TIMEOUT_MS = 25_000;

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

    const isMultipart =
      typeof FormData !== "undefined" && init?.body instanceof FormData;
    const signal =
      requestInit.signal ??
      AbortSignal.timeout(isMultipart ? 90_000 : 25_000);
    let res: Response;
    let text: string;
    try {
      res = await fetch(url, {
        ...requestInit,
        method: requestInit.method ?? "GET",
        headers,
        body,
        signal,
        credentials: "include", // required for cookie auth — do not remove
        cache: "no-store",
      });
      text = await res.text();
    } catch (requestError) {
      if (!requestInit.signal && signal.aborted) {
        throw new Error("The server took too long to respond. Please try again.");
      }
      throw requestError;
    }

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

  private async downloadBlob(path: string, fallbackFilename: string): Promise<void> {
    if (typeof document === "undefined") {
      throw new Error("PDF downloads are only available in a browser.");
    }

    const url = `${this.baseUrl}${path}`;
    const signal = AbortSignal.timeout(60_000);
    try {
      const response = await fetch(url, {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        signal,
      });

      if (!response.ok) {
        const text = await response.text();
        let parsed: unknown = null;
        if (text) {
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = { detail: text };
          }
        }
        throw new ApiError(
          response.status,
          extractErrorMessage(response.status, parsed),
          parsed as ApiErrorBody | null,
          url,
        );
      }

      const blob = await response.blob();
      if (blob.size === 0) {
        throw new Error("The generated PDF was empty. Please try again.");
      }

      const contentDisposition = response.headers.get("content-disposition");
      const headerFilename = contentDisposition?.match(/filename="?([^";]+)"?/i)?.[1];
      const filename = (headerFilename ?? fallbackFilename).replace(
        /[\\/:*?"<>|]/g,
        "_",
      );
      const objectUrl = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = filename;
        anchor.style.display = "none";
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      }
    } catch (requestError) {
      if (signal.aborted) {
        throw new Error("PDF generation took too long. Please try again.");
      }
      throw requestError;
    }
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

    me: async (): Promise<MeResponse> => {
      const controller = new AbortController();
      const timeoutId = setTimeout(
        () => controller.abort(),
        AUTH_SESSION_TIMEOUT_MS,
      );
      try {
        return await this.request<MeResponse>("/auth/me", {
          signal: controller.signal,
        });
      } catch (requestError) {
        if (controller.signal.aborted) {
          throw new Error(
            "Checking your session timed out. Make sure the backend is running, then try again.",
          );
        }
        throw requestError;
      } finally {
        clearTimeout(timeoutId);
      }
    },

    changePassword: (body: ChangePasswordRequest): Promise<AuthOkResponse> =>
      this.request<AuthOkResponse>("/auth/change-password", {
        method: "POST",
        json: body,
      }),

    updateProfile: (body: ProfileUpdateRequest): Promise<MeUser> =>
      this.request<MeUser>("/auth/profile", {
        method: "PATCH",
        json: body,
      }),

    forgotPassword: (email: string): Promise<ForgotPasswordResponse> =>
      this.request<ForgotPasswordResponse>("/auth/forgot-password", {
        method: "POST",
        json: { email },
      }),

    resetPassword: (body: ResetPasswordRequest): Promise<AuthOkResponse> =>
      this.request<AuthOkResponse>("/auth/reset-password", {
        method: "POST",
        json: body,
      }),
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
  // Leak Ledger and GSTR-2B reconciliation
  // -------------------------------------------------------------------------

  readonly ledger = {
    get: (orgId: string): Promise<LeakLedgerResponse> => {
      const query = new URLSearchParams({ org_id: orgId });
      return this.request<LeakLedgerResponse>(`/leak-ledger?${query.toString()}`);
    },

    reconcileGstr2b: (
      orgId: string,
      file: File,
    ): Promise<Gstr2bReconcileResponse> => {
      const formData = new FormData();
      formData.append("file", file);
      const query = new URLSearchParams({ org_id: orgId });
      return this.request<Gstr2bReconcileResponse>(
        `/reconcile/gstr2b?${query.toString()}`,
        {
          method: "POST",
          body: formData,
        },
      );
    },
  };

  // -------------------------------------------------------------------------
  // Supplier trust
  // -------------------------------------------------------------------------

  readonly suppliers = {
    getTrust: (gstin: string): Promise<SupplierTrustResponse> =>
      this.request<SupplierTrustResponse>(
        `/suppliers/${encodeURIComponent(gstin)}/trust`,
      ),
  };

  // -------------------------------------------------------------------------
  // GST notices, audit packs, and accountant overview
  // -------------------------------------------------------------------------

  readonly notices = {
    list: (orgId: string): Promise<NoticeItem[]> => {
      const query = new URLSearchParams({ org_id: orgId });
      return this.request<NoticeItem[]>(`/notices?${query.toString()}`);
    },

    upload: (orgId: string, file: File): Promise<NoticeItem> => {
      const formData = new FormData();
      formData.append("file", file);
      const query = new URLSearchParams({ org_id: orgId });
      return this.request<NoticeItem>(`/notices/upload?${query.toString()}`, {
        method: "POST",
        body: formData,
      });
    },

    approve: (
      orgId: string,
      noticeId: string,
      draftReply: string,
    ): Promise<NoticeItem> => {
      const query = new URLSearchParams({ org_id: orgId });
      const body: NoticeReplyApproval = { draft_reply: draftReply };
      return this.request<NoticeItem>(
        `/notices/${encodeURIComponent(noticeId)}/approve?${query.toString()}`,
        {
          method: "PATCH",
          json: body,
        },
      );
    },
  };

  readonly packs = {
    download: (orgId: string): Promise<void> => {
      const query = new URLSearchParams({ org_id: orgId });
      return this.downloadBlob(
        `/packs/generate?${query.toString()}`,
        "aegisgst-audit-pack.pdf",
      );
    },
  };

  readonly accountant = {
    overview: (): Promise<AccountantOrgSummary[]> =>
      this.request<AccountantOrgSummary[]>("/accountant/overview"),
  };

  readonly ca = {
    assign: (orgId: string, identifier: string): Promise<CaAssignmentResponse> =>
      this.request<CaAssignmentResponse>(
        `/orgs/${encodeURIComponent(orgId)}/assign-ca`,
        { method: "POST", json: { identifier } },
      ),

    assignedCas: (orgId: string): Promise<AssignedCasResponse> =>
      this.request<AssignedCasResponse>(
        `/orgs/${encodeURIComponent(orgId)}/assigned-cas`,
      ),

    revoke: (orgId: string, targetId: string): Promise<{ ok: true }> =>
      this.request<{ ok: true }>(
        `/orgs/${encodeURIComponent(orgId)}/assign-ca/${encodeURIComponent(targetId)}`,
        { method: "DELETE" },
      ),

    redeemInvite: (inviteCode: string): Promise<{ ok: true; org_id: string }> =>
      this.request<{ ok: true; org_id: string }>("/ca/redeem-invite", {
        method: "POST",
        json: { invite_code: inviteCode },
      }),

    clients: (): Promise<CaClientSummary[]> =>
      this.request<CaClientSummary[]>("/ca/clients"),

    clientSummary: (orgId: string): Promise<CaClientDetail> =>
      this.request<CaClientDetail>(
        `/ca/clients/${encodeURIComponent(orgId)}/summary`,
      ),

    downloadPack: (orgId: string): Promise<void> =>
      this.downloadBlob(
        `/ca/clients/${encodeURIComponent(orgId)}/pack`,
        "aegisgst-client-audit-pack.pdf",
      ),
  };

  readonly supplierDisputes = {
    create: (
      orgId: string,
      invoiceId: string,
      supplierPhone: string,
      flagId?: string,
    ): Promise<SupplierDisputeResponse> => {
      const query = new URLSearchParams({ org_id: orgId });
      return this.request<SupplierDisputeResponse>(
        `/invoices/${encodeURIComponent(invoiceId)}/supplier-disputes?${query.toString()}`,
        {
          method: "POST",
          json: {
            supplier_phone: supplierPhone,
            ...(flagId ? { flag_id: flagId } : {}),
          },
        },
      );
    },
  };

  readonly filings = {
    simulate: (orgId: string): Promise<FilingSimulationResponse> => {
      const query = new URLSearchParams({ org_id: orgId });
      return this.request<FilingSimulationResponse>(
        `/filings/simulate?${query.toString()}`,
        { method: "POST" },
      );
    },
  };

  readonly audit = {
    list: (orgId: string): Promise<AuditEventItem[]> => {
      const query = new URLSearchParams({ org_id: orgId });
      return this.request<AuditEventItem[]>(`/audit-events?${query.toString()}`);
    },
  };

  readonly demo = {
    seed: (orgId: string): Promise<DemoSeedResponse> => {
      const query = new URLSearchParams({ org_id: orgId });
      return this.request<DemoSeedResponse>(`/demo/seed?${query.toString()}`, {
        method: "POST",
      });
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
