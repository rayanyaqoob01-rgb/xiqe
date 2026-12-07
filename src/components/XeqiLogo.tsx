import React from 'react';

interface XeqiLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
}

export const XeqiLogo: React.FC<XeqiLogoProps> = ({ size = 'md', showTagline = false }) => {
  const iconSizes = {
    sm: 'w-8 h-8',
    md: 'w-11 h-11',
    lg: 'w-20 h-20',
  }[size];

  const titleSizes = {
    sm: 'text-lg',
    md: 'text-2xl',
    lg: 'text-4xl',
  }[size];

  return (
    <div className="inline-flex items-center gap-3 select-none">
      <div className={`${iconSizes} relative shrink-0 flex items-center justify-center`}>
        <svg viewBox="0 0 64 64" fill="none" className="w-full h-full drop-shadow-[0_6px_18px_rgba(236,72,153,0.45)]">
          <defs>
            <linearGradient id="xeqiPrismGrad" x1="4" y1="6" x2="60" y2="58" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#A855F7" />
              <stop offset="52%" stopColor="#EC4899" />
              <stop offset="100%" stopColor="#3B82F6" />
            </linearGradient>
            <linearGradient id="xeqiInnerGlow" x1="16" y1="16" x2="48" y2="48" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="100%" stopColor="#FDE68A" />
            </linearGradient>
          </defs>
          <rect x="4" y="4" width="56" height="56" rx="18" fill="url(#xeqiPrismGrad)" />
          <rect x="6" y="6" width="52" height="52" rx="16" stroke="rgba(255,255,255,0.28)" strokeWidth="1.5" />
          {/* Original XEQI sound-prism & play crest */}
          <path
            d="M21 20L32 32L21 44M43 20L32 32L43 44"
            stroke="url(#xeqiInnerGlow)"
            strokeWidth="4.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="32" r="4.2" fill="#FFFFFF" />
        </svg>
      </div>
      <div className="flex flex-col leading-none">
        <div className="flex items-baseline gap-1.5">
          <span className={`${titleSizes} font-display font-extrabold tracking-tight text-white whitespace-nowrap`}>
            XEQI
          </span>
          <span
            className={`${
              size === 'lg' ? 'text-xl px-2.5 py-0.5' : size === 'md' ? 'text-xs px-2 py-0.5' : 'text-[10px] px-1.5 py-0.5'
            } font-display font-bold tracking-wider uppercase rounded-md bg-gradient-to-r from-pink-500 via-fuchsia-500 to-blue-500 text-white shadow-sm`}
          >
            LIVE
          </span>
        </div>
        {showTagline && (
          <span className="mt-1.5 text-xs sm:text-sm text-purple-200/80 font-medium tracking-wide">
            Live · Party · Make Friends
          </span>
        )}
      </div>
    </div>
  );
};
