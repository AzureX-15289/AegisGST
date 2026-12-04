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
import type { LeakLedgerResponse } from "@/types/contracts";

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
  const [ledger, setLedger] = useState<LeakLedgerResponse | null>(null);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloadSuccess, setDownloadSuccess] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [loadedOrgId, setLoadedOrgId] = useState<string | null>(null);
  const exposureLoading =
    ledgerLoading || loadedOrgId !== currentOrg?.org_id;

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

  function retryLedgerLoad() {
    setLedgerError(null);
    setLedgerLoading(true);
    setReloadToken((token) => token + 1);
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
          message={ledgerError}
          onDismiss={() => setLedgerError(null)}
          onRetry={retryLedgerLoad}
        />
      )}
      {downloadError && (
        <ErrorBanner
          message={downloadError}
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

      <Card title={t("currentExposure")}>
        {exposureLoading ? (
          <LoadingSpinner label={t("loadingRisk")} />
        ) : ledger ? (
          <p className="text-3xl font-bold tabular-nums text-gray-950">
            {formatRupees(ledger.total_at_risk, locale)}
          </p>
        ) : (
          <p className="text-sm text-gray-600">
            {ledgerError ?? "Exposure information is unavailable."}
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
    </main>
  );
}
