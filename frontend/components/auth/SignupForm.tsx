"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Input } from "@/components/ui/Input";
import { ApiError, api } from "@/lib/apiClient";
import { useAuth } from "@/lib/authContext";
import { useT } from "@/lib/i18n";
import type { AccountType } from "@/types/contracts";

export function SignupForm({ accountType }: { accountType: AccountType }) {
  const router = useRouter();
  const { user, loading: authLoading, refresh } = useAuth();
  const t = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [orgName, setOrgName] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const isCa = accountType === "ca";

  useEffect(() => {
    if (!authLoading && user) {
      router.replace(user.account_type === "ca" ? "/accountant" : "/dashboard");
    }
  }, [authLoading, router, user]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      await api.auth.signup({
        email: email.trim(),
        password,
        account_type: accountType,
        org_name: isCa ? null : orgName.trim(),
      });
      if (isCa && inviteCode.trim()) {
        try {
          await api.ca.redeemInvite(inviteCode.trim().toUpperCase());
        } catch (inviteError) {
          setNotice(
            inviteError instanceof Error
              ? t("Your account was created, but the invite could not be redeemed: {error}", {
                  error: inviteError.message,
                })
              : t("Your account was created, but the invite could not be redeemed. Redeem it from your account page."),
          );
        }
      }
      if (!(await refresh())) {
        setError(t("Your account was created, but the workspace could not be loaded. Sign in to continue."));
        return;
      }
      router.replace(isCa ? "/accountant" : "/dashboard");
    } catch (requestError) {
      setError(
        requestError instanceof ApiError
          ? requestError.message
          : requestError instanceof Error
            ? requestError.message
            : t("Unable to create your account. Please try again."),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-6xl items-center justify-center px-4 py-12 sm:px-6">
      <div className="grid w-full max-w-5xl gap-10 lg:grid-cols-[1fr_480px] lg:items-center">
        <section className="hidden max-w-xl lg:block">
          <p className="mb-4 text-sm font-bold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-300">
            {t(isCa ? "Built for client service" : "Built for small business")}
          </p>
          <h1 className="text-5xl font-semibold tracking-tight text-slate-950 dark:text-white">
            {t(isCa ? "A clearer view of every client." : "Know what needs attention.")}
          </h1>
          <p className="mt-5 max-w-lg text-lg leading-8 text-slate-600 dark:text-slate-400">
            {isCa
              ? t("Create your CA profile, redeem a client invite, and triage GST exposure from one dependable workspace.")
              : t("Capture invoices, catch deterministic compliance issues, and keep a clean record ready for review.")}
          </p>
        </section>

        <Card className="w-full p-6 sm:p-8">
          <header className="mb-6">
            <p className="text-sm font-semibold text-indigo-600 dark:text-indigo-300">
              {t(isCa ? "CA account" : "Client account")}
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
              {t("Create your workspace")}
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              {isCa
                ? t("Your unique CA code will be available in your account.")
                : t("Start with your business name and a secure password.")}
            </p>
          </header>

          {error && (
            <div className="mb-5">
              <ErrorBanner message={t(error)} onDismiss={() => setError(null)} />
            </div>
          )}
          {notice && (
            <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-100">
              {t(notice)}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            {!isCa && (
              <Input
                label={t("Business name")}
                autoComplete="organization"
                required
                maxLength={255}
                value={orgName}
                onChange={(event) => setOrgName(event.target.value)}
              />
            )}
            <Input
              label={t("Email address")}
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <Input
              label={t("Password")}
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              hint={t("Use at least 8 characters.")}
            />
            {isCa && (
              <Input
                label={t("Client invite code (optional)")}
                autoComplete="off"
                maxLength={9}
                value={inviteCode}
                onChange={(event) => setInviteCode(event.target.value)}
                hint={t("You can also redeem an invite later from your account.")}
              />
            )}
            <Button type="submit" fullWidth loading={submitting}>
              {t(isCa ? "Create CA account" : "Create business account")}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-slate-600 dark:text-slate-400">
            {t("Already registered?")}{" "}
            <Link
              href={isCa ? "/ca/login" : "/login"}
              className="font-semibold text-indigo-700 hover:text-indigo-900 dark:text-indigo-300"
            >
              {t("Sign in")}
            </Link>
          </p>
        </Card>
      </div>
    </main>
  );
}
