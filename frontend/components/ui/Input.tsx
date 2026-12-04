import { useId, useState, type InputHTMLAttributes } from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export function Input({
  label,
  error,
  hint,
  className,
  id,
  required,
  type = "text",
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const messageId = `${inputId}-message`;
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === "password";

  return (
    <div className="space-y-1">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-sm font-semibold text-gray-800"
        >
          {label}
          {required && <span className="ml-1 text-red-600" aria-hidden="true">*</span>}
        </label>
      )}
      <div className="relative">
        <input
          {...props}
          id={inputId}
          type={isPassword && showPassword ? "text" : type}
          required={required}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error || hint ? messageId : undefined}
          className={[
            "min-h-11 w-full rounded-xl border bg-slate-50/70 px-3 py-2.5 text-sm text-slate-900 outline-none transition duration-200 placeholder:text-slate-400 focus:ring-2 dark:bg-[#141C2F] dark:text-slate-100 dark:placeholder:text-slate-500",
            isPassword && "pr-12",
            error
              ? "border-rose-500 focus:border-rose-500 focus:ring-rose-200 dark:focus:ring-rose-500/20"
              : "border-slate-200 focus:border-indigo-500 focus:ring-indigo-500/20 dark:border-white/10 dark:focus:ring-indigo-500/30",
            className,
          ]
            .filter(Boolean)
            .join(" ")}
        />
        {isPassword && (
          <button
            type="button"
            className="absolute inset-y-0 right-0 flex min-h-11 items-center px-3 text-xs font-medium text-slate-500 hover:text-indigo-600 dark:text-slate-400 dark:hover:text-indigo-300"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((shown) => !shown)}
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        )}
      </div>
      {(error || hint) && (
        <p
          id={messageId}
          className={`text-sm ${error ? "text-rose-600 dark:text-rose-300" : "text-gray-500"}`}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
