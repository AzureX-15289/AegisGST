"use client";

import { PageHeader } from "@/components/ui/PageHeader";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import type { CSSProperties } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Input } from "@/components/ui/Input";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { Modal } from "@/components/ui/Modal";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { ApiError, api } from "@/lib/apiClient";
import { useAuth } from "@/lib/authContext";
import { useT } from "@/lib/i18n";
import type {
  Gstr2bReconcileResponse,
  LeakLedgerResponse,
} from "@/types/contracts";

const LOCALE_TAGS = {
  en: "en-IN",
  hi: "hi-IN",
  kn: "kn-IN",
  ta: "ta-IN",
  mr: "mr-IN",
  te: "te-IN",
} as const;

function formatRupees(value: string, locale: keyof typeof LOCALE_TAGS) {
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return `₹${value}`;
  return new Intl.NumberFormat(LOCALE_TAGS[locale], {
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

function CreditReadinessGauge({ score }: { score: number }) {
  const t = useT();
  const circumference = 251.2;
  const offset = circumference * (1 - score / 100);
  const gaugeStyle = {
    "--score-gauge-offset": offset,
    "--score-gauge-circumference": circumference,
  } as CSSProperties;

  return (
    <div className="flex shrink-0 items-center gap-3">
      <div
        className="relative h-24 w-24"
        role="img"
        aria-label={t("Credit readiness score")}
      >
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle
            cx="50"
            cy="50"
            r="40"
            fill="none"
            stroke="currentColor"
            strokeWidth="8"
            className="text-slate-100 dark:text-white/10"
          />
          <circle
            cx="50"
            cy="50"
            r="40"
            fill="none"
            stroke="url(#readiness-gradient)"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference}
            className="animate-score-gauge"
            style={gaugeStyle}
          />
          <defs>
            <linearGradient id="readiness-gradient">
              <stop stopColor="#4f46e5" />
              <stop offset="1" stopColor="#10b981" />
            </linearGradient>
          </defs>
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-xl font-bold tabular-nums text-slate-900 dark:text-white">
          <AnimatedNumber value={score} />
        </span>
      </div>
      <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
        /100
      </span>
    </div>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const {
    user,
    memberships,
    currentOrg,
    locale,
    loading,
    slowWakeup,
    logout,
    refresh,
    setCurrentOrg,
  } = useAuth();
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [ledger, setLedger] = useState<LeakLedgerResponse | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [demoSeedLoading, setDemoSeedLoading] = useState(false);
  const [demoSeedError, setDemoSeedError] = useState<string | null>(null);
  const [demoSeedMessage, setDemoSeedMessage] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [fixItem, setFixItem] = useState<
    LeakLedgerResponse["items"][number] | null
  >(null);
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
      ? t("Sample MSME data loaded.")
      : t("Sample MSME data was already loaded; no duplicates were created."),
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
      setReconciliationError(t("Select an organization before reconciling."));
      return;
    }
    if (!reconciliationFile) {
      setReconciliationError(t("Choose a GSTR-2B CSV file to continue."));
      return;
    }
    if (!reconciliationFile.name.toLowerCase().endsWith(".csv")) {
      setReconciliationError(t("The selected file must be a CSV."));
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
          t("Unable to reconcile this GSTR-2B file. Please try again."),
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
              ? t("Waking up compliance server (first load takes ~15s)...")
              : t("Loading your dashboard...")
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

  const canReconcile =
    currentOrg?.role === "owner" || currentOrg?.role === "accountant";

  return (
    <main className="relative isolate mx-auto w-full max-w-6xl space-y-4 px-3.5 py-4 sm:space-y-6 sm:px-6 sm:py-8 md:p-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10"
      >
        <div className="absolute -right-24 -top-24 h-[28rem] w-[28rem] rounded-full bg-indigo-500/[0.03] blur-[120px] dark:bg-indigo-500/[0.07]" />
        <div className="absolute -left-24 top-[28rem] h-[26rem] w-[26rem] rounded-full bg-emerald-400/[0.02] blur-[120px] dark:bg-emerald-400/[0.045]" />
      </div>
      {error && <ErrorBanner message={t(error)} onDismiss={() => setError(null)} />}
      <PageHeader
        eyebrow={t("AegisGST dashboard")}
        title={t("Welcome back, {email}", { email: user.email })}
        orgName={currentOrg?.org_name}
        actions={
          <Button
            type="button"
            size="sm"
            variant="secondary"
            loading={loggingOut}
            onClick={handleLogout}
            className="min-h-8 px-3 py-1 text-xs"
          >
            {t("Log out")}
          </Button>
        }
      />

      {currentOrg ? (
        <Card title={t("Current organization")}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            {memberships.length > 1 ? (
              <label className="flex items-center gap-3 text-sm font-medium text-gray-800">
                {t("Organization")}
                <select
                  aria-label={t("Current organization")}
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
              {t(currentOrg.role)}
            </span>
          </div>
        </Card>
      ) : (
        <Card title={t("No organization found")}>
          <p className="text-sm text-gray-600">
            {t("This account does not currently have an organization membership.")}
          </p>
        </Card>
      )}

      {currentOrg && (
        <>
          <section className="overflow-hidden rounded-2xl bg-slate-950 p-4 text-white shadow-sm sm:p-6 md:p-8">
            <div className="flex flex-col justify-between gap-4 sm:gap-6 lg:flex-row lg:items-center">
              <div>
                <p className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide text-emerald-300 sm:text-sm">
                  <span className="status-beacon inline-flex h-2 w-2 rounded-full bg-emerald-400 text-emerald-400 sm:h-2.5 sm:w-2.5" />
                  {t("Leak Ledger™ Live Monitor")}
                </p>
                {ledgerLoading ? (
                  <div className="mt-3">
                    <LoadingSpinner label={t("Calculating your risk...")} />
                  </div>
                ) : ledger ? (
                  <h2 className="mt-2 text-lg font-bold leading-snug sm:mt-3 sm:text-2xl md:text-3xl">
                    <span className="sr-only">{t("Total Financial Exposure")}: </span>
                    <AnimatedNumber
                      value={Number.parseFloat(ledger.total_at_risk)}
                      prefix="₹"
                      decimals={2}
                      locale={LOCALE_TAGS[locale]}
                    />{" "}
                    {t("at risk across")} {ledger.active_issues_count}{" "}
                    {t("active issues")}
                  </h2>
                ) : (
                  <h2 className="mt-2.5 text-xl font-bold leading-tight sm:mt-3 sm:text-2xl md:text-3xl">
                    {t("Your compliance exposure")}
                  </h2>
                )}
                <p className="mt-1.5 max-w-xl text-xs text-slate-300 sm:mt-2 sm:text-sm">
                  {t("Prioritized compliance findings and supplier signals for {org}.", {
                    org: currentOrg.org_name,
                  })}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-300/10 px-3 py-2 text-xs font-semibold text-emerald-200">
                  <span className="status-beacon inline-flex h-2 w-2 rounded-full bg-rose-400 text-rose-400" />
                  {t("Data Firewall Active")}
                </span>
                {canReconcile && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={openReconciliation}
                  >
                    {t("Reconcile GSTR-2B CSV")}
                  </Button>
                )}
                {canReconcile ? (
                  <Link
                    href="/upload"
                    className="inline-flex items-center justify-center rounded-md bg-emerald-400 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-300 focus:ring-offset-2 focus:ring-offset-slate-950"
                  >
                    {t("Upload a bill")}
                  </Link>
                ) : (
                  <p className="self-center text-sm text-slate-300">
                    {t("Only owners and accountants can upload bills and reconcile filings.")}
                  </p>
                )}
              </div>
            </div>
          </section>

          {ledgerError && (
            <ErrorBanner
              message={t(ledgerError)}
              onDismiss={() => setLedgerError(null)}
              onRetry={() => void refreshLedger()}
            />
          )}
          {demoSeedError && (
            <ErrorBanner
              message={t(demoSeedError)}
              onDismiss={() => setDemoSeedError(null)}
            />
          )}

          {ledger && !ledgerLoading && (
            <Card
              title={t("MSME Credit-Readiness Score")}
              subtitle={t("A transparent operational indicator based on open GST issues and recorded exposure.")}
            >
              <div className="flex flex-wrap items-end justify-between gap-5">
                <CreditReadinessGauge score={ledger.credit_readiness_score} />
                <p className="max-w-3xl text-sm text-slate-600 dark:text-slate-400">
                  {t("The score starts at 100, subtracts 10 points per open flag (up to 60), and 4 points per ₹10,000 of exposure (up to 40). It is not a lender or credit-bureau rating.")}
                </p>
                <span className="text-xs font-medium text-slate-500">
                  {t("Credit readiness is an operational indicator, not a lender or credit-bureau rating.")}
                </span>
              </div>
            </Card>
          )}

          <Card
            title={t("Leak Ledger™")}
            subtitle={t("Highest amount at risk first.")}
            actions={
              <Link
                href="/invoices"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 hover:text-indigo-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:border-indigo-400/40 dark:hover:text-indigo-300"
              >
                {t("View invoices")}
                <svg
                  className="h-3.5 w-3.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </Link>
            }
          >
            {ledgerLoading ? (
              <div className="py-10">
                <LoadingSpinner label={t("Loading prioritized issues...")} />
              </div>
            ) : !ledger ? (
              <p className="py-6 text-center text-sm text-gray-600">
                {t("Ledger data is unavailable. Use the error message above to retry.")}
              </p>
            ) : ledger.active_issues_count === 0 ? (
              <div className="space-y-4">
                <p className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm font-medium text-green-800">
                  {t("No open compliance issues found for this organization.")}
                </p>
                {canReconcile && (
                  <div className="flex flex-col items-start gap-3 rounded-xl border border-blue-100 bg-blue-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-semibold text-blue-950">
                        {t("Explore a realistic MSME example")}
                      </p>
                      <p className="mt-1 text-sm text-blue-800">
                        {t("Load sample invoices, compliance flags, supplier trust, and a notice.")}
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
                      {t("Load Sample MSME Data")}
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <ol className="space-y-3">
                {(() => {
                  const groupedMap = new Map<
                    string,
                    {
                      key: string;
                      primary: (typeof ledger.items)[number];
                      flags: typeof ledger.items;
                      categories: string[];
                      totalAtRisk: number;
                    }
                  >();
                  for (const item of ledger.items) {
                    const key =
                      item.invoice_id ||
                      `${item.vendor_name ?? ""}|${item.invoice_no ?? ""}|${item.flag_id}`;
                    const risk = Number.parseFloat(item.amount_at_risk) || 0;
                    const existing = groupedMap.get(key);
                    if (existing) {
                      existing.flags.push(item);
                      existing.totalAtRisk += risk;
                      if (!existing.categories.includes(item.category)) {
                        existing.categories.push(item.category);
                      }
                    } else {
                      groupedMap.set(key, {
                        key,
                        primary: item,
                        flags: [item],
                        categories: [item.category],
                        totalAtRisk: risk,
                      });
                    }
                  }
                  const grouped = Array.from(groupedMap.values()).sort(
                    (a, b) => b.totalAtRisk - a.totalAtRisk,
                  );

                  return grouped.map((group, index) => {
                    const item = group.primary;
                    return (
                      <li
                        key={group.key}
                        className="rounded-xl border border-gray-200 p-4 md:p-5"
                      >
                        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-semibold text-gray-500">
                                {t("Priority {rank}", { rank: index + 1 })}
                              </span>
                              {group.categories.map((category) => (
                                <span
                                  key={category}
                                  className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-800 dark:bg-indigo-400/15 dark:text-indigo-200"
                                >
                                  {t(category)}
                                </span>
                              ))}
                              {group.flags.length > 1 && (
                                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800 dark:bg-rose-500/20 dark:text-rose-200">
                                  {group.flags.length} {t("issues")}
                                </span>
                              )}
                            </div>

                            <details className="group mt-3 rounded-lg border border-slate-200/80 bg-slate-50/60 dark:border-white/[0.08] dark:bg-white/[0.02]">
                              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                                <span className="flex flex-wrap items-center gap-1.5">
                                  {group.flags.map((flag) => (
                                    <span
                                      key={flag.flag_id}
                                      className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-800 shadow-sm dark:bg-white/[0.08] dark:text-slate-100"
                                    >
                                      {flag.rule_id}
                                    </span>
                                  ))}
                                </span>
                                <span className="shrink-0 text-[11px] text-indigo-600 transition-transform group-open:rotate-180 dark:text-indigo-300">
                                  ▼
                                </span>
                              </summary>
                              <ul className="space-y-2 border-t border-slate-200/70 px-3 py-2.5 dark:border-white/[0.06]">
                                {group.flags.map((flag) => (
                                  <li
                                    key={flag.flag_id}
                                    className="flex flex-col items-start gap-1 text-sm leading-6 text-gray-700 sm:flex-row sm:gap-2 dark:text-slate-300"
                                  >
                                    <span className="w-fit shrink-0 rounded bg-gray-100 px-2 py-0.5 font-mono text-xs font-semibold text-gray-800 sm:mt-0.5 dark:bg-white/[0.08] dark:text-slate-200">
                                      {flag.rule_id} · v{flag.rule_version}
                                    </span>
                                    <span className="min-w-0 w-full break-words sm:flex-1">
                                      {t(flag.explanation)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </details>

                            <p className="mt-3 text-sm text-gray-500">
                              {item.vendor_name || t("Supplier not identified")}
                              {item.invoice_no
                                ? ` · ${t("Invoice")} ${item.invoice_no}`
                                : ""}
                            </p>
                          </div>

                          <div className="flex shrink-0 flex-col gap-2.5 border-t border-slate-100 pt-3 md:items-end md:border-t-0 md:pt-0 dark:border-white/[0.06]">
                            <div className="flex items-center justify-between gap-3 md:flex-col md:items-end md:gap-2">
                              <p className="text-base font-bold tabular-nums text-gray-950 sm:text-lg">
                                {formatRupees(String(group.totalAtRisk), locale)}
                              </p>
                              <button
                                type="button"
                                onClick={() => setFixItem(item)}
                                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 md:order-last dark:bg-indigo-400/15 dark:text-indigo-200 dark:hover:bg-indigo-400/25"
                              >
                                {t("Review & Fix")}
                                <svg
                                  className="h-3.5 w-3.5"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="m9 18 6-6-6-6" />
                                </svg>
                              </button>
                            </div>
                            <span
                              className={`w-fit whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${trustScoreClasses(item.supplier_trust_score)}`}
                              aria-label={
                                item.supplier_trust_score === null
                                  ? t("Supplier trust score not available")
                                  : t("Supplier trust score {score} out of 100", {
                                      score: item.supplier_trust_score,
                                    })
                              }
                            >
                              {t("Supplier Trust Score™")}{" "}
                              {item.supplier_trust_score === null
                                ? t("Not rated")
                                : `${item.supplier_trust_score} / 100`}
                            </span>
                          </div>
                        </div>
                      </li>
                    );
                  });
                })()}
              </ol>
            )}
          </Card>
        </>
      )}

      <Modal
        open={reconciliationOpen}
        onClose={closeReconciliation}
        title={t("Reconcile GSTR-2B CSV")}
        size="md"
        footer={
          reconciliationResult ? (
            <Button
              type="button"
              onClick={() => setReconciliationOpen(false)}
            >
              {t("Done")}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="secondary"
                disabled={reconciling}
                onClick={() => setReconciliationOpen(false)}
              >
                {t("Cancel")}
              </Button>
              <Button
                type="submit"
                form="gstr2b-reconciliation-form"
                loading={reconciling}
              >
                {t("Reconcile CSV")}
              </Button>
            </>
          )
        }
      >
        {reconciliationError && (
          <ErrorBanner
            message={t(reconciliationError)}
            onDismiss={() => setReconciliationError(null)}
          />
        )}
        {reconciliationResult ? (
          <div className="space-y-4">
            <p className="text-sm font-medium text-green-800">
              {t("Reconciliation completed successfully.")}
            </p>
            <dl className="grid grid-cols-2 gap-3">
              {[
                [t("Matched"), reconciliationResult.matched_count],
                [t("Missing"), reconciliationResult.missing_count],
                [t("Tax mismatches"), reconciliationResult.mismatch_count],
                [t("New flags"), reconciliationResult.new_flags_created],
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
              {t("Upload a GSTR-2B CSV to compare supplier invoices and tax amounts. CSV values are checked against this organization's pending and confirmed invoices.")}
            </p>
            <Input
              type="file"
              label={t("GSTR-2B CSV file")}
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

      <Modal
        open={Boolean(fixItem)}
        onClose={() => setFixItem(null)}
        title={t("Missing GST or compliance details")}
        size="md"
        footer={
          fixItem ? (
            <>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  const targetId = fixItem.invoice_id;
                  setFixItem(null);
                  router.push(`/invoices/${encodeURIComponent(targetId)}`);
                }}
              >
                {t("Edit & re-check")}
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setFixItem(null);
                  router.push("/upload");
                }}
              >
                {t("Upload updated bill")}
              </Button>
            </>
          ) : null
        }
      >
        {fixItem && (
          <p className="text-sm leading-6 text-gray-600 dark:text-slate-300">
            {t(
              "Upload a clearer or updated bill for {vendor}, or edit its GSTIN and re-run the compliance check.",
              {
                vendor:
                  fixItem.vendor_name ||
                  fixItem.invoice_no ||
                  t("this invoice"),
              },
            )}
          </p>
        )}
      </Modal>
    </main>
  );
}
