import React, { useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Ban,
  Flag,
  Gift,
  Lock,
  Mic,
  MicOff,
  Palette,
  Send,
  Unlock,
  UserPlus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { agoraController } from '../lib/agoraService';
import { db } from '../lib/firebase';
import {
  blockUserAccount,
  joinPartyRoomRecord,
  leavePartyRoomRecord,
  postPartyMessage,
  sendRoomInvitation,
  submitModerationReport,
} from '../lib/firestoreService';
import type { GiftItem, PartyRoom, PartySeat, RoomComment, UserProfile } from '../types/xeqi';
import { ActiveGiftBanner, GiftAnimationOverlay } from './GiftEffects';
import { GiftSheetModal } from './GiftSheetModal';
import { ThemeBackdrop } from './ThemeBackdrop';
import { ThemePickerModal } from './ThemePickerModal';

interface PartyRoomScreenProps {
  initialRoom: PartyRoom;
  onExit: () => void;
  onOpenStore: () => void;
}

export const PartyRoomScreen: React.FC<PartyRoomScreenProps> = ({ initialRoom, onExit, onOpenStore }) => {
  const { profile, blockedUsers } = useAuth();
  const [room, setRoom] = useState<PartyRoom>(initialRoom);
  const [seats, setSeats] = useState<PartySeat[]>([]);
  const [messages, setMessages] = useState<RoomComment[]>([]);
  const [msgText, setMsgText] = useState('');
  const [micMuted, setMicMuted] = useState(false);
  const [audioStatus, setAudioStatus] = useState<string>('connecting');
  const [audioNotice, setAudioNotice] = useState('');
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [giftReceiver, setGiftReceiver] = useState<{ uid: string; name: string }>({
    uid: initialRoom.ownerId,
    name: initialRoom.ownerName,
  });
  const [showThemeModal, setShowThemeModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteUsers, setInviteUsers] = useState<UserProfile[]>([]);
  const [invitedIds, setInvitedIds] = useState<string[]>([]);
  const [activeGiftBanner, setActiveGiftBanner] = useState<ActiveGiftBanner | null>(null);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const audioConnectedRef = useRef(false);
  const lastSyncedSpeakRef = useRef<boolean | null>(null);

  const isOwner = profile?.uid === room.ownerId;
  const blockedSet = new Set(blockedUsers.map((b) => b.blockedUserId));
  const mySeat = seats.find((s) => s.occupantId === profile?.uid);
  const canSpeak = isOwner || Boolean(mySeat && mySeat.micGranted);

  useEffect(() => {
    const unsubRoom = onSnapshot(doc(db, 'partyRooms', initialRoom.id), (snap) => {
      if (snap.exists()) {
        const data = snap.data() as PartyRoom;
        setRoom(data);
        if (data.status === 'ended' && !isOwner) {
          onExit();
        }
      }
    });

    const unsubSeats = onSnapshot(
      query(collection(db, 'partyRooms', initialRoom.id, 'seats'), orderBy('seatIndex', 'asc')),
      (snap) => {
        setSeats(snap.docs.map((d) => d.data() as PartySeat));
      }
    );

    const unsubMessages = onSnapshot(
      query(collection(db, 'partyRooms', initialRoom.id, 'messages'), orderBy('createdAt', 'desc'), limit(60)),
      (snap) => {
        setMessages(snap.docs.map((d) => d.data() as RoomComment).reverse());
      }
    );

    return () => {
      unsubRoom();
      unsubSeats();
      unsubMessages();
    };
  }, [initialRoom.id, isOwner, onExit]);

  // Strict Audio Isolation: Join only this party channel and tear down previous channel on switch/unmount
  useEffect(() => {
    if (!profile) return;
    let active = true;
    audioConnectedRef.current = false;
    lastSyncedSpeakRef.current = null;
    void joinPartyRoomRecord(initialRoom.id, profile, isOwner);

    (async () => {
      try {
        setAudioStatus('connecting');
        const result = await agoraController.joinPartyChannel({
          roomId: initialRoom.id,
          channelName: initialRoom.channelName,
          canPublish: isOwner,
          callbacks: {
            onConnectionStateChanged: (st) => {
              if (active && st === 'CONNECTED') setAudioStatus('connected');
            },
            onAutoplayBlocked: () => {
              if (active) setAutoplayBlocked(true);
            },
            onError: (msg) => {
              if (active) {
                setAudioStatus('notice');
                setAudioNotice(msg);
              }
            },
          },
        });
        if (active && result.connected) {
          audioConnectedRef.current = true;
          lastSyncedSpeakRef.current = isOwner;
          setAudioStatus('connected');
        }
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Unable to connect party voice audio.';
        setAudioStatus('notice');
        setAudioNotice(msg);
      }
    })();

    return () => {
      active = false;
      audioConnectedRef.current = false;
      lastSyncedSpeakRef.current = null;
      void agoraController.leaveActiveChannel();
      void leavePartyRoomRecord(initialRoom.id, profile.uid, isOwner);
    };
  }, [initialRoom.id, initialRoom.channelName, isOwner, profile]);

  // Keep Agora publish/audience role strictly synced when seat/micGranted changes remotely (e.g. kicked by host)
  useEffect(() => {
    if (!audioConnectedRef.current) return;
    if (lastSyncedSpeakRef.current === canSpeak) return;
    lastSyncedSpeakRef.current = canSpeak;
    void agoraController.setPartyMicRole(canSpeak).catch((err) => {
      setAudioStatus('notice');
      setAudioNotice(err instanceof Error ? err.message : 'Unable to update microphone permission.');
    });
    if (!canSpeak) {
      setMicMuted(false);
    }
  }, [canSpeak]);

  // Load potential invitees when invite modal opens
  useEffect(() => {
    if (!showInviteModal) return;
    const unsub = onSnapshot(
      query(collection(db, 'profiles'), where('level', '>=', 1), limit(20)),
      (snap) => {
        setInviteUsers(
          snap.docs.map((d) => d.data() as UserProfile).filter((p) => p.uid !== profile?.uid)
        );
      }
    );
    return unsub;
  }, [showInviteModal, profile?.uid]);

  const handleSeatAction = async (seat: PartySeat) => {
    if (!profile) return;
    const seatRef = doc(db, 'partyRooms', room.id, 'seats', String(seat.seatIndex));

    // Occupant leaves or toggles own mic
    if (seat.occupantId === profile.uid) {
      if (isOwner && seat.seatIndex === 0) {
        const nextMuted = !seat.isMuted;
        setMicMuted(nextMuted);
        await agoraController.toggleMicrophone(nextMuted);
        await updateDoc(seatRef, { isMuted: nextMuted, updatedAt: serverTimestamp() });
        return;
      }
      await updateDoc(seatRef, {
        occupantId: '',
        occupantName: '',
        occupantAvatar: '',
        isMuted: false,
        micGranted: false,
        updatedAt: serverTimestamp(),
      });
      if (!isOwner && audioConnectedRef.current) {
        lastSyncedSpeakRef.current = false;
        await agoraController.setPartyMicRole(false);
      }
      return;
    }

    // Empty unlocked seat -> take seat if open mode (vacate any prior seat first)
    if (!seat.occupantId && !seat.isLocked && (isOwner || room.micMode === 'open')) {
      if (mySeat && mySeat.seatIndex !== seat.seatIndex) {
        if (isOwner && mySeat.seatIndex === 0) {
          return;
        }
        await updateDoc(doc(db, 'partyRooms', room.id, 'seats', String(mySeat.seatIndex)), {
          occupantId: '',
          occupantName: '',
          occupantAvatar: '',
          isMuted: false,
          micGranted: false,
          updatedAt: serverTimestamp(),
        });
      }
      await updateDoc(seatRef, {
        occupantId: profile.uid,
        occupantName: profile.username,
        occupantAvatar: profile.avatarUrl || '',
        isMuted: false,
        micGranted: true,
        updatedAt: serverTimestamp(),
      });
      if (audioConnectedRef.current) {
        try {
          lastSyncedSpeakRef.current = true;
          await agoraController.setPartyMicRole(true);
        } catch (err) {
          lastSyncedSpeakRef.current = false;
          setAudioStatus('notice');
          setAudioNotice(err instanceof Error ? err.message : 'Microphone access failed.');
          await updateDoc(seatRef, {
            occupantId: '',
            occupantName: '',
            occupantAvatar: '',
            isMuted: false,
            micGranted: false,
            updatedAt: serverTimestamp(),
          });
        }
      }
      return;
    }

    // Tap occupied speaker -> open gift modal for that speaker
    if (seat.occupantId && seat.occupantId !== profile.uid) {
      setGiftReceiver({ uid: seat.occupantId, name: seat.occupantName || 'Speaker' });
      setShowGiftModal(true);
    }
  };

  const handleOwnerToggleLock = async (seat: PartySeat, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isOwner) return;
    await updateDoc(doc(db, 'partyRooms', room.id, 'seats', String(seat.seatIndex)), {
      isLocked: !seat.isLocked,
      updatedAt: serverTimestamp(),
    });
  };

  const handleOwnerKickSeat = async (seat: PartySeat, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isOwner || seat.seatIndex === 0) return;
    await updateDoc(doc(db, 'partyRooms', room.id, 'seats', String(seat.seatIndex)), {
      occupantId: '',
      occupantName: '',
      occupantAvatar: '',
      isMuted: false,
      micGranted: false,
      updatedAt: serverTimestamp(),
    });
  };

  const handleLeaveOrEnd = async () => {
    await agoraController.leaveActiveChannel();
    if (isOwner) {
      await updateDoc(doc(db, 'partyRooms', room.id), {
        status: 'ended',
        endedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (profile) {
      await leavePartyRoomRecord(room.id, profile.uid, false);
    }
    onExit();
  };

  const handleSendMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !msgText.trim()) return;
    const txt = msgText;
    setMsgText('');
    await postPartyMessage(room.id, profile, txt);
  };

  const handleGiftSent = (gift: GiftItem, quantity: number) => {
    if (!profile) return;
    setActiveGiftBanner({
      id: `${Date.now()}`,
      senderName: profile.username,
      receiverName: giftReceiver.name,
      gift,
      quantity,
    });
    window.setTimeout(() => setActiveGiftBanner(null), 3400);
  };

  return (
    <div className="fixed inset-0 z-40 flex flex-col lg:flex-row overflow-hidden bg-[#0B0618]">
      <GiftAnimationOverlay banner={activeGiftBanner} />

      {/* Party Stage */}
      <div className="relative flex-1 flex flex-col justify-between overflow-hidden">
        <ThemeBackdrop themeId={room.themeId} />

        {/* Header */}
        <div className="relative z-10 flex items-center justify-between gap-3 p-4 border-b border-white/10 bg-black/25 backdrop-blur-md">
          <div className="min-w-0">
            <h2 className="text-base font-display font-bold text-white truncate">{room.name}</h2>
            <p className="text-xs text-purple-200/80">
              {room.category} · Mic Mode: {room.micMode.replace('_', ' ')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/45 border border-white/15 text-xs font-mono tabular-nums text-white">
              <Users className="w-3.5 h-3.5 text-pink-300" />
              {room.memberCount}
            </span>
            <button
              type="button"
              onClick={() => setShowInviteModal(true)}
              className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
              aria-label="Invite users"
            >
              <UserPlus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleLeaveOrEnd}
              className="w-10 h-10 rounded-full bg-black/50 border border-white/15 hover:bg-rose-600 flex items-center justify-center text-white"
              aria-label="Leave party room"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Audio Status Banner if Agora needs env config or autoplay blocked */}
        {audioStatus === 'notice' && (
          <div className="relative z-10 mx-4 mt-3 rounded-xl bg-black/60 border border-amber-400/35 px-3.5 py-2 text-xs text-amber-200">
            {audioNotice}
          </div>
        )}
        {autoplayBlocked && (
          <div className="relative z-10 flex justify-center mx-4 mt-3">
            <button
              type="button"
              onClick={() => {
                agoraController.resumeAudio();
                setAutoplayBlocked(false);
              }}
              className="px-4 py-2 rounded-full bg-gradient-to-r from-purple-600 to-pink-500 text-xs font-semibold text-white shadow-lg inline-flex items-center gap-1.5"
            >
              <Volume2 className="w-4 h-4" />
              Tap to Enable Audio
            </button>
          </div>
        )}

        {/* Voice Seat Grid */}
        <div className="relative z-10 flex-1 overflow-y-auto p-4 sm:p-6 flex items-center justify-center">
          <div className="w-full max-w-2xl grid grid-cols-4 gap-3 sm:gap-5">
            {seats.map((seat) => {
              const occupied = Boolean(seat.occupantId);
              return (
                <div key={seat.seatIndex} className="flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleSeatAction(seat)}
                    className={`relative w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 flex items-center justify-center transition-all ${
                      occupied
                        ? 'border-pink-400 bg-gradient-to-tr from-purple-600/40 to-pink-500/40 shadow-lg'
                        : seat.isLocked
                        ? 'border-white/15 bg-black/45 text-purple-300/60'
                        : 'border-dashed border-white/30 bg-white/[0.06] hover:bg-white/[0.12] text-purple-200'
                    }`}
                  >
                    {occupied ? (
                      seat.occupantAvatar ? (
                        <img
                          src={seat.occupantAvatar}
                          alt={seat.occupantName || 'Speaker'}
                          referrerPolicy="no-referrer"
                          className="w-full h-full rounded-full object-cover"
                        />
                      ) : (
                        <span className="text-lg font-display font-bold text-white">
                          {(seat.occupantName || 'U').slice(0, 2).toUpperCase()}
                        </span>
                      )
                    ) : seat.isLocked ? (
                      <Lock className="w-5 h-5" />
                    ) : (
                      <Mic className="w-5 h-5" />
                    )}

                    {occupied && (
                      <span
                        className={`absolute -bottom-1 -right-1 w-6 h-6 rounded-full flex items-center justify-center border border-white/20 ${
                          seat.isMuted ? 'bg-rose-600 text-white' : 'bg-emerald-500 text-white'
                        }`}
                      >
                        {seat.isMuted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                      </span>
                    )}
                  </button>

                  <span className="text-[11px] font-medium text-white truncate max-w-[78px]">
                    {occupied ? seat.occupantName : `Seat ${seat.seatIndex + 1}`}
                  </span>

                  {isOwner && seat.seatIndex > 0 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => void handleOwnerToggleLock(seat, e)}
                        className="p-1 rounded bg-black/40 text-purple-200 hover:text-white"
                        aria-label={seat.isLocked ? 'Unlock seat' : 'Lock seat'}
                      >
                        {seat.isLocked ? <Unlock className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                      </button>
                      {occupied && (
                        <button
                          type="button"
                          onClick={(e) => void handleOwnerKickSeat(seat, e)}
                          className="p-1 rounded bg-black/40 text-rose-300 hover:text-rose-200"
                          aria-label="Remove from seat"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom Controls */}
        <div className="relative z-10 p-4 border-t border-white/10 bg-black/35 backdrop-blur-md flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {canSpeak && (
              <button
                type="button"
                onClick={async () => {
                  const next = !micMuted;
                  setMicMuted(next);
                  await agoraController.toggleMicrophone(next);
                  if (mySeat) {
                    await updateDoc(doc(db, 'partyRooms', room.id, 'seats', String(mySeat.seatIndex)), {
                      isMuted: next,
                      updatedAt: serverTimestamp(),
                    });
                  }
                }}
                className={`min-h-[44px] px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 border ${
                  micMuted ? 'bg-rose-600 border-rose-400 text-white' : 'bg-white/15 border-white/25 text-white'
                }`}
              >
                {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                {micMuted ? 'Unmute' : 'Mic On'}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setGiftReceiver({ uid: room.ownerId, name: room.ownerName });
                setShowGiftModal(true);
              }}
              className="min-h-[44px] px-4 rounded-full bg-gradient-to-r from-pink-500 to-purple-600 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <Gift className="w-4 h-4" />
              Gift
            </button>
          </div>

          <div className="flex items-center gap-2">
            {isOwner && (
              <>
                <select
                  value={room.micMode}
                  onChange={async (e) => {
                    await updateDoc(doc(db, 'partyRooms', room.id), {
                      micMode: e.target.value,
                      updatedAt: serverTimestamp(),
                    });
                  }}
                  className="min-h-[40px] px-2.5 rounded-xl bg-black/55 border border-white/20 text-xs text-white"
                >
                  <option value="open">Open Mic</option>
                  <option value="request">Approval Only</option>
                  <option value="host_only">Host Only</option>
                </select>
                <button
                  type="button"
                  onClick={() => setShowThemeModal(true)}
                  className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center text-white"
                  aria-label="Room theme"
                >
                  <Palette className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleLeaveOrEnd}
                  className="min-h-[40px] px-3.5 rounded-full bg-rose-600 text-xs font-semibold text-white"
                >
                  End Room
                </button>
              </>
            )}

            {!isOwner && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    if (!profile) return;
                    await submitModerationReport({
                      reporterId: profile.uid,
                      targetType: 'partyRoom',
                      targetUserId: room.ownerId,
                      targetRoomId: room.id,
                      reason: 'Abusive party room behavior',
                    });
                  }}
                  className="w-10 h-10 rounded-full bg-white/10 text-amber-300 flex items-center justify-center"
                  aria-label="Report room"
                >
                  <Flag className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!profile) return;
                    await blockUserAccount(profile.uid, room.ownerId, room.ownerName);
                    onExit();
                  }}
                  className="w-10 h-10 rounded-full bg-white/10 text-rose-300 flex items-center justify-center"
                  aria-label="Block owner"
                >
                  <Ban className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Party Chat */}
      <div className="h-64 lg:h-full lg:w-96 bg-[#130826] border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col">
        <div className="px-4 py-3 border-b border-white/10 text-xs font-semibold text-purple-100">
          Party Chat
        </div>
        <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
          {messages
            .filter((m) => !blockedSet.has(m.userId))
            .map((m) => (
              <div
                key={m.id}
                className={`rounded-2xl px-3 py-2 text-xs ${
                  m.type === 'gift' ? 'bg-pink-500/20 border border-pink-400/30' : 'bg-white/[0.06]'
                }`}
              >
                <span className="font-semibold text-pink-300 mr-1.5">{m.username}</span>
                <span className="text-white/95 break-words">{m.text}</span>
              </div>
            ))}
        </div>
        <form onSubmit={handleSendMsg} className="p-3 border-t border-white/10 flex items-center gap-2">
          <input
            type="text"
            maxLength={300}
            value={msgText}
            onChange={(e) => setMsgText(e.target.value)}
            placeholder="Message party..."
            className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-black/35 border border-white/15 text-xs text-white focus:outline-none focus:border-pink-400"
          />
          <button
            type="submit"
            className="w-11 h-11 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 text-white flex items-center justify-center"
            aria-label="Send message"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>

      <GiftSheetModal
        open={showGiftModal}
        onClose={() => setShowGiftModal(false)}
        receiverId={giftReceiver.uid}
        receiverName={giftReceiver.name}
        roomId={room.id}
        roomType="party"
        onGiftSent={handleGiftSent}
        onOpenStore={() => {
          setShowGiftModal(false);
          onOpenStore();
        }}
      />

      <ThemePickerModal
        open={showThemeModal}
        onClose={() => setShowThemeModal(false)}
        roomId={room.id}
        roomType="party"
        currentThemeId={room.themeId}
      />

      {showInviteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-w-sm w-full rounded-3xl bg-[#160B2E] border border-white/15 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-white">Invite to Party</h3>
              <button
                type="button"
                onClick={() => setShowInviteModal(false)}
                className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto space-y-2">
              {inviteUsers.map((u) => {
                const sent = invitedIds.includes(u.uid);
                return (
                  <div key={u.uid} className="flex items-center justify-between p-2.5 rounded-xl bg-white/[0.05]">
                    <span className="text-xs font-medium text-white truncate">{u.username}</span>
                    <button
                      type="button"
                      disabled={sent}
                      onClick={async () => {
                        if (!profile) return;
                        await sendRoomInvitation({
                          sender: profile,
                          recipientId: u.uid,
                          roomId: room.id,
                          roomName: room.name,
                          roomType: 'party',
                        });
                        setInvitedIds((prev) => [...prev, u.uid]);
                      }}
                      className="px-3 py-1 rounded-lg bg-pink-500 text-xs font-semibold text-white disabled:bg-white/15"
                    >
                      {sent ? 'Invited' : 'Invite'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
