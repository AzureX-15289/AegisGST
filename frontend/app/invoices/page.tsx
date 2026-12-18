"use client";
import { PageHeader } from "@/components/ui/PageHeader";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { Modal } from "@/components/ui/Modal";
import { ApiError, api } from "@/lib/apiClient";
import { useAuth } from "@/lib/authContext";
import { useT } from "@/lib/i18n";
import type { InvoiceStatus, InvoiceSummary } from "@/types/contracts";

type StatusFilter = "all" | "missing" | "pending_review" | "confirmed";

const statusTabs: Array<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "missing", label: "Missing" },
  { value: "pending_review", label: "Pending review" },
  { value: "confirmed", label: "Extraction confirmed" },
];


function isMissingInvoice(invoice: InvoiceSummary) {
  return (
    (invoice.status as string) === "missing" ||
    !invoice.vendor_gstin ||
    invoice.open_flags_count > 0
  );
}
const LOCALE_TAGS = {
  en: "en-IN",
  hi: "hi-IN",
  kn: "kn-IN",
  ta: "ta-IN",
  mr: "mr-IN",
  te: "te-IN",
} as const;

function formatRupees(value: string | null, locale: keyof typeof LOCALE_TAGS) {
  if (value === null) return "—";
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return value;
  return new Intl.NumberFormat(LOCALE_TAGS[locale], {
    style: "currency",
    currency: "INR",
  }).format(amount);
}

function statusLabel(status: InvoiceStatus | "missing") {
  if (status === "missing") return "Missing bill";
  if (status === "confirmed") return "Extraction confirmed";
  return status.replaceAll("_", " ");
}

function isUnuploadedMissing(invoice: InvoiceSummary) {
  return (invoice.status as string) === "missing";
}

function statusClasses(status: InvoiceStatus | "missing") {
  if (status === "missing") {
    return "bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200";
  }
  if (status === "confirmed") {
    return "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200";
  }
  if (status === "rejected") {
    return "bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200";
  }
  return "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200";
}

function InvoiceLink({ invoice }: { invoice: InvoiceSummary }) {
  const t = useT();
  return (
    <Link
      href={`/invoices/${invoice.id}`}
      className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900"
    >
      {invoice.vendor_name || invoice.invoice_no || t("Review invoice")}
    </Link>
  );
}

export default function InvoicesPage() {
  const router = useRouter();
  const {
    user,
    currentOrg,
    loading: authLoading,
    locale,
    slowWakeup,
    refresh,
  } = useAuth();
  const t = useT();
 const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [missingPromptInvoice, setMissingPromptInvoice] =
    useState<InvoiceSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const visibleInvoices =
    statusFilter === "missing" ? invoices.filter(isMissingInvoice) : invoices;

  const loadInvoices = useCallback(async () => {
    if (!currentOrg) return;
    try {
      const status =
        statusFilter === "all" || statusFilter === "missing"
          ? undefined
          : statusFilter;
      setInvoices(await api.invoices.list(currentOrg.org_id, status));
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.isUnauthorized()) {
        await refresh();
        router.replace("/login");
        return;
      }
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("Unable to load invoices. Please try again."),
      );
    } finally {
      setLoading(false);
    }
  }, [currentOrg, refresh, router, statusFilter, t]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace("/login");
    } else if (!authLoading && user && !currentOrg) {
      router.replace("/dashboard");
    }
  }, [authLoading, currentOrg, router, user]);

  useEffect(() => {
    if (authLoading || !user || !currentOrg) return;
    let active = true;
    const status =
      statusFilter === "all" || statusFilter === "missing"
        ? undefined
        : statusFilter;
    api.invoices
      .list(currentOrg.org_id, status)
      .then((result) => {
        if (active) setInvoices(result);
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
            : t("Unable to load invoices. Please try again."),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, currentOrg, refresh, router, statusFilter, t, user]);

  if (authLoading) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner
          label={
            slowWakeup
              ? t("Waking up compliance server (first load takes ~15s)...")
              : t("Checking your session...")
          }
        />
      </main>
    );
  }
  if (!user) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label={t("Redirecting to login...")} />
      </main>
    );
  }
  if (!currentOrg) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label={t("Redirecting to your dashboard...")} />
      </main>
    );
  }
  if (loading) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label={t("Loading invoices...")} />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-7xl space-y-4 px-3.5 py-4 sm:space-y-6 sm:px-6 sm:py-8 md:p-8">
      <PageHeader
        backHref="/dashboard"
        backLabel={t("Back to dashboard")}
        eyebrow={t("Compliance review")}
        title={t("Invoices")}
        subtitle={t(
          "Review extracted invoices and deterministic compliance flags for {org}.",
          { org: currentOrg.org_name },
        )}
        orgName={currentOrg.org_name}
      />

      {error && (
        <ErrorBanner
          message={t(error)}
          onDismiss={() => setError(null)}
          onRetry={() => {
            setError(null);
            setLoading(true);
            void loadInvoices();
          }}
        />
      )}

      <div
        className="flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:gap-2 sm:pb-0"
        aria-label={t("Filter invoices by status")}
      >
        {statusTabs.map((tab) => (
          <Button
            key={tab.value}
            type="button"
            size="sm"
            variant={statusFilter === tab.value ? "primary" : "secondary"}
            disabled={loading}
            aria-pressed={statusFilter === tab.value}
            className={[
              "min-h-8 shrink-0 whitespace-nowrap px-3 py-1 text-xs sm:min-h-10 sm:text-sm",
              tab.value === "missing" && statusFilter !== "missing"
                ? "border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/20"
                : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onClick={() => {
              if (statusFilter === tab.value) return;
              setError(null);
              setLoading(true);
              setStatusFilter(tab.value);
            }}
          >
            {t(tab.label)}
          </Button>
        ))}
      </div>

      <Card title={t("Invoice review queue")}>
        {loading ? (
          <div className="py-12">
            <LoadingSpinner label={t("Loading invoices...")} />
          </div>
       ) : visibleInvoices.length === 0 ? (
          error ? null : (
            <p className="py-8 text-center text-sm text-gray-600">
              {t("No invoices found for this filter.")}
            </p>
          )
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th scope="col" className="px-3 py-3">{t("Vendor name")}</th>
                    <th scope="col" className="px-3 py-3">GSTIN</th>
                    <th scope="col" className="px-3 py-3">{t("Invoice no.")}</th>
                    <th scope="col" className="px-3 py-3">{t("Date")}</th>
                    <th scope="col" className="px-3 py-3 text-right">{t("Total")}</th>
                    <th scope="col" className="px-3 py-3">{t("Status")}</th>
                    <th scope="col" className="px-3 py-3 text-right">{t("Open flags")}</th>
                    <th scope="col" className="px-3 py-3 text-right">{t("At risk")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {visibleInvoices.map((invoice) => {
                    const missing = isMissingInvoice(invoice);
                    return (
                      <tr
                        key={invoice.id}
                        className={
                          missing
                            ? "bg-rose-50/40 hover:bg-rose-50/70 dark:bg-rose-500/[0.04] dark:hover:bg-rose-500/[0.08]"
                            : "hover:bg-gray-50"
                        }
                      >
                        <td className="px-3 py-4">
                          {missing ? (
                            <button
                              type="button"
                              onClick={() => setMissingPromptInvoice(invoice)}
                              className="text-left font-medium text-rose-700 underline decoration-rose-300 underline-offset-2 hover:text-rose-900 dark:text-rose-300"
                            >
                              {invoice.vendor_name || invoice.invoice_no || t("Review invoice")}
                            </button>
                          ) : (
                            <InvoiceLink invoice={invoice} />
                          )}
                        </td>
                        <td className="px-3 py-4 text-gray-700">
                          {invoice.vendor_gstin || (
                            <span className="font-medium text-rose-600 dark:text-rose-300">
                              {t("Missing")}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-4 text-gray-700">
                          {invoice.invoice_no || "—"}
                        </td>
                        <td className="px-3 py-4 text-gray-700">
                          {invoice.invoice_date || "—"}
                        </td>
                        <td className="px-3 py-4 text-right tabular-nums text-gray-900">
                          {formatRupees(invoice.total, locale)}
                        </td>
                        <td className="px-3 py-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium capitalize ${statusClasses(invoice.status)}`}
                            >
                              {t(statusLabel(invoice.status))}
                            </span>
                            {missing && !isUnuploadedMissing(invoice) && (
                              <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                                {t("Flagged")}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-4 text-right tabular-nums text-gray-700">
                          {invoice.open_flags_count}
                        </td>
                        <td className="px-3 py-4 text-right tabular-nums font-medium text-gray-900">
                          {formatRupees(invoice.total_amount_at_risk, locale)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <ul className="space-y-3 md:hidden">
              {visibleInvoices.map((invoice) => {
                const missing = isMissingInvoice(invoice);
                const cardBody = (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-gray-950">
                          {invoice.vendor_name || t("Vendor not detected")}
                        </p>
                        <p className="mt-1 text-sm text-gray-600">
                          {invoice.invoice_no || t("Invoice number not detected")}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize ${statusClasses(invoice.status)}`}
                        >
                          {t(statusLabel(invoice.status))}
                        </span>
                        {missing && !isUnuploadedMissing(invoice) && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">
                            {t("Flagged")}
                          </span>
                        )}
                      </div>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-2.5 text-xs sm:text-sm">
                      <div>
                        <dt className="text-xs text-gray-500">GSTIN</dt>
                        <dd className="mt-1 break-all text-gray-800">
                          {invoice.vendor_gstin || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-gray-500">{t("Date")}</dt>
                        <dd className="mt-1 text-gray-800">
                          {invoice.invoice_date || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-gray-500">{t("Total")}</dt>
                        <dd className="mt-1 font-medium text-gray-900">
                          {formatRupees(invoice.total, locale)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-gray-500">{t("Open flags")}</dt>
                        <dd className="mt-1 text-gray-800">
                          {invoice.open_flags_count}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-xs text-gray-500">{t("Amount at risk")}</dt>
                        <dd className="mt-1 font-medium text-gray-900">
                          {formatRupees(invoice.total_amount_at_risk, locale)}
                        </dd>
                      </div>
                  </dl>
                  </>
                );
                return (
                  <li key={invoice.id}>
                    {missing ? (
                      <button
                        type="button"
                        onClick={() => setMissingPromptInvoice(invoice)}
                        className="block w-full rounded-lg border border-rose-200 bg-rose-50/40 p-4 text-left transition hover:border-rose-300 hover:bg-rose-50/70 dark:border-rose-500/25 dark:bg-rose-500/[0.04]"
                      >
                        {cardBody}
                      </button>
                    ) : (
                      <Link
                        href={`/invoices/${invoice.id}`}
                        className="block rounded-lg border border-gray-200 p-4 transition hover:border-blue-300 hover:bg-blue-50/40"
                      >
                        {cardBody}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Card>

      <Modal
  open={Boolean(missingPromptInvoice)}
  onClose={() => setMissingPromptInvoice(null)}
  title={t("Missing GST or compliance details")}
>
  {missingPromptInvoice && (
    <>
      <p>
        {(missingPromptInvoice.status as string) === "missing"
          ? t(
              "This invoice appears in GSTR-2B but has not been uploaded yet. Upload the bill for {vendor} to verify it.",
              {
                vendor:
                  missingPromptInvoice.vendor_name ||
                  missingPromptInvoice.invoice_no ||
                  t("this invoice"),
              },
            )
          : t(
              "Upload a clearer or updated bill for {vendor}, or edit its GSTIN and re-run the compliance check.",
              {
                vendor:
                  missingPromptInvoice.vendor_name ||
                  missingPromptInvoice.invoice_no ||
                  t("this invoice"),
              },
            )}
      </p>
      <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-end">
        {(missingPromptInvoice.status as string) !== "missing" && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              const targetId = missingPromptInvoice.id;
              setMissingPromptInvoice(null);
              router.push(`/invoices/${targetId}`);
            }}
          >
            {t("Edit & re-check")}
          </Button>
        )}
        <Button
          type="button"
          onClick={() => {
            setMissingPromptInvoice(null);
            router.push("/upload");
          }}
        >
          {t("Upload updated bill")}
        </Button>
      </div>
    </>
  )}
</Modal>
    </main>
  );
}
