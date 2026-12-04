interface LoadingSpinnerProps {
  size?: "sm" | "md" | "lg";
  label?: string;
}

const sizes = {
  sm: "h-4 w-4 border-2",
  md: "h-7 w-7 border-[3px]",
  lg: "h-10 w-10 border-4",
};

export function LoadingSpinner({
  size = "md",
  label,
}: LoadingSpinnerProps) {
  return (
    <div
      className="flex items-center justify-center gap-3 text-gray-600"
      role="status"
    >
      <span
        aria-hidden="true"
        className={`animate-spin rounded-full border-blue-600 border-t-transparent ${sizes[size]}`}
      />
      {label && <span className="text-sm">{label}</span>}
      {!label && <span className="sr-only">Loading</span>}
    </div>
  );
}
