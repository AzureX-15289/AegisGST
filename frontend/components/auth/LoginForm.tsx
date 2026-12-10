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

export function LoginForm({ accountType }: { accountType: AccountType }) {
  const router = useRouter();
  const { user, loading: authLoading, refresh } = useAuth();
  const t = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && user) {
      router.replace(user.account_type === "ca" ? "/accountant" : "/dashboard");
    }
  }, [authLoading, router, user]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.auth.login({
        email: email.trim(),
        password,
        expected_account_type: accountType,
      });
      if (!(await refresh())) {
        setError(t("Your sign-in worked, but we could not load your workspace. Try again."));
        return;
      }
      router.replace(accountType === "ca" ? "/accountant" : "/dashboard");
    } catch (requestError) {
      setError(
        requestError instanceof ApiError
          ? requestError.message
          : requestError instanceof Error
            ? requestError.message
            : t("Unable to sign in. Please try again."),
      );
    } finally {
      setSubmitting(false);
    }
  }

  const caPortal = accountType === "ca";

  return (
    <main className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-6xl items-center justify-center px-4 py-12 sm:px-6">
      <div className="grid w-full max-w-5xl gap-10 lg:grid-cols-[1fr_440px] lg:items-center">
        <section className="hidden max-w-xl lg:block">
          <p className="mb-4 text-sm font-bold uppercase tracking-[0.2em] text-indigo-600 dark:text-indigo-300">
            {t(caPortal ? "AegisGST for professionals" : "Clarity for every GST decision")}
          </p>
          <h1 className="text-5xl font-semibold tracking-tight text-slate-950 dark:text-white">
            {caPortal
              ? t("One trusted view across every client.")
              : t("Your compliance, under control.")}
          </h1>
          <p className="mt-5 max-w-lg text-lg leading-8 text-slate-600 dark:text-slate-400">
            {caPortal
              ? t("Review assigned client ledgers, resolve priorities, and prepare evidence without accessing source documents.")
              : t("Turn invoice evidence into a clear, reviewable GST workspace with deterministic checks and an append-only audit trail.")}
          </p>
          <div className="mt-8 flex items-center gap-3 text-sm text-slate-500 dark:text-slate-400">
            <span className="h-px w-12 bg-indigo-400" />
            {t("AI explains. Deterministic rules decide.")}
          </div>
        </section>

<Card className="w-full p-4 sm:p-8">
          <header className="mb-4 sm:mb-6">
            <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-300 sm:text-sm">
              {t(caPortal ? "CA workspace" : "Client workspace")}
            </p>
            <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-950 dark:text-white sm:mt-2 sm:text-2xl">
              {t("Welcome back")}
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 sm:mt-2 sm:text-sm">
              {t("Sign in to continue to your secure AegisGST portal.")}
            </p>
          </header>

          {error && (
            <div className="mb-4 sm:mb-5">
              <ErrorBanner message={t(error)} onDismiss={() => setError(null)} />
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5 sm:space-y-5">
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
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <div className="flex justify-end">
              <Link
                href="/forgot-password"
                className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 dark:text-indigo-300 dark:hover:text-indigo-200 sm:text-sm"
              >
                {t("Forgot password?")}
              </Link>
            </div>
            <Button type="submit" fullWidth loading={submitting}>
              {t("Sign in securely")}
            </Button>
          </form>

          <p className="mt-4 text-center text-xs text-slate-600 dark:text-slate-400 sm:mt-6 sm:text-sm">
            {t(caPortal ? "New to the CA portal?" : "New to AegisGST?")}{" "}
            <Link
              href={caPortal ? "/ca/signup" : "/signup"}
              className="font-semibold text-indigo-700 hover:text-indigo-900 dark:text-indigo-300"
            >
              {t("Create an account")}
            </Link>
          </p>
          <Link
            href={caPortal ? "/login" : "/ca/login"}
            className="mt-3 block text-center text-xs font-medium text-slate-500 hover:text-indigo-600 dark:text-slate-400"
          >
            {t(caPortal ? "Sign in as a business instead" : "Sign in through the CA portal")}
          </Link>
        </Card>
      </div>
    </main>
  );
}
