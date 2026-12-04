"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { AnimatedNumber } from "@/components/ui/AnimatedNumber";
import { api } from "@/lib/apiClient";
import { useAuth } from "@/lib/authContext";
import { useT } from "@/lib/i18n";
import type { CaClientDetail, CaClientSummary } from "@/types/contracts";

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
    maximumFractionDigits: 2,
  }).format(amount);
}

export default function AccountantPage() {
  const router = useRouter();
  const { user, locale, loading: authLoading } = useAuth();
  const t = useT();
  const [clients, setClients] = useState<CaClientSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [clientDetail, setClientDetail] = useState<CaClientDetail | null>(null);
  const [loadingClients, setLoadingClients] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/ca/login");
      return;
    }
    if (user.account_type !== "ca") {
      router.replace("/dashboard");
      return;
    }
    let active = true;
    void api.ca
      .clients()
      .then((results) => {
        if (!active) return;
        setClients(results);
        setSelectedOrgId((current) =>
          results.some((client) => client.org_id === current)
            ? current
            : (results[0]?.org_id ?? null),
        );
        setLoadingDetail(results.length > 0);
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Could not load assigned clients.",
          );
        }
      })
      .finally(() => {
        if (active) setLoadingClients(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, router, user]);

  useEffect(() => {
    if (!selectedOrgId) return;
    let active = true;
    void api.ca
      .clientSummary(selectedOrgId)
      .then((detail) => {
        if (active) setClientDetail(detail);
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : "Could not load this client summary.",
          );
        }
      })
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [selectedOrgId]);

  async function downloadPack() {
    if (!selectedOrgId) return;
    setDownloading(true);
    setError(null);
    try {
      await api.ca.downloadPack(selectedOrgId);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Could not download the audit pack.",
      );
    } finally {
      setDownloading(false);
    }
  }

  if (authLoading || loadingClients) {
    return (
      <main className="mx-auto flex min-h-[60vh] max-w-6xl items-center justify-center px-4">
        <LoadingSpinner label={t("Loading your assigned clients…")} />
      </main>
    );
  }

  return (
    <main className="relative isolate mx-auto w-full max-w-7xl space-y-7 overflow-hidden px-4 py-8 sm:px-6 lg:py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-36 top-12 -z-10 h-96 w-96 rounded-full bg-indigo-400/10 blur-3xl animate-float-slow"
      />
      <header className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <p className="text-sm font-bold uppercase tracking-[0.18em] text-indigo-600 dark:text-indigo-300">
            {t("CA workspace")}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-4xl">
            {t("Client triage")}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-400">
            {t("Clients are ranked by open rupee exposure. Your view contains sanitized flags and supplier trust scores only—never source documents or raw OCR.")}
          </p>
        </div>
        {user?.ca_code && (
          <span className="rounded-full border border-indigo-200 bg-indigo-50 px-4 py-2 font-mono text-sm font-bold text-indigo-800 dark:border-indigo-400/20 dark:bg-indigo-400/10 dark:text-indigo-200">
            {user.ca_code}
          </span>
        )}
      </header>

      {error && <ErrorBanner message={t(error)} onDismiss={() => setError(null)} />}

      {clients.length === 0 ? (
        <Card title={t("No clients assigned")} subtitle={t("Ask a business owner to assign your CA code or share an invite.")}>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {t("Your assigned organizations will appear here after the owner completes the invitation.")}
          </p>
        </Card>
      ) : (
        <div className="animate-fade-slide-up grid items-start gap-6 lg:grid-cols-[360px_1fr]">
          <section aria-label={t("Client organizations")} className="space-y-3">
            {clients.map((client, index) => {
              const active = selectedOrgId === client.org_id;
              return (
                <button
                  type="button"
                  key={client.org_id}
                  onClick={() => {
                    setClientDetail(null);
                    setLoadingDetail(true);
                    setSelectedOrgId(client.org_id);
                  }}
                  aria-pressed={active}
                  className={[
                    "w-full rounded-2xl border p-4 text-left transition duration-200",
                    active
                      ? "border-indigo-300 bg-indigo-50 shadow-sm dark:border-indigo-400/30 dark:bg-indigo-400/10"
                      : "border-slate-200 bg-white hover:border-slate-300 dark:border-white/[0.08] dark:bg-[#0D1322] dark:hover:border-white/20",
                  ].join(" ")}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                        {t("Priority {rank}", { rank: String(index + 1).padStart(2, "0") })}
                      </p>
                      <h2 className="mt-1 truncate font-semibold text-slate-950 dark:text-white">
                        {client.org_name}
                      </h2>
                    </div>
                    <p className="shrink-0 text-right text-sm font-bold tabular-nums text-rose-700 dark:text-rose-300">
                      <AnimatedNumber
                        value={Number.parseFloat(client.total_at_risk)}
                        prefix="₹"
                        decimals={2}
                        locale={LOCALE_TAGS[locale]}
                      />
                    </p>
                  </div>
                  <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                    {t("{count} open flags · {pending} pending invoices", {
                      count: client.open_flags_count,
                      pending: client.pending_invoices_count,
                    })}
                  </p>
                </button>
              );
            })}
          </section>

          <section className="space-y-6">
            {loadingDetail ? (
              <Card>
                <div className="flex min-h-48 items-center justify-center">
                  <LoadingSpinner label={t("Loading sanitized client view…")} />
                </div>
              </Card>
            ) : clientDetail ? (
              <>
                <Card
                  title={clientDetail.org_name}
                  subtitle={t("Read-only client compliance view")}
                  actions={
                    <Button
                      type="button"
                      loading={downloading}
                      onClick={() => void downloadPack()}
                    >
                      {t("Download audit pack")}
                    </Button>
                  }
                >
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Metric
                      label={t("Open exposure")}
                      value={
                        <AnimatedNumber
                          value={Number.parseFloat(clientDetail.total_at_risk)}
                          prefix="₹"
                          decimals={2}
                          locale={LOCALE_TAGS[locale]}
                        />
                      }
                    />
                    <Metric label={t("Open flags")} value={String(clientDetail.open_flags_count)} />
                    <Metric
                      label={t("Credit readiness")}
                      value={<><AnimatedNumber value={clientDetail.credit_readiness_score} />/100</>}
                    />
                  </div>
                </Card>

                <Card
                  title={t("Sanitized ledger flags")}
                  subtitle={t("No source document IDs, file URLs, or raw OCR are included.")}
                >
                  {clientDetail.flags.length === 0 ? (
                    <p className="text-sm text-slate-500">{t("No open compliance flags.")}</p>
                  ) : (
                    <ul className="space-y-3">
                      {clientDetail.flags.map((flag, index) => (
                        <li
                          key={`${flag.rule_id}-${flag.invoice_no ?? "invoice"}-${index}`}
                          className="rounded-xl border border-slate-200 p-4 dark:border-white/[0.08]"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <p className="font-mono text-xs font-bold text-indigo-700 dark:text-indigo-300">
                                {flag.rule_id} · {flag.rule_version}
                              </p>
                              <h3 className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                                {flag.rule_title}
                              </h3>
                              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                                {flag.vendor_name ?? t("Supplier")} · {t("Invoice number")} {flag.invoice_no ?? t("not available")}
                              </p>
                            </div>
                            <p className="font-semibold tabular-nums text-rose-700 dark:text-rose-300">
                              {formatRupees(flag.amount_at_risk, locale)}
                            </p>
                          </div>
                          <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-400">
                            {flag.explanation}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card title={t("Supplier Trust Scores™")}>
                  {clientDetail.supplier_trust_scores.length === 0 ? (
                    <p className="text-sm text-slate-500">{t("No supplier scores are available.")}</p>
                  ) : (
                    <ul className="divide-y divide-gray-200">
                      {clientDetail.supplier_trust_scores.map((supplier) => (
                        <li
                          key={supplier.gstin}
                          className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div>
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {supplier.legal_name ?? t("Supplier")}
                            </p>
                            <p className="mt-1 font-mono text-xs text-slate-500 dark:text-slate-400">
                              {supplier.gstin}
                            </p>
                          </div>
                          <p className="font-mono text-sm font-bold text-slate-800 dark:text-slate-200">
                            {supplier.score}/100
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </>
            ) : (
              <Card title={t("Select a client")}>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {t("Choose an organization to review its sanitized risk summary.")}
                </p>
              </Card>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

function Metric({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl bg-slate-50 p-4 dark:bg-[#141C2F]">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        {label}
      </p>
      <p className="mt-1 text-xl font-bold tabular-nums text-slate-950 dark:text-white">
        {value}
      </p>
    </div>
  );
}
