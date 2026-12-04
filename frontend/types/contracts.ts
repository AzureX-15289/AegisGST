// types/contracts.ts
// Strict TypeScript interfaces matching the AegisGST backend contract.
// Every field, casing, and nullability reflects exactly what the backend returns.
// Do not add optionality the backend does not produce, and do not narrow
// types that can be null.

// ---------------------------------------------------------------------------
// Primitive aliases
// ---------------------------------------------------------------------------

/** UUID v4 as a string. */
export type Uuid = string;

/** ISO timestamp or the server's naive UTC datetime string. */
export type IsoDateTime = string;

/** Decimal amount serialized as a string with 2 fractional digits (e.g. "11800.00"). */
export type AmountString = string;

/** Confidence score in [0, 1]. 0 means "not extracted". */
export type Confidence = number;
export type AccountType = "client" | "ca";

// ---------------------------------------------------------------------------
// Auth request/response bodies
// ---------------------------------------------------------------------------

export interface SignupRequest {
  email: string;
  password: string;
  account_type?: AccountType;
  org_name?: string | null;
}

export interface LoginRequest {
  email: string;
  password: string;
  expected_account_type?: AccountType | null;
}

export interface ChangePasswordRequest {
  current_password: string;
  new_password: string;
}

export interface ProfileUpdateRequest {
  locale: "en" | "hi" | "kn" | "ta" | "mr" | "te";
}

export interface ForgotPasswordResponse {
  ok: true;
  demo_reset_code?: string;
}

export interface ResetPasswordRequest {
  email: string;
  reset_code: string;
  new_password: string;
}

/** Both /auth/signup and /auth/login return this body. The session cookie is set on the response headers. */
export interface AuthOkResponse {
  ok: true;
}

export interface AuthLogoutResponse {
  ok: true;
}

// ---------------------------------------------------------------------------
// /auth/me
// ---------------------------------------------------------------------------

export type MembershipRole = "owner" | "accountant" | "reviewer" | "ca_viewer";

export interface MeUser {
  id: Uuid;
  email: string;
  locale: string;
  account_type: AccountType;
  ca_code: string | null;
}

export interface MeMembership {
  org_id: Uuid;
  org_name: string;
  role: MembershipRole;
}

export interface MeResponse {
  user: MeUser;
  memberships: MeMembership[];
}

// ---------------------------------------------------------------------------
// /documents/upload — ImageAnalysisResponse
// ---------------------------------------------------------------------------

/** Every field is either a string or null. Amounts are AmountString (2dp). */
export interface ExtractedInvoiceFields {
  vendor_name: string | null;
  vendor_gstin: string | null;
  invoice_no: string | null;
  invoice_date: string | null;
  taxable: AmountString | null;
  cgst: AmountString | null;
  sgst: AmountString | null;
  igst: AmountString | null;
  total: AmountString | null;
}

/** One confidence score per field in ExtractedInvoiceFields, plus the same keys. */
export interface ExtractionConfidence {
  vendor_name: Confidence;
  vendor_gstin: Confidence;
  invoice_no: Confidence;
  invoice_date: Confidence;
  taxable: Confidence;
  cgst: Confidence;
  sgst: Confidence;
  igst: Confidence;
  total: Confidence;
}

export type InvoiceStatus = "pending_review" | "confirmed" | "rejected";

/** Response body of POST /documents/upload. */
export interface ImageAnalysisResponse {
  document_id: Uuid;
  invoice_id: Uuid;
  extracted: ExtractedInvoiceFields;
  confidence: ExtractionConfidence;
  status: InvoiceStatus;
  /** true when the uploaded image matched a previous upload in the same org. */
  duplicate: boolean;
}

export type FlagSeverity = "high" | "medium" | "low";

export type FlagStatus = "open" | "resolved" | "dismissed";

export interface ComplianceFlag {
  id: Uuid;
  org_id: Uuid;
  invoice_id: Uuid;
  rule_id: string;
  rule_version: string;
  category: string;
  amount_at_risk: AmountString;
  explanation: string;
  status: FlagStatus;
  created_at: IsoDateTime;
  severity?: FlagSeverity;
  title?: string;
  rule_description?: string;
}

export interface InvoiceSummary {
  id: Uuid;
  document_id: Uuid;
  vendor_name: string | null;
  vendor_gstin: string | null;
  invoice_no: string | null;
  invoice_date: string | null;
  total: AmountString | null;
  status: InvoiceStatus;
  open_flags_count: number;
  total_amount_at_risk: AmountString;
  created_at: IsoDateTime;
}

export interface InvoiceDocument {
  document_id: Uuid;
  filename: string;
  mime_type: string;
  size_bytes: number;
  created_at: IsoDateTime;
}

export interface InvoiceDetailResponse {
  id: Uuid;
  invoice_id: Uuid;
  org_id: Uuid;
  document_id: Uuid;
  status: InvoiceStatus;
  extracted: ExtractedInvoiceFields;
  confidence: ExtractionConfidence;
  flags: ComplianceFlag[];
  created_at: IsoDateTime;
  document: InvoiceDocument;
  document_url?: string | null;
}

export interface LeakLedgerItem {
  flag_id: Uuid;
  invoice_id: Uuid;
  vendor_name: string | null;
  vendor_gstin: string | null;
  supplier_trust_score: number | null;
  invoice_no: string | null;
  category: string;
  rule_id: string;
  rule_version: string;
  amount_at_risk: AmountString;
  explanation: string;
  created_at: IsoDateTime;
}

export interface LeakLedgerResponse {
  total_at_risk: AmountString;
  active_issues_count: number;
  credit_readiness_score: number;
  items: LeakLedgerItem[];
}

export interface Gstr2bReconcileResponse {
  matched_count: number;
  missing_count: number;
  mismatch_count: number;
  new_flags_created: number;
}

export interface SupplierTrustResponse {
  gstin: string;
  legal_name: string | null;
  score: number;
  mismatch_count: number;
  delayed_filings: number;
  businesses_affected: number;
  updated_at: IsoDateTime;
}

export type NoticeStatus = "open" | "approved" | "resolved";

export type NoticeType = "ASMT-10" | "DRC-01" | "GSTR-3A" | "OTHER";

export interface NoticeItem {
  id: Uuid;
  org_id: Uuid;
  notice_type: NoticeType;
  reference_no: string | null;
  due_date: string | null;
  amount_demanded: AmountString;
  plain_explanation: string;
  draft_reply: string;
  status: NoticeStatus;
  created_at: IsoDateTime;
}

export interface NoticeReplyApproval {
  draft_reply: string;
}

export interface AccountantOrgSummary {
  org_id: Uuid;
  org_name: string;
  role: MembershipRole;
  total_at_risk: AmountString;
  open_flags_count: number;
  pending_invoices_count: number;
}

export interface FilingSimulationResponse {
  arn: string;
  status: "simulated_filed";
  open_flags_at_filing: number;
  disclaimer: string;
  filed_at: IsoDateTime;
}

export interface AuditEventItem {
  id: Uuid;
  action: string;
  entity_type: string;
  entity_id: Uuid;
  actor_user_id: Uuid | null;
  metadata_json: Record<string, unknown>;
  created_at: IsoDateTime;
}

export interface DemoSeedResponse {
  seeded: boolean;
  invoice_count: number;
  flag_count: number;
  total_at_risk: AmountString;
  sample_notice_exists: boolean;
}

export interface CaAssignmentResponse {
  status: "assigned" | "pending";
  user_id?: Uuid;
  invite_id?: Uuid;
  email: string | null;
  ca_code?: string | null;
  invite_code?: string;
}

export interface AssignedCaItem {
  user_id: Uuid;
  email: string;
  ca_code: string | null;
}

export interface PendingCaInvite {
  invite_id: Uuid;
  email: string | null;
  invite_code: string;
  created_at: IsoDateTime;
}

export interface AssignedCasResponse {
  assigned_cas: AssignedCaItem[];
  pending_invites: PendingCaInvite[];
}

export interface CaClientSummary {
  org_id: Uuid;
  org_name: string;
  total_at_risk: AmountString;
  open_flags_count: number;
  pending_invoices_count: number;
}

export interface CaClientFlag {
  vendor_name: string | null;
  vendor_gstin: string | null;
  invoice_no: string | null;
  category: string;
  rule_id: string;
  rule_version: string;
  rule_title: string;
  amount_at_risk: AmountString;
  explanation: string;
  created_at: IsoDateTime;
}

export interface CaSupplierTrustScore {
  gstin: string;
  legal_name: string | null;
  score: number;
  mismatch_count: number;
  delayed_filings: number;
  businesses_affected: number;
  updated_at: IsoDateTime;
}

export interface CaClientDetail {
  org_id: Uuid;
  org_name: string;
  total_at_risk: AmountString;
  open_flags_count: number;
  credit_readiness_score: number;
  flags: CaClientFlag[];
  supplier_trust_scores: CaSupplierTrustScore[];
}

export interface SupplierDisputeResponse {
  dispute_id: Uuid;
  status: "draft";
  draft_message: string;
  whatsapp_url: string;
  created_at: IsoDateTime;
}

// ---------------------------------------------------------------------------
// Health & liveness
// ---------------------------------------------------------------------------

export interface HealthResponse {
  status: "ok" | "down";
  db: "ok" | "down";
}

export interface RootResponse {
  status: "ok";
  service: string;
}

// ---------------------------------------------------------------------------
// Error shape returned by apiClient on non-2xx
// ---------------------------------------------------------------------------

export interface ApiErrorBodySimple {
  detail: string;
}

export interface ApiErrorBodyValidation {
  detail: Array<{
    loc: Array<string | number>;
    msg: string;
    type: string;
    input?: unknown;
    ctx?: Record<string, unknown>;
  }>;
}

export interface ApiFieldValidationError {
  field: string;
  label: string;
  message: string;
}

export type ApiErrorBody = ApiErrorBodySimple | ApiErrorBodyValidation;

// ---------------------------------------------------------------------------
// Convenience: fields on ExtractedInvoiceFields that carry money
// ---------------------------------------------------------------------------

export const AMOUNT_FIELDS = [
  "taxable",
  "cgst",
  "sgst",
  "igst",
  "total",
] as const;

export type AmountField = (typeof AMOUNT_FIELDS)[number];

// ---------------------------------------------------------------------------
// Convenience: fields on ExtractedInvoiceFields that carry text
// ---------------------------------------------------------------------------

export const TEXT_FIELDS = [
  "vendor_name",
  "vendor_gstin",
  "invoice_no",
  "invoice_date",
] as const;

export type TextField = (typeof TEXT_FIELDS)[number];

// ---------------------------------------------------------------------------
// Narrowing helper the UI uses to decide what needs human review
// ---------------------------------------------------------------------------

/**
 * Returns the list of fields whose confidence is below `threshold`.
 * Use this to highlight fields the owner must confirm before the invoice is usable.
 */
export function fieldsNeedingReview(
  confidence: ExtractionConfidence,
  threshold = 0.6
): Array<keyof ExtractionConfidence> {
  const keys = Object.keys(confidence) as Array<keyof ExtractionConfidence>;
  return keys.filter((k) => confidence[k] < threshold);
}