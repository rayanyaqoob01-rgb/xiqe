import React from 'react';
import { Clock, Coins, Crown, Heart, Home, Headphones, Radio, Users } from 'lucide-react';

interface RoomEndedScreenProps {
  roomType: 'live' | 'party';
  roomTitle: string;
  hostName: string;
  hostAvatar?: string;
  endedReason: 'host_ended' | 'removed' | 'left';
  durationLabel?: string;
  participantCount: number;
  likesCount?: number;
  giftTotalCoins?: number;
  onReturnHome: () => void;
  onReturnParty?: () => void;
}

export const RoomEndedScreen: React.FC<RoomEndedScreenProps> = ({
  roomType,
  roomTitle,
  hostName,
  hostAvatar,
  endedReason,
  durationLabel = 'Live Session',
  participantCount,
  likesCount = 0,
  giftTotalCoins = 0,
  onReturnHome,
  onReturnParty,
}) => {
  const headline =
    endedReason === 'removed'
      ? 'Removed From Room'
      : roomType === 'live'
      ? 'Live Stream Ended'
      : 'Party Room Ended';

  const subtitle =
    endedReason === 'removed'
      ? 'You were removed from this room by the host or a room moderator.'
      : endedReason === 'host_ended'
      ? `Thanks for joining ${hostName}'s ${roomType === 'live' ? 'live stream' : 'party room'}.`
      : 'Your session has closed cleanly.';

  return (
    <div className="fixed inset-0 z-50 bg-[#080511] flex items-center justify-center p-4 overflow-y-auto">
      <div className="pointer-events-none fixed -top-24 -left-24 w-80 h-80 rounded-full bg-purple-700/25 blur-3xl" />
      <div className="pointer-events-none fixed -bottom-24 -right-24 w-80 h-80 rounded-full bg-blue-600/20 blur-3xl" />

      <div className="relative z-10 w-full max-w-md rounded-3xl bg-[#140F22]/95 border border-purple-500/35 p-6 sm:p-7 text-center shadow-[0_0_50px_rgba(139,92,246,0.25)] space-y-5">
        <div className="flex flex-col items-center">
          <div className="relative w-20 h-20 rounded-full p-0.5 bg-gradient-to-tr from-[#FBBF24] via-[#EC4899] to-[#8B5CF6] shadow-xl">
            {hostAvatar ? (
              <img
                src={hostAvatar}
                alt={hostName}
                referrerPolicy="no-referrer"
                className="w-full h-full rounded-full object-cover bg-[#140F22]"
              />
            ) : (
              <div className="w-full h-full rounded-full bg-[#140F22] flex items-center justify-center text-xl font-display font-bold text-white">
                {hostName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-gradient-to-r from-[#FDE68A] to-[#D97706] flex items-center justify-center text-slate-950 shadow">
              {roomType === 'live' ? <Radio className="w-3.5 h-3.5" /> : <Crown className="w-3.5 h-3.5" />}
            </span>
          </div>

          <h2 className="mt-4 text-xl font-display font-bold text-white">{headline}</h2>
          <p className="mt-1 text-xs text-purple-200/80 max-w-xs">{subtitle}</p>
          <p className="mt-2 px-3 py-1 rounded-full bg-white/[0.06] border border-white/10 text-[11px] font-medium text-purple-100 max-w-full truncate">
            {roomTitle}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-left">
          <div className="rounded-2xl bg-[#1A132D] border border-purple-500/20 p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-purple-300/80">
              <Clock className="w-3.5 h-3.5 text-sky-300" />
              <span>Duration</span>
            </div>
            <p className="mt-1 text-sm font-mono font-bold text-white">{durationLabel}</p>
          </div>
          <div className="rounded-2xl bg-[#1A132D] border border-purple-500/20 p-3">
            <div className="flex items-center gap-1.5 text-[11px] text-purple-300/80">
              <Users className="w-3.5 h-3.5 text-purple-300" />
              <span>{roomType === 'live' ? 'Viewers' : 'Members'}</span>
            </div>
            <p className="mt-1 text-sm font-mono font-bold text-white">{participantCount.toLocaleString()}</p>
          </div>
          {roomType === 'live' && (
            <>
              <div className="rounded-2xl bg-[#1A132D] border border-purple-500/20 p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-purple-300/80">
                  <Heart className="w-3.5 h-3.5 text-pink-400" />
                  <span>Likes</span>
                </div>
                <p className="mt-1 text-sm font-mono font-bold text-white">{likesCount.toLocaleString()}</p>
              </div>
              <div className="rounded-2xl bg-[#1A132D] border border-purple-500/20 p-3">
                <div className="flex items-center gap-1.5 text-[11px] text-purple-300/80">
                  <Coins className="w-3.5 h-3.5 text-amber-300" />
                  <span>Gifts Earned</span>
                </div>
                <p className="mt-1 text-sm font-mono font-bold text-amber-300">{giftTotalCoins.toLocaleString()}</p>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          {roomType === 'party' && onReturnParty && (
            <button
              type="button"
              onClick={onReturnParty}
              className="flex-1 min-h-[44px] rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 shadow-[0_4px_16px_rgba(139,92,246,0.4)]"
            >
              <Headphones className="w-4 h-4" />
              Browse Party Rooms
            </button>
          )}
          <button
            type="button"
            onClick={onReturnHome}
            className="flex-1 min-h-[44px] rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5"
          >
            <Home className="w-4 h-4" />
            Return Home
          </button>
        </div>
      </div>
    </div>
  );
};
