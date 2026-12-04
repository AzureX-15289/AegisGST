import type { Locale } from "@/lib/i18n";

const intlLocales: Record<Locale, string> = {
  en: "en-IN",
  hi: "hi-IN",
  kn: "kn-IN",
  ta: "ta-IN",
  mr: "mr-IN",
  te: "te-IN",
};

export function formatRupees(value: string, locale: Locale): string {
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount)) return `₹${value}`;
  return new Intl.NumberFormat(intlLocales[locale], {
    style: "currency",
    currency: "INR",
  }).format(amount);
}

export function formatLocalDate(value: string, locale: Locale): string {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(intlLocales[locale], {
    dateStyle: "medium",
  }).format(date);
}

export function daysUntilDate(value: string): number | null {
  const dueDate = new Date(`${value}T00:00:00Z`);
  if (
    Number.isNaN(dueDate.getTime()) ||
    dueDate.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }
  const due = Date.UTC(
    dueDate.getUTCFullYear(),
    dueDate.getUTCMonth(),
    dueDate.getUTCDate(),
  );
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = (due - today) / 86_400_000;
  return Number.isInteger(days) ? days : null;
}
