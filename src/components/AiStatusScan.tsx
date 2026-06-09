import type { CSSProperties, ReactNode } from "react";

const ringSizeStyle = {
  display: "inline-block",
  verticalAlign: "-0.125em",
  flexShrink: 0,
} satisfies CSSProperties;

/** Sidebar / compact controls: hollow ring with rotating arc (SVG animation, not CSS). */
export function AiStatusRingSpinner({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="1em"
      height="1em"
      viewBox="0 0 16 16"
      style={ringSizeStyle}
      aria-hidden
    >
      <circle
        cx="8"
        cy="8"
        r="6"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.28"
        strokeWidth="1.5"
      />
      <g>
        <circle
          cx="8"
          cy="8"
          r="6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeDasharray="9 28"
          transform="rotate(-90 8 8)"
        />
        <animateTransform
          attributeName="transform"
          type="rotate"
          from="0 8 8"
          to="360 8 8"
          dur="0.75s"
          repeatCount="indefinite"
        />
      </g>
    </svg>
  );
}

/** Chat status lines: grey text with a left-to-right highlight clipped to glyphs. */
export function AiStatusShimmerText({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <span className={`ai-status-shimmer-text ${className ?? ""}`}>{children}</span>;
}

/** @deprecated Use {@link AiStatusRingSpinner} or {@link AiStatusShimmerText}. */
export function AiStatusScan({ className }: { className?: string }) {
  return <AiStatusRingSpinner className={className} />;
}
