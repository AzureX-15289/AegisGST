import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
} from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function Input({
  label,
  error,
  hint,
  className,
  id,
  required,
  type = "text",
  onChange,
  disabled,
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const messageId = `${inputId}-message`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    size: number;
  } | null>(null);

  const isPassword = type === "password";
  const isFile = type === "file";

  useEffect(() => {
    if (!isFile) return;
    const form = inputRef.current?.form;
    if (!form) return;

    function handleReset() {
      setSelectedFile(null);
    }

    form.addEventListener("reset", handleReset);
    return () => form.removeEventListener("reset", handleReset);
  }, [isFile]);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    setSelectedFile(file ? { name: file.name, size: file.size } : null);
    onChange?.(event);
  }

  return (
    <div className="space-y-1">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-xs font-semibold text-gray-800 sm:text-sm"
        >
          {label}
          {required && (
            <span className="ml-1 text-red-600" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}

      {isFile ? (
        <div className="relative">
          <input
            {...props}
            ref={inputRef}
            id={inputId}
            type="file"
            required={required}
            disabled={disabled}
            onChange={handleFileChange}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error || hint ? messageId : undefined}
            className="sr-only"
          />
          <label
            htmlFor={inputId}
            className={[
              "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border bg-slate-50/70 px-3 py-2 text-sm transition duration-200 dark:bg-[#141C2F]",
              disabled
                ? "cursor-not-allowed opacity-50"
                : "cursor-pointer hover:border-indigo-400 dark:hover:border-indigo-400/50",
              error
                ? "border-rose-500"
                : selectedFile
                  ? "border-indigo-300 bg-indigo-50/40 dark:border-indigo-400/30 dark:bg-indigo-400/10"
                  : "border-slate-200 dark:border-white/10",
              className,
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <span className="shrink-0 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200 dark:bg-white/10 dark:text-slate-100 dark:ring-white/10">
                {selectedFile ? "Change file" : "Browse"}
              </span>
              {selectedFile ? (
                <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                  {selectedFile.name}
                </span>
              ) : (
                <span className="truncate text-slate-400 dark:text-slate-500">
                  No file selected
                </span>
              )}
            </span>
            {selectedFile && (
              <span className="shrink-0 rounded-md bg-indigo-100 px-2 py-0.5 font-mono text-xs font-medium text-indigo-700 dark:bg-indigo-400/20 dark:text-indigo-200">
                {formatFileSize(selectedFile.size)}
              </span>
            )}
          </label>
        </div>
      ) : (
        <div className="relative">
          <input
            {...props}
            ref={inputRef}
            id={inputId}
            type={isPassword && showPassword ? "text" : type}
            required={required}
            disabled={disabled}
            onChange={onChange}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error || hint ? messageId : undefined}
            className={[
             "min-h-10 w-full rounded-xl border bg-slate-50/70 px-3 py-2 text-base text-slate-900 outline-none transition duration-200 placeholder:text-slate-400 focus:ring-2 sm:min-h-11 sm:py-2.5 sm:text-sm dark:bg-[#141C2F] dark:text-slate-100 dark:placeholder:text-slate-500",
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
      )}

      {(error || hint) && (
        <p
          id={messageId}
          className={`text-xs sm:text-sm ${error ? "text-rose-600 dark:text-rose-300" : "text-gray-500"}`}
        >
          {error ?? hint}
        </p>
      )}
    </div>
  );
}