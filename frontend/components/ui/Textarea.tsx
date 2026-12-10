import { useId, type TextareaHTMLAttributes } from "react";

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export function Textarea({
  label,
  error,
  hint,
  className,
  id,
  required,
  ...props
}: TextareaProps) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;
  const messageId = `${textareaId}-message`;

  return (
    <div className="space-y-1">
      {label && (
        <label
          htmlFor={textareaId}
          className="block text-sm font-medium text-gray-800"
        >
          {label}
          {required && (
            <span className="ml-1 text-red-600" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      <textarea
        {...props}
        id={textareaId}
        required={required}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error || hint ? messageId : undefined}
        className={[
          "w-full rounded-xl border bg-slate-50/70 px-3 py-2.5 text-base sm:text-sm text-slate-900 outline-none transition focus:ring-2 dark:bg-[#141C2F] dark:text-slate-100",
          error
            ? "border-rose-500 focus:border-rose-500 focus:ring-rose-200 dark:focus:ring-rose-500/20"
            : "border-slate-200 focus:border-indigo-500 focus:ring-indigo-500/20 dark:border-white/10 dark:focus:ring-indigo-500/30",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
      />
      {(error || hint) && (
        <p
          id={messageId}
          className={`text-sm ${error ? "text-red-600" : "text-gray-500"}`}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
