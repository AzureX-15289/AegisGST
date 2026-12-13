import type { ButtonHTMLAttributes } from "react";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md";
  loading?: boolean;
  fullWidth?: boolean;
}

const variantClasses = {
  primary:
    "bg-gradient-to-r from-indigo-600 to-indigo-500 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_8px_24px_rgba(79,70,229,0.18)] hover:from-indigo-700 hover:to-indigo-600 hover:shadow-indigo-500/35 focus:ring-indigo-500",
  secondary:
    "border border-slate-200 bg-white/80 text-slate-700 hover:border-slate-300 hover:bg-slate-50 focus:ring-indigo-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100 dark:hover:border-white/20 dark:hover:bg-white/[0.08]",
  danger:
    "bg-rose-600 text-white hover:bg-rose-700 focus:ring-rose-500",
  ghost:
    "bg-transparent text-indigo-700 hover:bg-indigo-50 focus:ring-indigo-500 dark:text-indigo-300 dark:hover:bg-indigo-400/10",
};

const sizeClasses = {
  sm: "min-h-9 px-3 py-1.5 text-xs sm:min-h-10 sm:text-sm",
  md: "min-h-11 px-4 py-2.5 text-sm",
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  fullWidth = false,
  disabled = false,
  className,
  children,
  ...props
}: ButtonProps) {
  const classes = [
    "relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-xl font-semibold transition-all duration-200 hover:-translate-y-0.5 focus:outline-none focus:ring-2 focus:ring-offset-2 dark:focus:ring-offset-[#060911] active:translate-y-0 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0",
    variantClasses[variant],
    sizeClasses[size],
    variant === "primary" && "button-shimmer",
    fullWidth && "w-full",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      {...props}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading && (
        <svg
          aria-hidden="true"
          className="absolute z-10 h-4 w-4 animate-spin"
          viewBox="0 0 24 24"
          fill="none"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="9"
            stroke="currentColor"
            strokeWidth="3"
          />
          <path
            className="opacity-90"
            d="M21 12a9 9 0 0 0-9-9"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="3"
          />
        </svg>
      )}
      <span className={`relative z-10 ${loading ? "opacity-0" : ""}`}>
        {children}
      </span>
    </button>
  );
}
