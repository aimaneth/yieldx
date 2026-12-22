export function YieldXLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Back folded needle facets (top-right & bottom-left) */}
      <path
        d="M96 10L57.2 48.3L50.1 41.2Z"
        fill="currentColor"
        fillOpacity="0.68"
      />
      <path
        d="M4 90L42.8 51.7L49.9 58.8Z"
        fill="currentColor"
        fillOpacity="0.68"
      />
      {/* Front folded ribbon facets (top-left & bottom-right) */}
      <path
        d="M21.8 27.6H36.4L57.2 48.3H42.6Z"
        fill="currentColor"
      />
      <path
        d="M42.8 51.7H57.4L78.2 72.4H63.6Z"
        fill="currentColor"
      />
    </svg>
  );
}
