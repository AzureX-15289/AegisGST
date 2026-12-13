"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { LoadingSpinner } from "@/components/ui/LoadingSpinner";
import { useAuth } from "@/lib/authContext";
import { useT } from "@/lib/i18n";

const highlights = [
  {
    number: "01",
    title: "Deterministic checks",
    description:
      "Rules surface the exact GST issue, citation, and rupee exposure behind each flag.",
  },
  {
    number: "02",
    title: "Human-reviewed AI",
    description:
      "AI helps explain notices and draft replies. People review every draft before approval.",
  },
  {
    number: "03",
    title: "Evidence you can follow",
    description:
      "Keep invoice reviews, filings simulations, and changes in an append-only audit trail.",
  },
];

export default function Home() {
  const { user, memberships, loading, slowWakeup, logout } = useAuth();
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  

  async function handleLogout() {
    setError(null);
    setLoggingOut(true);
    try {
      await logout();
    } catch (logoutError) {
      setError(
        logoutError instanceof Error
          ? logoutError.message
          : t("Unable to log out. Please try again."),
      );
    } finally {
      setLoggingOut(false);
    }
  }

  if (loading) {
    return (
      <main className="flex min-h-[60vh] items-center justify-center p-8">
        <LoadingSpinner
          label={
            slowWakeup
              ? t("Waking up compliance server (first load takes ~15s)...")
              : t("Checking your session...")
          }
        />
      </main>
    );
  }

  if (!user) {
    return (
      <main className="relative isolate mx-auto w-full max-w-[1440px] overflow-hidden px-4 py-10 sm:px-6 lg:px-8 lg:py-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-36 top-0 -z-10 h-[28rem] w-[28rem] rounded-full bg-indigo-400/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/4 top-48 -z-10 h-80 w-80 rounded-full bg-emerald-400/10 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-20 h-[34rem] bg-[radial-gradient(#94a3b8_1px,transparent_1px)] [background-size:22px_22px] opacity-25 [mask-image:radial-gradient(ellipse_at_center,black_40%,transparent_80%)] dark:opacity-[0.08]"
        />
        {error && (
          <div className="mb-6">
            <ErrorBanner message={t(error)} onDismiss={() => setError(null)} />
          </div>
        )}
        <section className="grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
          <div className="py-6 lg:py-12">
            <p className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold uppercase tracking-[0.16em] text-indigo-800 dark:border-indigo-400/20 dark:bg-indigo-400/10 dark:text-indigo-200">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              {t("GST compliance, made legible")}
            </p>
            <h1 className="mt-4 max-w-3xl text-3xl font-semibold leading-[1.12] tracking-tight text-slate-950 dark:text-white sm:mt-6 sm:text-5xl lg:text-6xl">
              {t("Close the gap between your books and your GST return.")}
            </h1>
            <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-400 sm:mt-6 sm:text-lg sm:leading-8">
              {t("AegisGST turns invoice evidence into a prioritized, reviewable compliance workspace—so your team knows what needs attention and why.")}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                href="/signup"
                className="button-shimmer relative inline-flex min-h-12 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-600/20 transition hover:from-indigo-700 hover:to-indigo-600"
              >
                {t("Create a business account")}
              </Link>
              <Link
                href="/login"
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-slate-200 bg-white/80 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:bg-white/[0.08]"
              >
                {t("Sign in")}
              </Link>
            </div>
            <div className="mt-6 flex flex-wrap gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              {[
                t("Deterministic GST rules"),
                t("GSTR-2B matching"),
                t("Human-reviewed AI"),
                t("CA-ready audit pack"),
              ].map((pill) => (
                <span
                  key={pill}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/70 px-3 py-1 dark:border-white/10 dark:bg-white/[0.04]"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 dark:bg-indigo-300" />
                  {pill}
                </span>
              ))}
            </div>
          </div>

          <div className="relative">
            <div className="absolute -inset-4 rounded-[2rem] bg-gradient-to-br from-indigo-500/15 via-transparent to-emerald-500/10 blur-2xl" />
            <Card className="relative overflow-hidden p-6 sm:p-8">
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-500 via-violet-500 to-emerald-500"
              />
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-indigo-600 dark:text-indigo-300">
                    <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                    {t("Compliance overview")}
                  </p>
                  <h2 className="mt-2 text-xl font-semibold text-slate-950 dark:text-white">
                    {t("Every risk has a reason.")}
                  </h2>
                </div>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-50 to-emerald-50 text-indigo-600 ring-1 ring-indigo-200/60 dark:from-indigo-500/15 dark:to-emerald-500/10 dark:text-indigo-300 dark:ring-indigo-400/20">
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" aria-hidden="true">
                    <path d="M12 3 21 7v5c0 5-3.8 8-9 10-5.2-2-9-5-9-10V7l9-4Z" stroke="currentColor" strokeWidth="1.7" />
                    <path d="m8 12 2.5 2.5L16 9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </div>
              <div className="mt-7 space-y-3">
                {[
                  [t("Deterministic flag"), t("Rule citation + amount at risk"), "GST-001"],
                  [t("Notice triage"), t("Plain-language explanation"), t("Human review")],
                  [t("Audit evidence"), t("Append-only event history"), t("Exportable PDF")],
                ].map(([title, detail, tag]) => (
                  <div
                    key={title}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-4 transition hover:border-indigo-200 hover:bg-white dark:border-white/[0.08] dark:bg-[#141C2F]/70 dark:hover:border-indigo-400/30 dark:hover:bg-[#182238]"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {title}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {detail}
                      </p>
                    </div>
                    <span className="rounded-full bg-white px-2.5 py-1 font-mono text-[10px] font-bold text-indigo-700 shadow-sm dark:bg-white/[0.06] dark:text-indigo-200">
                      {tag}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-6 flex items-center justify-between gap-3 border-t border-slate-100 pt-5 text-xs text-slate-500 dark:border-white/[0.07] dark:text-slate-400">
                <span>{t("Built for business owners and their CAs")}</span>
                <Link
                  href="/ca/login"
                  className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-indigo-200 bg-indigo-50 px-3.5 py-1.5 text-xs font-semibold text-indigo-700 shadow-sm shadow-indigo-500/10 transition hover:border-indigo-300 hover:bg-indigo-100 dark:border-indigo-400/30 dark:bg-indigo-500/15 dark:text-indigo-200 dark:hover:border-indigo-400/50 dark:hover:bg-indigo-500/25"
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500 dark:bg-indigo-300" />
                  {t("CA portal")}
                  <svg
                    className="h-3.5 w-3.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </Link>
              </div>
            </Card>
          </div>
        </section>

        <section className="mt-16 grid gap-4 md:grid-cols-3">
          {highlights.map((item) => (
            <Card
              key={item.number}
              className="group relative overflow-hidden p-5 transition duration-200 hover:-translate-y-0.5 hover:border-indigo-300/70 dark:hover:border-indigo-400/30"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 font-mono text-xs font-bold text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                  {item.number}
                </span>
                <span className="h-1.5 w-8 rounded-full bg-slate-200 transition-colors group-hover:bg-indigo-400 dark:bg-white/10 dark:group-hover:bg-indigo-400/60" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-slate-950 dark:text-white">
                {t(item.title)}
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
                {t(item.description)}
              </p>
            </Card>
          ))}
        </section>
      </main>
    );
  }

  if (user.account_type === "ca") {
    return (
      <main className="mx-auto w-full max-w-4xl px-4 py-12 sm:px-6">
        <Card title={t("Your CA workspace")} subtitle={t("Review the organizations assigned to your CA code.")}>
          <Link
            href="/accountant"
            className="inline-flex min-h-11 items-center justify-center rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            {t("Open client triage")}
          </Link>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-10 sm:px-6 lg:py-14">
      {error && <ErrorBanner message={t(error)} onDismiss={() => setError(null)} />}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-indigo-600 dark:text-indigo-300">
            {t("Business workspace")}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 dark:text-white">
            {t("Welcome back")}
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{user.email}</p>
        </div>
        <Button type="button" variant="secondary" loading={loggingOut} onClick={handleLogout}>
          {t("Sign out")}
        </Button>
      </header>
      <Card title={t("Your organizations")}>
        {memberships.length ? (
          <ul className="divide-y divide-gray-200">
            {memberships.map((membership) => (
              <li
                key={membership.org_id}
                className="flex flex-wrap items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
              >
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {membership.org_name}
                </span>
                <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium capitalize text-gray-700 dark:bg-white/[0.06] dark:text-slate-300">
                  {membership.role}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {t("No organizations are associated with this account.")}
          </p>
        )}
      </Card>
      <Link
        href="/dashboard"
        className="inline-flex min-h-11 items-center justify-center rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
      >
        {t("Go to dashboard")}
      </Link>
    </main>
  );
}
