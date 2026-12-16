import { useId } from 'react';

export function EgyptFlagStripe() {
  return (
    <div className="egypt-flag-stripe" aria-hidden="true">
      <span className="egypt-flag-stripe__red" />
      <span className="egypt-flag-stripe__white" />
      <span className="egypt-flag-stripe__black" />
    </div>
  );
}

export function EgyptFlagIcon({
  width = 30,
  height = 20,
  className = '',
}) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 36 24"
      className={`egypt-flag-svg ${className}`.trim()}
      role="img"
      aria-label="Flag of Egypt"
    >
      <rect width="36" height="8" y="0" fill="#CE1126" />
      <rect width="36" height="8" y="8" fill="#FFFFFF" />
      <rect width="36" height="8" y="16" fill="#000000" />

      <g fill="#C09300" transform="translate(18, 12)">
        <path d="M-2.8-2.4 C-1.6-2.9 -0.8-2.2 0-3.1 C0.8-2.2 1.6-2.9 2.8-2.4 L2.2 1.6 L0.9 2.7 L-0.9 2.7 L-2.2 1.6 Z" />
        <rect
          x="-1.1"
          y="-1.1"
          width="2.2"
          height="2.4"
          fill="#FFFFFF"
          opacity="0.35"
        />
      </g>
    </svg>
  );
}

export function PortalCrest({ size = 40 }) {
  const gradientId = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className="portal-crest-svg"
      aria-hidden="true"
    >
      <defs>
        <linearGradient
          id={gradientId}
          x1="0%"
          y1="0%"
          x2="100%"
          y2="100%"
        >
          <stop offset="0%" stopColor="#E3BE57" />
          <stop offset="100%" stopColor="#A67C1E" />
        </linearGradient>
      </defs>

      <rect width="48" height="48" rx="10" fill="#0F2744" />

      <path
        d="M24 6 L38 11.5 V23.5 C38 32.5 32 39 24 42 C16 39 10 32.5 10 23.5 V11.5 Z"
        fill="none"
        stroke={`url(#${gradientId})`}
        strokeWidth="2.2"
      />

      <path
        d="M18 31 H30 M20 27 H28"
        stroke={`url(#${gradientId})`}
        strokeWidth="2.2"
        strokeLinecap="round"
      />

      <path
        d="M20.5 17.5 L26.5 13.5 L29.5 18 L23.5 22 Z"
        fill={`url(#${gradientId})`}
      />

      <path
        d="M25.5 20.5 L31 28"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function PortalBrand({ compact = false }) {
  return (
    <div className={`portal-brand ${compact ? 'portal-brand--compact' : ''}`}>
      <PortalCrest size={compact ? 34 : 42} />

      <div className="portal-brand__text">
        <div className="portal-brand__title-row">
          <span className="portal-brand__title">
            Egyptian Government Asset Auction Portal
          </span>
          <EgyptFlagIcon width={24} height={16} />
        </div>

        {!compact && (
          <span
            className="portal-brand__subtitle"
            dir="rtl"
            lang="ar"
          >
            بوابة مزادات الأصول الحكومية المصرية — جمهورية مصر العربية
          </span>
        )}
      </div>
    </div>
  );
}
