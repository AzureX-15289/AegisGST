"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useAuth } from "@/lib/authContext";
import { useTheme } from "@/lib/themeContext";
import { isLocale, LOCALE_LABELS } from "@/lib/i18n";
import { useT } from "@/lib/i18n";

const glossaryTerms = ["GST", "ITC", "GSTIN", "GSTR-2B"] as const;

interface NavigationItem {
  href: string;
  label: string;
  icon: ReactNode;
}

const iconClass = "h-5 w-5 shrink-0";

function ShieldMark() {
  return (
    <svg viewBox="0 0 40 44" className="h-9 w-8" aria-hidden="true">
      <path
        d="M20 2 36 8v12c0 10-6.7 17.4-16 22C10.7 37.4 4 30 4 20V8l16-6Z"
        fill="currentColor"
        className="text-indigo-600"
      />
      <path
        d="m12 22 5 5 11-12"
        fill="none"
        stroke="white"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="3"
      />
    </svg>
  );
}

function Icon({
  name,
  className = iconClass,
}: {
  name:
    | "grid"
    | "receipt"
    | "plus"
    | "bell"
    | "user"
    | "sun"
    | "moon"
    | "settings"
    | "globe";
  className?: string;
}) {
  const paths: Record<typeof name, ReactNode> = {
    grid: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
    receipt: (
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6" />
    ),
    plus: <path d="M12 5v14m-7-7h14" />,
    bell: (
      <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12h4" />
    ),
    user: (
      <path d="M20 21a8 8 0 0 0-16 0m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" />
    ),
    sun: (
      <path d="M12 3v2m0 14v2M5.64 5.64l1.42 1.42m9.88 9.88 1.42 1.42M3 12h2m14 0h2M5.64 18.36l1.42-1.42m9.88-9.88 1.42-1.42M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" />
    ),
    moon: <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5 8.5 8.5 0 1 0 20.5 14.5Z" />,
    settings: (
      <>
        <path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" />
        <path d="m19.4 15 .1.1a1.7 1.7 0 0 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 0 1-3.4 0v-.2a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 0 1-2.4-2.4l.1-.1A1.7 1.7 0 0 0 4.2 12H4a1.7 1.7 0 0 1 0-3.4h.2a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 0 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V2a1.7 1.7 0 0 1 3.4 0v.2a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 0 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 0 1 0 3.4h-.2a1.7 1.7 0 0 0-1.2 2.9Z" />
      </>
    ),
    globe: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a15 15 0 0 1 0 18m0-18a15 15 0 0 0 0 18" />
      </>
    ),
  };

  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, currentOrg, locale, setLocale, glossary } = useAuth();
  const t = useT();
  const { theme, toggleTheme } = useTheme();
  const isCa = user?.account_type === "ca";
  const clientLinks: NavigationItem[] = [
    { href: "/dashboard", label: t("navDashboard"), icon: <Icon name="grid" /> },
    { href: "/upload", label: t("Snap Bill"), icon: <Icon name="plus" /> },
    { href: "/invoices", label: t("navInvoices"), icon: <Icon name="receipt" /> },
    { href: "/notices", label: t("navNotices"), icon: <Icon name="bell" /> },
    { href: "/pack", label: t("navAuditPack"), icon: <Icon name="receipt" /> },
  ];
  const links: NavigationItem[] = isCa
    ? [
        {
          href: "/accountant",
          label: t("navAccountant"),
          icon: <Icon name="grid" />,
        },
      ]
    : clientLinks;
  const isActive = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`);
  const initials = user?.email.slice(0, 1).toUpperCase() ?? "A";

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur-xl dark:border-white/[0.07] dark:bg-[#060911]/80">
        <div className="mx-auto flex min-h-16 w-full max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-8">
            <Link
              href={user ? (isCa ? "/accountant" : "/dashboard") : "/"}
              className="flex shrink-0 items-center gap-2.5"
              aria-label={t("AegisGST home")}
            >
              <ShieldMark />
              <span className="text-lg font-bold tracking-tight text-slate-950 dark:text-white">
                Aegis<span className="text-indigo-600 dark:text-indigo-300">GST</span>
              </span>
            </Link>
            {user && (
              <nav
                aria-label={t("Main navigation")}
                className="hidden items-center gap-1 md:flex"
              >
                {links.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={[
                      "rounded-xl px-3 py-2 text-sm font-medium transition-colors",
                      isActive(link.href)
                        ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-400/10 dark:text-indigo-200"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white",
                    ].join(" ")}
                  >
                    {link.label}
                  </Link>
                ))}
              </nav>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {user ? (
              <span className="hidden max-w-40 truncate rounded-full border border-slate-200 bg-white/70 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 xl:inline-flex">
                {isCa ? user.ca_code ?? t("CA workspace") : currentOrg?.org_name ?? t("Workspace")}
              </span>
            ) : (
              <Link
                href="/ca/login"
                className="hidden rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:border-indigo-300 dark:border-slate-600/60 dark:bg-slate-800/90 dark:text-slate-200 sm:inline-flex"
              >
                {t("CA portal")}
              </Link>
            )}

            <div className="flex min-h-10 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 p-1 text-xs font-bold text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200">
              <Icon name="globe" className="ml-1 h-4 w-4" />
              <button
                type="button"
                onClick={() => setLocale("en")}
                aria-pressed={locale === "en"}
                className={`rounded-full px-2.5 py-1.5 transition ${locale === "en" ? "bg-emerald-600 text-white shadow-sm" : "hover:bg-emerald-500/10"}`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLocale("hi")}
                aria-pressed={locale === "hi"}
                className={`rounded-full px-2.5 py-1.5 transition ${locale === "hi" ? "bg-emerald-600 text-white shadow-sm" : "hover:bg-emerald-500/10"}`}
              >
                हिन्दी
              </button>
            </div>
            <details className="relative">
              <summary className="flex min-h-10 cursor-pointer list-none items-center rounded-xl border border-emerald-500/25 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 shadow-sm transition hover:border-emerald-500/50 dark:bg-emerald-500/10 dark:text-emerald-200">
                {t("More")}
              </summary>
              <label className="absolute right-0 z-40 mt-2 w-48 rounded-xl border border-slate-200 bg-white p-3 shadow-xl dark:border-white/10 dark:bg-[#0D1322]">
                <span className="mb-1.5 block text-xs font-semibold text-slate-500">
                  {t("Language")}
                </span>
                <select
                  aria-label={t("Choose language")}
                  value={locale}
                  onChange={(event) => {
                    if (isLocale(event.target.value)) setLocale(event.target.value);
                  }}
                  className="min-h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-800 dark:border-white/10 dark:bg-[#141C2F] dark:text-slate-100"
                >
                  {Object.entries(LOCALE_LABELS).map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </details>
            <details className="relative hidden xl:block">
              <summary className="flex min-h-10 cursor-pointer list-none items-center rounded-xl px-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-400/10">
                {t("glossary")}
              </summary>
              <dl className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xl dark:border-white/10 dark:bg-[#0D1322]">
                {glossaryTerms.map((term) => (
                  <div key={term}>
                    <dt className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {term}
                    </dt>
                    <dd className="mt-0.5 text-xs leading-5 text-slate-600 dark:text-slate-400">
                      {glossary[term]}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>

            <button
              type="button"
              onClick={toggleTheme}
              className={`flex min-h-10 items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm transition-all hover:scale-105 ${theme === "dark" ? "border-indigo-400/30 bg-indigo-950/80 text-indigo-300 shadow-indigo-950/30" : "border-amber-300/80 bg-amber-50 text-amber-700 shadow-amber-200/50"}`}
              aria-label={t("Switch to {theme} theme", {
                theme: t(theme === "dark" ? "Light" : "Dark"),
              })}
              title={t(theme === "dark" ? "Light" : "Dark")}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} className="h-4 w-4" />
              {t(theme === "dark" ? "Dark" : "Light")}
            </button>

            <span className="hidden h-8 w-px bg-slate-200 dark:bg-white/10 sm:block" />
            {user ? (
              <>
                <Link
                  href="/account"
                  className="flex min-h-10 items-center gap-2 rounded-xl border border-indigo-500/35 bg-indigo-600/10 px-2.5 text-sm font-semibold text-indigo-800 shadow-sm transition hover:border-indigo-500/60 dark:bg-indigo-500/20 dark:text-indigo-200"
                >
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-200">
                    {initials}
                  </span>
                  <span>{t("Account")}</span>
                </Link>
                {!isCa && (
                  <Link
                    href="/settings"
                    className="flex min-h-10 items-center gap-2 rounded-xl border border-slate-300/80 bg-slate-100 px-3 py-1.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-400 dark:border-slate-600/60 dark:bg-slate-800/90 dark:text-slate-200"
                  >
                    <Icon name="settings" className="h-5 w-5" />
                    <span>{t("Settings")}</span>
                  </Link>
                )}
              </>
            ) : (
              <div className="hidden items-center gap-2 sm:flex">
                <Link
                  href="/login"
                  className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 hover:text-indigo-600 dark:text-slate-300"
                >
                  {t("Sign in")}
                </Link>
                <Link
                  href="/signup"
                  className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-500/25 transition hover:bg-indigo-700"
                >
                  {t("Get started")}
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className={user && !isCa ? "pb-24 md:pb-0" : undefined}>{children}</div>

      {user && !isCa && (
        <nav
          aria-label={t("Mobile navigation")}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_30px_rgba(15,23,42,0.08)] backdrop-blur-xl md:hidden dark:border-white/[0.08] dark:bg-[#060911]/90"
        >
          <div className="mx-auto grid max-w-lg grid-cols-5 items-center px-2 py-2">
            <MobileLink
              href="/dashboard"
              label={t("Ledger")}
              active={isActive("/dashboard")}
              icon={<Icon name="grid" />}
            />
            <MobileLink
              href="/invoices"
              label={t("navInvoices")}
              active={isActive("/invoices")}
              icon={<Icon name="receipt" />}
            />
            <MobileLink
              href="/upload"
              label={t("Snap")}
              active={isActive("/upload")}
              featured
              icon={<Icon name="plus" className="h-6 w-6" />}
            />
            <MobileLink
              href="/notices"
              label={t("navNotices")}
              active={isActive("/notices")}
              icon={<Icon name="bell" />}
            />
            <MobileLink
              href="/account"
              label={t("Account")}
              active={isActive("/account")}
              icon={<Icon name="user" />}
            />
          </div>
        </nav>
      )}
    </div>
  );
}

function MobileLink({
  href,
  label,
  active,
  featured = false,
  icon,
}: {
  href: string;
  label: string;
  active: boolean;
  featured?: boolean;
  icon: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={[
        "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold transition-colors",
        featured
          ? "mx-auto -mt-5 h-12 w-12 rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-600/30"
          : active
            ? "text-indigo-700 dark:text-indigo-300"
            : "text-slate-500 dark:text-slate-400",
      ].join(" ")}
      aria-current={active ? "page" : undefined}
    >
      {icon}
      {!featured && <span>{label}</span>}
      {featured && <span className="sr-only">{label}</span>}
    </Link>
  );
}
