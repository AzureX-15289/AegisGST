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
import type { AccountantOrgSummary } from "@/types/contracts";

export default function AccountantPage() {
  const router = useRouter();
  const {
    user,
    currentOrg,
    loading: authLoading,
    slowWakeup,
    locale,
    t,
    refresh,
    setCurrentOrg,
  } = useAuth();
  const [organizations, setOrganizations] = useState<AccountantOrgSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/login");
      return;
    }

    let active = true;
    api.accountant
      .overview()
      .then((result) => {
        if (active) setOrganizations(result);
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
            : "Unable to load client organizations.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authLoading, refresh, reloadToken, router, user]);

  function openOrganization(org: AccountantOrgSummary) {
    setCurrentOrg(org.org_id);
    router.push("/dashboard");
  }

  function retryOverview() {
    setError(null);
    setLoading(true);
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
  if (!user) {
    return (
      <main className="flex min-h-[50vh] items-center justify-center p-8">
        <LoadingSpinner label={t("loading")} />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-6 py-10 md:p-8">
      <header>
        <h1 className="text-2xl font-bold text-gray-950">{t("accountantTitle")}</h1>
        <p className="mt-1 text-sm text-gray-600">{t("accountantDescription")}</p>
      </header>

      {error && (
        <ErrorBanner
          message={error}
          onDismiss={() => setError(null)}
          onRetry={retryOverview}
        />
      )}

      {loading ? (
        <div className="py-12">
          <LoadingSpinner label={t("loadingClients")} />
        </div>
      ) : error ? null : organizations.length === 0 ? (
        <Card>
          <p className="py-4 text-center text-sm text-gray-600">
            {t("noOrganizations")}
          </p>
        </Card>
      ) : (
        <ol className="space-y-4">
          {organizations.map((org, index) => (
            <li key={org.org_id}>
              <Card>
                <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      {t("rank")} {index + 1}
                    </p>
                    <h2 className="mt-1 truncate text-lg font-semibold text-gray-950">
                      {org.org_name}
                    </h2>
                    <p className="mt-1 text-sm capitalize text-gray-600">{org.role}</p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div className="rounded-lg bg-blue-50 p-3">
                      <p className="text-xs text-blue-800">{t("currentExposure")}</p>
                      <p className="mt-1 font-semibold tabular-nums text-blue-950">
                        {formatRupees(org.total_at_risk, locale)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-amber-50 p-3">
                      <p className="text-xs text-amber-900">{t("openFlags")}</p>
                      <p className="mt-1 font-semibold tabular-nums text-amber-950">
                        {org.open_flags_count}
                      </p>
                    </div>
                    <div className="rounded-lg bg-gray-50 p-3">
                      <p className="text-xs text-gray-600">{t("pendingInvoices")}</p>
                      <p className="mt-1 font-semibold tabular-nums text-gray-950">
                        {org.pending_invoices_count}
                      </p>
                    </div>
                  </div>

                  <Button
                    type="button"
                    variant={currentOrg?.org_id === org.org_id ? "secondary" : "primary"}
                    onClick={() => openOrganization(org)}
                  >
                    {t("switchToClient")}
                  </Button>
                </div>
              </Card>
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
