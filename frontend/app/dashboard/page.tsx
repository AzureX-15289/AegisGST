"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Input } from "@/components/ui/Input";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { Modal } from "@/components/ui/Modal";
import { ApiError, api } from "@/lib/apiClient";
import { useAuth } from "@/lib/authContext";
import type {
  Gstr2bReconcileResponse,
  LeakLedgerResponse,
} from "@/types/contracts";

function formatRupees(value: string) {
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return `₹${value}`;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(amount);
}

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return fallback;
}

function trustScoreClasses(score: number | null) {
  if (score === null) return "bg-gray-100 text-gray-700";
  if (score >= 75) return "bg-green-100 text-green-800";
  if (score >= 50) return "bg-amber-100 text-amber-900";
  return "bg-red-100 text-red-800";
}

export default function DashboardPage() {
  const router = useRouter();
  const {
    user,
    memberships,
    currentOrg,
    loading,
    slowWakeup,
    logout,
    refresh,
    setCurrentOrg,
  } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [ledger, setLedger] = useState<LeakLedgerResponse | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [demoSeedLoading, setDemoSeedLoading] = useState(false);
  const [demoSeedError, setDemoSeedError] = useState<string | null>(null);
  const [demoSeedMessage, setDemoSeedMessage] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [reconciliationOpen, setReconciliationOpen] = useState(false);
  const [reconciliationFile, setReconciliationFile] = useState<File | null>(null);
  const [reconciliationError, setReconciliationError] = useState<string | null>(
    null,
  );
  const [reconciliationResult, setReconciliationResult] =
    useState<Gstr2bReconcileResponse | null>(null);
  const [reconciling, setReconciling] = useState(false);
  const redirectingAfterLogout = useRef(false);
  const reconciliationFormRef = useRef<HTMLFormElement>(null);
  const closeReconciliation = useCallback(() => {
    if (!reconciling) setReconciliationOpen(false);
  }, [reconciling]);

  useEffect(() => {
    if (!loading && !user && !redirectingAfterLogout.current) {
      router.replace("/login");
    }
  }, [loading, router, user]);

  useEffect(() => {
    if (loading || !user || !currentOrg) return;
    let active = true;
    api.ledger
      .get(currentOrg.org_id)
      .then((response) => {
        if (active) setLedger(response);
      })
      .catch(async (requestError: unknown) => {
        if (!active) return;
        if (requestError instanceof ApiError && requestError.isUnauthorized()) {
          await refresh();
          if (active) router.replace("/login");
          return;
        }
        setLedgerError(
          getErrorMessage(requestError, "Unable to load the Leak Ledger."),
        );
      })
      .finally(() => {
        if (active) setLedgerLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentOrg, loading, refresh, router, user]);

  async function refreshLedger() {
    if (!currentOrg) return;
    setLedgerLoading(true);
    setLedgerError(null);
    try {
      setLedger(await api.ledger.get(currentOrg.org_id));
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.isUnauthorized()) {
        await refresh();
        router.replace("/login");
        return;
      }
      setLedgerError(
        getErrorMessage(requestError, "Unable to refresh the Leak Ledger."),
      );
    } finally {
      setLedgerLoading(false);
    }
  }

  async function handleLogout() {
    setError(null);
    redirectingAfterLogout.current = true;
    setLoggingOut(true);
    try {
      await logout();
      router.replace("/");
    } catch (logoutError) {
      redirectingAfterLogout.current = false;
      setError(getErrorMessage(logoutError, "Unable to log out. Please try again."));
    } finally {
      setLoggingOut(false);
    }
  }

  async function handleDemoSeed() {
    if (!currentOrg || demoSeedLoading) return;
    setDemoSeedError(null);
    setDemoSeedMessage(null);
    setDemoSeedLoading(true);
    try {
      const result = await api.demo.seed(currentOrg.org_id);
      setDemoSeedMessage(
        result.seeded
          ? "Sample MSME data loaded."
          : "Sample MSME data was already loaded; no duplicates were created.",
      );
      await refreshLedger();
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.isUnauthorized()) {
        await refresh();
        router.replace("/login");
        return;
      }
      setDemoSeedError(
        getErrorMessage(requestError, "Unable to load sample MSME data."),
      );
    } finally {
      setDemoSeedLoading(false);
    }
  }

  function openReconciliation() {
    setReconciliationFile(null);
    setReconciliationError(null);
    setReconciliationResult(null);
    reconciliationFormRef.current?.reset();
    setReconciliationOpen(true);
  }

  async function handleReconciliationSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    setReconciliationError(null);
    setReconciliationResult(null);
    if (!currentOrg) {
      setReconciliationError("Select an organization before reconciling.");
      return;
    }
    if (!reconciliationFile) {
      setReconciliationError("Choose a GSTR-2B CSV file to continue.");
      return;
    }
    if (!reconciliationFile.name.toLowerCase().endsWith(".csv")) {
      setReconciliationError("The selected file must be a CSV.");
      return;
    }

    setReconciling(true);
    try {
      const result = await api.ledger.reconcileGstr2b(
        currentOrg.org_id,
        reconciliationFile,
      );
      setReconciliationResult(result);
      setReconciliationFile(null);
      reconciliationFormRef.current?.reset();
      await refreshLedger();
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.isUnauthorized()) {
        await refresh();
        router.replace("/login");
        return;
      }
      setReconciliationError(
        getErrorMessage(
          requestError,
          "Unable to reconcile this GSTR-2B file. Please try again.",
        ),
      );
    } finally {
      setReconciling(false);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner
          label={
            slowWakeup
              ? "Waking up compliance server (first load takes ~15s)..."
              : "Loading your dashboard..."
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

  const canReconcile =
    currentOrg?.role === "owner" || currentOrg?.role === "accountant";

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-6 py-10 md:p-8">
      {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-gray-500">AegisGST dashboard</p>
          <h1 className="mt-1 text-2xl font-bold text-gray-950">
            Welcome back, {user.email}
          </h1>
        </div>
        <Button
          type="button"
          variant="ghost"
          loading={loggingOut}
          onClick={handleLogout}
        >
          Log out
        </Button>
      </header>

      {currentOrg ? (
        <Card title="Current organization">
          <div className="flex flex-wrap items-center justify-between gap-4">
            {memberships.length > 1 ? (
              <label className="flex items-center gap-3 text-sm font-medium text-gray-800">
                Organization
                <select
                  aria-label="Current organization"
                  value={currentOrg.org_id}
                  onChange={(event) => {
                    setLedger(null);
                    setLedgerError(null);
                    setLedgerLoading(true);
                    setDemoSeedError(null);
                    setDemoSeedMessage(null);
                    setCurrentOrg(event.target.value);
                  }}
                  className="rounded-md border border-gray-300 bg-white px-3 py-2"
                >
                  {memberships.map((membership) => (
                    <option key={membership.org_id} value={membership.org_id}>
                      {membership.org_name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="font-medium text-gray-900">{currentOrg.org_name}</p>
            )}
            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-medium capitalize text-blue-800">
              {currentOrg.role}
            </span>
          </div>
        </Card>
      ) : (
        <Card title="No organization found">
          <p className="text-sm text-gray-600">
            This account does not currently have an organization membership.
          </p>
        </Card>
      )}

      {currentOrg && (
        <>
          <section className="overflow-hidden rounded-2xl bg-slate-950 p-6 text-white shadow-sm md:p-8">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div>
                <p className="text-sm font-semibold tracking-wide text-emerald-300">
                  AegisGST · Leak Ledger™
                </p>
                {ledgerLoading ? (
                  <div className="mt-4">
                    <LoadingSpinner label="Calculating your risk..." />
                  </div>
                ) : ledger ? (
                  <h2 className="mt-3 text-2xl font-bold leading-tight md:text-3xl">
                    {formatRupees(ledger.total_at_risk)} at risk across{" "}
                    {ledger.active_issues_count} active issues
                  </h2>
                ) : (
                  <h2 className="mt-3 text-2xl font-bold leading-tight md:text-3xl">
                    Your compliance exposure
                  </h2>
                )}
                <p className="mt-2 max-w-xl text-sm text-slate-300">
                  Prioritized compliance findings and supplier signals for{" "}
                  {currentOrg.org_name}.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                {canReconcile && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={openReconciliation}
                  >
                    Reconcile GSTR-2B CSV
                  </Button>
                )}
                {canReconcile ? (
                  <Link
                    href="/upload"
                    className="inline-flex items-center justify-center rounded-md bg-emerald-400 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-300 focus:ring-offset-2 focus:ring-offset-slate-950"
                  >
                    Upload a bill
                  </Link>
                ) : (
                  <p className="self-center text-sm text-slate-300">
                    Owners and accountants can upload bills and reconcile filings.
                  </p>
                )}
              </div>
            </div>
          </section>

          {ledgerError && (
            <ErrorBanner
              message={ledgerError}
              onDismiss={() => setLedgerError(null)}
              onRetry={() => void refreshLedger()}
            />
          )}
          {demoSeedError && (
            <ErrorBanner
              message={demoSeedError}
              onDismiss={() => setDemoSeedError(null)}
            />
          )}

          <Card
            title="Leak Ledger™"
            subtitle="Highest amount at risk first."
            actions={
              <Link
                href="/invoices"
                className="text-sm font-medium text-blue-700 underline"
              >
                View invoices
              </Link>
            }
          >
            {ledgerLoading ? (
              <div className="py-10">
                <LoadingSpinner label="Loading prioritized issues..." />
              </div>
            ) : !ledger ? (
              <p className="py-6 text-center text-sm text-gray-600">
                Ledger data is unavailable. Use the error message above to retry.
              </p>
            ) : ledger.active_issues_count === 0 ? (
              <div className="space-y-4">
                <p className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">
                  No open compliance issues found for this organization.
                </p>
                {canReconcile && (
                  <div className="flex flex-col items-start gap-3 rounded-xl border border-blue-100 bg-blue-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-semibold text-blue-950">
                        Explore a realistic MSME example
                      </p>
                      <p className="mt-1 text-sm text-blue-800">
                        Load sample invoices, compliance flags, supplier trust,
                        and a notice.
                      </p>
                      {demoSeedMessage && (
                        <p role="status" className="mt-2 text-sm text-green-800">
                          {demoSeedMessage}
                        </p>
                      )}
                    </div>
                    <Button
                      type="button"
                      loading={demoSeedLoading}
                      onClick={() => void handleDemoSeed()}
                    >
                      Load Sample MSME Data
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <ol className="space-y-3">
                {ledger.items.map((item, index) => (
                  <li
                    key={item.flag_id}
                    className="rounded-xl border border-gray-200 p-4 md:p-5"
                  >
                    <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-gray-500">
                            Priority {index + 1}
                          </span>
                          <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800">
                            {item.category}
                          </span>
                          <span className="rounded bg-gray-100 px-2 py-1 font-mono text-xs font-semibold text-gray-800">
                            {item.rule_id} · v{item.rule_version}
                          </span>
                        </div>
                        <p className="mt-3 text-sm leading-6 text-gray-700">
                          {item.explanation}
                        </p>
                        <p className="mt-2 text-sm text-gray-500">
                          {item.vendor_name || "Supplier not identified"}
                          {item.invoice_no ? ` · Invoice ${item.invoice_no}` : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-row items-center justify-between gap-3 md:flex-col md:items-end">
                        <p className="text-lg font-bold tabular-nums text-gray-950">
                          {formatRupees(item.amount_at_risk)}
                        </p>
                        <span
                          className={`rounded-full px-2.5 py-1 text-xs font-semibold ${trustScoreClasses(item.supplier_trust_score)}`}
                          aria-label={
                            item.supplier_trust_score === null
                              ? "Supplier trust score not available"
                              : `Supplier trust score ${item.supplier_trust_score} out of 100`
                          }
                        >
                          Supplier Trust Score™{" "}
                          {item.supplier_trust_score === null
                            ? "Not rated"
                            : `${item.supplier_trust_score} / 100`}
                        </span>
                        <Link
                          href={`/invoices/${encodeURIComponent(item.invoice_id)}`}
                          className="text-sm font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-900"
                        >
                          Review &amp; Fix
                        </Link>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </>
      )}

      <Modal
        open={reconciliationOpen}
        onClose={closeReconciliation}
        title="Reconcile GSTR-2B CSV"
        size="md"
        footer={
          reconciliationResult ? (
            <Button
              type="button"
              onClick={() => setReconciliationOpen(false)}
            >
              Done
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={reconciling}
                onClick={() => setReconciliationOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                form="gstr2b-reconciliation-form"
                loading={reconciling}
              >
                Reconcile CSV
              </Button>
            </>
          )
        }
      >
        {reconciliationError && (
          <ErrorBanner
            message={reconciliationError}
            onDismiss={() => setReconciliationError(null)}
          />
        )}
        {reconciliationResult ? (
          <div className="space-y-4">
            <p className="text-sm font-medium text-green-800">
              Reconciliation completed successfully.
            </p>
            <dl className="grid grid-cols-2 gap-3">
              {[
                ["Matched", reconciliationResult.matched_count],
                ["Missing", reconciliationResult.missing_count],
                ["Tax mismatches", reconciliationResult.mismatch_count],
                ["New flags", reconciliationResult.new_flags_created],
              ].map(([label, count]) => (
                <div key={label} className="rounded-lg bg-gray-50 p-3">
                  <dt className="text-xs text-gray-500">{label}</dt>
                  <dd className="mt-1 text-lg font-semibold text-gray-900">
                    {count}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ) : (
          <form
            id="gstr2b-reconciliation-form"
            ref={reconciliationFormRef}
            className="space-y-4"
            onSubmit={(event) => void handleReconciliationSubmit(event)}
          >
            <p className="text-sm leading-6 text-gray-600">
              Upload a GSTR-2B CSV to compare supplier invoices and tax amounts.
              CSV values are checked against this organization’s pending and
              confirmed invoices.
            </p>
            <Input
              type="file"
              label="GSTR-2B CSV file"
              accept=".csv"
              disabled={reconciling}
              onChange={(event) => {
                setReconciliationFile(event.target.files?.[0] ?? null);
                setReconciliationError(null);
                setReconciliationResult(null);
              }}
            />
          </form>
        )}
      </Modal>
    </main>
  );
}
