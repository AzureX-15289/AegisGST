"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { Input } from "@/components/ui/Input";
import { ApiError, api } from "@/lib/apiClient";
import { useT } from "@/lib/i18n";

export default function ResetPasswordPage() {
  const t = useT();
  const [email, setEmail] = useState(() =>
    typeof window === "undefined"
      ? ""
      : (new URLSearchParams(window.location.search).get("email") ?? ""),
  );
  const [resetCode, setResetCode] = useState(() =>
    typeof window === "undefined"
      ? ""
      : (new URLSearchParams(window.location.search).get("code") ?? ""),
  );
  const [newPassword, setNewPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await api.auth.resetPassword({
        email: email.trim(),
        reset_code: resetCode.trim(),
        new_password: newPassword,
      });
      setComplete(true);
    } catch (requestError) {
      setError(
        requestError instanceof ApiError
          ? requestError.message
          : requestError instanceof Error
            ? requestError.message
            : t("Could not reset your password. Request a new code and try again."),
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
          {t("Choose a new password")}
        </h1>

        {complete ? (
          <div className="mt-5 space-y-4">
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-400/20 dark:bg-emerald-400/10 dark:text-emerald-100">
              {t("Your password was updated. Sign in with your new password.")}
            </p>
            <Link
              href="/login"
              className="inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              {t("Go to sign in")}
            </Link>
          </div>
        ) : (
          <>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              {t("Enter the six-digit code and choose a password with at least 8 characters.")}
            </p>
            {error && (
              <div className="mt-5">
                <ErrorBanner message={t(error)} onDismiss={() => setError(null)} />
              </div>
            )}
            <form onSubmit={handleSubmit} className="mt-6 space-y-5">
              <Input
                label={t("Email address")}
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
              <Input
                label={t("Six-digit reset code")}
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                value={resetCode}
                onChange={(event) => setResetCode(event.target.value)}
              />
              <Input
                label={t("New password")}
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
              <Button type="submit" fullWidth loading={submitting}>
                {t("Update password")}
              </Button>
            </form>
          </>
        )}
      </Card>
    </main>
  );
}
