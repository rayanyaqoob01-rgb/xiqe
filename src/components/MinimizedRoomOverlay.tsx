import React, { useState } from 'react';
import { Maximize2, Mic, MicOff, Radio, Users, Youtube, X } from 'lucide-react';

interface MinimizedRoomOverlayProps {
  roomType: 'live' | 'party';
  title: string;
  hostName: string;
  avatarUrl?: string;
  count: number;
  isOwnerOrHost: boolean;
  canControlMic?: boolean;
  micMuted?: boolean;
  cinemaActive?: boolean;
  onToggleMic?: () => void;
  onRestore: () => void;
  onLeave: () => void;
  onEndRoom?: () => void;
}

export const MinimizedRoomOverlay: React.FC<MinimizedRoomOverlayProps> = ({
  roomType,
  title,
  hostName,
  avatarUrl,
  count,
  isOwnerOrHost,
  canControlMic = false,
  micMuted = false,
  cinemaActive = false,
  onToggleMic,
  onRestore,
  onLeave,
  onEndRoom,
}) => {
  const [confirmClose, setConfirmClose] = useState(false);

  return (
    <div className="fixed bottom-20 left-3 right-3 sm:left-auto sm:right-5 sm:w-[340px] lg:bottom-6 z-40">
      <div className="rounded-2xl bg-[#130D24]/95 backdrop-blur-xl border border-purple-400/45 shadow-[0_10px_35px_rgba(109,40,217,0.45)] p-2.5 space-y-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onRestore}
            className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
            title="Restore room"
          >
            <div className="relative w-11 h-11 rounded-full p-0.5 bg-gradient-to-tr from-[#8B5CF6] via-[#EC4899] to-[#FBBF24] shrink-0">
              {avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt={hostName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-cover bg-[#140F22]"
                />
              ) : (
                <div className="w-full h-full rounded-full bg-[#140F22] flex items-center justify-center text-xs font-display font-bold text-white">
                  {hostName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-[#130D24] animate-pulse" />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-600/35 text-[9px] font-bold uppercase text-purple-100 shrink-0">
                  <Radio className="w-2.5 h-2.5 text-pink-300" />
                  {roomType === 'live' ? 'LIVE' : 'PARTY'}
                </span>
                {cinemaActive && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-600/35 text-[9px] font-bold text-rose-200 shrink-0">
                    <Youtube className="w-2.5 h-2.5" />
                    Cinema
                  </span>
                )}
              </div>
              <p className="text-xs font-display font-bold text-white truncate mt-0.5">{title}</p>
              <p className="text-[10px] text-purple-200/75 inline-flex items-center gap-1">
                <Users className="w-3 h-3" />
                <span>{count} active · Tap to restore</span>
              </p>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            {canControlMic && onToggleMic && (
              <button
                type="button"
                onClick={onToggleMic}
                className={`w-8 h-8 rounded-full flex items-center justify-center border transition-colors ${
                  micMuted
                    ? 'bg-rose-600/80 border-rose-400 text-white'
                    : 'bg-white/10 border-white/15 text-emerald-300 hover:bg-white/15'
                }`}
                aria-label={micMuted ? 'Unmute mic' : 'Mute mic'}
              >
                {micMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
            )}

            <button
              type="button"
              onClick={onRestore}
              className="w-8 h-8 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white flex items-center justify-center shadow"
              aria-label="Restore room"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setConfirmClose((prev) => !prev)}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-rose-600/80 border border-white/15 text-white flex items-center justify-center transition-colors"
              aria-label="Close minimized room"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {confirmClose && (
          <div className="rounded-xl bg-black/55 border border-white/10 p-2 flex items-center justify-between gap-2 text-[11px]">
            <span className="text-purple-100 truncate">
              {isOwnerOrHost ? 'Leave or end this room?' : 'Leave this room?'}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmClose(false)}
                className="px-2 py-1 rounded-lg bg-white/10 text-purple-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onLeave}
                className="px-2.5 py-1 rounded-lg bg-rose-600/90 font-semibold text-white"
              >
                Leave
              </button>
              {isOwnerOrHost && onEndRoom && (
                <button
                  type="button"
                  onClick={onEndRoom}
                  className="px-2.5 py-1 rounded-lg bg-amber-500 font-semibold text-slate-950"
                >
                  End Room
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
