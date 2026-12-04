"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Input } from "@/components/ui/Input";
import { api } from "@/lib/apiClient";
import { useAuth } from "@/lib/authContext";
import { useT } from "@/lib/i18n";
import type { AssignedCasResponse, CaAssignmentResponse } from "@/types/contracts";

export default function SettingsPage() {
  const router = useRouter();
  const { user, currentOrg, loading: authLoading } = useAuth();
  const t = useT();
  const [identifier, setIdentifier] = useState("");
  const [access, setAccess] = useState<AssignedCasResponse | null>(null);
  const [assignmentResult, setAssignmentResult] =
    useState<CaAssignmentResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!user) router.replace("/login");
    else if (user.account_type === "ca") router.replace("/accountant");
  }, [authLoading, router, user]);

  useEffect(() => {
    if (authLoading || currentOrg?.role !== "owner") return;
    let active = true;
    void api.ca
      .assignedCas(currentOrg.org_id)
      .then((result) => {
        if (active) setAccess(result);
      })
      .catch((requestError: unknown) => {
        if (active) {
          setError(
            requestError instanceof Error
              ? requestError.message
              : t("Could not load CA access."),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authLoading, currentOrg, reloadToken, t]);

  async function assignCa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentOrg) return;
    setSaving(true);
    setError(null);
    setAssignmentResult(null);
    try {
      const result = await api.ca.assign(currentOrg.org_id, identifier.trim());
      setAssignmentResult(result);
      setIdentifier("");
      setReloadToken((token) => token + 1);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("Could not assign this CA."),
      );
    } finally {
      setSaving(false);
    }
  }

  async function revoke(targetId: string) {
    if (!currentOrg) return;
    setRevokingId(targetId);
    setError(null);
    try {
      await api.ca.revoke(currentOrg.org_id, targetId);
      setReloadToken((token) => token + 1);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("Could not revoke this CA assignment."),
      );
    } finally {
      setRevokingId(null);
    }
  }

  const canManageAccess = currentOrg?.role === "owner";

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:py-12">
      <header>
        <p className="text-sm font-bold uppercase tracking-[0.18em] text-indigo-600 dark:text-indigo-300">
          {t("Organization settings")}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 dark:text-white">
          {t("Accountant access")}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-400">
          {t("Assign a CA by email or CA code. CA viewers can review sanitized ledger flags and supplier trust scores, but cannot open invoices or source documents.")}
        </p>
      </header>

      {error && <ErrorBanner message={t(error)} onDismiss={() => setError(null)} />}

      {!currentOrg ? (
        <Card title={t("No organization selected")}>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {t("Select a client organization before managing accountant access.")}
          </p>
        </Card>
      ) : !canManageAccess ? (
        <Card title={t("Owner access required")}>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {t("Only an organization owner can invite or revoke a CA viewer.")}
          </p>
        </Card>
      ) : (
        <>
          <Card
            title={t("Invite a chartered accountant")}
            subtitle={t("Access is limited to {org}.", { org: currentOrg.org_name })}
          >
            <form onSubmit={assignCa} className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <Input
                  label={t("CA email or CA code")}
                  autoComplete="off"
                  required
                  minLength={3}
                  maxLength={255}
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  hint={t("Existing CA accounts are assigned immediately. Otherwise, share the generated invite code.")}
                />
              </div>
              <Button type="submit" loading={saving}>
                {t("Assign CA")}
              </Button>
            </form>
            {assignmentResult && (
              <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-400/20 dark:bg-emerald-400/10">
                {assignmentResult.status === "assigned" ? (
                  <p className="text-sm font-medium text-emerald-900 dark:text-emerald-100">
                    {t("{email} now has CA viewer access.", {
                      email: assignmentResult.email ?? "",
                    })}
                  </p>
                ) : (
                  <>
                    <p className="text-sm font-medium text-emerald-900 dark:text-emerald-100">
                      {assignmentResult.email
                        ? t("Invite created for {email}. Share this code with the CA:", {
                            email: assignmentResult.email,
                          })
                        : t("Invite created. Share this code with the CA:")}
                    </p>
                    <p className="mt-2 font-mono text-lg font-bold tracking-wider text-emerald-800 dark:text-emerald-200">
                      {assignmentResult.invite_code}
                    </p>
                  </>
                )}
              </div>
            )}
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card title={t("Assigned CAs")} subtitle={t("Active read-only access for this organization.")}>
              {loading ? (
                <p className="text-sm text-slate-500">{t("Loading assignments…")}</p>
              ) : access?.assigned_cas.length ? (
                <ul className="divide-y divide-gray-200">
                  {access.assigned_cas.map((ca) => (
                    <li
                      key={ca.user_id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {ca.email}
                        </p>
                        {ca.ca_code && (
                          <p className="mt-1 font-mono text-xs text-slate-500">
                            {ca.ca_code}
                          </p>
                        )}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        loading={revokingId === ca.user_id}
                        onClick={() => void revoke(ca.user_id)}
                      >
                        {t("Revoke")}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">{t("No CAs are assigned yet.")}</p>
              )}
            </Card>

            <Card title={t("Pending invites")} subtitle={t("Codes can be redeemed by a CA account.")}>
              {loading ? (
                <p className="text-sm text-slate-500">{t("Loading invites…")}</p>
              ) : access?.pending_invites.length ? (
                <ul className="divide-y divide-gray-200">
                  {access.pending_invites.map((invite) => (
                    <li
                      key={invite.invite_id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                          {invite.email ?? t("Unassigned email")}
                        </p>
                        <p className="mt-1 font-mono text-sm font-bold text-indigo-700 dark:text-indigo-300">
                          {invite.invite_code}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        loading={revokingId === invite.invite_id}
                        onClick={() => void revoke(invite.invite_id)}
                      >
                        {t("Revoke")}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500">{t("No pending invites.")}</p>
              )}
            </Card>
          </div>
        </>
      )}
    </main>
  );
}
