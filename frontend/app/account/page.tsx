"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Input } from "@/components/ui/Input";
import { api } from "@/lib/apiClient";
import { useAuth } from "@/lib/authContext";
import { isLocale, LOCALE_LABELS, useT } from "@/lib/i18n";

export default function AccountPage() {
  const router = useRouter();
  const {
    user,
    loading,
    locale,
    setLocale,
    logout,
    refresh,
  } = useAuth();
  const tr = useT();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [passwordMessage, setPasswordMessage] = useState<string | null>(null);
  const [inviteMessage, setInviteMessage] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);
  const [redeemingInvite, setRedeemingInvite] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, router, user]);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordMessage(null);
    setSavingPassword(true);
    try {
      await api.auth.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword("");
      setNewPassword("");
      setPasswordMessage(tr("Your password has been updated."));
    } catch (requestError) {
      setPasswordError(
        requestError instanceof Error
          ? requestError.message
          : tr("Could not update your password. Please try again."),
      );
    } finally {
      setSavingPassword(false);
    }
  }

  async function redeemInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviteError(null);
    setInviteMessage(null);
    setRedeemingInvite(true);
    try {
      const result = await api.ca.redeemInvite(inviteCode.trim().toUpperCase());
      await refresh();
      setInviteCode("");
      setInviteMessage(tr("Client invite accepted. Organization {org} is now assigned.", {
        org: result.org_id,
      }));
    } catch (requestError) {
      setInviteError(
        requestError instanceof Error
          ? requestError.message
          : tr("Could not redeem that invite code."),
      );
    } finally {
      setRedeemingInvite(false);
    }
  }

  async function signOut() {
    setLoggingOut(true);
    try {
      await logout();
      router.replace(user?.account_type === "ca" ? "/ca/login" : "/login");
    } catch (requestError) {
      setAccountError(
        requestError instanceof Error
          ? requestError.message
          : tr("Unable to sign out. Please try again."),
      );
    } finally {
      setLoggingOut(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-10 text-sm text-slate-500">
        {tr("Loading your account…")}
      </main>
    );
  }
  if (!user) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-10 text-sm text-slate-500">
        {tr("Redirecting to sign in…")}
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:py-12">
      <header>
        <p className="text-sm font-bold uppercase tracking-[0.18em] text-indigo-600 dark:text-indigo-300">
          {tr("Account")}
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 dark:text-white">
          {tr("Your profile and security")}
        </h1>
      </header>
      {accountError && (
        <ErrorBanner
          message={tr(accountError)}
          onDismiss={() => setAccountError(null)}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title={tr("Profile")} subtitle={tr("Your account details and language preference.")}>
          <dl className="space-y-4">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {tr("Email")}
              </dt>
              <dd className="mt-1 break-all text-sm font-medium text-slate-900 dark:text-slate-100">
                {user.email}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {tr("Portal")}
              </dt>
              <dd className="mt-1 text-sm font-medium capitalize text-slate-900 dark:text-slate-100">
                {tr(user.account_type === "ca" ? "Chartered accountant" : "Business")}
              </dd>
            </div>
            {user.ca_code && (
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {tr("CA code")}
                </dt>
                <dd className="mt-1 font-mono text-sm font-semibold text-indigo-700 dark:text-indigo-300">
                  {user.ca_code}
                </dd>
              </div>
            )}
            <div className="pt-2">
              <label
                htmlFor="account-locale"
                className="mb-1.5 block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                {tr("Language")}
              </label>
              <select
                id="account-locale"
                value={locale}
                onChange={(event) => {
                  if (isLocale(event.target.value)) setLocale(event.target.value);
                }}
                className="min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-sm text-slate-900 dark:border-white/10 dark:bg-[#141C2F] dark:text-slate-100"
              >
                {Object.entries(LOCALE_LABELS).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </dl>
        </Card>

        <Card title={tr("Change password")} subtitle={tr("Use at least 8 characters for your new password.")}>
          {passwordError && (
            <div className="mb-4">
              <ErrorBanner
                message={tr(passwordError)}
                onDismiss={() => setPasswordError(null)}
              />
            </div>
          )}
          {passwordMessage && (
            <p className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-100">
              {passwordMessage}
            </p>
          )}
          <form onSubmit={changePassword} className="space-y-4">
            <Input
              label={tr("Current password")}
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
            <Input
              label={tr("New password")}
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
            <Button type="submit" loading={savingPassword}>
              {tr("Update password")}
            </Button>
          </form>
        </Card>
      </div>

      {user.account_type === "ca" && (
        <Card title={tr("Redeem a client invite")} subtitle={tr("Enter the code shared by a business owner.")}>
          {inviteError && (
            <div className="mb-4">
              <ErrorBanner message={tr(inviteError)} onDismiss={() => setInviteError(null)} />
            </div>
          )}
          {inviteMessage && (
            <p className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-100">
              {inviteMessage}
            </p>
          )}
          <form onSubmit={redeemInvite} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Input
                label={tr("Invite code")}
                autoComplete="off"
                pattern="AEGIS-[0-9]{4}"
                maxLength={9}
                required
                value={inviteCode}
                onChange={(event) => setInviteCode(event.target.value.toUpperCase())}
              />
            </div>
            <Button type="submit" loading={redeemingInvite}>
              {tr("Redeem invite")}
            </Button>
          </form>
        </Card>
      )}

      <div className="flex justify-end">
        <Button type="button" variant="secondary" loading={loggingOut} onClick={() => void signOut()}>
          {tr("Log out")}
        </Button>
      </div>
    </main>
  );
}
