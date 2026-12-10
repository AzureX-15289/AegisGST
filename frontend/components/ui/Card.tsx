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
        "rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition-colors duration-200 sm:p-5 dark:border-white/[0.08] dark:bg-[#0D1322] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {(title || subtitle || actions) && (
        <header className="mb-4 flex items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-white/[0.07]">
          <div className="flex min-w-0 items-start gap-3">
            {icon && (
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-400/10 dark:text-indigo-300">
                {icon}
              </span>
            )}
            <div className="min-w-0">
              {title && (
                <h2 className="text-base font-semibold text-gray-900 sm:text-lg">{title}</h2>
              )}
              {subtitle && (
                <div className="mt-1 text-xs text-gray-600 sm:text-sm">{subtitle}</div>
              )}
            </div>
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}
