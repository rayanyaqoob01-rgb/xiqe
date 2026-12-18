import React from 'react';
import {
  Anchor,
  Car,
  Castle,
  Coffee,
  Crown,
  Flame,
  Heart,
  IceCream,
  Moon,
  Orbit,
  PartyPopper,
  PawPrint,
  Sparkles,
  Watch,
} from 'lucide-react';
import type { GiftItem } from '../types/xeqi';

export const GiftArtIcon: React.FC<{ iconKey: string; className?: string }> = ({ iconKey, className = 'w-10 h-10' }) => {
  switch (iconKey) {
    case 'rose':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={`${className} drop-shadow-[0_4px_12px_rgba(244,63,94,0.45)]`}>
          <defs>
            <linearGradient id="rosePetal" x1="18" y1="10" x2="46" y2="40" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FB7185" />
              <stop offset="55%" stopColor="#E11D48" />
              <stop offset="100%" stopColor="#881337" />
            </linearGradient>
          </defs>
          <path d="M32 36V56" stroke="#22C55E" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M32 46C24 44 21 39 22 36C27 36 31 40 32 46Z" fill="#16A34A" />
          <path d="M32 44C40 42 43 37 42 34C37 34 33 38 32 44Z" fill="#22C55E" />
          <path
            d="M32 10C41 10 47 16 46 25C45 33 38 38 32 38C26 38 19 33 18 25C17 16 23 10 32 10Z"
            fill="url(#rosePetal)"
          />
          <path d="M25 22C27 16 37 16 39 22C37 26 27 26 25 22Z" fill="#FDA4AF" fillOpacity="0.45" />
        </svg>
      );
    case 'heart':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={`${className} drop-shadow-[0_4px_14px_rgba(236,72,153,0.55)]`}>
          <defs>
            <linearGradient id="heartGlow" x1="12" y1="12" x2="52" y2="54" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F9A8D4" />
              <stop offset="50%" stopColor="#EC4899" />
              <stop offset="100%" stopColor="#9333EA" />
            </linearGradient>
          </defs>
          <path
            d="M32 54C32 54 10 40 10 23.5C10 15.8 16 10 23.2 10C27.5 10 30.8 12.2 32 15C33.2 12.2 36.5 10 40.8 10C48 10 54 15.8 54 23.5C54 40 32 54 32 54Z"
            fill="url(#heartGlow)"
          />
          <path d="M18 22C18 17.5 21.5 14.5 25 14.5" stroke="#FFF" strokeWidth="2.5" strokeLinecap="round" strokeOpacity="0.65" />
        </svg>
      );
    case 'crown':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={`${className} drop-shadow-[0_4px_14px_rgba(251,191,36,0.55)]`}>
          <defs>
            <linearGradient id="crownGoldGift" x1="12" y1="16" x2="52" y2="48" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="50%" stopColor="#FBBF24" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
          </defs>
          <path d="M12 44L8 20L23 30L32 14L41 30L56 20L52 44H12Z" fill="url(#crownGoldGift)" stroke="#FEF9C3" strokeWidth="1.5" strokeLinejoin="round" />
          <rect x="12" y="44" width="40" height="6" rx="3" fill="url(#crownGoldGift)" />
          <circle cx="32" cy="13" r="3" fill="#FEF08A" />
          <circle cx="8" cy="19" r="2.5" fill="#FEF08A" />
          <circle cx="56" cy="19" r="2.5" fill="#FEF08A" />
        </svg>
      );
    case 'car':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={`${className} drop-shadow-[0_4px_14px_rgba(168,85,247,0.5)]`}>
          <defs>
            <linearGradient id="carNeon" x1="8" y1="22" x2="56" y2="48" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#38BDF8" />
              <stop offset="50%" stopColor="#8B5CF6" />
              <stop offset="100%" stopColor="#EC4899" />
            </linearGradient>
          </defs>
          <path d="M10 38L16 25C17.5 22 20.5 20 24 20H40C43.5 20 46.5 22 48 25L54 38V45H10V38Z" fill="url(#carNeon)" />
          <path d="M19 32L22 24H42L45 32H19Z" fill="#0F172A" fillOpacity="0.8" />
          <circle cx="19" cy="45" r="6" fill="#1E1B4B" stroke="#E2E8F0" strokeWidth="2.5" />
          <circle cx="45" cy="45" r="6" fill="#1E1B4B" stroke="#E2E8F0" strokeWidth="2.5" />
          <rect x="12" y="36" width="8" height="3" rx="1.5" fill="#38BDF8" />
          <rect x="44" y="36" width="8" height="3" rx="1.5" fill="#F472B6" />
        </svg>
      );
    case 'pegasus':
    case 'phoenix':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={`${className} drop-shadow-[0_4px_16px_rgba(192,132,252,0.65)]`}>
          <defs>
            <linearGradient id="pegasusWing" x1="10" y1="10" x2="54" y2="54" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F5D0FE" />
              <stop offset="50%" stopColor="#A855F7" />
              <stop offset="100%" stopColor="#38BDF8" />
            </linearGradient>
          </defs>
          <path d="M14 26C14 15 24 10 35 16L27 32L14 26Z" fill="url(#pegasusWing)" />
          <path d="M22 44C22 33 30 26 42 26C47 26 52 29 53 34L44 37L48 48H39L36 39L28 48H21L22 44Z" fill="#F8FAFC" />
          <path d="M40 24L45 14L49 23" fill="#E9D5FF" />
          <ellipse cx="34" cy="52" rx="18" ry="3.5" stroke="#38BDF8" strokeWidth="2" strokeOpacity="0.65" />
        </svg>
      );
    case 'castle':
      return (
        <svg viewBox="0 0 64 64" fill="none" className={`${className} drop-shadow-[0_4px_14px_rgba(236,72,153,0.45)]`}>
          <defs>
            <linearGradient id="castleGrad" x1="12" y1="12" x2="52" y2="54" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F9A8D4" />
              <stop offset="55%" stopColor="#A855F7" />
              <stop offset="100%" stopColor="#4338CA" />
            </linearGradient>
          </defs>
          <path d="M32 8L37 18H27L32 8Z" fill="#F472B6" />
          <path d="M16 18L21 27H11L16 18Z" fill="#C084FC" />
          <path d="M48 18L53 27H43L48 18Z" fill="#C084FC" />
          <rect x="25" y="18" width="14" height="34" fill="url(#castleGrad)" />
          <rect x="12" y="27" width="10" height="25" fill="#7E22CE" />
          <rect x="42" y="27" width="10" height="25" fill="#7E22CE" />
          <path d="M28 52V42C28 39.8 29.8 38 32 38C34.2 38 36 39.8 36 42V52H28Z" fill="#FEF08A" />
        </svg>
      );
    case 'paw':
      return <PawPrint className={`${className} text-pink-300`} />;
    case 'coffee':
      return <Coffee className={`${className} text-amber-300`} />;
    case 'icecream':
      return <IceCream className={`${className} text-rose-300`} />;
    case 'cheers':
      return <Sparkles className={`${className} text-yellow-300`} />;
    case 'watch':
      return <Watch className={`${className} text-sky-300`} />;
    case 'lion':
      return <Crown className={`${className} text-orange-300`} />;
    case 'yacht':
      return <Anchor className={`${className} text-blue-300`} />;
    case 'lantern':
      return <Flame className={`${className} text-amber-300`} />;
    case 'moon':
      return <Moon className={`${className} text-indigo-200`} />;
    case 'nebula':
    case 'galaxy':
      return <Orbit className={`${className} text-violet-300`} />;
    case 'confetti':
      return <PartyPopper className={`${className} text-pink-300`} />;
    default:
      return <Heart className={`${className} text-pink-400`} />;
  }
};

export const GiftThumbnailVisual: React.FC<{ gift: GiftItem; className?: string }> = ({
  gift,
  className = 'w-10 h-10',
}) => {
  const imgSrc = gift.thumbnailUrl || gift.imageUrl;
  if (imgSrc) {
    return (
      <img
        src={imgSrc}
        alt={gift.name}
        className={`${className} object-contain rounded-lg`}
        loading="lazy"
      />
    );
  }
  return <GiftArtIcon iconKey={gift.iconKey} className={className} />;
};

export interface ActiveGiftBanner {
  id: string;
  senderName: string;
  senderAvatar?: string;
  receiverName: string;
  gift: GiftItem;
  quantity: number;
}

export const GiftAnimationOverlay: React.FC<{ banner: ActiveGiftBanner | null }> = ({ banner }) => {
  if (!banner) return null;

  const isFullscreen = banner.gift.giftType === 'fullscreen' || banner.gift.animationType === 'fullscreen';
  const hasWebm = Boolean(banner.gift.animationUrl);

  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex flex-col justify-end pb-44 px-3.5 sm:px-6">
      {/* Left Floating Gift Toast Card */}
      <div className="animate-xeqi-gift max-w-[260px] flex items-center gap-2.5 px-3 py-2 rounded-2xl bg-[#1A1030]/90 border border-purple-400/35 backdrop-blur-md shadow-[0_8px_24px_rgba(109,40,217,0.35)]">
        <div className="w-9 h-9 rounded-full bg-purple-700 overflow-hidden shrink-0 border border-amber-300/60 flex items-center justify-center text-xs font-bold text-white">
          {banner.senderAvatar ? (
            <img
              src={banner.senderAvatar}
              alt={banner.senderName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            banner.senderName.slice(0, 2).toUpperCase()
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-white truncate">{banner.senderName}</p>
          <p className="text-[11px] text-purple-200/85 truncate">
            Sent <span className="text-amber-300 font-semibold">{banner.gift.name}</span>
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <GiftThumbnailVisual gift={banner.gift} className="w-7 h-7" />
          <span className="text-sm font-display font-extrabold text-pink-300">×{banner.quantity}</span>
        </div>
      </div>

      {/* Fullscreen or Custom WEBM Spectacle Overlay */}
      {hasWebm ? (
        <div
          className={`animate-xeqi-gift fixed pointer-events-none ${
            isFullscreen
              ? 'inset-0 flex items-center justify-center'
              : 'right-4 bottom-36 sm:right-10 sm:bottom-44 w-44 h-44 sm:w-56 sm:h-56 flex items-center justify-center'
          }`}
        >
          <video
            src={banner.gift.animationUrl}
            autoPlay
            loop
            muted
            playsInline
            className={
              isFullscreen
                ? 'w-full h-full max-w-2xl max-h-[82vh] object-contain drop-shadow-[0_12px_36px_rgba(168,85,247,0.5)]'
                : 'w-full h-full object-contain drop-shadow-[0_8px_24px_rgba(168,85,247,0.45)]'
            }
          />
        </div>
      ) : (
        isFullscreen && (
          <div className="animate-xeqi-gift fixed right-6 bottom-36 sm:right-12 sm:bottom-44 flex flex-col items-center">
            <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-full bg-radial from-purple-500/35 via-pink-500/15 to-transparent flex items-center justify-center">
              <GiftThumbnailVisual gift={banner.gift} className="w-28 h-28 sm:w-32 sm:h-32" />
            </div>
          </div>
        )
      )}
    </div>
  );
};
