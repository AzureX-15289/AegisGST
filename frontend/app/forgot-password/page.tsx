"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Input } from "@/components/ui/Input";
import { ApiError, api } from "@/lib/apiClient";
import { useT } from "@/lib/i18n";

export default function ForgotPasswordPage() {
  const t = useT();
  const [email, setEmail] = useState("");
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await api.auth.forgotPassword(email.trim());
      setDemoCode(result.demo_reset_code ?? null);
      setSent(true);
    } catch (requestError) {
      setError(
        requestError instanceof ApiError
          ? requestError.message
          : requestError instanceof Error
            ? requestError.message
            : t("Could not request a reset code. Please try again."),
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-[calc(100vh-4rem)] w-full max-w-5xl items-center justify-center px-4 py-12">
      <Card className="w-full max-w-lg p-6 sm:p-8">
        <p className="text-sm font-semibold text-indigo-600 dark:text-indigo-300">
          {t("Account recovery")}
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
          {t("Reset your password")}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
          {t("We will send a six-digit code to the email address on your account. The code expires in 15 minutes.")}
        </p>

        {error && (
          <div className="mt-5">
            <ErrorBanner message={t(error)} onDismiss={() => setError(null)} />
          </div>
        )}

        {sent ? (
          <div className="mt-6 space-y-4">
            {demoCode ? (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 dark:border-indigo-400/20 dark:bg-indigo-400/10">
                <p className="text-sm font-semibold text-indigo-950 dark:text-indigo-100">
                  {t("Prototype reset code")}
                </p>
                <p className="mt-1 font-mono text-2xl font-bold tracking-[0.3em] text-indigo-700 dark:text-indigo-200">
                  {demoCode}
                </p>
                <p className="mt-2 text-xs text-indigo-800/80 dark:text-indigo-200/80">
                  {t("In production, the code is delivered by email instead.")}
                </p>
              </div>
            ) : (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-100">
                {t("If an account matches that email, a reset code has been sent.")}
              </p>
            )}
            <Link
              href={`/reset-password?email=${encodeURIComponent(email.trim())}${demoCode ? `&code=${demoCode}` : ""}`}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700"
            >
              {t("Continue to password reset")}
            </Link>
            <Button
              type="button"
              variant="ghost"
              fullWidth
              onClick={() => {
                setSent(false);
                setDemoCode(null);
              }}
            >
              {t("Request another code")}
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-5">
            <Input
              label={t("Email address")}
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <Button type="submit" fullWidth loading={submitting}>
              {t("Send reset code")}
            </Button>
          </form>
        )}

        <Link
          href="/login"
          className="mt-6 block text-center text-sm font-semibold text-indigo-700 hover:text-indigo-900 dark:text-indigo-300"
        >
          {t("Return to sign in")}
        </Link>
      </Card>
    </main>
  );
}
