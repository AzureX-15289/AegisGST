"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/authContext";
import { useTheme } from "@/lib/themeContext";
import { isLocale, LOCALE_LABELS, useT } from "@/lib/i18n";

const glossaryTerms = ["GST", "ITC", "GSTIN", "GSTR-2B"] as const;

interface NavigationItem {
  href: string;
  label: string;
  icon: ReactNode;
}

type OpenMenu = "language" | "glossary" | "mobileNav" | null;

const iconClass = "h-5 w-5 shrink-0";

function ShieldMark() {
  return (
    <svg viewBox="0 0 40 44" className="h-8 w-7 shrink-0" aria-hidden="true">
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
    | "globe"
    | "book"
    | "chevronDown"
    | "menu"
    | "close";
  className?: string;
}) {
  const paths: Record<typeof name, ReactNode> = {
    grid: <path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" />,
    receipt: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6" />,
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
    book: (
      <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
    ),
    chevronDown: <path d="m6 9 6 6 6-6" />,
    menu: <path d="M4 6h16M4 12h16M4 18h16" />,
    close: <path d="M6 18 18 6M6 6l12 12" />,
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

const iconBtnClass =
  "flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, currentOrg, locale, setLocale, glossary } = useAuth();
  const t = useT();
  const { theme, toggleTheme } = useTheme();
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const menusRef = useRef<HTMLDivElement>(null);
  const isCa = user?.account_type === "ca";
  const supportedLocales = Object.entries(LOCALE_LABELS).filter(
    ([code]) => code === "en" || code === "hi",
  );

  useEffect(() => {
    if (locale !== "en" && locale !== "hi") {
      setLocale("en");
    }
  }, [locale, setLocale]);

  useEffect(() => {
    setOpenMenu(null);
  }, [pathname]);

  useEffect(() => {
    if (!openMenu) return;

    function handlePointerDown(event: PointerEvent) {
      if (
        menusRef.current &&
        event.target instanceof Node &&
        !menusRef.current.contains(event.target)
      ) {
        setOpenMenu(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openMenu]);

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
    <div className="min-h-screen overflow-x-clip">
     <header
        ref={menusRef}
        className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/85 backdrop-blur-xl print:hidden dark:border-white/[0.07] dark:bg-[#060911]/85"
      >
        <div className="mx-auto flex h-14 w-full max-w-[1440px] items-center justify-between gap-2 px-3 sm:h-16 sm:gap-4 sm:px-6 lg:px-8">
          {/* Left: Brand + Primary Navigation */}
          <div className="flex shrink-0 items-center gap-6">
            <Link
              href={user ? (isCa ? "/accountant" : "/dashboard") : "/"}
              className="flex shrink-0 items-center gap-2"
              aria-label={t("AegisGST home")}
            >
              <ShieldMark />
              <span className="whitespace-nowrap text-base font-bold tracking-tight text-slate-950 dark:text-white sm:text-lg">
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
                      "whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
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

          {/* Right: Compact Utility Controls */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {user ? (
              <span className="hidden max-w-36 truncate rounded-md bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 dark:bg-white/[0.06] dark:text-slate-300 xl:inline-block">
                {isCa
                  ? user.ca_code ?? t("CA workspace")
                  : currentOrg?.org_name ?? t("Workspace")}
              </span>
            ) : (
              <Link
                href="/ca/login"
                className="hidden whitespace-nowrap rounded-full border border-indigo-200 bg-indigo-50/80 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:border-indigo-300 hover:bg-indigo-100 dark:border-indigo-400/25 dark:bg-indigo-500/10 dark:text-indigo-200 dark:hover:bg-indigo-500/20 sm:inline-flex sm:items-center sm:gap-1.5"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 dark:bg-indigo-300" />
                {t("CA portal")}
              </Link>
            )}

            {/* Desktop Language & Glossary */}
            <div className="relative hidden md:block">
              <button
                type="button"
                aria-label={t("Choose language")}
                aria-haspopup="menu"
                aria-expanded={openMenu === "language"}
                onClick={() =>
                  setOpenMenu((current) =>
                    current === "language" ? null : "language",
                  )
                }
                className={[
                  "flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold uppercase transition-colors",
                  openMenu === "language"
                    ? "bg-slate-100 text-slate-950 dark:bg-white/[0.08] dark:text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/[0.06] dark:hover:text-white",
                ].join(" ")}
              >
                <Icon name="globe" className="h-4 w-4" />
                <span>{locale}</span>
                <Icon name="chevronDown" className="h-3.5 w-3.5 opacity-60" />
              </button>

              {openMenu === "language" && (
                <div
                  role="menu"
                  className="absolute right-0 z-40 mt-2 w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-white/10 dark:bg-[#0D1322]"
                >
                  {supportedLocales.map(([code, label]) => (
                    <button
                      key={code}
                      type="button"
                      role="menuitemradio"
                      aria-checked={locale === code}
                      onClick={() => {
                        if (isLocale(code)) setLocale(code);
                        setOpenMenu(null);
                      }}
                      className={[
                        "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors",
                        locale === code
                          ? "bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-200"
                          : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/[0.06]",
                      ].join(" ")}
                    >
                      <span>{label}</span>
                      <span className="text-[11px] uppercase opacity-60">
                        {code}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative hidden lg:block">
              <button
                type="button"
                aria-label={t("glossary")}
                title={t("glossary")}
                aria-haspopup="dialog"
                aria-expanded={openMenu === "glossary"}
                onClick={() =>
                  setOpenMenu((current) =>
                    current === "glossary" ? null : "glossary",
                  )
                }
                className={[
                  iconBtnClass,
                  openMenu === "glossary" &&
                    "bg-slate-100 text-slate-950 dark:bg-white/[0.08] dark:text-white",
                ]
                  .filter(Boolean)
                  .join(" ")}
              >
                <Icon name="book" className="h-4 w-4" />
              </button>

              {openMenu === "glossary" && (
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
              )}
            </div>

            {/* Theme toggle */}
            <button
              type="button"
              onClick={() => {
                setOpenMenu(null);
                toggleTheme();
              }}
              className={iconBtnClass}
              aria-label={t("Switch to {theme} theme", {
                theme: t(theme === "dark" ? "Light" : "Dark"),
              })}
              title={t(theme === "dark" ? "Light" : "Dark")}
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} className="h-4 w-4" />
            </button>

            {user ? (
              <>
                <span className="mx-1 hidden h-5 w-px bg-slate-200 dark:bg-white/10 md:block" />
                {!isCa && (
                  <Link
                    href="/settings"
                    aria-label={t("Settings")}
                    title={t("Settings")}
                    className={`${iconBtnClass} hidden md:flex`}
                  >
                    <Icon name="settings" className="h-4 w-4" />
                  </Link>
                )}
                <Link
                  href="/account"
                  className="flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 sm:px-2.5 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200 dark:hover:bg-white/[0.08]"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
                    {initials}
                  </span>
                  <span className="hidden sm:inline">{t("Account")}</span>
                </Link>
              </>
            ) : (
              <div className="hidden items-center gap-2 md:flex">
                <Link
                  href="/login"
                  className="whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold text-slate-600 hover:text-indigo-600 dark:text-slate-300"
                >
                  {t("Sign in")}
                </Link>
                <Link
                  href="/signup"
                  className="whitespace-nowrap rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
                >
                  {t("Get started")}
                </Link>
              </div>
            )}

            {/* Mobile menu button */}
            <button
              type="button"
              aria-label={openMenu === "mobileNav" ? "Close menu" : "Open menu"}
              aria-expanded={openMenu === "mobileNav"}
              onClick={() =>
                setOpenMenu((current) =>
                  current === "mobileNav" ? null : "mobileNav",
                )
              }
              className={`${iconBtnClass} md:hidden`}
            >
              <Icon
                name={openMenu === "mobileNav" ? "close" : "menu"}
                className="h-5 w-5"
              />
            </button>
          </div>
        </div>

        {/* Mobile menu drawer */}
        {openMenu === "mobileNav" && (
          <>
            <div
              aria-hidden="true"
              onClick={() => setOpenMenu(null)}
              className="fixed inset-0 top-14 z-30 bg-slate-950/30 backdrop-blur-[1px] md:hidden"
            />
            <div className="fixed inset-x-3 top-16 z-40 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl md:hidden dark:border-white/10 dark:bg-[#0D1322]">
              {user ? (
                <nav aria-label={t("Main navigation")} className="grid gap-1">
                  {links.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      onClick={() => setOpenMenu(null)}
                      className={[
                        "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                        isActive(link.href)
                          ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-400/10 dark:text-indigo-200"
                          : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]",
                      ].join(" ")}
                    >
                      {link.icon}
                      <span>{link.label}</span>
                    </Link>
                  ))}
                  {!isCa && (
                    <Link
                      href="/settings"
                      onClick={() => setOpenMenu(null)}
                      className={[
                        "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                        isActive("/settings")
                          ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-400/10 dark:text-indigo-200"
                          : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-white/[0.06]",
                      ].join(" ")}
                    >
                      <Icon name="settings" />
                      <span>{t("Settings")}</span>
                    </Link>
                  )}
                </nav>
              ) : (
                <div className="grid gap-2">
                  <Link
                    href="/login"
                    onClick={() => setOpenMenu(null)}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-center text-sm font-semibold text-slate-700 dark:border-white/10 dark:text-slate-200"
                  >
                    {t("Sign in")}
                  </Link>
                  <Link
                    href="/signup"
                    onClick={() => setOpenMenu(null)}
                    className="rounded-lg bg-indigo-600 px-3 py-2 text-center text-sm font-semibold text-white"
                  >
                    {t("Get started")}
                  </Link>
                  <Link
                    href="/ca/login"
                    onClick={() => setOpenMenu(null)}
                    className="rounded-lg px-3 py-1.5 text-center text-xs font-medium text-slate-500 dark:text-slate-400"
                  >
                    {t("CA portal")}
                  </Link>
                </div>
              )}

              <div className="mt-3 border-t border-slate-100 pt-3 dark:border-white/[0.07]">
                <label className="flex items-center justify-between gap-3 px-1">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {t("Language")}
                  </span>
                  <select
                    aria-label={t("Choose language")}
                    value={locale}
                    onChange={(event) => {
                      if (isLocale(event.target.value)) setLocale(event.target.value);
                      setOpenMenu(null);
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:border-white/10 dark:bg-[#141C2F] dark:text-slate-100"
                  >
                    {supportedLocales.map(([code, label]) => (
                      <option key={code} value={code}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </>
        )}
      </header>

      <div className={user && !isCa ? "pb-24 md:pb-0" : undefined}>
        {children}
        <footer className="mx-auto w-full max-w-[1440px] px-4 py-6 text-center text-xs text-slate-500 print:hidden dark:text-slate-400">
          <a
            href="https://aegisgst.vercel.app"
            className="font-medium text-slate-700 hover:underline dark:text-slate-200"
          >
            AegisGST
          </a>{" "}
          © 2026 by{" "}
          <a
            href="https://github.com/AzureX-15289"
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-slate-700 hover:underline dark:text-slate-200"
          >
            Shaurya Singh
          </a>{" "}
          is licensed under{" "}
          <a
            href="https://creativecommons.org/licenses/by-nc-nd/4.0/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-slate-700 hover:underline dark:text-slate-200"
          >
            <span>CC BY-NC-ND 4.0</span>
            <img
              src="https://mirrors.creativecommons.org/presskit/icons/cc.svg"
              alt=""
              className="inline-block h-3.5 w-3.5"
            />
            <img
              src="https://mirrors.creativecommons.org/presskit/icons/by.svg"
              alt=""
              className="inline-block h-3.5 w-3.5"
            />
            <img
              src="https://mirrors.creativecommons.org/presskit/icons/nc.svg"
              alt=""
              className="inline-block h-3.5 w-3.5"
            />
            <img
              src="https://mirrors.creativecommons.org/presskit/icons/nd.svg"
              alt=""
              className="inline-block h-3.5 w-3.5"
            />
          </a>
          <span className="mx-2 opacity-50">·</span>
          <a
            href="https://github.com/AzureX-15289/AegisGST"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-slate-700 hover:underline dark:text-slate-200"
          >
            <svg
              className="h-3.5 w-3.5 shrink-0"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
              />
            </svg>
            <span>GitHub</span>
          </a>
        </footer>
      </div>

      {user && !isCa && (
        <nav
          aria-label={t("Mobile navigation")}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/80 bg-white/90 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_30px_rgba(15,23,42,0.08)] backdrop-blur-xl print:hidden md:hidden dark:border-white/[0.08] dark:bg-[#060911]/90"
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