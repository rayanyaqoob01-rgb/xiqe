import React from 'react';
import {
  Anchor,
  Car,
  Castle,
  Coffee,
  Crown,
  Flame,
  Gem,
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

export const GiftArtIcon: React.FC<{ iconKey: string; className?: string }> = ({ iconKey, className = 'w-8 h-8' }) => {
  switch (iconKey) {
    case 'paw':
      return <PawPrint className={`${className} text-pink-300`} />;
    case 'coffee':
      return <Coffee className={`${className} text-amber-300`} />;
    case 'icecream':
      return <IceCream className={`${className} text-rose-300`} />;
    case 'rose':
      return <Heart className={`${className} text-rose-400`} />;
    case 'heart':
      return <Gem className={`${className} text-fuchsia-300`} />;
    case 'cheers':
      return <Sparkles className={`${className} text-yellow-300`} />;
    case 'watch':
      return <Watch className={`${className} text-sky-300`} />;
    case 'crown':
      return <Crown className={`${className} text-amber-300`} />;
    case 'castle':
      return <Castle className={`${className} text-purple-300`} />;
    case 'lion':
      return <Crown className={`${className} text-orange-300`} />;
    case 'phoenix':
      return <Flame className={`${className} text-orange-400`} />;
    case 'car':
      return <Car className={`${className} text-cyan-300`} />;
    case 'yacht':
      return <Anchor className={`${className} text-blue-300`} />;
    case 'lantern':
      return <Sparkles className={`${className} text-amber-200`} />;
    case 'moon':
      return <Moon className={`${className} text-indigo-200`} />;
    case 'nebula':
    case 'galaxy':
      return <Orbit className={`${className} text-violet-300`} />;
    case 'confetti':
      return <PartyPopper className={`${className} text-pink-300`} />;
    default:
      return <Sparkles className={`${className} text-purple-300`} />;
  }
};

export interface ActiveGiftBanner {
  id: string;
  senderName: string;
  receiverName: string;
  gift: GiftItem;
  quantity: number;
}

export const GiftAnimationOverlay: React.FC<{ banner: ActiveGiftBanner | null }> = ({ banner }) => {
  if (!banner) return null;

  const isFullscreen = banner.gift.animationType === 'fullscreen';

  return (
    <div className="pointer-events-none fixed inset-0 z-50 flex flex-col items-center justify-center px-4">
      {isFullscreen && (
        <div className="animate-xeqi-gift flex flex-col items-center text-center">
          <div className="w-36 h-36 rounded-full bg-gradient-to-tr from-purple-600/40 via-pink-500/40 to-amber-400/40 border border-white/30 backdrop-blur-xl flex items-center justify-center shadow-[0_0_80px_rgba(236,72,153,0.6)]">
            <GiftArtIcon iconKey={banner.gift.iconKey} className="w-20 h-20" />
          </div>
          <div className="mt-4 px-5 py-2.5 rounded-2xl bg-black/75 border border-pink-400/40 backdrop-blur-md">
            <p className="text-sm font-display font-bold text-white">
              {banner.senderName} <span className="text-pink-300 font-normal">sent</span> {banner.quantity}x {banner.gift.name}
            </p>
            <p className="text-xs text-amber-300 mt-0.5">to {banner.receiverName}</p>
          </div>
        </div>
      )}

      {!isFullscreen && (
        <div className="animate-xeqi-gift self-start mt-auto mb-44 flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-purple-700/90 via-pink-600/90 to-blue-600/90 border border-white/25 backdrop-blur-md shadow-xl">
          <div className="w-10 h-10 rounded-xl bg-black/30 flex items-center justify-center">
            <GiftArtIcon iconKey={banner.gift.iconKey} className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-bold text-white">
              {banner.senderName} → {banner.receiverName}
            </p>
            <p className="text-[11px] text-amber-200">
              {banner.gift.name} ×{banner.quantity}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
