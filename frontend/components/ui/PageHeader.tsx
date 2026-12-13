import Link from "next/link";
import type { ReactNode } from "react";

interface PageHeaderProps {
  title: string;
  subtitle?: string | null;
  eyebrow?: string;
  backHref?: string;
  backLabel?: string;
  orgName?: string | null;
  actions?: ReactNode;
}

export function PageHeader({
  title,
  subtitle,
  eyebrow,
  backHref,
  backLabel,
  orgName,
  actions,
}: PageHeaderProps) {
  return (
    <header className="space-y-3 sm:space-y-4">
      {backHref && backLabel && (
        <Link
          href={backHref}
          className="group inline-flex min-h-8 items-center gap-1.5 py-1 text-xs font-medium text-slate-500 transition-colors hover:text-indigo-600 sm:text-sm dark:text-slate-400 dark:hover:text-indigo-300"
        >
          <svg
            className="h-4 w-4 transition-transform group-hover:-translate-x-0.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
          {backLabel}
        </Link>
      )}

      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          {eyebrow && (
            <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-indigo-600 dark:text-indigo-300 sm:text-xs">
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 dark:bg-indigo-300" />
              {eyebrow}
            </p>
          )}
          <h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-950 dark:text-white sm:mt-1.5 sm:text-3xl">
            {title}
          </h1>
          {subtitle && (
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 sm:mt-1.5 sm:text-sm">
              {subtitle}
            </p>
          )}
        </div>

        {(orgName || actions) && (
          <div className="flex flex-wrap items-center gap-3">
            {orgName && (
              <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-sm dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200">
                <span
                  className="h-2 w-2 rounded-full bg-emerald-500"
                  aria-hidden="true"
                />
                {orgName}
              </span>
            )}
            {actions}
          </div>
        )}
      </div>
    </header>
  );
}