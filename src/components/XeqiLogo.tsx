import React from 'react';

interface XeqiLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'splash';
  showTagline?: boolean;
}

export const XeqiLogo: React.FC<XeqiLogoProps> = ({ size = 'md', showTagline = false }) => {
  if (size === 'splash') {
    return (
      <div className="flex flex-col items-center select-none text-center">
        <div className="w-32 h-32 relative flex items-center justify-center drop-shadow-[0_0_28px_rgba(139,92,246,0.65)]">
          <svg viewBox="0 0 128 128" fill="none" className="w-full h-full">
            <defs>
              <linearGradient id="xeqiCrownGold" x1="32" y1="8" x2="96" y2="44" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FFF3B0" />
                <stop offset="45%" stopColor="#FBBF24" />
                <stop offset="100%" stopColor="#D97706" />
              </linearGradient>
              <linearGradient id="xeqiEmblemOuter" x1="20" y1="42" x2="112" y2="108" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#A855F7" />
                <stop offset="52%" stopColor="#38BDF8" />
                <stop offset="100%" stopColor="#EC4899" />
              </linearGradient>
              <linearGradient id="xeqiEmblemInner" x1="36" y1="54" x2="96" y2="96" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#1E103C" />
                <stop offset="100%" stopColor="#0D0821" />
              </linearGradient>
            </defs>
            {/* Golden Crown */}
            <path
              d="M36 42L29 21L49 32L64 14L79 32L99 21L92 42H36Z"
              fill="url(#xeqiCrownGold)"
              stroke="#FEF08A"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <rect x="36" y="42" width="56" height="5" rx="2.5" fill="url(#xeqiCrownGold)" />
            <circle cx="29" cy="19" r="3" fill="#FEF08A" />
            <circle cx="64" cy="12" r="3.5" fill="#FEF08A" />
            <circle cx="99" cy="19" r="3" fill="#FEF08A" />
            {/* Left Ribbon Wing Accent */}
            <path
              d="M22 61L39 75L22 89L31 75L22 61Z"
              stroke="url(#xeqiEmblemOuter)"
              strokeWidth="4.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {/* Main Glowing Play Crest */}
            <path
              d="M44 50C44 45.8 48.6 43.2 52.2 45.4L100.5 70.4C104.3 72.4 104.3 77.8 100.5 79.8L52.2 104.8C48.6 107 44 104.4 44 100.2V50Z"
              fill="url(#xeqiEmblemInner)"
              stroke="url(#xeqiEmblemOuter)"
              strokeWidth="5"
              strokeLinejoin="round"
            />
            <path
              d="M58 63L82 75L58 87V63Z"
              stroke="#E9D5FF"
              strokeWidth="3.5"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <h1 className="mt-2 text-4xl font-display font-extrabold tracking-wide text-white uppercase">
          XEQI LIVE
        </h1>
        {showTagline && (
          <p className="mt-2 text-sm text-purple-200/80 tracking-wide">
            Live · Party · Chat · Gifts
          </p>
        )}
      </div>
    );
  }

  const iconSizes = {
    sm: 'w-8 h-8',
    md: 'w-11 h-11',
    lg: 'w-16 h-16',
  }[size];

  const titleSizes = {
    sm: 'text-base',
    md: 'text-xl',
    lg: 'text-3xl',
  }[size];

  return (
    <div className="inline-flex items-center gap-2 select-none">
      <div className={`${iconSizes} relative shrink-0 flex items-center justify-center`}>
        <svg viewBox="0 0 64 64" fill="none" className="w-full h-full drop-shadow-[0_0_12px_rgba(168,85,247,0.65)]">
          <defs>
            <linearGradient id="xeqiSmGold" x1="16" y1="6" x2="48" y2="24" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="50%" stopColor="#FBBF24" />
              <stop offset="100%" stopColor="#D97706" />
            </linearGradient>
            <linearGradient id="xeqiSmNeon" x1="8" y1="22" x2="58" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#A855F7" />
              <stop offset="50%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#EC4899" />
            </linearGradient>
          </defs>
          {/* Crown above badge */}
          <path d="M18 22L15 11L25 16L32 8L39 16L49 11L46 22H18Z" fill="url(#xeqiSmGold)" />
          {/* Left ribbon chevron */}
          <path d="M8 31L18 39L8 47L13 39L8 31Z" stroke="url(#xeqiSmNeon)" strokeWidth="2.8" strokeLinejoin="round" />
          {/* Play badge */}
          <path
            d="M21 25C21 23 23.2 21.8 25 22.9L52 36.8C53.8 37.8 53.8 40.3 52 41.3L25 55.2C23.2 56.3 21 55.1 21 53.1V25Z"
            fill="#130A29"
            stroke="url(#xeqiSmNeon)"
            strokeWidth="3.2"
            strokeLinejoin="round"
          />
          <path d="M29 33L42 39L29 45V33Z" stroke="#FFFFFF" strokeWidth="2.4" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="flex flex-col leading-none">
        <span className={`${titleSizes} font-display font-extrabold tracking-wide text-white whitespace-nowrap`}>
          XEQI LIVE
        </span>
        {showTagline && (
          <span className="mt-1 text-xs text-purple-200/80 tracking-wide">
            Live · Party · Chat · Gifts
          </span>
        )}
      </div>
    </div>
  );
};
