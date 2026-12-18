import React, { useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  Check,
  Crown,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  MessageSquareOff,
  Mic,
  MicOff,
  Palette,
  Power,
  Shield,
  ShieldAlert,
  Unlock,
  UserPlus,
  Users,
  X,
  Youtube,
} from 'lucide-react';
import { formatUserFriendlyError } from '../lib/firebase';
import {
  controlPartySeatByManager,
  resolveSeatRequest,
  toggleRoomModerator,
  kickUserFromRoom,
  transferPartyOwnership,
  updatePartyRoomSettings,
} from '../lib/firestoreService';
import type {
  CinemaState,
  PartyRoom,
  PartySeat,
  RoomActivityEvent,
  RoomModerator,
  RoomParticipant,
  SeatRequest,
  UserProfile,
} from '../types/xeqi';

interface RoomHostControlPanelProps {
  open: boolean;
  onClose: () => void;
  room: PartyRoom;
  actor: UserProfile;
  isOwner: boolean;
  isModerator: boolean;
  seats: PartySeat[];
  participants: RoomParticipant[];
  moderators: RoomModerator[];
  seatRequests: SeatRequest[];
  activityEvents: RoomActivityEvent[];
  cinemaState: CinemaState | null;
  onOpenThemeModal: () => void;
  onOpenInviteModal: () => void;
  onOpenCinemaSetup: () => void;
  onStopCinema: () => void;
  onMinimizeRoom: () => void;
  onLeaveWithoutEnding: () => void;
  onEndRoomConfirmed: () => void;
}

type HostPanelTab = 'controls' | 'seats' | 'members' | 'activity';

export const RoomHostControlPanel: React.FC<RoomHostControlPanelProps> = ({
  open,
  onClose,
  room,
  actor,
  isOwner,
  isModerator,
  seats,
  participants,
  moderators,
  seatRequests,
  activityEvents,
  cinemaState,
  onOpenThemeModal,
  onOpenInviteModal,
  onOpenCinemaSetup,
  onStopCinema,
  onMinimizeRoom,
  onLeaveWithoutEnding,
  onEndRoomConfirmed,
}) => {
  const [tab, setTab] = useState<HostPanelTab>('controls');
  const [titleInput, setTitleInput] = useState(room.name);
  const [descInput, setDescInput] = useState(room.description || '');
  const [announceInput, setAnnounceInput] = useState(room.announcement || '');
  const [saving, setSaving] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);

  useEffect(() => {
    if (open) {
      setTitleInput(room.name);
      setDescInput(room.description || '');
      setAnnounceInput(room.announcement || '');
      setConfirmEnd(false);
      setStatusNotice('');
    }
  }, [open, room.name, room.description, room.announcement]);

  if (!open || (!isOwner && !isModerator)) return null;

  const modIdSet = new Set(moderators.map((m) => m.userId));
  const pendingRequests = seatRequests.filter((r) => r.status === 'pending');

  const flashNotice = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => setStatusNotice(''), 3000);
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (isOwner) {
        await updatePartyRoomSettings(room.id, actor, {
          name: titleInput,
          description: descInput,
          announcement: announceInput,
        });
      } else {
        await updatePartyRoomSettings(room.id, actor, {
          announcement: announceInput,
        });
      }
      flashNotice('Room settings updated.');
    } catch (err) {
      flashNotice(formatUserFriendlyError(err, 'Unable to save settings.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#140F22] border border-purple-400/35 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-full bg-gradient-to-br from-[#FDE68A] to-[#D97706] flex items-center justify-center text-slate-950 shrink-0">
              {isOwner ? <Crown className="w-4 h-4" /> : <Shield className="w-4 h-4" />}
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-display font-bold text-white truncate">
                {isOwner ? 'Host Control Panel' : 'Moderator Control Panel'}
              </h3>
              <p className="text-[11px] text-purple-200/75 truncate">
                {room.name} · {participants.length} online
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white shrink-0"
            aria-label="Close host controls"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-3 pb-2 grid grid-cols-4 gap-1.5 shrink-0">
          {(
            [
              ['controls', 'Settings'],
              ['seats', `Seats (${pendingRequests.length})`],
              ['members', `Members (${participants.length})`],
              ['activity', 'Activity'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[34px] rounded-xl text-[11px] font-semibold transition-colors ${
                tab === id
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white'
                  : 'bg-[#1D1533] text-purple-200/75 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {statusNotice && (
          <div className="mx-5 mt-1 rounded-xl bg-purple-600/25 border border-purple-400/35 px-3 py-2 text-[11px] text-purple-100 shrink-0">
            {statusNotice}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-3 space-y-4">
          {tab === 'controls' && (
            <>
              {/* Quick Host Action Grid */}
              <div className="grid grid-cols-2 gap-2.5">
                {isOwner && (
                  <button
                    type="button"
                    onClick={async () => {
                      await updatePartyRoomSettings(room.id, actor, { isLocked: !room.isLocked });
                      flashNotice(room.isLocked ? 'Room unlocked.' : 'Room locked.');
                    }}
                    className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
                      room.isLocked
                        ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                        : 'bg-white/[0.05] border-white/10 text-white'
                    }`}
                  >
                    {room.isLocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4 text-purple-300" />}
                    {room.isLocked ? 'Unlock Room' : 'Lock Room'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    const nextChat = room.chatEnabled === false;
                    await updatePartyRoomSettings(room.id, actor, { chatEnabled: nextChat });
                    flashNotice(nextChat ? 'Room chat enabled.' : 'Room chat paused.');
                  }}
                  className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
                    room.chatEnabled === false
                      ? 'bg-rose-500/20 border-rose-400/35 text-rose-200'
                      : 'bg-white/[0.05] border-white/10 text-white'
                  }`}
                >
                  {room.chatEnabled === false ? (
                    <MessageSquareOff className="w-4 h-4" />
                  ) : (
                    <MessageSquare className="w-4 h-4 text-sky-300" />
                  )}
                  {room.chatEnabled === false ? 'Enable Chat' : 'Pause Chat'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (cinemaState?.enabled) onStopCinema();
                    else onOpenCinemaSetup();
                  }}
                  className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
                    cinemaState?.enabled
                      ? 'bg-rose-600/25 border-rose-400/40 text-rose-200'
                      : 'bg-white/[0.05] border-white/10 text-white'
                  }`}
                >
                  <Youtube className="w-4 h-4 text-rose-400" />
                  {cinemaState?.enabled ? 'Stop YouTube Cinema' : 'YouTube Cinema'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenInviteModal();
                  }}
                  className="p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-xs font-semibold text-white flex items-center gap-2"
                >
                  <UserPlus className="w-4 h-4 text-purple-300" />
                  Invite Users
                </button>

                {isOwner && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenThemeModal();
                    }}
                    className="p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-xs font-semibold text-white flex items-center gap-2"
                  >
                    <Palette className="w-4 h-4 text-pink-300" />
                    Room Theme
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onMinimizeRoom();
                  }}
                  className="p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-xs font-semibold text-white flex items-center gap-2"
                >
                  <LogOut className="w-4 h-4 text-sky-300" />
                  Minimize Room
                </button>
              </div>

              {/* Mic Mode */}
              <div>
                <label className="block text-xs text-purple-200 mb-1.5">Speaker Mic Permission Mode</label>
                <select
                  value={room.micMode}
                  onChange={async (e) => {
                    await updatePartyRoomSettings(room.id, actor, {
                      micMode: e.target.value as PartyRoom['micMode'],
                    });
                    flashNotice('Mic permission mode updated.');
                  }}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#1F1538] border border-white/15 text-xs text-white"
                >
                  <option value="open">Open Seats (Anyone can join unlocked seats)</option>
                  <option value="request">Approval Required (Host/Mods approve requests)</option>
                  <option value="host_only">Host Only (Only host/approved speakers)</option>
                </select>
              </div>

              {/* Room Title, Description & Announcement */}
              <form onSubmit={handleSaveDetails} className="space-y-3 rounded-2xl bg-[#1A132D] border border-white/10 p-3.5">
                {isOwner && (
                  <>
                    <div>
                      <label className="block text-[11px] text-purple-200 mb-1">Room Title</label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={80}
                        value={titleInput}
                        onChange={(e) => setTitleInput(e.target.value)}
                        className="w-full min-h-[38px] px-3 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-purple-200 mb-1">Room Description</label>
                      <textarea
                        rows={2}
                        maxLength={240}
                        value={descInput}
                        onChange={(e) => setDescInput(e.target.value)}
                        placeholder="Tell visitors what this room is about..."
                        className="w-full p-2.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
                      />
                    </div>
                  </>
                )}
                <div>
                  <label className="flex items-center gap-1 text-[11px] text-amber-200 mb-1">
                    <Megaphone className="w-3 h-3" />
                    Pinned Room Announcement
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={announceInput}
                    onChange={(e) => setAnnounceInput(e.target.value)}
                    placeholder="Welcome everyone! Respect all speakers..."
                    className="w-full min-h-[38px] px-3 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full min-h-[38px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-bold text-white disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Room Info'}
                </button>
              </form>

              {/* Safe Exit vs End Room Controls */}
              <div className="rounded-2xl bg-black/35 border border-white/10 p-3.5 space-y-2.5">
                <p className="text-[11px] font-semibold text-purple-200">Session Controls</p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onLeaveWithoutEnding();
                    }}
                    className="flex-1 min-h-[40px] px-3 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Leave (Keep Room Active)
                  </button>
                  {isOwner && !confirmEnd && (
                    <button
                      type="button"
                      onClick={() => setConfirmEnd(true)}
                      className="flex-1 min-h-[40px] px-3 rounded-xl bg-rose-600/25 border border-rose-400/40 text-xs font-semibold text-rose-200 inline-flex items-center justify-center gap-1.5"
                    >
                      <Power className="w-3.5 h-3.5" />
                      End Room for All
                    </button>
                  )}
                </div>

                {isOwner && confirmEnd && (
                  <div className="rounded-xl bg-rose-600/20 border border-rose-400/45 p-3 space-y-2">
                    <p className="text-xs text-rose-100 font-medium">
                      End this party room for every participant and close Cinema &amp; voice seats?
                    </p>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmEnd(false)}
                        className="px-3 py-1.5 rounded-lg bg-white/10 text-xs text-white"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onEndRoomConfirmed();
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-rose-600 text-xs font-bold text-white"
                      >
                        Confirm End Room
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'seats' && (
            <div className="space-y-4">
              {/* Pending Seat Requests */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-amber-200 uppercase tracking-wider">
                  Speaker Requests ({pendingRequests.length})
                </h4>
                {pendingRequests.length === 0 ? (
                  <p className="text-xs text-purple-200/65 bg-white/[0.04] rounded-xl p-3">
                    No pending speaker requests right now.
                  </p>
                ) : (
                  pendingRequests.map((req) => (
                    <div
                      key={req.userId}
                      className="flex items-center justify-between gap-2 rounded-xl bg-[#1A132D] border border-purple-400/25 p-2.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-8 h-8 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-[10px] font-bold text-white">
                          {req.avatarUrl ? (
                            <img src={req.avatarUrl} alt={req.username} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                          ) : (
                            req.username.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">{req.username}</p>
                          <p className="text-[10px] text-purple-200/70">
                            {typeof req.seatIndex === 'number' ? `Requested Seat ${req.seatIndex + 1}` : 'Requested any open seat'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await resolveSeatRequest({
                                roomId: room.id,
                                actor,
                                request: req,
                                seats,
                                approve: true,
                              });
                              flashNotice(`Approved ${req.username} onto speaker seat.`);
                            } catch (err) {
                              flashNotice(err instanceof Error ? err.message : 'Unable to approve request.');
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-[11px] font-bold text-white inline-flex items-center gap-1"
                        >
                          <Check className="w-3 h-3" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void resolveSeatRequest({
                              roomId: room.id,
                              actor,
                              request: req,
                              seats,
                              approve: false,
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-white/10 text-[11px] font-semibold text-rose-200"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* All Seats Management */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-purple-200 uppercase tracking-wider">Manage Seats &amp; Mics</h4>
                {seats.map((seat) => {
                  const isOwnerSeat = seat.seatIndex === 0 && seat.occupantId === room.ownerId;
                  const canModifySeat = isOwner || !isOwnerSeat;
                  return (
                    <div
                      key={seat.seatIndex}
                      className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] border border-white/10 p-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          Seat {seat.seatIndex + 1} · {seat.occupantId ? seat.occupantName : seat.isLocked ? 'Locked' : 'Empty'}
                        </p>
                        <p className="text-[10px] text-purple-200/70">
                          {seat.occupantId
                            ? seat.isMuted
                              ? 'Mic muted'
                              : 'Mic live'
                            : seat.isLocked
                            ? 'Seat locked by host'
                            : 'Open for speakers'}
                        </p>
                      </div>

                      {canModifySeat && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {seat.occupantId ? (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  void controlPartySeatByManager({
                                    roomId: room.id,
                                    actor,
                                    seat,
                                    action: seat.isMuted ? 'unmute' : 'mute',
                                  })
                                }
                                className={`p-1.5 rounded-lg text-white ${
                                  seat.isMuted ? 'bg-rose-600/80' : 'bg-white/10'
                                }`}
                                title={seat.isMuted ? 'Unmute speaker' : 'Mute speaker'}
                              >
                                {seat.isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                              </button>
                              {seat.seatIndex > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void controlPartySeatByManager({
                                      roomId: room.id,
                                      actor,
                                      seat,
                                      action: 'remove',
                                    })
                                  }
                                  className="px-2 py-1 rounded-lg bg-rose-600/25 text-[10px] font-semibold text-rose-200"
                                >
                                  Drop
                                </button>
                              )}
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                void controlPartySeatByManager({
                                  roomId: room.id,
                                  actor,
                                  seat,
                                  action: seat.isLocked ? 'unlock' : 'lock',
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-white/10 text-[10px] font-semibold text-purple-100 inline-flex items-center gap-1"
                            >
                              {seat.isLocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                              {seat.isLocked ? 'Unlock' : 'Lock'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'members' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-purple-200">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />
                  Active Participants ({participants.length})
                </span>
                <span>{moderators.length} Moderators</span>
              </div>

              {participants.map((p) => {
                const isTargetOwner = p.userId === room.ownerId;
                const isTargetMod = modIdSet.has(p.userId);
                const canModerateTarget = !isTargetOwner && p.userId !== actor.uid && (isOwner || !isTargetMod);

                return (
                  <div
                    key={p.userId}
                    className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.04] border border-white/10 p-2.5"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-[10px] font-bold text-white">
                        {p.avatarUrl ? (
                          <img src={p.avatarUrl} alt={p.username} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        ) : (
                          p.username.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{p.username}</p>
                        <p className="text-[10px] text-purple-300/80 uppercase">
                          {isTargetOwner ? 'Host Owner' : isTargetMod ? 'Moderator' : p.role}
                        </p>
                      </div>
                    </div>

                    {canModerateTarget && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isOwner && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void toggleRoomModerator({
                                  roomType: 'party',
                                  roomId: room.id,
                                  actor,
                                  target: p,
                                  makeModerator: !isTargetMod,
                                })
                              }
                              className={`px-2 py-1 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 ${
                                isTargetMod
                                  ? 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
                                  : 'bg-purple-600/25 text-purple-100 border border-purple-400/30'
                              }`}
                              title={isTargetMod ? 'Remove Moderator' : 'Assign Moderator'}
                            >
                              {isTargetMod ? <ShieldAlert className="w-3 h-3" /> : <Shield className="w-3 h-3" />}
                              {isTargetMod ? 'Unmod' : 'Make Mod'}
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await transferPartyOwnership(room.id, actor, p);
                                flashNotice(`Transferred host role to ${p.username}.`);
                              }}
                              className="px-2 py-1 rounded-lg bg-white/10 text-[10px] font-semibold text-amber-200"
                              title="Transfer Host Ownership"
                            >
                              Make Host
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await kickUserFromRoom({
                              roomType: 'party',
                              roomId: room.id,
                              actor,
                              target: p,
                            });
                            flashNotice(`Removed ${p.username} from room.`);
                          }}
                          className="px-2 py-1 rounded-lg bg-rose-600/25 border border-rose-400/30 text-[10px] font-semibold text-rose-200 inline-flex items-center gap-1"
                        >
                          <Ban className="w-3 h-3" />
                          Kick
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'activity' && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-purple-200 inline-flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-sky-300" />
                Recent Room Activity
              </h4>
              {activityEvents.length === 0 ? (
                <p className="text-xs text-purple-200/65 bg-white/[0.04] rounded-xl p-3">
                  No activity recorded yet in this session.
                </p>
              ) : (
                activityEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <p className="text-xs text-purple-100">{ev.detail}</p>
                    <span className="text-[10px] uppercase text-purple-300/70 shrink-0">{ev.action}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
