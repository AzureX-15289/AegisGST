"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { ApiError, api } from "@/lib/apiClient";
import { useAuth } from "@/lib/authContext";
import type { InvoiceStatus, InvoiceSummary } from "@/types/contracts";

type StatusFilter = "all" | "pending_review" | "confirmed";

const statusTabs: Array<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "pending_review", label: "Pending review" },
  { value: "confirmed", label: "Extraction confirmed" },
];

function formatRupees(value: string | null) {
  if (value === null) return "—";
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return value;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(amount);
}

function statusLabel(status: InvoiceStatus) {
  if (status === "confirmed") return "Extraction confirmed";
  return status.replaceAll("_", " ");
}

function statusClasses(status: InvoiceStatus) {
  if (status === "confirmed") return "bg-green-100 text-green-800";
  if (status === "rejected") return "bg-red-100 text-red-800";
  return "bg-amber-100 text-amber-900";
}

function InvoiceLink({ invoice }: { invoice: InvoiceSummary }) {
  return (
    <Link
      href={`/invoices/${invoice.id}`}
      className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900"
    >
      {invoice.vendor_name || invoice.invoice_no || "Review invoice"}
    </Link>
  );
}

export default function InvoicesPage() {
  const router = useRouter();
  const {
    user,
    currentOrg,
    loading: authLoading,
    slowWakeup,
    refresh,
  } = useAuth();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadInvoices = useCallback(async () => {
    if (!currentOrg) return;
    try {
      const status =
        statusFilter === "all" ? undefined : statusFilter;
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
          : "Unable to load invoices. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }, [currentOrg, refresh, router, statusFilter]);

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
      statusFilter === "all" ? undefined : statusFilter;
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
            : "Unable to load invoices. Please try again.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, currentOrg, refresh, router, statusFilter, user]);

  if (authLoading) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner
          label={
            slowWakeup
              ? "Waking up compliance server (first load takes ~15s)..."
              : "Checking your session..."
          }
        />
      </main>
    );
  }
  if (!user) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label="Redirecting to login..." />
      </main>
    );
  }
  if (!currentOrg) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label="Redirecting to your dashboard..." />
      </main>
    );
  }
  if (loading) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label="Loading invoices..." />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 p-6 py-10 md:p-8">
      <header>
        <Link
          href="/dashboard"
          className="text-sm font-medium text-blue-700 underline"
        >
          Back to dashboard
        </Link>
        <h1 className="mt-3 text-2xl font-bold text-gray-950">Invoices</h1>
        <p className="mt-1 text-sm text-gray-600">
          Review extracted invoices and deterministic compliance flags for{" "}
          {currentOrg?.org_name}.
        </p>
      </header>

      {error && (
        <ErrorBanner
          message={error}
          onDismiss={() => setError(null)}
          onRetry={() => {
            setError(null);
            setLoading(true);
            void loadInvoices();
          }}
        />
      )}

      <div className="flex flex-wrap gap-2" aria-label="Filter invoices by status">
        {statusTabs.map((tab) => (
          <Button
            key={tab.value}
            type="button"
            size="sm"
            variant={statusFilter === tab.value ? "primary" : "secondary"}
            disabled={loading || statusFilter === tab.value}
            aria-pressed={statusFilter === tab.value}
            onClick={() => {
              setError(null);
              setLoading(true);
              setStatusFilter(tab.value);
            }}
          >
            {tab.label}
          </Button>
        ))}
      </div>

      <Card title="Invoice review queue">
        {loading ? (
          <div className="py-12">
            <LoadingSpinner label="Loading invoices..." />
          </div>
        ) : invoices.length === 0 ? (
          error ? null : (
            <p className="py-8 text-center text-sm text-gray-600">
              No invoices found for this filter.
            </p>
          )
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500">
                  <tr>
                    <th scope="col" className="px-3 py-3">Vendor name</th>
                    <th scope="col" className="px-3 py-3">GSTIN</th>
                    <th scope="col" className="px-3 py-3">Invoice no.</th>
                    <th scope="col" className="px-3 py-3">Date</th>
                    <th scope="col" className="px-3 py-3 text-right">Total</th>
                    <th scope="col" className="px-3 py-3">Status</th>
                    <th scope="col" className="px-3 py-3 text-right">Open flags</th>
                    <th scope="col" className="px-3 py-3 text-right">At risk</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {invoices.map((invoice) => (
                    <tr key={invoice.id} className="hover:bg-gray-50">
                      <td className="px-3 py-4">
                        <InvoiceLink invoice={invoice} />
                      </td>
                      <td className="px-3 py-4 text-gray-700">
                        {invoice.vendor_gstin || "—"}
                      </td>
                      <td className="px-3 py-4 text-gray-700">
                        {invoice.invoice_no || "—"}
                      </td>
                      <td className="px-3 py-4 text-gray-700">
                        {invoice.invoice_date || "—"}
                      </td>
                      <td className="px-3 py-4 text-right tabular-nums text-gray-900">
                        {formatRupees(invoice.total)}
                      </td>
                      <td className="px-3 py-4">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium capitalize ${statusClasses(invoice.status)}`}
                        >
                          {statusLabel(invoice.status)}
                        </span>
                      </td>
                      <td className="px-3 py-4 text-right tabular-nums text-gray-700">
                        {invoice.open_flags_count}
                      </td>
                      <td className="px-3 py-4 text-right tabular-nums font-medium text-gray-900">
                        {formatRupees(invoice.total_amount_at_risk)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="space-y-3 md:hidden">
              {invoices.map((invoice) => (
                <li key={invoice.id}>
                  <Link
                    href={`/invoices/${invoice.id}`}
                    className="block rounded-lg border border-gray-200 p-4 transition hover:border-blue-300 hover:bg-blue-50/40"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-gray-950">
                          {invoice.vendor_name || "Vendor not detected"}
                        </p>
                        <p className="mt-1 text-sm text-gray-600">
                          {invoice.invoice_no || "Invoice number not detected"}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium capitalize ${statusClasses(invoice.status)}`}
                      >
                        {statusLabel(invoice.status)}
                      </span>
                    </div>
                    <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                      <div>
                        <dt className="text-xs text-gray-500">GSTIN</dt>
                        <dd className="mt-1 break-all text-gray-800">
                          {invoice.vendor_gstin || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-gray-500">Date</dt>
                        <dd className="mt-1 text-gray-800">
                          {invoice.invoice_date || "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-gray-500">Total</dt>
                        <dd className="mt-1 font-medium text-gray-900">
                          {formatRupees(invoice.total)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-gray-500">Open flags</dt>
                        <dd className="mt-1 text-gray-800">
                          {invoice.open_flags_count}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-xs text-gray-500">Amount at risk</dt>
                        <dd className="mt-1 font-medium text-gray-900">
                          {formatRupees(invoice.total_amount_at_risk)}
                        </dd>
                      </div>
                    </dl>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </main>
  );
}
