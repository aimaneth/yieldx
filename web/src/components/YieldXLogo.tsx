export function YieldXLogo({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Intersecting X lower wings */}
      <path
        d="M12 12L4.5 19.5M12 12L19.5 19.5"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        opacity="0.45"
      />
      {/* Primary geometric Y mark */}
      <path
        d="M4.5 4.5L12 12M19.5 4.5L12 12M12 12V19.5"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
