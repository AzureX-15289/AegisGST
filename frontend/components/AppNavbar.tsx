"use client";

import Link from "next/link";
import { useAuth } from "@/lib/authContext";
import { isLocale, LOCALE_LABELS, type GlossaryTerm } from "@/lib/i18n";

const glossaryTerms: GlossaryTerm[] = ["GST", "ITC", "GSTIN", "GSTR-2B"];

export function AppNavbar() {
  const { user, locale, setLocale, glossary, t } = useAuth();

  return (
    <header className="border-b border-gray-200 bg-white">
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-5 py-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Link
            href={user ? "/dashboard" : "/"}
            className="text-lg font-bold tracking-tight text-slate-950"
          >
            AegisGST
          </Link>
          {user && (
            <nav aria-label="Main navigation" className="flex flex-wrap gap-4">
              <Link className="text-sm text-gray-700 hover:text-blue-700" href="/dashboard">
                {t("navDashboard")}
              </Link>
              <Link className="text-sm text-gray-700 hover:text-blue-700" href="/invoices">
                {t("navInvoices")}
              </Link>
              <Link className="text-sm text-gray-700 hover:text-blue-700" href="/notices">
                {t("navNotices")}
              </Link>
              <Link className="text-sm text-gray-700 hover:text-blue-700" href="/pack">
                {t("navAuditPack")}
              </Link>
              <Link className="text-sm text-gray-700 hover:text-blue-700" href="/accountant">
                {t("navAccountant")}
              </Link>
            </nav>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <details className="relative">
            <summary className="cursor-pointer text-sm font-medium text-blue-700">
              {t("glossary")}
            </summary>
            <dl className="absolute right-0 z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] space-y-3 rounded-lg border border-gray-200 bg-white p-4 shadow-lg">
              {glossaryTerms.map((term) => (
                <div key={term}>
                  <dt className="text-sm font-semibold text-gray-900">{term}</dt>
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
              className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            >
              {Object.entries(LOCALE_LABELS).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
    </header>
  );
}
