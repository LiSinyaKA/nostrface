/**
 * NostrFaceLogo — deadpan Terminal Visor [ ▪ _ ▪ ] resting mark that drops
 * 8-bit "deal with it" pixel shades + smirk on hover/focus inside the bezel.
 * Respects prefers-reduced-motion via CSS in index.css.
 */
import { useId } from "react";

export default function NostrFaceLogo({
  size = 28,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  const clipId = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`nf-logo text-primary shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="4" y="4" width="16" height="16" rx="2" />
        </clipPath>
      </defs>

      {/* Outer terminal bezel */}
      <rect x="1.5" y="1.5" width="21" height="21" rx="4" fill="currentColor" />
      {/* Inner recessed face screen */}
      <rect x="4" y="4" width="16" height="16" rx="2" fill="var(--ow-panel)" />

      {/* Clipped interior so shades drop smoothly from the top of the screen */}
      <g clipPath={`url(#${clipId})`}>
        {/* Resting deadpan eyes */}
        <g className="nf-eyes">
          <rect x="7" y="8.5" width="3" height="3" rx="0.5" fill="currentColor" />
          <rect x="14" y="8.5" width="3" height="3" rx="0.5" fill="currentColor" />
        </g>

        {/* Dropping "deal with it" pixel shades */}
        <g className="nf-shades" shapeRendering="crispEdges">
          <rect x="4.5" y="7.5" width="15" height="2" fill="currentColor" />
          <rect x="5.5" y="9.5" width="5.5" height="2.2" fill="currentColor" />
          <rect x="6.7" y="11.7" width="3.1" height="1" fill="currentColor" />
          <rect x="13" y="9.5" width="5.5" height="2.2" fill="currentColor" />
          <rect x="14.2" y="11.7" width="3.1" height="1" fill="currentColor" />
          {/* Diagonal lens glints */}
          <rect x="6.7" y="9.5" width="1.2" height="1.1" fill="var(--ow-panel)" />
          <rect x="7.9" y="10.6" width="1.2" height="1.1" fill="var(--ow-panel)" />
          <rect x="14.2" y="9.5" width="1.2" height="1.1" fill="var(--ow-panel)" />
          <rect x="15.4" y="10.6" width="1.2" height="1.1" fill="var(--ow-panel)" />
        </g>

        {/* Resting mouth + cheek smirk corner on hover */}
        <rect x="8.5" y="15" width="7" height="1.8" rx="0.4" fill="currentColor" />
        <rect
          className="nf-smirk"
          x="15.2"
          y="13.5"
          width="1.8"
          height="1.8"
          rx="0.3"
          fill="currentColor"
        />
      </g>
    </svg>
  );
}
