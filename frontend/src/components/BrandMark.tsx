interface BrandMarkProps {
  size?: number;
  showText?: boolean;
  subtitle?: string;
}

export function BrandMark({ size = 40, showText = false, subtitle }: BrandMarkProps) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 96 96"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="CineFinder AI logotipi"
        style={{ flexShrink: 0, filter: 'drop-shadow(0 6px 18px rgba(99,102,241,0.38))' }}
      >
        <defs>
          <radialGradient id="cfBg" cx="28%" cy="22%" r="88%">
            <stop offset="0%" stopColor="#17224A" />
            <stop offset="55%" stopColor="#090E22" />
            <stop offset="100%" stopColor="#040712" />
          </radialGradient>
          <linearGradient id="cfRing" x1="16" y1="16" x2="80" y2="82" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A78BFA" />
            <stop offset="48%" stopColor="#6366F1" />
            <stop offset="100%" stopColor="#22D3EE" />
          </linearGradient>
          <linearGradient id="cfPlay" x1="34" y1="30" x2="62" y2="62" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="46%" stopColor="#C4B5FD" />
            <stop offset="100%" stopColor="#22D3EE" />
          </linearGradient>
        </defs>
        <rect width="96" height="96" rx="24" fill="url(#cfBg)" />
        <rect x="1.5" y="1.5" width="93" height="93" rx="22.5" stroke="url(#cfRing)" strokeOpacity="0.34" strokeWidth="2.5" />
        {/* Viewfinder brackets */}
        <path d="M21 29V24C21 21.8 22.8 20 25 20H30" stroke="#A78BFA" strokeOpacity="0.58" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M66 20H71C73.2 20 75 21.8 75 24V29" stroke="#38BDF8" strokeOpacity="0.58" strokeWidth="2.4" strokeLinecap="round" />
        <path d="M21 67V72C21 74.2 22.8 76 25 76H30" stroke="#6366F1" strokeOpacity="0.48" strokeWidth="2.4" strokeLinecap="round" />
        {/* Optical search aperture ring */}
        <path d="M61 61 A22 22 0 1 1 67 41" stroke="url(#cfRing)" strokeWidth="5.4" strokeLinecap="round" />
        <path d="M62 62 L74 74" stroke="url(#cfRing)" strokeWidth="6.2" strokeLinecap="round" />
        {/* Sculpted Play prism */}
        <path
          d="M39 36.2 C39 34.4 41 33.3 42.6 34.3 L56.8 43.4 C58.2 44.3 58.2 46.4 56.8 47.3 L42.6 56.4 C41 57.4 39 56.3 39 54.5 Z"
          fill="url(#cfPlay)"
        />
        {/* Minimal AI focal spark */}
        <path
          d="M67.5 27.5 C68.3 31 69.8 32.5 73.3 33.3 C69.8 34.1 68.3 35.6 67.5 39.1 C66.7 35.6 65.2 34.1 61.7 33.3 C65.2 32.5 66.7 31 67.5 27.5 Z"
          fill="#67E8F9"
        />
      </svg>

      {showText && (
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                fontFamily: 'var(--font-display)',
                fontWeight: 800,
                fontSize: size * 0.43,
                letterSpacing: '-0.03em',
                color: '#F8FAFC',
                lineHeight: 1,
                whiteSpace: 'nowrap',
              }}
            >
              CineFinder
            </span>
            <span
              style={{
                padding: '2px 6px',
                borderRadius: 7,
                background: 'linear-gradient(135deg, rgba(139,92,246,0.3), rgba(34,211,238,0.28))',
                border: '1px solid rgba(103,232,249,0.4)',
                fontSize: Math.max(10, size * 0.25),
                fontWeight: 800,
                color: '#67E8F9',
                lineHeight: 1.2,
              }}
            >
              AI
            </span>
          </div>
          {subtitle && (
            <span style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3, whiteSpace: 'nowrap' }}>
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
