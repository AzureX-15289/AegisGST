import type { ReactNode } from "react";

interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Card({
  title,
  subtitle,
  actions,
  icon,
  children,
  className,
}: CardProps) {
  return (
    <section
      className={[
        "relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition-colors duration-200 hover:border-slate-300/90 sm:p-5 dark:border-white/[0.08] dark:bg-[#0D1322] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)] dark:hover:border-white/[0.14] print:border-slate-300 print:bg-white print:shadow-none",
        "before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-gradient-to-r before:from-transparent before:via-indigo-400/35 before:to-transparent print:before:hidden",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {(title || subtitle || actions) && (
        <header className="mb-3.5 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3.5 sm:mb-4 sm:flex-nowrap sm:gap-4 sm:pb-4 dark:border-white/[0.07]">
          <div className="flex min-w-0 items-start gap-3">
            {icon && (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-50 to-emerald-50 text-indigo-600 ring-1 ring-indigo-200/60 sm:h-10 sm:w-10 dark:from-indigo-500/15 dark:to-emerald-500/10 dark:text-indigo-300 dark:ring-indigo-400/20">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              {title && (
                <h2 className="text-base font-semibold text-slate-900 dark:text-white sm:text-lg">
                  {title}
                </h2>
              )}
              {subtitle && (
                <div className="mt-1 text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
                  {subtitle}
                </div>
              )}
            </div>
          </div>
          {actions && <div className="shrink-0">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
