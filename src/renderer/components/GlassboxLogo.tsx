import { useId } from 'react';

export interface GlassboxLogoProps {
  size?: number;
  className?: string;
}

/**
 * Isometric translucent glass cube mark with an ocean-blue prism beam.
 */
export function GlassboxLogo({ size = 24, className }: GlassboxLogoProps) {
  const uid = useId().replace(/:/g, '');
  const baseId = `gb-cube-base-${uid}`;
  const topId = `gb-face-top-${uid}`;
  const leftId = `gb-face-left-${uid}`;
  const rightId = `gb-face-right-${uid}`;
  const beamInId = `gb-beam-in-${uid}`;
  const beamPrismId = `gb-beam-prism-${uid}`;
  const beamOutId = `gb-beam-out-${uid}`;
  const edgeId = `gb-edge-stroke-${uid}`;
  const clipId = `gb-cube-clip-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ flexShrink: 0, display: 'block' }}
    >
      <defs>
        <linearGradient id={baseId} x1="24" y1="18" x2="104" y2="110" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#082f49" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#082f49" stopOpacity="0.88" />
        </linearGradient>
        <linearGradient id={topId} x1="24" y1="18" x2="104" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.44" />
          <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.18" />
        </linearGradient>
        <linearGradient id={leftId} x1="24" y1="41" x2="64" y2="110" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#0284c7" stopOpacity="0.14" />
        </linearGradient>
        <linearGradient id={rightId} x1="64" y1="64" x2="104" y2="110" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0284c7" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#082f49" stopOpacity="0.54" />
        </linearGradient>
        <linearGradient id={beamInId} x1="6" y1="77" x2="42" y2="77" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0284c7" stopOpacity="0.2" />
          <stop offset="40%" stopColor="#0ea5e9" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#38bdf8" />
        </linearGradient>
        <linearGradient id={beamPrismId} x1="42" y1="77" x2="86" y2="63" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0ea5e9" />
          <stop offset="50%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#0ea5e9" />
        </linearGradient>
        <linearGradient id={beamOutId} x1="86" y1="63" x2="122" y2="63" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="60%" stopColor="#0ea5e9" stopOpacity="0.92" />
          <stop offset="100%" stopColor="#0284c7" stopOpacity="0.2" />
        </linearGradient>
        <linearGradient id={edgeId} x1="24" y1="18" x2="104" y2="110" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="55%" stopColor="#0ea5e9" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>
        <clipPath id={clipId}>
          <polygon points="64,18 104,41 104,87 64,110 24,87 24,41" />
        </clipPath>
      </defs>

      <polygon points="64,18 104,41 104,87 64,110 24,87 24,41" fill={`url(#${baseId})`} />

      <g clipPath={`url(#${clipId})`}>
        <line x1="64" y1="18" x2="64" y2="64" stroke="#0ea5e9" strokeOpacity="0.22" strokeWidth="1.25" />
        <line x1="24" y1="87" x2="64" y2="64" stroke="#0ea5e9" strokeOpacity="0.22" strokeWidth="1.25" />
        <line x1="104" y1="87" x2="64" y2="64" stroke="#0ea5e9" strokeOpacity="0.22" strokeWidth="1.25" />
      </g>

      <polygon points="86,59.5 122,63 86,66.5" fill={`url(#${beamOutId})`} />
      <polygon points="86,61.5 114,63 86,64.5" fill="#bae6fd" fillOpacity="0.9" />

      <g clipPath={`url(#${clipId})`}>
        <polygon points="42,72 86,56 86,70 42,82" fill="#0ea5e9" fillOpacity="0.28" />
        <polygon points="42,74.5 86,59.5 86,66.5 42,79.5" fill={`url(#${beamPrismId})`} />
        <line x1="42" y1="77" x2="86" y2="63" stroke="#e0f2fe" strokeOpacity="0.95" strokeWidth="2" />
      </g>

      <polygon points="64,18 104,41 64,64 24,41" fill={`url(#${topId})`} />
      <polygon points="24,41 64,64 64,110 24,87" fill={`url(#${leftId})`} />
      <polygon points="64,64 104,41 104,87 64,110" fill={`url(#${rightId})`} />

      <polygon
        points="64,18 104,41 104,87 64,110 24,87 24,41"
        stroke={`url(#${edgeId})`}
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      <polyline
        points="24,41 64,64 104,41"
        stroke="#38bdf8"
        strokeOpacity="0.9"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="64"
        y1="64"
        x2="64"
        y2="110"
        stroke="#0ea5e9"
        strokeOpacity="0.8"
        strokeWidth="2.25"
        strokeLinecap="round"
      />

      <polygon points="6,77 42,74.5 42,79.5" fill={`url(#${beamInId})`} />
      <polygon points="14,77 42,76 42,78" fill="#bae6fd" fillOpacity="0.9" />

      <polygon points="42,71.5 46.5,77 42,82.5 37.5,77" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="1.2" />
      <polygon points="86,57.5 90.5,63 86,68.5 81.5,63" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="1.2" />
    </svg>
  );
}
