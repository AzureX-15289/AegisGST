"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/authContext";
import { isLocale, LOCALE_LABELS, type GlossaryTerm } from "@/lib/i18n";

const glossaryTerms: GlossaryTerm[] = ["GST", "ITC", "GSTIN", "GSTR-2B"];

export function AppNavbar() {
  const { user, locale, setLocale, glossary, t } = useAuth();
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Close mobile drawer automatically on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  const navItems = [
    { href: "/dashboard", label: t("navDashboard") },
    { href: "/invoices", label: t("navInvoices") },
    { href: "/notices", label: t("navNotices") },
    { href: "/pack", label: t("navAuditPack") },
    { href: "/accountant", label: t("navAccountant") },
  ];

  const isActive = (href: string) =>
    pathname === href || pathname?.startsWith(`${href}/`);

  return (
    <header className="sticky top-0 z-40 border-b border-gray-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-7xl items-center justify-between px-4 sm:px-5 md:h-16">
        {/* Left: Brand + Desktop Nav */}
        <div className="flex items-center gap-6">
          <Link
            href={user ? "/dashboard" : "/"}
            className="text-lg font-bold tracking-tight text-slate-950"
          >
            AegisGST
          </Link>

          {user && (
            <nav
              aria-label="Main navigation"
              className="hidden items-center gap-1 md:flex"
            >
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                    isActive(item.href)
                      ? "bg-blue-50 text-blue-700"
                      : "text-gray-700 hover:bg-gray-50 hover:text-blue-700"
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          )}
        </div>

        {/* Right: Desktop Controls + Mobile Hamburger */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Desktop Glossary + Language */}
          <div className="hidden items-center gap-4 md:flex">
            <details className="relative">
              <summary className="cursor-pointer list-none rounded-md px-2.5 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50">
                {t("glossary")}
              </summary>
              <dl className="absolute right-0 z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] space-y-3 rounded-lg border border-gray-200 bg-white p-4 shadow-lg">
                {glossaryTerms.map((term) => (
                  <div key={term}>
                    <dt className="text-sm font-semibold text-gray-900">
                      {term}
                    </dt>
                    <dd className="mt-0.5 text-xs leading-5 text-gray-600">
                      {glossary[term]}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>

            <label className="flex items-center gap-2 text-sm text-gray-700">
              <span className="sr-only">{t("language")}</span>
              <select
                aria-label={t("language")}
                value={locale}
                onChange={(event) => {
                  if (isLocale(event.target.value)) setLocale(event.target.value);
                }}
                className="rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                {Object.entries(LOCALE_LABELS).map(([code, label]) => (
                  <option key={code} value={code}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Mobile Quick Language + Menu Button */}
          <div className="flex items-center gap-2 md:hidden">
            <label className="sr-only" htmlFor="mobile-locale-select">
              {t("language")}
            </label>
            <select
              id="mobile-locale-select"
              aria-label={t("language")}
              value={locale}
              onChange={(event) => {
                if (isLocale(event.target.value)) setLocale(event.target.value);
              }}
              className="h-10 rounded-md border border-gray-300 bg-white px-2 text-xs font-medium text-gray-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            >
              {Object.entries(LOCALE_LABELS).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-drawer"
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {mobileMenuOpen ? (
                <svg
                  className="h-5 w-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              ) : (
                <svg
                  className="h-5 w-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M4 6h16M4 12h16M4 18h16"
                  />
                </svg>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          id="mobile-nav-drawer"
          className="border-t border-gray-200 bg-white px-4 pb-5 pt-3 shadow-lg md:hidden"
        >
          {user && (
            <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex min-h-[44px] items-center rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    isActive(item.href)
                      ? "bg-blue-50 text-blue-700"
                      : "text-gray-800 hover:bg-gray-50 hover:text-blue-700"
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          )}

          {/* Mobile GST Glossary Accordion */}
          <div className={user ? "mt-3 border-t border-gray-100 pt-3" : ""}>
            <details className="group rounded-lg border border-gray-200 bg-gray-50/70">
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between px-3 py-2.5 text-sm font-semibold text-blue-700">
                <span>{t("glossary")}</span>
                <span className="text-xs text-gray-500 transition-transform group-open:rotate-180">
                  ▼
                </span>
              </summary>
              <dl className="space-y-3 border-t border-gray-200 bg-white p-3">
                {glossaryTerms.map((term) => (
                  <div key={term}>
                    <dt className="text-sm font-semibold text-gray-900">
                      {term}
                    </dt>
                    <dd className="mt-0.5 text-xs leading-5 text-gray-600">
                      {glossary[term]}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          </div>
        </div>
      )}
    </header>
  );
}
