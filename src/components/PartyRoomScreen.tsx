import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Check,
  Crown,
  Gift,
  Hand,
  Heart,
  Lock,
  Megaphone,
  Mic,
  MicOff,
  Minimize2,
  Music,
  Send,
  Share2,
  Shield,
  SlidersHorizontal,
  Smile,
  Unlock,
  User,
  UserPlus,
  Volume2,
  X,
  Youtube,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { agoraController } from '../lib/agoraService';
import { db, formatUserFriendlyError } from '../lib/firebase';
import {
  cancelPartySeatRequest,
  endPartyRoom,
  joinPartyRoomRecord,
  leavePartyRoomRecord,
  postPartyMessage,
  requestPartySeat,
  sendRoomInvitation,
  setPartyCinemaState,
  toggleFollowUser,
} from '../lib/firestoreService';
import type {
  CinemaState,
  GiftItem,
  PartyRoom,
  PartySeat,
  RoomActivityEvent,
  RoomComment,
  RoomModerator,
  RoomParticipant,
  SeatRequest,
  UserProfile,
} from '../types/xeqi';
import { ActiveGiftBanner, GiftAnimationOverlay } from './GiftEffects';
import { GiftSheetModal } from './GiftSheetModal';
import { RoomHostControlPanel } from './RoomHostControlPanel';
import { RoomUserControlPanel } from './RoomUserControlPanel';
import { ThemeBackdrop } from './ThemeBackdrop';
import { ThemePickerModal } from './ThemePickerModal';
import { YouTubeCinemaPanel, YouTubeCinemaUrlModal } from './YouTubeCinemaPanel';

export interface PartyRoomEndedSummary {
  reason: 'host_ended' | 'removed' | 'left';
  roomTitle: string;
  hostName: string;
  hostAvatar?: string;
  durationLabel: string;
  participantCount: number;
}

export interface PartyRoomStateSnapshot {
  title: string;
  hostName: string;
  avatarUrl?: string;
  count: number;
  isOwnerOrHost: boolean;
  canControlMic: boolean;
  micMuted: boolean;
  cinemaActive: boolean;
}

export interface PartyRoomControlHandle {
  leave: () => void;
  end: () => void;
  toggleMic: () => void;
}

interface PartyRoomScreenProps {
  initialRoom: PartyRoom;
  isMinimized?: boolean;
  onMinimize?: () => void;
  onStateSync?: (snapshot: PartyRoomStateSnapshot) => void;
  controlHandleRef?: React.MutableRefObject<PartyRoomControlHandle | null>;
  onEndedSummary?: (summary: PartyRoomEndedSummary) => void;
  onExit: () => void;
  onOpenStore: () => void;
}

interface JoinLeaveBanner {
  id: string;
  type: 'join' | 'leave';
  username: string;
  avatarUrl?: string;
}

const QUICK_EMOJIS = ['🎵', '🔥', '💖', '👏', '😂', '✨'] as const;

function formatElapsedDuration(startMs: number): string {
  const sec = Math.max(1, Math.floor((Date.now() - startMs) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m >= 60
    ? `${Math.floor(m / 60)}h ${m % 60}m`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const PartyRoomScreen: React.FC<PartyRoomScreenProps> = ({
  initialRoom,
  isMinimized = false,
  onMinimize,
  onStateSync,
  controlHandleRef,
  onEndedSummary,
  onExit,
  onOpenStore,
}) => {
  const { profile, followingIds, blockedUsers } = useAuth();
  const [room, setRoom] = useState<PartyRoom>(initialRoom);
  const [ownerProfile, setOwnerProfile] = useState<UserProfile | null>(null);
  const [seats, setSeats] = useState<PartySeat[]>([]);
  const [messages, setMessages] = useState<RoomComment[]>([]);
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [moderators, setModerators] = useState<RoomModerator[]>([]);
  const [seatRequests, setSeatRequests] = useState<SeatRequest[]>([]);
  const [activityEvents, setActivityEvents] = useState<RoomActivityEvent[]>([]);
  const [cinemaState, setCinemaState] = useState<CinemaState | null>(null);
  const [cinemaFullscreen, setCinemaFullscreen] = useState(false);

  const [msgText, setMsgText] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [audioStatus, setAudioStatus] = useState<string>('connecting');
  const [audioNotice, setAudioNotice] = useState('');
  const [entryError, setEntryError] = useState('');
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [giftReceiver, setGiftReceiver] = useState<{ uid: string; name: string }>({
    uid: initialRoom.ownerId,
    name: initialRoom.ownerName,
  });
  const [showThemeModal, setShowThemeModal] = useState(false);
  const [showHostPanel, setShowHostPanel] = useState(false);
  const [showUserPanel, setShowUserPanel] = useState(false);
  const [showCinemaModal, setShowCinemaModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteUsers, setInviteUsers] = useState<UserProfile[]>([]);
  const [invitedIds, setInvitedIds] = useState<string[]>([]);
  const [activeGiftBanner, setActiveGiftBanner] = useState<ActiveGiftBanner | null>(null);
  const [floatingHearts, setFloatingHearts] = useState<number[]>([]);
  const [shareCopied, setShareCopied] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [presenceToast, setPresenceToast] = useState<JoinLeaveBanner | null>(null);

  const audioConnectedRef = useRef(false);
  const lastSyncedSpeakRef = useRef<boolean | null>(null);
  const lastRemoteMuteRef = useRef<boolean | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const enteredAtMsRef = useRef<number>(Date.now());
  const seenPresenceIdsRef = useRef<Set<string>>(new Set());
  const lastPresenceByUserRef = useRef<Map<string, number>>(new Map());
  const endingHandledRef = useRef(false);

  const isOwner = profile?.uid === room.ownerId;
  const isModerator = Boolean(profile && moderators.some((m) => m.userId === profile.uid));
  const isHostOrMod = isOwner || isModerator;
  const isFollowing = followingIds.includes(room.ownerId);
  const blockedSet = useMemo(() => new Set(blockedUsers.map((b) => b.blockedUserId)), [blockedUsers]);
  const mySeat = seats.find((s) => s.occupantId === profile?.uid);
  const mySeatRequest = seatRequests.find((r) => r.userId === profile?.uid);
  const canSpeak = isOwner || Boolean(mySeat && mySeat.micGranted);
  const cinemaActive = Boolean(cinemaState?.enabled && cinemaState.videoId);

  const hostSeat = seats.find((s) => s.seatIndex === 0);
  const guestSeats = seats.filter((s) => s.seatIndex > 0);
  const pendingRequestCount = seatRequests.filter((r) => r.status === 'pending').length;

  const triggerEnded = useCallback(
    (reason: 'host_ended' | 'removed' | 'left') => {
      if (endingHandledRef.current) return;
      endingHandledRef.current = true;
      void agoraController.leaveActiveChannel();
      if (onEndedSummary) {
        onEndedSummary({
          reason,
          roomTitle: room.name,
          hostName: room.ownerName,
          hostAvatar: room.ownerAvatar,
          durationLabel: formatElapsedDuration(enteredAtMsRef.current),
          participantCount: Math.max(room.memberCount || 0, participants.length || 1),
        });
      } else {
        onExit();
      }
    },
    [onEndedSummary, onExit, participants.length, room.memberCount, room.name, room.ownerAvatar, room.ownerName]
  );

  // Sync live state with minimized overlay in App.tsx
  useEffect(() => {
    onStateSync?.({
      title: room.name,
      hostName: room.ownerName,
      avatarUrl: room.ownerAvatar,
      count: Math.max(room.memberCount || 0, participants.length || 1),
      isOwnerOrHost: isOwner,
      canControlMic: canSpeak,
      micMuted,
      cinemaActive,
    });
  }, [
    canSpeak,
    cinemaActive,
    isOwner,
    micMuted,
    onStateSync,
    participants.length,
    room.memberCount,
    room.name,
    room.ownerAvatar,
    room.ownerName,
  ]);

  // Real-time room, seats, messages, participants, moderators, seat requests, cinema, kicked status
  useEffect(() => {
    const unsubRoom = onSnapshot(doc(db, 'partyRooms', initialRoom.id), (snap) => {
      if (snap.exists()) {
        const data = snap.data() as PartyRoom;
        setRoom(data);
        if (data.status === 'ended') {
          triggerEnded('host_ended');
        }
      }
    });

    const unsubOwner = onSnapshot(doc(db, 'profiles', initialRoom.ownerId), (snap) => {
      if (snap.exists()) {
        setOwnerProfile(snap.data() as UserProfile);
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
        const ordered = snap.docs.map((d) => d.data() as RoomComment).reverse();
        setMessages(ordered);

        // Deduplicated real-time Join & Leave toast notifications
        for (const msg of ordered) {
          if (msg.type !== 'join' && msg.type !== 'leave') continue;
          if (seenPresenceIdsRef.current.has(msg.id)) continue;
          const createdMs = msg.createdAt?.toMillis?.() ?? Date.now();
          if (createdMs < enteredAtMsRef.current - 2500) {
            seenPresenceIdsRef.current.add(msg.id);
            continue;
          }
          seenPresenceIdsRef.current.add(msg.id);
          const dedupeKey = `${msg.type}:${msg.userId}`;
          const lastAt = lastPresenceByUserRef.current.get(dedupeKey) || 0;
          if (Date.now() - lastAt < 4000) continue;
          lastPresenceByUserRef.current.set(dedupeKey, Date.now());

          setPresenceToast({
            id: msg.id,
            type: msg.type,
            username: msg.username,
            avatarUrl: msg.userAvatar,
          });
          window.setTimeout(() => {
            setPresenceToast((cur) => (cur?.id === msg.id ? null : cur));
          }, 3200);
        }
      }
    );

    const unsubParticipants = onSnapshot(
      query(collection(db, 'partyRooms', initialRoom.id, 'participants'), limit(60)),
      (snap) => {
        setParticipants(snap.docs.map((d) => d.data() as RoomParticipant));
      }
    );

    const unsubMods = onSnapshot(
      query(collection(db, 'partyRooms', initialRoom.id, 'moderators'), limit(30)),
      (snap) => {
        setModerators(snap.docs.map((d) => d.data() as RoomModerator));
      }
    );

    const unsubRequests = onSnapshot(
      query(collection(db, 'partyRooms', initialRoom.id, 'seatRequests'), limit(30)),
      (snap) => {
        setSeatRequests(snap.docs.map((d) => d.data() as SeatRequest));
      }
    );

    const unsubCinema = onSnapshot(doc(db, 'partyRooms', initialRoom.id, 'cinema', 'state'), (snap) => {
      if (snap.exists()) {
        setCinemaState(snap.data() as CinemaState);
      } else {
        setCinemaState(null);
      }
    });

    return () => {
      unsubRoom();
      unsubOwner();
      unsubSeats();
      unsubMessages();
      unsubParticipants();
      unsubMods();
      unsubRequests();
      unsubCinema();
    };
  }, [initialRoom.id, initialRoom.ownerId, triggerEnded]);

  // Listen to kick status for current user
  useEffect(() => {
    if (!profile) return;
    const unsubKick = onSnapshot(doc(db, 'partyRooms', initialRoom.id, 'kicked', profile.uid), (snap) => {
      if (snap.exists() && !isOwner) {
        triggerEnded('removed');
      }
    });
    return unsubKick;
  }, [initialRoom.id, isOwner, profile, triggerEnded]);

  // Activity stream (Owner & Moderators only per security rules)
  useEffect(() => {
    if (!isHostOrMod) return;
    const unsubAct = onSnapshot(
      query(collection(db, 'partyRooms', initialRoom.id, 'activity'), orderBy('createdAt', 'desc'), limit(40)),
      (snap) => {
        setActivityEvents(snap.docs.map((d) => d.data() as RoomActivityEvent));
      },
      () => {
        // Ignore if role just changed
      }
    );
    return unsubAct;
  }, [initialRoom.id, isHostOrMod]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  // Strict Audio Isolation: Join only this party channel and tear down previous channel on switch/unmount
  useEffect(() => {
    if (!profile) return;
    let active = true;
    audioConnectedRef.current = false;
    lastSyncedSpeakRef.current = null;
    setEntryError('');

    void (async () => {
      try {
        await joinPartyRoomRecord(initialRoom.id, profile, isOwner);
        if (!active) return;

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
          lastSyncedSpeakRef.current = !result.micUnavailableReason && isOwner;
          if (result.micUnavailableReason) {
            setAudioStatus('notice');
            setAudioNotice(result.micUnavailableReason);
            if (isOwner) setMicMuted(true);
          } else {
            setAudioStatus('connected');
          }
        }
      } catch (err) {
        if (!active) return;
        const msg = formatUserFriendlyError(err, 'Unable to connect party voice audio.');
        if (msg.includes('removed') || msg.includes('locked') || msg.includes('ended')) {
          setEntryError(msg);
        } else {
          setAudioStatus('notice');
          setAudioNotice(msg);
        }
      }
    })();

    const handlePageHide = () => {
      if (!isOwner && profile) {
        void leavePartyRoomRecord(initialRoom.id, profile.uid, false, {
          username: profile.username,
          avatarUrl: profile.avatarUrl,
        });
      }
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      active = false;
      window.removeEventListener('pagehide', handlePageHide);
      audioConnectedRef.current = false;
      lastSyncedSpeakRef.current = null;
      void agoraController.leaveActiveChannel();
      void leavePartyRoomRecord(initialRoom.id, profile.uid, isOwner, {
        username: profile.username,
        avatarUrl: profile.avatarUrl,
      });
    };
  }, [initialRoom.id, initialRoom.channelName, isOwner, profile]);

  // Keep Agora publish/audience role strictly synced when seat/micGranted or host seat mute changes remotely
  useEffect(() => {
    if (!audioConnectedRef.current) return;
    if (lastSyncedSpeakRef.current !== canSpeak) {
      lastSyncedSpeakRef.current = canSpeak;
      void agoraController.setPartyMicRole(canSpeak).catch((err) => {
        setAudioStatus('notice');
        setAudioNotice(err instanceof Error ? err.message : 'Unable to update microphone permission.');
      });
      if (!canSpeak) {
        lastRemoteMuteRef.current = false;
        setMicMuted(false);
      }
    }
  }, [canSpeak]);

  // Sync local mic mute only when Firestore seat mute state changes remotely
  const mySeatIndex = mySeat?.seatIndex;
  const mySeatRemoteMuted = mySeat?.isMuted;
  useEffect(() => {
    if (typeof mySeatIndex !== 'number' || typeof mySeatRemoteMuted !== 'boolean') {
      lastRemoteMuteRef.current = null;
      return;
    }
    if (lastRemoteMuteRef.current === mySeatRemoteMuted) return;
    lastRemoteMuteRef.current = mySeatRemoteMuted;
    setMicMuted(mySeatRemoteMuted);
    void agoraController.toggleMicrophone(mySeatRemoteMuted).catch(() => {
      // Ignore if track isn't published yet
    });
  }, [mySeatIndex, mySeatRemoteMuted]);

  // Load potential invitees when invite modal opens
  useEffect(() => {
    if (!showInviteModal) return;
    const unsub = onSnapshot(
      query(collection(db, 'profiles'), where('level', '>=', 1), limit(20)),
      (snap) => {
        setInviteUsers(snap.docs.map((d) => d.data() as UserProfile).filter((p) => p.uid !== profile?.uid));
      }
    );
    return unsub;
  }, [showInviteModal, profile?.uid]);

  const handleToggleMyMic = useCallback(async () => {
    const next = !micMuted;
    lastRemoteMuteRef.current = next;
    setMicMuted(next);
    try {
      await agoraController.toggleMicrophone(next);
      if (mySeat) {
        await updateDoc(doc(db, 'partyRooms', room.id, 'seats', String(mySeat.seatIndex)), {
          isMuted: next,
          updatedAt: serverTimestamp(),
        });
      }
      if (!next) {
        setAudioStatus('connected');
        setAudioNotice('');
      }
    } catch (err) {
      lastRemoteMuteRef.current = !next;
      setMicMuted(!next);
      setAudioStatus('notice');
      setAudioNotice(formatUserFriendlyError(err, 'Microphone access failed. Check browser mic permissions.'));
    }
  }, [micMuted, mySeat, room.id]);

  const handleLeaveMySeat = async () => {
    if (!mySeat) return;
    if (isOwner && mySeat.seatIndex === 0) return;
    await updateDoc(doc(db, 'partyRooms', room.id, 'seats', String(mySeat.seatIndex)), {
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
  };

  const handleSeatAction = async (seat: PartySeat) => {
    if (!profile) return;
    const seatRef = doc(db, 'partyRooms', room.id, 'seats', String(seat.seatIndex));

    // Occupant taps own seat -> mute/unmute if owner seat 0, otherwise step off
    if (seat.occupantId === profile.uid) {
      if (isOwner && seat.seatIndex === 0) {
        await handleToggleMyMic();
        return;
      }
      await handleLeaveMySeat();
      return;
    }

    // Empty unlocked seat -> take seat if open mode (or host/mod)
    if (!seat.occupantId && !seat.isLocked && (isHostOrMod || room.micMode === 'open')) {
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
          setAudioNotice(formatUserFriendlyError(err, 'Microphone access failed.'));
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

    // Empty unlocked seat in 'request' mode -> submit seat request for that seat
    if (!seat.occupantId && !seat.isLocked && !isHostOrMod && room.micMode === 'request') {
      await requestPartySeat(room.id, profile, seat.seatIndex);
      setAudioNotice(`Requested Seat ${seat.seatIndex + 1}. Waiting for host approval.`);
      setAudioStatus('notice');
      window.setTimeout(() => setAudioStatus('connected'), 3000);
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
    if (!isHostOrMod) return;
    await updateDoc(doc(db, 'partyRooms', room.id, 'seats', String(seat.seatIndex)), {
      isLocked: !seat.isLocked,
      updatedAt: serverTimestamp(),
    });
  };

  const handleOwnerKickSeat = async (seat: PartySeat, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isHostOrMod || seat.seatIndex === 0) return;
    await updateDoc(doc(db, 'partyRooms', room.id, 'seats', String(seat.seatIndex)), {
      occupantId: '',
      occupantName: '',
      occupantAvatar: '',
      isMuted: false,
      micGranted: false,
      updatedAt: serverTimestamp(),
    });
  };

  const handleLeaveWithoutEnding = useCallback(async () => {
    await agoraController.leaveActiveChannel();
    if (profile) {
      await leavePartyRoomRecord(room.id, profile.uid, isOwner, {
        allowOwnerStepOut: true,
        username: profile.username,
        avatarUrl: profile.avatarUrl,
      });
    }
    onExit();
  }, [isOwner, onExit, profile, room.id]);

  const handleEndRoomForAll = useCallback(async () => {
    if (!profile || !isOwner) return;
    await agoraController.leaveActiveChannel();
    await endPartyRoom(room.id, profile);
    triggerEnded('host_ended');
  }, [isOwner, profile, room.id, triggerEnded]);

  useEffect(() => {
    if (!controlHandleRef) return;
    controlHandleRef.current = {
      leave: () => void handleLeaveWithoutEnding(),
      end: () => void handleEndRoomForAll(),
      toggleMic: () => void handleToggleMyMic(),
    };
    return () => {
      controlHandleRef.current = null;
    };
  }, [controlHandleRef, handleEndRoomForAll, handleLeaveWithoutEnding, handleToggleMyMic]);

  const handleSendMsg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !msgText.trim()) return;
    if (room.chatEnabled === false && !isHostOrMod) return;
    const txt = msgText;
    setMsgText('');
    setShowEmojiPicker(false);
    await postPartyMessage(room.id, profile, txt);
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/?party=${room.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const handleGiftSent = (gift: GiftItem, quantity: number) => {
    if (!profile) return;
    setActiveGiftBanner({
      id: `${Date.now()}`,
      senderName: profile.username,
      senderAvatar: profile.avatarUrl,
      receiverName: giftReceiver.name,
      gift,
      quantity,
    });
    const ms = Math.round(
      (gift.animationDurationSec || (gift.giftType === 'fullscreen' || gift.animationType === 'fullscreen' ? 4.2 : 3.4)) * 1000
    );
    window.setTimeout(() => setActiveGiftBanner(null), ms);
  };

  const handleStopCinema = async () => {
    if (!profile) return;
    await setPartyCinemaState({
      roomId: room.id,
      actor: profile,
      state: {
        enabled: false,
        videoId: '',
        title: '',
        status: 'ended',
        positionSec: 0,
        playbackUpdatedAtMs: Date.now(),
        allowModeratorControl: cinemaState?.allowModeratorControl ?? false,
      },
      announceText: 'ended YouTube Cinema Mode',
    });
  };

  if (entryError) {
    return (
      <div className="fixed inset-0 z-50 bg-[#080511] flex items-center justify-center p-4">
        <div className="max-w-sm w-full rounded-3xl bg-[#140F22] border border-rose-400/35 p-6 text-center space-y-4">
          <Lock className="w-10 h-10 text-rose-400 mx-auto" />
          <h3 className="text-base font-display font-bold text-white">Cannot Enter Party Room</h3>
          <p className="text-xs text-purple-200/80">{entryError}</p>
          <button
            type="button"
            onClick={onExit}
            className="w-full min-h-[42px] rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-bold text-white"
          >
            Back to Party Rooms
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`fixed inset-0 z-40 flex flex-col overflow-hidden bg-[#080511] transition-opacity ${
        isMinimized ? 'pointer-events-none opacity-0 invisible' : 'opacity-100 visible'
      }`}
      aria-hidden={isMinimized}
    >
      <GiftAnimationOverlay banner={activeGiftBanner} />

      {/* Party Stage Container matching Reference Middle Screen */}
      <div className="relative flex-1 flex flex-col justify-between overflow-hidden max-w-3xl w-full mx-auto lg:my-2 lg:rounded-3xl lg:border lg:border-purple-500/25 lg:shadow-[0_0_50px_rgba(139,92,246,0.2)]">
        <ThemeBackdrop themeId={room.themeId} />

        {/* Real-time Join & Leave Notification Toast */}
        {presenceToast && (
          <div className="pointer-events-none fixed top-20 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-full bg-[#191130]/95 border border-purple-400/45 shadow-[0_6px_24px_rgba(139,92,246,0.45)] flex items-center gap-2 max-w-[88vw]">
            <div className="w-5 h-5 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-[9px] font-bold text-white">
              {presenceToast.avatarUrl ? (
                <img
                  src={presenceToast.avatarUrl}
                  alt={presenceToast.username}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                presenceToast.username.slice(0, 1).toUpperCase()
              )}
            </div>
            <span className="text-[11px] font-semibold text-white truncate">
              {presenceToast.username}{' '}
              <span className={presenceToast.type === 'join' ? 'text-emerald-300' : 'text-amber-300'}>
                {presenceToast.type === 'join' ? 'joined the room' : 'left the room'}
              </span>
            </span>
          </div>
        )}

        {/* Header */}
        <div className="relative z-10 px-3.5 pt-3 pb-2 space-y-2 bg-gradient-to-b from-black/80 via-black/40 to-transparent">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 bg-black/45 backdrop-blur-md border border-white/15 rounded-full py-1 pl-1 pr-1.5">
              <div className="w-9 h-9 rounded-full bg-purple-700 overflow-hidden shrink-0 border border-purple-400/50 flex items-center justify-center text-xs font-bold text-white">
                {room.ownerAvatar ? (
                  <img
                    src={room.ownerAvatar}
                    alt={room.ownerName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  room.ownerName.slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="min-w-0 pr-1">
                <p className="text-xs font-bold text-white truncate max-w-[110px] sm:max-w-[180px] flex items-center gap-1">
                  {room.isLocked && <Lock className="w-3 h-3 text-amber-300 shrink-0" />}
                  <span className="truncate">{room.name}</span>
                </p>
                <p className="text-[10px] font-mono text-purple-200/75 truncate">ID: {room.id.slice(-6)}</p>
              </div>
              {!isOwner && profile && (
                <button
                  type="button"
                  onClick={() => toggleFollowUser(profile, { uid: room.ownerId, username: room.ownerName }, isFollowing)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 transition-colors ${
                    isFollowing
                      ? 'bg-white/15 text-white'
                      : 'bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white shadow-[0_0_12px_rgba(139,92,246,0.5)]'
                  }`}
                >
                  {isFollowing ? 'Following' : '+ Follow'}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/50 border border-white/15 text-xs font-mono tabular-nums text-white">
                <User className="w-3.5 h-3.5 text-purple-200" />
                {Math.max(room.memberCount, participants.length)}
              </span>

              {onMinimize && (
                <button
                  type="button"
                  onClick={onMinimize}
                  className="w-9 h-9 rounded-full bg-black/50 border border-white/15 hover:bg-purple-600/70 flex items-center justify-center text-white transition-colors"
                  aria-label="Minimize party room"
                  title="Minimize Room"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => (isOwner ? setShowHostPanel(true) : void handleLeaveWithoutEnding())}
                className="w-9 h-9 rounded-full bg-black/50 border border-white/15 hover:bg-rose-600/80 flex items-center justify-center text-white transition-colors"
                aria-label={isOwner ? 'Host exit options' : 'Leave party room'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Badges Row + YouTube Cinema Trigger + Control Panel Buttons */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#FDE68A] to-[#D97706] text-[10px] font-extrabold text-slate-950 uppercase">
                <Crown className="w-3 h-3" />
                {ownerProfile?.vipTier && ownerProfile.vipTier !== 'none' ? ownerProfile.vipTier : 'VIP'}
              </span>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-[10px] font-bold text-white font-mono">
                Lv.{ownerProfile?.level || 1}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#1C122E]/90 border border-purple-400/35 text-[10px] font-semibold text-purple-100">
                <Music className="w-3 h-3 text-purple-300" />
                {room.category}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Clearly Visible YouTube Cinema Mode Button */}
              <button
                type="button"
                onClick={() => {
                  if (isOwner || (isModerator && (cinemaState?.allowModeratorControl ?? true))) {
                    setShowCinemaModal(true);
                  } else {
                    setShowUserPanel(true);
                  }
                }}
                className={`h-8 px-2.5 rounded-full border text-[11px] font-bold inline-flex items-center gap-1 transition-colors ${
                  cinemaActive
                    ? 'bg-rose-600 border-rose-300 text-white shadow-[0_0_12px_rgba(225,29,72,0.5)]'
                    : 'bg-black/55 border-white/20 text-white hover:border-rose-400/60'
                }`}
                aria-label="YouTube Cinema Mode"
                title="YouTube Cinema Mode"
              >
                <Youtube className="w-3.5 h-3.5 text-rose-300" />
                <span className="hidden sm:inline">{cinemaActive ? 'Cinema On' : 'YouTube'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowInviteModal(true)}
                className="w-8 h-8 rounded-full bg-black/50 border border-white/15 flex items-center justify-center text-white"
                aria-label="Invite users"
              >
                <UserPlus className="w-3.5 h-3.5" />
              </button>

              {isHostOrMod ? (
                <button
                  type="button"
                  onClick={() => setShowHostPanel(true)}
                  className="relative h-8 px-2.5 rounded-full bg-gradient-to-r from-[#8B5CF6]/80 to-[#6D28D9]/80 border border-purple-300/40 flex items-center gap-1 text-[11px] font-bold text-white"
                  aria-label="Host controls"
                >
                  <Shield className="w-3.5 h-3.5 text-amber-300" />
                  <span>{isOwner ? 'Host' : 'Mod'}</span>
                  {pendingRequestCount > 0 && (
                    <span className="min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-[9px] font-mono font-bold flex items-center justify-center">
                      {pendingRequestCount}
                    </span>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowUserPanel(true)}
                  className="w-8 h-8 rounded-full bg-black/50 border border-white/15 flex items-center justify-center text-white"
                  aria-label="Room controls and info"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {room.announcement && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 px-3 py-1.5 text-[11px] text-amber-100 flex items-center gap-1.5">
              <Megaphone className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="truncate">{room.announcement}</span>
            </div>
          )}
        </div>

        {/* Audio Status Banner if needed */}
        {audioStatus === 'notice' && (
          <div className="relative z-10 mx-4 rounded-xl bg-black/65 border border-amber-400/35 px-3 py-1.5 text-[11px] text-amber-200">
            {audioNotice}
          </div>
        )}
        {autoplayBlocked && (
          <div className="relative z-10 flex justify-center mx-4 mt-1">
            <button
              type="button"
              onClick={() => {
                agoraController.resumeAudio();
                setAutoplayBlocked(false);
              }}
              className="px-4 py-1.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white shadow-lg inline-flex items-center gap-1.5"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Tap to Enable Audio
            </button>
          </div>
        )}

        {/* STAGE: Either YouTube Cinema + Compact Side Seats OR Standard Golden Crown + 4x2 Voice Grid */}
        {cinemaActive && cinemaState && profile ? (
          <div className="relative z-10 px-3 sm:px-4 py-1 flex items-stretch gap-2.5 min-h-0">
            {/* Main YouTube Cinema Viewing Area */}
            <div className="flex-1 min-w-0">
              <YouTubeCinemaPanel
                roomId={room.id}
                cinema={cinemaState}
                actor={profile}
                isOwner={isOwner}
                isModerator={isModerator}
                isFullscreen={cinemaFullscreen}
                onToggleFullscreen={() => setCinemaFullscreen((v) => !v)}
                onOpenChangeVideo={() => setShowCinemaModal(true)}
              />
            </div>

            {/* Organized Narrow Side Seats Column (Preserves all seats, avatars, mic status & interactions) */}
            {!cinemaFullscreen && (
              <div className="w-20 sm:w-24 shrink-0 rounded-2xl bg-[#120C22]/90 border border-purple-500/30 p-1.5 flex flex-col items-center gap-2 overflow-y-auto max-h-[280px] sm:max-h-[340px]">
                {seats.map((seat) => {
                  const occupied = Boolean(seat.occupantId);
                  const isSeatHost = seat.seatIndex === 0;
                  return (
                    <button
                      key={seat.seatIndex}
                      type="button"
                      onClick={() => void handleSeatAction(seat)}
                      className="flex flex-col items-center gap-0.5 w-full group"
                      title={occupied ? seat.occupantName : seat.isLocked ? 'Locked' : `Seat ${seat.seatIndex + 1}`}
                    >
                      <div
                        className={`relative w-10 h-10 rounded-full flex items-center justify-center ${
                          isSeatHost
                            ? 'p-0.5 bg-gradient-to-tr from-[#FBBF24] to-[#D97706]'
                            : occupied
                            ? 'p-0.5 bg-gradient-to-tr from-[#8B5CF6] to-[#EC4899]'
                            : seat.isLocked
                            ? 'bg-[#171126] border border-amber-400/40 text-amber-300'
                            : 'bg-[#171126] border border-purple-400/35 text-purple-200'
                        }`}
                      >
                        {occupied ? (
                          seat.occupantAvatar ? (
                            <img
                              src={seat.occupantAvatar}
                              alt={seat.occupantName || 'Speaker'}
                              referrerPolicy="no-referrer"
                              className="w-full h-full rounded-full object-cover bg-[#140F22]"
                            />
                          ) : (
                            <div className="w-full h-full rounded-full bg-[#140F22] flex items-center justify-center text-[10px] font-bold text-white">
                              {(seat.occupantName || 'U').slice(0, 2).toUpperCase()}
                            </div>
                          )
                        ) : seat.isLocked ? (
                          <Lock className="w-3.5 h-3.5" />
                        ) : (
                          <Mic className="w-3.5 h-3.5" />
                        )}

                        {occupied && (
                          <span
                            className={`absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full flex items-center justify-center border border-[#080511] ${
                              seat.isMuted ? 'bg-rose-600 text-white' : 'bg-emerald-500 text-white'
                            }`}
                          >
                            {seat.isMuted ? <MicOff className="w-2 h-2" /> : <Mic className="w-2 h-2" />}
                          </span>
                        )}
                      </div>
                      <span className="text-[9px] font-medium text-purple-100 truncate w-full text-center">
                        {occupied ? seat.occupantName : `S${seat.seatIndex + 1}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Original Winged Crown Host Emblem + Symmetric Equalizer + 4x2 Voice Seat Grid */
          <div className="relative z-10 px-3 sm:px-5 py-2 flex flex-col items-center">
            <div className="flex items-center justify-center gap-3 w-full">
              <div className="flex items-end gap-1 h-9 opacity-80">
                {[12, 20, 28, 16, 32, 22, 14, 24, 10].map((h, i) => (
                  <span
                    key={`wl-${i}`}
                    className="w-1 rounded-full bg-gradient-to-t from-[#6D28D9] via-[#8B5CF6] to-[#38BDF8]"
                    style={{ height: `${h}px` }}
                  />
                ))}
              </div>

              <button
                type="button"
                onClick={() => {
                  if (hostSeat) {
                    void handleSeatAction(hostSeat);
                  } else {
                    setGiftReceiver({ uid: room.ownerId, name: room.ownerName });
                    setShowGiftModal(true);
                  }
                }}
                className="relative flex items-center justify-center shrink-0"
                aria-label="Host seat"
              >
                <svg viewBox="0 0 140 100" fill="none" className="w-32 h-24 drop-shadow-[0_0_20px_rgba(251,191,36,0.45)]">
                  <defs>
                    <linearGradient id="partyHostGold" x1="15" y1="10" x2="125" y2="88" gradientUnits="userSpaceOnUse">
                      <stop offset="0%" stopColor="#FEF08A" />
                      <stop offset="50%" stopColor="#FBBF24" />
                      <stop offset="100%" stopColor="#B45309" />
                    </linearGradient>
                  </defs>
                  <path d="M40 50L8 34C14 46 24 54 38 58L40 50Z" fill="url(#partyHostGold)" />
                  <path d="M40 60L16 52C20 62 28 68 40 69L40 60Z" fill="url(#partyHostGold)" fillOpacity="0.85" />
                  <path d="M100 50L132 34C126 46 116 54 102 58L100 50Z" fill="url(#partyHostGold)" />
                  <path d="M100 60L124 52C120 62 112 68 100 69L100 60Z" fill="url(#partyHostGold)" fillOpacity="0.85" />
                  <path d="M54 24L49 12L62 18L70 8L78 18L91 12L86 24H54Z" fill="url(#partyHostGold)" />
                </svg>
                <div className="absolute top-[22px] w-16 h-16 rounded-full p-0.5 bg-gradient-to-tr from-[#FBBF24] via-[#FEF08A] to-[#D97706] shadow-xl">
                  {room.ownerAvatar ? (
                    <img
                      src={room.ownerAvatar}
                      alt={room.ownerName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-cover bg-[#140F22]"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-[#140F22] flex items-center justify-center font-display font-bold text-white text-base">
                      {room.ownerName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                </div>
              </button>

              <div className="flex items-end gap-1 h-9 opacity-80">
                {[10, 24, 14, 22, 32, 16, 28, 20, 12].map((h, i) => (
                  <span
                    key={`wr-${i}`}
                    className="w-1 rounded-full bg-gradient-to-t from-[#6D28D9] via-[#8B5CF6] to-[#38BDF8]"
                    style={{ height: `${h}px` }}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1.5 -mt-1">
              <span
                className={`w-4 h-4 rounded-full flex items-center justify-center ${
                  hostSeat?.isMuted ? 'bg-rose-600' : 'bg-[#8B5CF6]'
                }`}
              >
                {hostSeat?.isMuted ? <MicOff className="w-2.5 h-2.5 text-white" /> : <Mic className="w-2.5 h-2.5 text-white" />}
              </span>
              <span className="text-xs font-display font-bold text-white">{room.ownerName}</span>
            </div>

            {/* 4-Column Guest Seats Grid */}
            <div className="mt-3 w-full max-w-md grid grid-cols-4 gap-x-2.5 gap-y-3">
              {guestSeats.map((seat) => {
                const occupied = Boolean(seat.occupantId);
                return (
                  <div key={seat.seatIndex} className="flex flex-col items-center gap-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => void handleSeatAction(seat)}
                      className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center transition-all ${
                        occupied
                          ? 'p-0.5 bg-gradient-to-tr from-[#8B5CF6] via-[#EC4899] to-[#FBBF24] shadow-[0_0_16px_rgba(139,92,246,0.45)]'
                          : seat.isLocked
                          ? 'bg-[#171126] border border-amber-400/45 text-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.18)]'
                          : 'bg-[#171126]/90 border border-purple-400/35 hover:border-purple-300 text-purple-200'
                      }`}
                    >
                      {occupied ? (
                        seat.occupantAvatar ? (
                          <img
                            src={seat.occupantAvatar}
                            alt={seat.occupantName || 'Speaker'}
                            referrerPolicy="no-referrer"
                            className="w-full h-full rounded-full object-cover bg-[#140F22]"
                          />
                        ) : (
                          <div className="w-full h-full rounded-full bg-[#140F22] flex items-center justify-center text-sm font-display font-bold text-white">
                            {(seat.occupantName || 'U').slice(0, 2).toUpperCase()}
                          </div>
                        )
                      ) : seat.isLocked ? (
                        <Lock className="w-4 h-4 text-amber-300" />
                      ) : (
                        <Mic className="w-4 h-4 text-purple-300" />
                      )}

                      {occupied && (
                        <span
                          className={`absolute -bottom-0.5 -left-0.5 w-5 h-5 rounded-full flex items-center justify-center border border-[#080511] ${
                            seat.isMuted ? 'bg-rose-600 text-white' : 'bg-emerald-500 text-white'
                          }`}
                        >
                          {seat.isMuted ? <MicOff className="w-2.5 h-2.5" /> : <Mic className="w-2.5 h-2.5" />}
                        </span>
                      )}
                    </button>

                    <span className="text-[11px] font-medium text-white truncate max-w-full">
                      {occupied ? seat.occupantName : seat.isLocked ? 'Locked' : `Seat ${seat.seatIndex + 1}`}
                    </span>

                    {isHostOrMod && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => void handleOwnerToggleLock(seat, e)}
                          className="p-1 rounded-full bg-black/50 text-purple-200 hover:text-white"
                          aria-label={seat.isLocked ? 'Unlock seat' : 'Lock seat'}
                        >
                          {seat.isLocked ? <Unlock className="w-2.5 h-2.5" /> : <Lock className="w-2.5 h-2.5" />}
                        </button>
                        {occupied && (
                          <button
                            type="button"
                            onClick={(e) => void handleOwnerKickSeat(seat, e)}
                            className="p-1 rounded-full bg-black/50 text-rose-300 hover:text-rose-200"
                            aria-label="Remove from seat"
                          >
                            <X className="w-2.5 h-2.5" />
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

        {/* Party Chat with Avatars + Floating Hearts + Bottom Bar */}
        <div className="relative z-10 flex-1 min-h-0 flex flex-col justify-end px-3 sm:px-4 pb-3 pt-2 bg-gradient-to-t from-[#080511] via-[#080511]/85 to-transparent space-y-2">
          <div className="flex items-end justify-between gap-2 min-h-0 flex-1">
            <div className="flex-1 max-h-full overflow-y-auto space-y-1.5 pr-1">
              {messages
                .filter((m) => !blockedSet.has(m.userId))
                .map((m) => {
                  const isPresence = m.type === 'join' || m.type === 'leave';
                  const isSys = m.type === 'system';
                  return (
                    <div
                      key={m.id}
                      className={`rounded-full px-2.5 py-1 text-xs inline-flex items-center gap-2 max-w-full ${
                        m.type === 'gift'
                          ? 'bg-gradient-to-r from-pink-500/25 to-purple-600/25 border border-pink-400/30'
                          : isPresence || isSys
                          ? 'bg-purple-900/35 border border-purple-400/20'
                          : 'bg-black/35 backdrop-blur-sm'
                      }`}
                    >
                      <div className="w-5 h-5 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-[9px] font-bold text-white">
                        {m.userAvatar ? (
                          <img
                            src={m.userAvatar}
                            alt={m.username}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          m.username.slice(0, 1).toUpperCase()
                        )}
                      </div>
                      <p className="min-w-0 truncate">
                        {isPresence || isSys ? (
                          <span className="text-purple-100/95">
                            <span className="font-semibold text-amber-200 mr-1">{m.username}</span>
                            {isPresence ? m.text.replace(`${m.username} `, '') : m.text}
                          </span>
                        ) : (
                          <>
                            <span className="font-semibold text-pink-300 mr-1">{m.username}</span>
                            <span className="text-purple-200/60 mr-1">:</span>
                            <span className="text-white/95">{m.text}</span>
                          </>
                        )}
                      </p>
                    </div>
                  );
                })}
              <div ref={messagesEndRef} />
            </div>

            <div className="pointer-events-none flex flex-col items-center w-8 shrink-0">
              {floatingHearts.map((id) => (
                <Heart key={id} className="animate-xeqi-float w-5 h-5 text-pink-400 fill-pink-400" />
              ))}
            </div>
          </div>

          {/* Mic Status Strip OR Request Mic Trigger */}
          <div className="flex items-center gap-2 flex-wrap">
            {canSpeak ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleToggleMyMic()}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 border ${
                    micMuted
                      ? 'bg-rose-600/90 border-rose-400 text-white'
                      : 'bg-[#19132B]/90 border-purple-400/35 text-purple-100'
                  }`}
                >
                  {micMuted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3 text-emerald-400" />}
                  {micMuted ? 'Mic Muted' : 'Mic On'}
                </button>
                <span className="text-[11px] text-purple-200/70">Mode: {room.micMode.replace('_', ' ')}</span>
              </>
            ) : profile && room.micMode !== 'host_only' ? (
              <button
                type="button"
                onClick={async () => {
                  if (mySeatRequest?.status === 'pending') {
                    await cancelPartySeatRequest(room.id, profile.uid);
                  } else {
                    await requestPartySeat(room.id, profile);
                  }
                }}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 border ${
                  mySeatRequest?.status === 'pending'
                    ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                    : 'bg-[#19132B]/90 border-purple-400/35 text-purple-100'
                }`}
              >
                <Hand className="w-3 h-3" />
                {mySeatRequest?.status === 'pending' ? 'Seat Request Pending (Cancel)' : 'Request Mic'}
              </button>
            ) : null}
          </div>

          {showEmojiPicker && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-[#140F22]/95 border border-purple-500/30 w-fit">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setMsgText((prev) => `${prev}${em}`)}
                  className="w-8 h-8 rounded-full hover:bg-white/10 text-base flex items-center justify-center"
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          {/* Bottom Bar: Say something... + Controls + Gift + Heart + Share */}
          <div className="flex items-center gap-2">
            <form onSubmit={handleSendMsg} className="flex-1 flex items-center gap-1.5 min-w-0">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  maxLength={300}
                  value={msgText}
                  disabled={room.chatEnabled === false && !isHostOrMod}
                  onChange={(e) => setMsgText(e.target.value)}
                  placeholder={
                    room.chatEnabled === false && !isHostOrMod ? 'Chat is paused by host...' : 'Say something...'
                  }
                  className="w-full min-h-[40px] pl-3.5 pr-9 rounded-full bg-[#151024]/90 border border-white/15 text-xs text-white placeholder:text-purple-200/60 focus:outline-none focus:border-purple-400 disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowEmojiPicker((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-purple-200/75 hover:text-white"
                  aria-label="Emoji picker"
                >
                  <Smile className="w-4 h-4" />
                </button>
              </div>
              {msgText.trim().length > 0 && (
                <button
                  type="submit"
                  className="w-10 h-10 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white flex items-center justify-center shrink-0"
                  aria-label="Send message"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </form>

            <button
              type="button"
              onClick={() => (isHostOrMod ? setShowHostPanel(true) : setShowUserPanel(true))}
              className="w-10 h-10 rounded-full bg-[#151024]/90 border border-white/15 text-white flex items-center justify-center shrink-0"
              aria-label={isHostOrMod ? 'Open host control panel' : 'Open user control panel'}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setGiftReceiver({ uid: room.ownerId, name: room.ownerName });
                setShowGiftModal(true);
              }}
              className="w-10 h-10 rounded-full bg-gradient-to-br from-[#EC4899] to-[#8B5CF6] text-white flex items-center justify-center shrink-0 shadow-[0_0_16px_rgba(236,72,153,0.45)]"
              aria-label="Send gift"
            >
              <Gift className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setFloatingHearts((prev) => [...prev.slice(-8), Date.now()])}
              className="w-10 h-10 rounded-full bg-[#151024]/90 border border-white/15 text-rose-400 flex items-center justify-center shrink-0 hover:scale-105 transition-transform"
              aria-label="Send heart"
            >
              <Heart className="w-4 h-4 fill-rose-500" />
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="w-10 h-10 rounded-full bg-[#151024]/90 border border-white/15 text-white flex items-center justify-center shrink-0"
              aria-label="Share party room"
            >
              {shareCopied ? <Check className="w-4 h-4 text-emerald-300" /> : <Share2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Separate Host/Moderator Panel */}
      {profile && isHostOrMod && (
        <RoomHostControlPanel
          open={showHostPanel}
          onClose={() => setShowHostPanel(false)}
          room={room}
          actor={profile}
          isOwner={isOwner}
          isModerator={isModerator}
          seats={seats}
          participants={participants}
          moderators={moderators}
          seatRequests={seatRequests}
          activityEvents={activityEvents}
          cinemaState={cinemaState}
          onOpenThemeModal={() => setShowThemeModal(true)}
          onOpenInviteModal={() => setShowInviteModal(true)}
          onOpenCinemaSetup={() => setShowCinemaModal(true)}
          onStopCinema={() => void handleStopCinema()}
          onMinimizeRoom={() => onMinimize?.()}
          onLeaveWithoutEnding={() => void handleLeaveWithoutEnding()}
          onEndRoomConfirmed={() => void handleEndRoomForAll()}
        />
      )}

      {/* Separate Normal User Control Panel */}
      {profile && !isHostOrMod && (
        <RoomUserControlPanel
          open={showUserPanel}
          onClose={() => setShowUserPanel(false)}
          room={room}
          actor={profile}
          participants={participants}
          mySeat={mySeat}
          mySeatRequest={mySeatRequest}
          micMuted={micMuted}
          canSpeak={canSpeak}
          cinemaState={cinemaState}
          onToggleMyMic={() => void handleToggleMyMic()}
          onLeaveMySeat={() => void handleLeaveMySeat()}
          onMinimizeRoom={() => onMinimize?.()}
          onLeaveRoom={() => void handleLeaveWithoutEnding()}
          onOpenInviteModal={() => setShowInviteModal(true)}
          onOpenGiftForUser={(uid, name) => {
            setGiftReceiver({ uid, name });
            setShowGiftModal(true);
          }}
        />
      )}

      {profile && (
        <YouTubeCinemaUrlModal
          open={showCinemaModal}
          roomId={room.id}
          actor={profile}
          currentAllowMods={cinemaState?.allowModeratorControl ?? false}
          onClose={() => setShowCinemaModal(false)}
        />
      )}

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
          <div className="max-w-sm w-full rounded-3xl bg-[#140F22] border border-[#8B5CF6]/30 p-5 space-y-3">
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
                      className="px-3 py-1 rounded-lg bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-semibold text-white disabled:bg-white/15"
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
