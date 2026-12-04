import { useT } from "@/lib/i18n";

interface LoadingSpinnerProps {
  size?: "sm" | "md" | "lg";
  label?: string;
}

const sizes = {
  sm: "h-5 w-5",
  md: "h-8 w-8",
  lg: "h-11 w-11",
};

export function LoadingSpinner({
  size = "md",
  label,
}: LoadingSpinnerProps) {
  const t = useT();
  return (
    <div
      className="flex items-center justify-center gap-3 text-gray-600"
      role="status"
    >
      <span
        aria-hidden="true"
        className={`relative inline-flex ${sizes[size]}`}
      >
        <span className="absolute inset-0 animate-ping rounded-full border border-indigo-400/40 opacity-50" />
        <span className="absolute inset-1 animate-spin rounded-full border-[3px] border-indigo-600/20 border-t-indigo-600 dark:border-indigo-400/20 dark:border-t-indigo-300" />
      </span>
      {label && <span className="text-sm">{label}</span>}
      {!label && <span className="sr-only">{t("Loading")}</span>}
    </div>
  );
}
