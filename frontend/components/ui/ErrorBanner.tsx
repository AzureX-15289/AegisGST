import { Button } from "./Button";
import { useT } from "@/lib/i18n";

interface ErrorBannerProps {
  message: string;
  onDismiss?: () => void;
  onRetry?: () => void;
}

export function ErrorBanner({
  message,
  onDismiss,
  onRetry,
}: ErrorBannerProps) {
  const t = useT();
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-400/20 dark:bg-rose-500/10 dark:text-rose-200"
      role="alert"
    >
      <p className="min-w-0 flex-1">{t(message)}</p>
      <div className="flex items-center gap-2">
        {onRetry && (
          <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
            {t("Try again")}
          </Button>
        )}
        {onDismiss && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onDismiss}
            aria-label={t("Dismiss error")}
          >
            {t("Dismiss")}
          </Button>
        )}
      </div>
    </div>
  );
}
