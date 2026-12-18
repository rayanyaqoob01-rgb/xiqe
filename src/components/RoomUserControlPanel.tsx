import React, { useState } from 'react';
import {
  Ban,
  Check,
  Crown,
  Flag,
  Hand,
  Info,
  Lock,
  LogOut,
  Megaphone,
  Mic,
  MicOff,
  Minimize2,
  Share2,
  UserPlus,
  Users,
  Volume2,
  X,
  Youtube,
} from 'lucide-react';
import { agoraController } from '../lib/agoraService';
import {
  blockUserAccount,
  cancelPartySeatRequest,
  requestPartySeat,
  submitModerationReport,
} from '../lib/firestoreService';
import type {
  CinemaState,
  PartyRoom,
  PartySeat,
  RoomParticipant,
  SeatRequest,
  UserProfile,
} from '../types/xeqi';

interface RoomUserControlPanelProps {
  open: boolean;
  onClose: () => void;
  room: PartyRoom;
  actor: UserProfile;
  participants: RoomParticipant[];
  mySeat?: PartySeat;
  mySeatRequest?: SeatRequest;
  micMuted: boolean;
  canSpeak: boolean;
  cinemaState: CinemaState | null;
  onToggleMyMic: () => void;
  onLeaveMySeat: () => void;
  onMinimizeRoom: () => void;
  onLeaveRoom: () => void;
  onOpenInviteModal: () => void;
  onOpenGiftForUser: (uid: string, name: string) => void;
}

export const RoomUserControlPanel: React.FC<RoomUserControlPanelProps> = ({
  open,
  onClose,
  room,
  actor,
  participants,
  mySeat,
  mySeatRequest,
  micMuted,
  canSpeak,
  cinemaState,
  onToggleMyMic,
  onLeaveMySeat,
  onMinimizeRoom,
  onLeaveRoom,
  onOpenInviteModal,
  onOpenGiftForUser,
}) => {
  const [speakerVolume, setSpeakerVolume] = useState(() => agoraController.getSpeakerVolume());
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Inappropriate room behavior');
  const [reportDetails, setReportDetails] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 3000);
  };

  const handleVolumeChange = (nextVol: number) => {
    setSpeakerVolume(nextVol);
    agoraController.setSpeakerVolume(nextVol);
  };

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?party=${room.id}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-md max-h-[86vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#140F22] border border-purple-400/30 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-display font-bold text-white truncate">Room Controls &amp; Info</h3>
            <p className="text-[11px] text-purple-200/75 truncate">
              Hosted by {room.ownerName} · {participants.length} in room
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white shrink-0"
            aria-label="Close user controls"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {notice && (
            <div className="rounded-xl bg-purple-600/25 border border-purple-400/35 px-3 py-2 text-xs text-purple-100">
              {notice}
            </div>
          )}

          {/* Room Info & Pinned Announcement */}
          <div className="rounded-2xl bg-[#1A132D] border border-white/10 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                <Info className="w-3.5 h-3.5 text-purple-300" />
                {room.name}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 text-[10px] text-purple-100">
                {room.isLocked ? <Lock className="w-2.5 h-2.5 text-amber-300" /> : null}
                {room.micMode.replace('_', ' ')}
              </span>
            </div>
            {room.description && <p className="text-xs text-purple-200/80">{room.description}</p>}
            {room.announcement && (
              <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 px-3 py-2 text-[11px] text-amber-100 flex items-start gap-2">
                <Megaphone className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                <span>{room.announcement}</span>
              </div>
            )}
            {cinemaState?.enabled && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-[11px] text-rose-100 flex items-center gap-2">
                <Youtube className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span className="truncate">Watching Together: {cinemaState.title}</span>
              </div>
            )}
          </div>

          {/* Local Speaker Volume Slider */}
          <div className="rounded-2xl bg-[#1A132D] border border-white/10 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <Volume2 className="w-4 h-4 text-sky-300" />
                Room Speaker Volume
              </span>
              <span className="font-mono text-purple-200">{speakerVolume}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={speakerVolume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              className="w-full accent-purple-500 cursor-pointer"
              aria-label="Local speaker volume"
            />
          </div>

          {/* User Mic & Seat Request Actions */}
          <div className="grid grid-cols-2 gap-2.5">
            {canSpeak ? (
              <>
                <button
                  type="button"
                  onClick={onToggleMyMic}
                  className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
                    micMuted
                      ? 'bg-rose-600/25 border-rose-400/40 text-rose-200'
                      : 'bg-emerald-600/20 border-emerald-400/40 text-emerald-200'
                  }`}
                >
                  {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  {micMuted ? 'Unmute My Mic' : 'Mute My Mic'}
                </button>
                {mySeat && (
                  <button
                    type="button"
                    onClick={() => {
                      onLeaveMySeat();
                      onClose();
                    }}
                    className="p-3 rounded-2xl bg-white/[0.06] border border-white/10 text-xs font-semibold text-white flex items-center gap-2"
                  >
                    <LogOut className="w-4 h-4 text-amber-300" />
                    Step Off Seat
                  </button>
                )}
              </>
            ) : mySeatRequest?.status === 'pending' ? (
              <button
                type="button"
                onClick={async () => {
                  await cancelPartySeatRequest(room.id, actor.uid);
                  flashNotice('Cancelled your seat request.');
                }}
                className="col-span-2 p-3 rounded-2xl bg-amber-500/20 border border-amber-400/35 text-xs font-semibold text-amber-200 flex items-center justify-center gap-2"
              >
                <Hand className="w-4 h-4" />
                Seat Request Pending (Tap to Cancel)
              </button>
            ) : (
              <button
                type="button"
                disabled={room.micMode === 'host_only'}
                onClick={async () => {
                  await requestPartySeat(room.id, actor);
                  flashNotice('Request sent to host & moderators.');
                }}
                className="col-span-2 p-3 rounded-2xl bg-gradient-to-r from-[#8B5CF6]/30 to-[#6D28D9]/30 border border-purple-400/35 text-xs font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Hand className="w-4 h-4 text-purple-300" />
                {room.micMode === 'host_only' ? 'Host Only Mic Mode' : 'Request Mic / Speaker Seat'}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onClose();
                onMinimizeRoom();
              }}
              className="p-3 rounded-2xl bg-white/[0.06] border border-white/10 text-xs font-semibold text-white flex items-center gap-2"
            >
              <Minimize2 className="w-4 h-4 text-sky-300" />
              Minimize Room
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenInviteModal();
              }}
              className="p-3 rounded-2xl bg-white/[0.06] border border-white/10 text-xs font-semibold text-white flex items-center gap-2"
            >
              <UserPlus className="w-4 h-4 text-purple-300" />
              Invite Friends
            </button>

            <button
              type="button"
              onClick={() => void handleCopyShare()}
              className="p-3 rounded-2xl bg-white/[0.06] border border-white/10 text-xs font-semibold text-white flex items-center gap-2"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-300" /> : <Share2 className="w-4 h-4 text-pink-300" />}
              {copied ? 'Link Copied' : 'Share Room'}
            </button>

            <button
              type="button"
              onClick={() => setReportOpen((v) => !v)}
              className="p-3 rounded-2xl bg-white/[0.06] border border-white/10 text-xs font-semibold text-amber-300 flex items-center gap-2"
            >
              <Flag className="w-4 h-4" />
              Report Room
            </button>
          </div>

          {reportOpen && (
            <div className="rounded-2xl bg-black/40 border border-amber-400/30 p-3 space-y-2.5">
              <p className="text-xs font-bold text-white">Report Inappropriate Behavior</p>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#1F1538] border border-white/15 text-xs text-white"
              >
                <option>Inappropriate room behavior</option>
                <option>Harassment or abuse</option>
                <option>Spam or scam links</option>
                <option>Safety concern</option>
              </select>
              <textarea
                rows={2}
                maxLength={500}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Additional details (optional)..."
                className="w-full p-2.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
              />
              <button
                type="button"
                onClick={async () => {
                  await submitModerationReport({
                    reporterId: actor.uid,
                    targetType: 'partyRoom',
                    targetUserId: room.ownerId,
                    targetRoomId: room.id,
                    reason: reportReason,
                    details: reportDetails,
                  });
                  setReportOpen(false);
                  setReportDetails('');
                  flashNotice('Report submitted to moderation team.');
                }}
                className="w-full min-h-[36px] rounded-xl bg-rose-600 text-xs font-bold text-white"
              >
                Submit Report
              </button>
            </div>
          )}

          {/* Participants List */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-purple-200 inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" />
              Participants ({participants.length})
            </p>
            <div className="max-h-44 overflow-y-auto space-y-1.5">
              {participants.map((p) => (
                <div
                  key={p.userId}
                  className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-3 py-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-[10px] font-bold text-white">
                      {p.avatarUrl ? (
                        <img src={p.avatarUrl} alt={p.username} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                      ) : (
                        p.username.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    <span className="text-xs font-medium text-white truncate">{p.username}</span>
                    {p.userId === room.ownerId && <Crown className="w-3 h-3 text-amber-400 shrink-0" />}
                  </div>
                  {p.userId !== actor.uid && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenGiftForUser(p.userId, p.username);
                      }}
                      className="px-2.5 py-1 rounded-full bg-pink-500/20 border border-pink-400/35 text-[10px] font-semibold text-pink-200 shrink-0"
                    >
                      Send Gift
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Bottom Block & Leave */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={async () => {
                await blockUserAccount(actor.uid, room.ownerId, room.ownerName);
                onClose();
                onLeaveRoom();
              }}
              className="flex-1 min-h-[40px] rounded-xl bg-white/[0.06] border border-white/10 text-xs font-semibold text-rose-300 inline-flex items-center justify-center gap-1.5"
            >
              <Ban className="w-3.5 h-3.5" />
              Block Host
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onLeaveRoom();
              }}
              className="flex-1 min-h-[40px] rounded-xl bg-rose-600/85 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              Leave Room
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
