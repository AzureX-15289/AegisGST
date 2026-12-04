"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { ApiError, api } from "@/lib/apiClient";
import { formatRupees } from "@/lib/formatters";
import { useAuth } from "@/lib/authContext";
import { useT } from "@/lib/i18n";
import type {
  AuditEventItem,
  FilingSimulationResponse,
  LeakLedgerResponse,
} from "@/types/contracts";

function formatAuditTimestamp(value: string, locale: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export default function PackPage() {
  const router = useRouter();
  const {
    user,
    currentOrg,
    loading: authLoading,
    slowWakeup,
    locale,
    t,
    refresh,
  } = useAuth();
  const tr = useT();
  const [ledger, setLedger] = useState<LeakLedgerResponse | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEventItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [loadedAuditOrgId, setLoadedAuditOrgId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloadSuccess, setDownloadSuccess] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [filingReceipt, setFilingReceipt] = useState<{
    orgId: string;
    response: FilingSimulationResponse;
  } | null>(null);
  const [filingError, setFilingError] = useState<string | null>(null);
  const [filingLoading, setFilingLoading] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [auditReloadToken, setAuditReloadToken] = useState(0);
  const [loadedOrgId, setLoadedOrgId] = useState<string | null>(null);
  const exposureLoading =
    ledgerLoading || loadedOrgId !== currentOrg?.org_id;
  const auditListLoading =
    auditLoading || loadedAuditOrgId !== currentOrg?.org_id;
  const canSimulateFiling =
    currentOrg?.role === "owner" || currentOrg?.role === "accountant";

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (!currentOrg) {
      router.replace("/dashboard");
      return;
    }

    let active = true;
    api.ledger
      .get(currentOrg.org_id)
      .then((result) => {
        if (active) {
          setLedger(result);
          setLedgerError(null);
          setLoadedOrgId(currentOrg.org_id);
        }
      })
      .catch(async (requestError: unknown) => {
        if (!active) return;
        setLoadedOrgId(currentOrg.org_id);
        if (requestError instanceof ApiError && requestError.isUnauthorized()) {
          await refresh();
          if (active) router.replace("/login");
          return;
        }
        setLedgerError(
          requestError instanceof Error
            ? requestError.message
            : "Unable to load current exposure.",
        );
      })
      .finally(() => {
        if (active) setLedgerLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, currentOrg, refresh, reloadToken, router, user]);

  useEffect(() => {
    if (authLoading || !user || !currentOrg) return;
    let active = true;
    api.audit
      .list(currentOrg.org_id)
      .then((events) => {
        if (active) {
          setAuditEvents(events);
          setAuditError(null);
          setLoadedAuditOrgId(currentOrg.org_id);
        }
      })
      .catch(async (requestError: unknown) => {
        if (!active) return;
        setLoadedAuditOrgId(currentOrg.org_id);
        if (requestError instanceof ApiError && requestError.isUnauthorized()) {
          await refresh();
          if (active) router.replace("/login");
          return;
        }
        setAuditError(
          requestError instanceof Error
            ? requestError.message
            : "Unable to load the audit trail.",
        );
      })
      .finally(() => {
        if (active) setAuditLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, currentOrg, auditReloadToken, refresh, router, user]);

  async function handleDownload() {
    if (!currentOrg || downloading) return;
    setDownloadError(null);
    setDownloadSuccess(false);
    setDownloading(true);
    try {
      await api.packs.download(currentOrg.org_id);
      setDownloadSuccess(true);
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.isUnauthorized()) {
        await refresh();
        router.replace("/login");
        return;
      }
      setDownloadError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to generate the audit pack. Please try again.",
      );
    } finally {
      setDownloading(false);
    }
  }

  async function handleSimulateFiling() {
    if (!currentOrg || !canSimulateFiling || filingLoading) return;
    setFilingError(null);
    setFilingLoading(true);
    try {
      const response = await api.filings.simulate(currentOrg.org_id);
      setFilingReceipt({ orgId: currentOrg.org_id, response });
      setAuditError(null);
      setAuditLoading(true);
      setAuditReloadToken((token) => token + 1);
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.isUnauthorized()) {
        await refresh();
        router.replace("/login");
        return;
      }
      setFilingError(
        requestError instanceof Error
          ? requestError.message
          : "Unable to simulate GST filing. Please try again.",
      );
    } finally {
      setFilingLoading(false);
    }
  }

  function retryLedgerLoad() {
    setLedgerError(null);
    setLedgerLoading(true);
    setAuditError(null);
    setAuditLoading(true);
    setReloadToken((token) => token + 1);
    setAuditReloadToken((token) => token + 1);
  }

  if (authLoading) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner
          label={
            slowWakeup
              ? "Waking up compliance server (first load takes ~15s)..."
              : t("loading")
          }
        />
      </main>
    );
  }
  if (!user || !currentOrg) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label={t("loading")} />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 p-6 py-10 md:p-8">
      <header>
        <p className="text-sm font-medium text-blue-700">{currentOrg.org_name}</p>
        <h1 className="mt-1 text-2xl font-bold text-gray-950">{t("packTitle")}</h1>
        <p className="mt-1 text-sm text-gray-600">{t("packDescription")}</p>
      </header>

      {ledgerError && (
        <ErrorBanner
          message={tr(ledgerError)}
          onDismiss={() => setLedgerError(null)}
          onRetry={retryLedgerLoad}
        />
      )}
      {downloadError && (
        <ErrorBanner
          message={tr(downloadError)}
          onDismiss={() => setDownloadError(null)}
        />
      )}
      {downloadSuccess && (
        <p
          role="status"
          className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800"
        >
          {t("packReady")}
        </p>
      )}
      {filingError && (
        <ErrorBanner
          message={tr(filingError)}
          onDismiss={() => setFilingError(null)}
        />
      )}

      <Card title={t("currentExposure")}>
        {exposureLoading ? (
          <LoadingSpinner label={t("loadingRisk")} />
        ) : ledger ? (
          <p className="text-3xl font-bold tabular-nums text-gray-950">
            {formatRupees(ledger.total_at_risk, locale)}
          </p>
        ) : (
          <p className="text-sm text-gray-600">
            {tr(ledgerError ?? "Exposure information is unavailable.")}
          </p>
        )}
      </Card>

      <Card title={t("evidenceIncluded")}>
        <ul className="space-y-3">
          {[
            t("evidenceInvoices"),
            t("evidenceFlags"),
            t("evidenceTrust"),
            t("evidenceAudit"),
          ].map((item) => (
            <li key={item} className="flex items-start gap-3 text-sm text-gray-800">
              <span
                aria-hidden="true"
                className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-green-100 text-xs font-bold text-green-800"
              >
                ✓
              </span>
              {item}
            </li>
          ))}
        </ul>
      </Card>

      <Button
        type="button"
        loading={downloading}
        onClick={() => void handleDownload()}
      >
        {t("downloadPdf")}
      </Button>

      {canSimulateFiling && (
        <Button
          type="button"
          variant="secondary"
          loading={filingLoading}
          onClick={() => void handleSimulateFiling()}
        >
          {tr("Simulate GST Filing")}
        </Button>
      )}

      {filingReceipt?.orgId === currentOrg.org_id && (
        <Card title={tr("Simulated filing receipt")}>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-gray-500">{tr("Simulated ARN")}</dt>
              <dd className="mt-1 break-all font-mono font-semibold text-gray-950">
                {filingReceipt.response.arn}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-gray-500">{tr("Status")}</dt>
              <dd className="mt-1 font-semibold text-gray-950">
                {filingReceipt.response.status}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-gray-500">{tr("Open flags at filing")}</dt>
              <dd className="mt-1 font-semibold text-gray-950">
                {filingReceipt.response.open_flags_at_filing}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-gray-500">{tr("Filed at")}</dt>
              <dd className="mt-1 text-sm text-gray-800">
                {formatAuditTimestamp(filingReceipt.response.filed_at, locale)}
              </dd>
            </div>
          </dl>
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900">
            {tr(filingReceipt.response.disclaimer)}
          </p>
        </Card>
      )}

      {auditError && (
        <ErrorBanner
          message={auditError}
          onDismiss={() => setAuditError(null)}
          onRetry={retryLedgerLoad}
        />
      )}

      <Card
        title={tr("Append-Only Audit Trail")}
        subtitle={tr("Latest 50 recorded events for this organization.")}
      >
        {auditListLoading ? (
          <LoadingSpinner label={tr("Loading audit events...")} />
        ) : auditError ? (
          <p className="text-sm text-gray-600">
            {tr("Audit events are unavailable. Use the error message above to retry.")}
          </p>
        ) : auditEvents.length === 0 ? (
          <p className="text-sm text-gray-600">
            {tr("No audit events have been recorded for this organization.")}
          </p>
        ) : (
          <ol className="space-y-3">
            {auditEvents.map((event) => (
              <li
                key={event.id}
                className="rounded-xl border border-gray-200 p-4"
              >
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-950">{event.action}</p>
                    <p className="mt-1 break-all text-sm text-gray-600">
                      {event.entity_type} · {event.entity_id}
                    </p>
                  </div>
                  <time
                    dateTime={event.created_at}
                    className="shrink-0 text-sm text-gray-500"
                  >
                    {formatAuditTimestamp(event.created_at, locale)}
                  </time>
                </div>
                <p className="mt-2 break-all text-xs text-gray-500">
                  {tr("Actor: {actor}", {
                    actor: event.actor_user_id ?? tr("System"),
                  })}
                </p>
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm font-medium text-blue-700">
                    {tr("Event metadata")}
                  </summary>
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words rounded-lg bg-gray-50 p-3 text-xs text-gray-700">
                    {JSON.stringify(event.metadata_json, null, 2)}
                  </pre>
                </details>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </main>
  );
}
