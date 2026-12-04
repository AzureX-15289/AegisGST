"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Input } from "@/components/ui/Input";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { ApiError, api } from "@/lib/apiClient";
import { useAuth } from "@/lib/authContext";
import { fieldsNeedingReview } from "@/types/contracts";
import type {
  ComplianceFlag,
  ExtractedInvoiceFields,
  InvoiceDetailResponse,
} from "@/types/contracts";

const invoiceFields: Array<{
  key: keyof ExtractedInvoiceFields;
  label: string;
  isAmount: boolean;
}> = [
  { key: "vendor_name", label: "Vendor name", isAmount: false },
  { key: "vendor_gstin", label: "Vendor GSTIN", isAmount: false },
  { key: "invoice_no", label: "Invoice number", isAmount: false },
  { key: "invoice_date", label: "Invoice date", isAmount: false },
  { key: "taxable", label: "Taxable amount", isAmount: true },
  { key: "cgst", label: "CGST", isAmount: true },
  { key: "sgst", label: "SGST", isAmount: true },
  { key: "igst", label: "IGST", isAmount: true },
  { key: "total", label: "Total", isAmount: true },
];

function formatRupees(value: string) {
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return value;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(amount);
}

function flagSeverityClasses(flag: ComplianceFlag) {
  if (flag.severity === "high") return "bg-red-100 text-red-800";
  if (flag.severity === "medium") return "bg-amber-100 text-amber-900";
  if (flag.severity === "low") return "bg-blue-100 text-blue-800";
  return "bg-gray-100 text-gray-700";
}

export default function InvoiceDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const invoiceId = params.id;
  const {
    user,
    currentOrg,
    loading: authLoading,
    refresh,
  } = useAuth();
  const [invoice, setInvoice] = useState<InvoiceDetailResponse | null>(null);
  const [fields, setFields] = useState<ExtractedInvoiceFields | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadInvoice = useCallback(async () => {
    if (!currentOrg || !invoiceId) return;
    try {
      const result = await api.invoices.getById(currentOrg.org_id, invoiceId);
      setInvoice(result);
      setFields(result.extracted);
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.isUnauthorized()) {
        await refresh();
        router.replace("/login");
        return;
      }
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to load this invoice. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }, [currentOrg, invoiceId, refresh, router]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace("/login");
    } else if (!authLoading && user && !currentOrg) {
      router.replace("/dashboard");
    }
  }, [authLoading, currentOrg, router, user]);

  useEffect(() => {
    if (authLoading || !user || !currentOrg || !invoiceId) return;
    let active = true;
    api.invoices
      .getById(currentOrg.org_id, invoiceId)
      .then((result) => {
        if (active) {
          setInvoice(result);
          setFields(result.extracted);
        }
      })
      .catch(async (requestError: unknown) => {
        if (!active) return;
        if (requestError instanceof ApiError && requestError.isUnauthorized()) {
          await refresh();
          if (active) router.replace("/login");
          return;
        }
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Unable to load this invoice. Please try again.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, currentOrg, invoiceId, refresh, router, user]);

  const reviewFields = useMemo(
    () =>
      new Set(
        invoice ? fieldsNeedingReview(invoice.confidence) : [],
      ),
    [invoice],
  );

  function updateField(key: keyof ExtractedInvoiceFields, value: string) {
    setFields((current) =>
      current ? { ...current, [key]: value === "" ? null : value } : current,
    );
  }

  async function handleConfirm() {
    if (!currentOrg || !invoice || !fields || saving) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await api.invoices.confirm(
        currentOrg.org_id,
        invoice.id,
        fields,
      );
      setInvoice(updated);
      setFields(updated.extracted);
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.isUnauthorized()) {
        await refresh();
        router.replace("/login");
        return;
      }
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to confirm this invoice. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (authLoading || loading || (user && !currentOrg)) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label="Loading invoice review..." />
      </main>
    );
  }
  if (!user) return null;

  const canConfirm =
    currentOrg?.role === "owner" || currentOrg?.role === "accountant";

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 p-6 py-10 md:p-8">
      <header>
        <Link
          href="/invoices"
          className="text-sm font-medium text-blue-700 underline"
        >
          Back to invoices
        </Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-950">Invoice review</h1>
            <p className="mt-1 text-sm text-gray-600">
              {invoice?.extracted.invoice_no || invoice?.id}
              {currentOrg ? ` · ${currentOrg.org_name}` : ""}
            </p>
          </div>
          {invoice && (
            <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium capitalize text-gray-700">
              {invoice.status.replaceAll("_", " ")}
            </span>
          )}
        </div>
      </header>

      {error && (
        <ErrorBanner
          message={error}
          onDismiss={() => setError(null)}
          onRetry={() => {
            setError(null);
            setLoading(true);
            void loadInvoice();
          }}
        />
      )}

      {invoice && fields && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Card title="Deterministic compliance flags">
            {invoice.flags.length === 0 ? (
              <p className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">
                No compliance issues detected
              </p>
            ) : (
              <ul className="space-y-3">
                {invoice.flags.map((flag) => (
                  <li
                    key={flag.id}
                    className="rounded-lg border border-gray-200 p-4"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-gray-100 px-2 py-1 font-mono text-xs font-semibold text-gray-800">
                        {flag.rule_id}
                      </span>
                      <span className="rounded bg-indigo-50 px-2 py-1 text-xs font-medium text-indigo-800">
                        v{flag.rule_version}
                      </span>
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-medium ${flagSeverityClasses(flag)}`}
                      >
                        {flag.category}
                      </span>
                      {flag.severity && (
                        <span className="text-xs capitalize text-gray-500">
                          {flag.severity}
                        </span>
                      )}
                    </div>
                    <p className="mt-3 text-sm font-semibold text-gray-900">
                      {flag.title || flag.rule_id}
                    </p>
                    <p className="mt-1 text-sm leading-6 text-gray-700">
                      {flag.explanation}
                    </p>
                    <p className="mt-3 text-sm font-medium text-gray-900">
                      Amount at risk: {formatRupees(flag.amount_at_risk)}
                    </p>
                    <p className="mt-2 text-xs capitalize text-gray-500">
                      {flag.status}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {invoice.document_url && (
              <a
                href={invoice.document_url}
                target="_blank"
                rel="noreferrer"
                className="mt-4 inline-flex text-sm font-medium text-blue-700 underline"
              >
                Open source document
              </a>
            )}
          </Card>

          <Card
            title="Review extracted fields"
            subtitle="Correct any values before confirming and re-running the rules."
          >
            <div className="space-y-4">
              {invoiceFields.map(({ key, label, isAmount }) => {
                const needsReview = reviewFields.has(key);
                const value = fields[key];
                return (
                  <div
                    key={key}
                    className={
                      needsReview
                        ? "rounded-lg border border-amber-200 bg-amber-50 p-3"
                        : ""
                    }
                  >
                    <Input
                      label={label}
                      type="text"
                      inputMode={isAmount ? "decimal" : undefined}
                      value={value ?? ""}
                      disabled={!canConfirm || saving}
                      onChange={(event) => updateField(key, event.target.value)}
                      className={
                        needsReview
                          ? "border-amber-400 focus:border-amber-500 focus:ring-amber-100"
                          : undefined
                      }
                      hint={
                        needsReview
                          ? `Needs review · confidence ${Math.round(invoice.confidence[key] * 100)}%`
                          : undefined
                      }
                    />
                  </div>
                );
              })}
              {canConfirm ? (
                <Button
                  type="button"
                  loading={saving}
                  fullWidth
                  onClick={() => void handleConfirm()}
                >
                  Confirm &amp; Re-evaluate Rules
                </Button>
              ) : (
                <p className="rounded-lg bg-gray-50 px-4 py-3 text-sm text-gray-600">
                  Only owners and accountants can confirm invoice changes.
                </p>
              )}
            </div>
          </Card>
        </div>
      )}
    </main>
  );
}
