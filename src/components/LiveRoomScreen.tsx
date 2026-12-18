import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import type { IAgoraRTCRemoteUser } from 'agora-rtc-sdk-ng';
import {
  Activity,
  Ban,
  Camera,
  CameraOff,
  Check,
  Coins,
  Crown,
  Flag,
  Flame,
  Gift,
  Heart,
  Info,
  LayoutGrid,
  Lock,
  LogOut,
  Megaphone,
  MessageSquare,
  MessageSquareOff,
  Mic,
  MicOff,
  Minimize2,
  MoreHorizontal,
  Palette,
  Power,
  Send,
  Share2,
  Shield,
  ShieldAlert,
  SlidersHorizontal,
  Smile,
  SwitchCamera,
  Trophy,
  Unlock,
  User,
  UserPlus,
  Users,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { agoraController } from '../lib/agoraService';
import { DEFAULT_GIFTS } from '../lib/catalogDefaults';
import { db, formatUserFriendlyError } from '../lib/firebase';
import {
  blockUserAccount,
  endLiveRoom,
  joinLiveRoomRecord,
  kickUserFromRoom,
  leaveLiveRoomRecord,
  likeLiveRoom,
  postLiveComment,
  sendGiftAtomic,
  submitModerationReport,
  toggleFollowUser,
  toggleRoomModerator,
  updateLiveRoomSettings,
} from '../lib/firestoreService';
import type {
  GiftItem,
  LiveRoom,
  RoomActivityEvent,
  RoomComment,
  RoomModerator,
  RoomParticipant,
} from '../types/xeqi';
import { ActiveGiftBanner, GiftAnimationOverlay, GiftThumbnailVisual } from './GiftEffects';
import { GiftSheetModal } from './GiftSheetModal';
import { ThemeBackdrop } from './ThemeBackdrop';
import { ThemePickerModal } from './ThemePickerModal';

export interface LiveRoomEndedSummary {
  reason: 'host_ended' | 'removed' | 'left';
  roomTitle: string;
  hostName: string;
  hostAvatar?: string;
  durationLabel: string;
  participantCount: number;
  likesCount: number;
  giftTotalCoins: number;
}

export interface LiveRoomStateSnapshot {
  title: string;
  hostName: string;
  avatarUrl?: string;
  count: number;
  isOwnerOrHost: boolean;
  canControlMic: boolean;
  micMuted: boolean;
}

export interface LiveRoomControlHandle {
  leave: () => void;
  end: () => void;
  toggleMic: () => void;
}

interface LiveRoomScreenProps {
  initialRoom: LiveRoom;
  isMinimized?: boolean;
  onMinimize?: () => void;
  onStateSync?: (snapshot: LiveRoomStateSnapshot) => void;
  controlHandleRef?: React.MutableRefObject<LiveRoomControlHandle | null>;
  onEndedSummary?: (summary: LiveRoomEndedSummary) => void;
  onExit: () => void;
  onOpenStore: () => void;
}

interface JoinLeaveBanner {
  id: string;
  type: 'join' | 'leave';
  username: string;
  avatarUrl?: string;
}

const QUICK_EMOJIS = ['😍', '🔥', '💖', '👏', '🎉', '✨'] as const;
const QUICK_GIFT_ICON_PRIORITY = ['rose', 'heart', 'crown', 'car', 'phoenix', 'castle'] as const;

function formatCompactCount(val: number): string {
  if (val >= 1000) {
    return `${(val / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(val);
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatElapsedDuration(startMs: number): string {
  const sec = Math.max(1, Math.floor((Date.now() - startMs) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m >= 60
    ? `${Math.floor(m / 60)}h ${m % 60}m`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const LiveRoomScreen: React.FC<LiveRoomScreenProps> = ({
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
  const [room, setRoom] = useState<LiveRoom>(initialRoom);
  const [comments, setComments] = useState<RoomComment[]>([]);
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [moderators, setModerators] = useState<RoomModerator[]>([]);
  const [activityEvents, setActivityEvents] = useState<RoomActivityEvent[]>([]);
  const [catalogGifts, setCatalogGifts] = useState<GiftItem[]>(DEFAULT_GIFTS);
  const [catalogLive, setCatalogLive] = useState(false);

  const [commentText, setCommentText] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [agoraStatus, setAgoraStatus] = useState<'connecting' | 'connected' | 'config_required' | 'error'>('connecting');
  const [agoraNote, setAgoraNote] = useState('');
  const [entryError, setEntryError] = useState('');
  const [remoteUsers, setRemoteUsers] = useState<IAgoraRTCRemoteUser[]>([]);
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [showThemeModal, setShowThemeModal] = useState(false);
  const [showHostPanel, setShowHostPanel] = useState(false);
  const [showUserPanel, setShowUserPanel] = useState(false);
  const [hostTab, setHostTab] = useState<'controls' | 'members' | 'activity'>('controls');
  const [showRankingModal, setShowRankingModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState('Inappropriate content');
  const [reportDetails, setReportDetails] = useState('');
  const [activeGiftBanner, setActiveGiftBanner] = useState<ActiveGiftBanner | null>(null);
  const [floatingHearts, setFloatingHearts] = useState<number[]>([]);
  const [shareCopied, setShareCopied] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [quickGiftNotice, setQuickGiftNotice] = useState('');
  const [sendingQuickGiftId, setSendingQuickGiftId] = useState<string | null>(null);
  const [chestSeconds, setChestSeconds] = useState(156);
  const [presenceToast, setPresenceToast] = useState<JoinLeaveBanner | null>(null);

  // Host edit settings & confirmation state
  const [titleInput, setTitleInput] = useState(initialRoom.title);
  const [descInput, setDescInput] = useState(initialRoom.description || '');
  const [announceInput, setAnnounceInput] = useState(initialRoom.announcement || '');
  const [savingSettings, setSavingSettings] = useState(false);
  const [panelNotice, setPanelNotice] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [speakerVolume, setSpeakerVolume] = useState(() => agoraController.getSpeakerVolume());

  const localVideoRef = useRef<HTMLDivElement | null>(null);
  const remoteVideoRef = useRef<HTMLDivElement | null>(null);
  const commentsEndRef = useRef<HTMLDivElement | null>(null);
  const enteredAtMsRef = useRef<number>(Date.now());
  const seenPresenceIdsRef = useRef<Set<string>>(new Set());
  const lastPresenceByUserRef = useRef<Map<string, number>>(new Map());
  const endingHandledRef = useRef(false);

  const isHost = profile?.uid === room.hostId;
  const isModerator = Boolean(profile && moderators.some((m) => m.userId === profile.uid));
  const isHostOrMod = isHost || isModerator;
  const isFollowing = followingIds.includes(room.hostId);
  const blockedSet = useMemo(() => new Set(blockedUsers.map((b) => b.blockedUserId)), [blockedUsers]);
  const modIdSet = useMemo(() => new Set(moderators.map((m) => m.userId)), [moderators]);

  const flashPanelNotice = (msg: string) => {
    setPanelNotice(msg);
    window.setTimeout(() => setPanelNotice(''), 3000);
  };

  const triggerEnded = useCallback(
    (reason: 'host_ended' | 'removed' | 'left') => {
      if (endingHandledRef.current) return;
      endingHandledRef.current = true;
      void agoraController.leaveActiveChannel();
      if (onEndedSummary) {
        onEndedSummary({
          reason,
          roomTitle: room.title,
          hostName: room.hostName,
          hostAvatar: room.hostAvatar,
          durationLabel: formatElapsedDuration(enteredAtMsRef.current),
          participantCount: Math.max(room.viewerCount || 0, participants.length || 1),
          likesCount: room.likesCount || 0,
          giftTotalCoins: room.giftTotalCoins || 0,
        });
      } else {
        onExit();
      }
    },
    [
      onEndedSummary,
      onExit,
      participants.length,
      room.giftTotalCoins,
      room.hostAvatar,
      room.hostName,
      room.likesCount,
      room.title,
      room.viewerCount,
    ]
  );

  // Sync live state with minimized overlay
  useEffect(() => {
    onStateSync?.({
      title: room.title,
      hostName: room.hostName,
      avatarUrl: room.hostAvatar,
      count: Math.max(room.viewerCount || 0, participants.length || 1),
      isOwnerOrHost: isHost,
      canControlMic: isHost,
      micMuted,
    });
  }, [isHost, micMuted, onStateSync, participants.length, room.hostAvatar, room.hostName, room.title, room.viewerCount]);

  useEffect(() => {
    if (showHostPanel) {
      setTitleInput(room.title);
      setDescInput(room.description || '');
      setAnnounceInput(room.announcement || '');
      setConfirmEnd(false);
    }
  }, [showHostPanel, room.title, room.description, room.announcement]);

  // Gift chest countdown timer
  useEffect(() => {
    const timer = window.setInterval(() => {
      setChestSeconds((prev) => (prev <= 1 ? 180 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Subscribe to live room, comments, participants, moderators, and active gifts
  useEffect(() => {
    const unsubRoom = onSnapshot(doc(db, 'liveRooms', initialRoom.id), (snap) => {
      if (snap.exists()) {
        const data = snap.data() as LiveRoom;
        setRoom(data);
        if (data.status === 'ended') {
          triggerEnded('host_ended');
        }
      }
    });

    const unsubComments = onSnapshot(
      query(collection(db, 'liveRooms', initialRoom.id, 'comments'), orderBy('createdAt', 'desc'), limit(60)),
      (snap) => {
        const ordered = snap.docs.map((d) => d.data() as RoomComment).reverse();
        setComments(ordered);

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
      query(collection(db, 'liveRooms', initialRoom.id, 'participants'), limit(60)),
      (snap) => {
        setParticipants(snap.docs.map((d) => d.data() as RoomParticipant));
      }
    );

    const unsubMods = onSnapshot(
      query(collection(db, 'liveRooms', initialRoom.id, 'moderators'), limit(30)),
      (snap) => {
        setModerators(snap.docs.map((d) => d.data() as RoomModerator));
      }
    );

    const unsubGifts = onSnapshot(
      query(collection(db, 'gifts'), where('isActive', '==', true), limit(40)),
      (snap) => {
        if (!snap.empty) {
          const rows = snap.docs
            .map((d) => d.data() as GiftItem)
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
          setCatalogGifts(rows);
          setCatalogLive(true);
        } else {
          setCatalogGifts(DEFAULT_GIFTS);
          setCatalogLive(false);
        }
      },
      () => {
        setCatalogGifts(DEFAULT_GIFTS);
        setCatalogLive(false);
      }
    );

    return () => {
      unsubRoom();
      unsubComments();
      unsubParticipants();
      unsubMods();
      unsubGifts();
    };
  }, [initialRoom.id, triggerEnded]);

  // Listen for kick status on current user
  useEffect(() => {
    if (!profile) return;
    const unsubKick = onSnapshot(doc(db, 'liveRooms', initialRoom.id, 'kicked', profile.uid), (snap) => {
      if (snap.exists() && !isHost) {
        triggerEnded('removed');
      }
    });
    return unsubKick;
  }, [initialRoom.id, isHost, profile, triggerEnded]);

  // Activity stream (Host & Moderators only per security rules)
  useEffect(() => {
    if (!isHostOrMod) return;
    const unsubAct = onSnapshot(
      query(collection(db, 'liveRooms', initialRoom.id, 'activity'), orderBy('createdAt', 'desc'), limit(40)),
      (snap) => {
        setActivityEvents(snap.docs.map((d) => d.data() as RoomActivityEvent));
      },
      () => {
        // Ignore if permissions update
      }
    );
    return unsubAct;
  }, [initialRoom.id, isHostOrMod]);

  // Auto scroll chat
  useEffect(() => {
    commentsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [comments.length]);

  // Join Firestore presence (with kick/lock checks) & Agora real-time stream
  useEffect(() => {
    if (!profile) return;
    let active = true;
    setEntryError('');

    void (async () => {
      try {
        await joinLiveRoomRecord(initialRoom.id, profile, isHost);
        if (!active) return;

        setAgoraStatus('connecting');
        const joinResult = await agoraController.joinLiveChannel({
          roomId: initialRoom.id,
          channelName: initialRoom.channelName,
          role: isHost ? 'publisher' : 'subscriber',
          localVideoContainer: localVideoRef.current,
          callbacks: {
            onRemoteUsersChanged: (users) => {
              if (active) setRemoteUsers(users);
            },
            onConnectionStateChanged: (state) => {
              if (active && state === 'CONNECTED') setAgoraStatus('connected');
            },
            onAutoplayBlocked: () => {
              if (active) setAutoplayBlocked(true);
            },
            onError: (msg) => {
              if (active) {
                setAgoraStatus('error');
                setAgoraNote(msg);
              }
            },
          },
        });
        if (active) {
          setAgoraStatus('connected');
          if (isHost && joinResult.micUnavailableReason) {
            setCamOff(true);
            setMicMuted(true);
            setAgoraNote(joinResult.micUnavailableReason);
          } else if (isHost && joinResult.audioOnly) {
            setCamOff(true);
          } else if (isHost && localVideoRef.current) {
            agoraController.playLocalVideo(localVideoRef.current);
          }
        }
      } catch (err) {
        if (!active) return;
        const msg = formatUserFriendlyError(err, 'Unable to connect Agora media stream.');
        if (msg.includes('removed') || msg.includes('locked') || msg.includes('ended')) {
          setEntryError(msg);
        } else if (msg.includes('AGORA_NOT_CONFIGURED') || msg.includes('AGORA_APP_ID')) {
          setAgoraStatus('config_required');
          setAgoraNote(msg);
        } else {
          setAgoraStatus('error');
          setAgoraNote(msg);
        }
      }
    })();

    const handlePageHide = () => {
      if (!isHost && profile) {
        void leaveLiveRoomRecord(initialRoom.id, profile.uid, false, profile.username, profile.avatarUrl);
      }
    };
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      active = false;
      window.removeEventListener('pagehide', handlePageHide);
      void agoraController.leaveActiveChannel();
      void leaveLiveRoomRecord(initialRoom.id, profile.uid, isHost, profile.username, profile.avatarUrl);
    };
  }, [initialRoom.id, initialRoom.channelName, isHost, profile]);

  // Play remote host video track for audience
  useEffect(() => {
    if (isHost || !remoteVideoRef.current) return;
    const hostRemote = remoteUsers.find((u) => u.hasVideo && u.videoTrack);
    if (hostRemote?.videoTrack) {
      hostRemote.videoTrack.play(remoteVideoRef.current);
    }
  }, [remoteUsers, isHost]);

  const quickDockGifts = useMemo(() => {
    const picked: GiftItem[] = [];
    for (const key of QUICK_GIFT_ICON_PRIORITY) {
      const match = catalogGifts.find((g) => g.iconKey === key && !picked.some((p) => p.id === g.id));
      if (match) picked.push(match);
    }
    for (const g of catalogGifts) {
      if (picked.length >= 6) break;
      if (!picked.some((p) => p.id === g.id)) picked.push(g);
    }
    return picked.slice(0, 6);
  }, [catalogGifts]);

  const topParticipants = useMemo(() => participants.slice(0, 3), [participants]);

  const handleToggleMic = useCallback(() => {
    if (!isHost) return;
    const next = !micMuted;
    setMicMuted(next);
    void agoraController.toggleMicrophone(next).catch((err) => {
      setMicMuted(!next);
      flashPanelNotice(formatUserFriendlyError(err, 'Microphone access failed.'));
    });
  }, [isHost, micMuted]);

  const handleLeaveAudience = useCallback(async () => {
    await agoraController.leaveActiveChannel();
    if (profile) {
      await leaveLiveRoomRecord(room.id, profile.uid, false, profile.username, profile.avatarUrl);
    }
    onExit();
  }, [onExit, profile, room.id]);

  const handleEndLiveForAll = useCallback(async () => {
    if (!isHost) return;
    await agoraController.leaveActiveChannel();
    await endLiveRoom(room.id);
    triggerEnded('host_ended');
  }, [isHost, room.id, triggerEnded]);

  useEffect(() => {
    if (!controlHandleRef) return;
    controlHandleRef.current = {
      leave: () => void handleLeaveAudience(),
      end: () => void handleEndLiveForAll(),
      toggleMic: () => handleToggleMic(),
    };
    return () => {
      controlHandleRef.current = null;
    };
  }, [controlHandleRef, handleEndLiveForAll, handleLeaveAudience, handleToggleMic]);

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !commentText.trim()) return;
    if (room.chatEnabled === false && !isHostOrMod) return;
    const msg = commentText;
    setCommentText('');
    setShowEmojiPicker(false);
    await postLiveComment(room.id, profile, msg);
  };

  const handleLike = async () => {
    setFloatingHearts((prev) => [...prev.slice(-8), Date.now()]);
    await likeLiveRoom(room.id, room.hostId);
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/?live=${room.id}`;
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
      receiverName: room.hostName,
      gift,
      quantity,
    });
    const ms = Math.round(
      (gift.animationDurationSec || (gift.giftType === 'fullscreen' || gift.animationType === 'fullscreen' ? 4.2 : 3.4)) * 1000
    );
    window.setTimeout(() => setActiveGiftBanner(null), ms);
  };

  const handleQuickGiftTap = async (gift: GiftItem) => {
    if (!profile) return;
    setQuickGiftNotice('');
    if (!catalogLive) {
      setShowGiftModal(true);
      return;
    }
    setSendingQuickGiftId(gift.id);
    try {
      await sendGiftAtomic({
        sender: profile,
        receiverId: room.hostId,
        receiverName: room.hostName,
        roomId: room.id,
        roomType: 'live',
        gift,
        quantity: 1,
      });
      handleGiftSent(gift, 1);
    } catch (err) {
      const msg = formatUserFriendlyError(err, 'Unable to send gift.');
      setQuickGiftNotice(msg);
      window.setTimeout(() => setQuickGiftNotice(''), 3500);
    } finally {
      setSendingQuickGiftId(null);
    }
  };

  const handleSaveHostSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSavingSettings(true);
    try {
      if (isHost) {
        await updateLiveRoomSettings(room.id, profile, {
          title: titleInput,
          description: descInput,
          announcement: announceInput,
        });
      } else {
        await updateLiveRoomSettings(room.id, profile, {
          announcement: announceInput,
        });
      }
      flashPanelNotice('Live room settings updated.');
    } catch (err) {
      flashPanelNotice(formatUserFriendlyError(err, 'Unable to save settings.'));
    } finally {
      setSavingSettings(false);
    }
  };

  if (entryError) {
    return (
      <div className="fixed inset-0 z-50 bg-[#080511] flex items-center justify-center p-4">
        <div className="max-w-sm w-full rounded-3xl bg-[#140F22] border border-rose-400/35 p-6 text-center space-y-4">
          <Lock className="w-10 h-10 text-rose-400 mx-auto" />
          <h3 className="text-base font-display font-bold text-white">Cannot Enter Live Room</h3>
          <p className="text-xs text-purple-200/80">{entryError}</p>
          <button
            type="button"
            onClick={onExit}
            className="w-full min-h-[42px] rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-bold text-white"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`fixed inset-0 z-40 bg-[#080511] flex flex-col overflow-hidden transition-opacity ${
        isMinimized ? 'pointer-events-none opacity-0 invisible' : 'opacity-100 visible'
      }`}
      aria-hidden={isMinimized}
    >
      <GiftAnimationOverlay banner={activeGiftBanner} />

      {/* Full-Screen Live Stage */}
      <div className="relative flex-1 flex flex-col justify-between overflow-hidden max-w-2xl w-full mx-auto lg:my-2 lg:rounded-3xl lg:border lg:border-purple-500/25 lg:shadow-[0_0_50px_rgba(139,92,246,0.2)]">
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

        {/* Real Agora Video Containers */}
        {isHost ? (
          <div ref={localVideoRef} className="absolute inset-0 z-10 w-full h-full object-cover" />
        ) : (
          <div ref={remoteVideoRef} className="absolute inset-0 z-10 w-full h-full object-cover" />
        )}

        {/* Fallback Portrait / Avatar Stage when camera off or waiting */}
        {(camOff || agoraStatus !== 'connected' || (!isHost && !remoteUsers.some((u) => u.hasVideo))) && (
          <div className="relative z-10 flex-1 flex flex-col items-center justify-center p-6 text-center pointer-events-none">
            {room.coverUrl || room.hostAvatar ? (
              <img
                src={room.coverUrl || room.hostAvatar}
                alt={room.hostName}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-55"
              />
            ) : null}
            <div className="relative z-10 flex flex-col items-center">
              <div className="w-28 h-28 rounded-full bg-gradient-to-tr from-[#FBBF24] via-[#EC4899] to-[#8B5CF6] p-1 shadow-2xl">
                {room.hostAvatar ? (
                  <img
                    src={room.hostAvatar}
                    alt={room.hostName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full rounded-full bg-[#140F22] flex items-center justify-center text-2xl font-display font-bold text-white">
                    {room.hostName.slice(0, 2).toUpperCase()}
                  </div>
                )}
              </div>
              <p className="mt-3 text-base font-display font-bold text-white drop-shadow">{room.hostName}</p>
              {(agoraStatus === 'config_required' || agoraStatus === 'error') && (
                <div className="mt-3 max-w-sm rounded-2xl bg-black/70 border border-amber-400/35 px-4 py-2.5 text-xs text-amber-200 backdrop-blur-md">
                  {agoraNote}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Top Bar Overlay */}
        <div className="relative z-20 p-3 sm:p-4 bg-gradient-to-b from-black/80 via-black/45 to-transparent space-y-2">
          <div className="flex items-center justify-between gap-2">
            {/* Left Host Pill + Follow Button */}
            <div className="flex items-center gap-2 min-w-0 bg-black/50 backdrop-blur-md border border-white/15 rounded-full py-1 pl-1 pr-1.5">
              <div className="w-9 h-9 rounded-full bg-purple-700 overflow-hidden shrink-0 border border-pink-400/50 flex items-center justify-center text-xs font-bold text-white">
                {room.hostAvatar ? (
                  <img src={room.hostAvatar} alt={room.hostName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  room.hostName.slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="min-w-0 pr-1">
                <p className="text-xs font-bold text-white truncate max-w-[96px] sm:max-w-[150px] flex items-center gap-1">
                  {room.isLocked && <Lock className="w-3 h-3 text-amber-300 shrink-0" />}
                  <span className="truncate">{room.hostName}</span>
                </p>
                <p className="text-[10px] font-mono text-purple-200/75 truncate">
                  ID: {room.hostId.slice(0, 6)}
                </p>
              </div>
              {!isHost && profile && (
                <button
                  type="button"
                  onClick={() => toggleFollowUser(profile, { uid: room.hostId, username: room.hostName }, isFollowing)}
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

            {/* Right Viewer Pill + Minimize + Close X */}
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-xs font-mono tabular-nums text-white">
                <User className="w-3.5 h-3.5 text-purple-200" />
                {formatCompactCount(Math.max(room.viewerCount, participants.length))}
              </span>
              {onMinimize && (
                <button
                  type="button"
                  onClick={onMinimize}
                  className="w-9 h-9 rounded-full bg-black/55 border border-white/15 hover:bg-purple-600/70 flex items-center justify-center text-white transition-colors"
                  aria-label="Minimize live stream"
                  title="Minimize Room"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => (isHost ? setShowHostPanel(true) : void handleLeaveAudience())}
                className="w-9 h-9 rounded-full bg-black/55 border border-white/15 hover:bg-rose-600/80 flex items-center justify-center text-white transition-colors"
                aria-label={isHost ? 'Host exit options' : 'Leave live session'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Badges Row + Top Contributors + Host/User Control Button */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#FDE68A] to-[#D97706] text-[10px] font-extrabold text-slate-950 uppercase shadow">
                <Crown className="w-3 h-3" />
                {room.hostVipTier && room.hostVipTier !== 'none' ? room.hostVipTier : 'VIP'}
              </span>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-[10px] font-bold text-white font-mono">
                Lv.{room.hostLevel || 1}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#1C1229]/90 border border-amber-400/40 text-[10px] font-bold text-amber-200">
                <Flame className="w-3 h-3 text-amber-400 fill-amber-400" />
                Top 1
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {topParticipants.map((p, idx) => (
                <div
                  key={p.userId}
                  className={`relative w-7 h-7 rounded-full border ${
                    idx === 0 ? 'border-amber-400' : idx === 1 ? 'border-slate-300' : 'border-amber-700'
                  } bg-[#140F22] overflow-hidden flex items-center justify-center text-[10px] font-bold text-white`}
                  title={p.username}
                >
                  {p.avatarUrl ? (
                    <img src={p.avatarUrl} alt={p.username} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  ) : (
                    p.username.slice(0, 1).toUpperCase()
                  )}
                  <span className="absolute -bottom-0.5 right-0 w-3.5 h-3.5 rounded-full bg-amber-400 text-[8px] font-extrabold text-slate-950 flex items-center justify-center">
                    {idx + 1}
                  </span>
                </div>
              ))}
              {isHostOrMod ? (
                <button
                  type="button"
                  onClick={() => setShowHostPanel(true)}
                  className="h-7 px-2 rounded-full bg-gradient-to-r from-[#8B5CF6]/85 to-[#6D28D9]/85 border border-purple-300/40 flex items-center gap-1 text-[10px] font-bold text-white"
                  aria-label="Open host controls"
                >
                  <Shield className="w-3 h-3 text-amber-300" />
                  {isHost ? 'Host' : 'Mod'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowUserPanel(true)}
                  className="w-7 h-7 rounded-full bg-black/55 border border-white/15 flex items-center justify-center text-white"
                  aria-label="More room options"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" />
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

          {/* Left Hourly Ranking Pill & Gift Chest Timer */}
          <div className="flex flex-col items-start gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => setShowRankingModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1A112C]/85 border border-purple-400/35 backdrop-blur-md text-[11px] font-semibold text-white shadow"
            >
              <Trophy className="w-3.5 h-3.5 text-amber-400" />
              <span>Hourly Ranking</span>
            </button>

            <button
              type="button"
              onClick={() => setShowGiftModal(true)}
              className="flex flex-col items-center gap-0.5"
              aria-label="Open gift box"
            >
              <span className="w-10 h-10 rounded-full bg-gradient-to-br from-[#F43F5E]/35 via-[#8B5CF6]/35 to-[#140F22] border border-amber-300/45 flex items-center justify-center shadow-lg">
                <Gift className="w-5 h-5 text-amber-300" />
              </span>
              <span className="px-2 py-0.5 rounded-full bg-black/75 border border-white/15 text-[10px] font-mono tabular-nums text-white">
                {formatTimer(chestSeconds)}
              </span>
            </button>
          </div>
        </div>

        {/* Right Floating Vertical Tool Strip */}
        <div className="absolute right-3 top-44 z-20 flex flex-col items-center gap-2.5">
          <button
            type="button"
            onClick={handleShare}
            className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/20 text-white flex items-center justify-center hover:bg-purple-600/40 transition-colors"
            aria-label="Invite friends"
            title="Invite / Copy Link"
          >
            {shareCopied ? <Check className="w-4 h-4 text-emerald-300" /> : <UserPlus className="w-4 h-4" />}
          </button>

          {isHost ? (
            <>
              <button
                type="button"
                onClick={handleToggleMic}
                className={`w-10 h-10 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                  micMuted
                    ? 'bg-rose-600/85 border-rose-300 text-white'
                    : 'bg-black/55 border-white/20 text-white hover:bg-purple-600/40'
                }`}
                aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
              >
                {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !camOff;
                  setCamOff(next);
                  void agoraController.toggleCamera(next);
                }}
                className={`w-10 h-10 rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                  camOff
                    ? 'bg-rose-600/85 border-rose-300 text-white'
                    : 'bg-black/55 border-white/20 text-white hover:bg-purple-600/40'
                }`}
                aria-label={camOff ? 'Turn camera on' : 'Turn camera off'}
              >
                {camOff ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => void agoraController.switchCamera()}
                className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/20 text-white flex items-center justify-center hover:bg-purple-600/40 transition-colors"
                aria-label="Switch camera"
              >
                <SwitchCamera className="w-4 h-4" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                agoraController.resumeAudio();
                setAutoplayBlocked(false);
              }}
              className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/20 text-white flex items-center justify-center hover:bg-purple-600/40 transition-colors"
              aria-label="Audio output"
            >
              <Volume2 className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => (isHost ? setShowThemeModal(true) : setShowGiftModal(true))}
            className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/20 text-white flex items-center justify-center hover:bg-purple-600/40 transition-colors"
            aria-label={isHost ? 'Room theme effects' : 'Effects and gifts'}
          >
            <Wand2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => (isHostOrMod ? setShowHostPanel(true) : setShowUserPanel(true))}
            className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-md border border-white/20 text-white flex items-center justify-center hover:bg-purple-600/40 transition-colors"
            aria-label="Room tools"
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
        </div>

        {/* Bottom Overlay: Chat with Avatars, Floating Hearts, Action Row & Quick Gift Dock */}
        <div className="relative z-20 mt-auto bg-gradient-to-t from-[#080511] via-[#080511]/85 to-transparent pt-8 pb-3 px-3 sm:px-4 space-y-2.5">
          {autoplayBlocked && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => {
                  agoraController.resumeAudio();
                  setAutoplayBlocked(false);
                }}
                className="px-4 py-2 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-xs font-semibold text-white shadow-lg inline-flex items-center gap-1.5"
              >
                <Volume2 className="w-4 h-4" />
                Tap to Enable Audio
              </button>
            </div>
          )}

          {quickGiftNotice && (
            <div className="rounded-xl bg-rose-500/20 border border-rose-400/35 px-3 py-2 text-xs text-rose-100 flex items-center justify-between gap-2">
              <span className="truncate">{quickGiftNotice}</span>
              <button
                type="button"
                onClick={onOpenStore}
                className="text-amber-300 font-semibold underline shrink-0"
              >
                Top Up
              </button>
            </div>
          )}

          {/* Live Chat Feed with Avatars + Presence + Floating Hearts */}
          <div className="flex items-end justify-between gap-2">
            <div className="flex-1 max-h-36 overflow-y-auto space-y-1.5 pr-2">
              {comments
                .filter((c) => !blockedSet.has(c.userId))
                .slice(-15)
                .map((c) => {
                  const isPresence = c.type === 'join' || c.type === 'leave';
                  const isSys = c.type === 'system';
                  return (
                    <div
                      key={c.id}
                      className={`rounded-full px-2.5 py-1 text-xs inline-flex items-center gap-2 max-w-full ${
                        c.type === 'gift'
                          ? 'bg-gradient-to-r from-pink-500/25 to-purple-600/25 border border-pink-400/30'
                          : isPresence || isSys
                          ? 'bg-purple-900/40 border border-purple-400/25'
                          : 'bg-black/45 backdrop-blur-sm'
                      }`}
                    >
                      <div className="w-5 h-5 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-[9px] font-bold text-white">
                        {c.userAvatar ? (
                          <img src={c.userAvatar} alt={c.username} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        ) : (
                          c.username.slice(0, 1).toUpperCase()
                        )}
                      </div>
                      <p className="min-w-0 truncate">
                        {isPresence || isSys ? (
                          <span className="text-purple-100/95">
                            <span className="font-semibold text-amber-200 mr-1">{c.username}</span>
                            {isPresence ? c.text.replace(`${c.username} `, '') : c.text}
                          </span>
                        ) : (
                          <>
                            <span className="font-semibold text-pink-300 mr-1">{c.username}</span>
                            <span className="text-purple-200/60 mr-1">:</span>
                            <span className="text-white/95">{c.text}</span>
                          </>
                        )}
                      </p>
                    </div>
                  );
                })}
              <div ref={commentsEndRef} />
            </div>

            <div className="pointer-events-none flex flex-col items-center w-9 shrink-0">
              {floatingHearts.map((id) => (
                <Heart key={id} className="animate-xeqi-float w-6 h-6 text-pink-400 fill-pink-400" />
              ))}
            </div>
          </div>

          {showEmojiPicker && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-[#140F22]/95 border border-purple-500/30 w-fit">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setCommentText((prev) => `${prev}${em}`)}
                  className="w-8 h-8 rounded-full hover:bg-white/10 text-base flex items-center justify-center"
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          {/* Input & Action Row */}
          <div className="flex items-center gap-2">
            <form onSubmit={handleSendComment} className="flex-1 flex items-center gap-1.5 min-w-0">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  maxLength={300}
                  value={commentText}
                  disabled={room.chatEnabled === false && !isHostOrMod}
                  onChange={(e) => setCommentText(e.target.value)}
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
              {commentText.trim().length > 0 && (
                <button
                  type="submit"
                  className="w-10 h-10 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white flex items-center justify-center shrink-0"
                  aria-label="Send comment"
                >
                  <Send className="w-4 h-4" />
                </button>
              )}
            </form>

            <button
              type="button"
              onClick={() => (isHostOrMod ? setShowHostPanel(true) : setShowUserPanel(true))}
              className="w-10 h-10 rounded-full bg-[#151024]/90 border border-white/15 text-white flex items-center justify-center shrink-0"
              aria-label={isHostOrMod ? 'Open host control panel' : 'Open viewer control panel'}
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setShowGiftModal(true)}
              className="w-10 h-10 rounded-full bg-gradient-to-br from-[#EC4899] to-[#8B5CF6] text-white flex items-center justify-center shrink-0 shadow-[0_0_16px_rgba(236,72,153,0.5)]"
              aria-label="Send gift"
            >
              <Gift className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleLike}
              className="w-10 h-10 rounded-full bg-[#151024]/90 border border-white/15 text-rose-400 flex items-center justify-center shrink-0 hover:scale-105 transition-transform"
              aria-label="Like stream"
            >
              <Heart className="w-4 h-4 fill-rose-500" />
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="w-10 h-10 rounded-full bg-[#151024]/90 border border-white/15 text-white flex items-center justify-center shrink-0"
              aria-label="Share live room"
            >
              {shareCopied ? <Check className="w-4 h-4 text-emerald-300" /> : <Share2 className="w-4 h-4" />}
            </button>
          </div>

          {/* Bottom Quick Gift Dock */}
          <div className="grid grid-cols-6 gap-1.5 pt-1">
            {quickDockGifts.map((gift) => (
              <button
                key={gift.id}
                type="button"
                disabled={sendingQuickGiftId === gift.id}
                onClick={() => void handleQuickGiftTap(gift)}
                className="flex flex-col items-center gap-1 group disabled:opacity-60"
                title={`${gift.name} · ${gift.price.toLocaleString()} coins`}
              >
                <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-[#140F22]/95 border border-purple-400/35 group-hover:border-pink-400 flex items-center justify-center shadow-[0_0_14px_rgba(139,92,246,0.2)] transition-transform group-active:scale-95">
                  <GiftThumbnailVisual gift={gift} className="w-7 h-7" />
                </div>
                <span className="inline-flex items-center gap-0.5 text-[10px] font-mono tabular-nums text-amber-300">
                  <Coins className="w-2.5 h-2.5 text-amber-400" />
                  {gift.price.toLocaleString()}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Hourly Ranking Modal */}
      {showRankingModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4">
          <div className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#140F22] border border-purple-400/30 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-display font-bold text-white">Room Ranking &amp; Viewers</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRankingModal(false)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-2xl bg-gradient-to-r from-amber-500/15 to-purple-600/20 border border-amber-400/30 p-3 flex items-center justify-between">
              <span className="text-xs text-purple-100">Room Gift Total</span>
              <span className="text-sm font-mono font-bold text-amber-300">
                {room.giftTotalCoins.toLocaleString()} Coins
              </span>
            </div>
            <div className="max-h-56 overflow-y-auto space-y-2">
              {participants.map((p, idx) => (
                <div key={p.userId} className="flex items-center justify-between p-2.5 rounded-xl bg-white/[0.04]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-xs font-mono font-bold text-amber-300 w-4">#{idx + 1}</span>
                    <span className="text-xs font-medium text-white truncate">{p.username}</span>
                  </div>
                  <span className="text-[10px] uppercase text-purple-300/75">{p.role}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SEPARATE LIVE HOST & MODERATOR CONTROL PANEL */}
      {showHostPanel && isHostOrMod && profile && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#140F22] border border-purple-400/35 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-full bg-gradient-to-br from-[#FDE68A] to-[#D97706] flex items-center justify-center text-slate-950 shrink-0">
                  {isHost ? <Crown className="w-4 h-4" /> : <Shield className="w-4 h-4" />}
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-display font-bold text-white truncate">
                    {isHost ? 'Live Host Control Panel' : 'Live Moderator Panel'}
                  </h3>
                  <p className="text-[11px] text-purple-200/75 truncate">
                    {room.title} · {Math.max(room.viewerCount, participants.length)} viewers
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHostPanel(false)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 pt-3 pb-2 grid grid-cols-3 gap-1.5 shrink-0">
              {(
                [
                  ['controls', 'Broadcast'],
                  ['members', `Audience (${participants.length})`],
                  ['activity', 'Activity'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setHostTab(id)}
                  className={`min-h-[34px] rounded-xl text-[11px] font-semibold transition-colors ${
                    hostTab === id
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white'
                      : 'bg-[#1D1533] text-purple-200/75 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {panelNotice && (
              <div className="mx-5 mt-1 rounded-xl bg-purple-600/25 border border-purple-400/35 px-3 py-2 text-[11px] text-purple-100 shrink-0">
                {panelNotice}
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-5 py-3 space-y-4">
              {hostTab === 'controls' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    {isHost && (
                      <button
                        type="button"
                        onClick={async () => {
                          await updateLiveRoomSettings(room.id, profile, { isLocked: !room.isLocked });
                          flashPanelNotice(room.isLocked ? 'Live room unlocked.' : 'Live room locked.');
                        }}
                        className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
                          room.isLocked
                            ? 'bg-amber-500/20 border-amber-400/40 text-amber-200'
                            : 'bg-white/[0.05] border-white/10 text-white'
                        }`}
                      >
                        {room.isLocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4 text-purple-300" />}
                        {room.isLocked ? 'Unlock Stream' : 'Lock Stream'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={async () => {
                        const nextChat = room.chatEnabled === false;
                        await updateLiveRoomSettings(room.id, profile, { chatEnabled: nextChat });
                        flashPanelNotice(nextChat ? 'Live chat enabled.' : 'Live chat paused.');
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

                    {isHost && (
                      <>
                        <button
                          type="button"
                          onClick={handleToggleMic}
                          className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
                            micMuted
                              ? 'bg-rose-600/25 border-rose-400/40 text-rose-200'
                              : 'bg-white/[0.05] border-white/10 text-white'
                          }`}
                        >
                          {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4 text-emerald-300" />}
                          {micMuted ? 'Unmute Mic' : 'Mute Mic'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = !camOff;
                            setCamOff(next);
                            void agoraController.toggleCamera(next);
                          }}
                          className={`p-3 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${
                            camOff
                              ? 'bg-rose-600/25 border-rose-400/40 text-rose-200'
                              : 'bg-white/[0.05] border-white/10 text-white'
                          }`}
                        >
                          {camOff ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4 text-purple-300" />}
                          {camOff ? 'Camera On' : 'Camera Off'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void agoraController.switchCamera()}
                          className="p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-xs font-semibold text-white flex items-center gap-2"
                        >
                          <SwitchCamera className="w-4 h-4 text-sky-300" />
                          Flip Camera
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowHostPanel(false);
                            setShowThemeModal(true);
                          }}
                          className="p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-xs font-semibold text-white flex items-center gap-2"
                        >
                          <Palette className="w-4 h-4 text-pink-300" />
                          Room Theme
                        </button>
                      </>
                    )}

                    {onMinimize && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowHostPanel(false);
                          onMinimize();
                        }}
                        className="p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-xs font-semibold text-white flex items-center gap-2"
                      >
                        <Minimize2 className="w-4 h-4 text-sky-300" />
                        Minimize Stream
                      </button>
                    )}
                  </div>

                  <form onSubmit={handleSaveHostSettings} className="space-y-3 rounded-2xl bg-[#1A132D] border border-white/10 p-3.5">
                    {isHost && (
                      <>
                        <div>
                          <label className="block text-[11px] text-purple-200 mb-1">Broadcast Title</label>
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
                          <label className="block text-[11px] text-purple-200 mb-1">Stream Description</label>
                          <textarea
                            rows={2}
                            maxLength={240}
                            value={descInput}
                            onChange={(e) => setDescInput(e.target.value)}
                            placeholder="Describe today's stream..."
                            className="w-full p-2.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
                          />
                        </div>
                      </>
                    )}
                    <div>
                      <label className="flex items-center gap-1 text-[11px] text-amber-200 mb-1">
                        <Megaphone className="w-3 h-3" />
                        Pinned Announcement
                      </label>
                      <input
                        type="text"
                        maxLength={240}
                        value={announceInput}
                        onChange={(e) => setAnnounceInput(e.target.value)}
                        placeholder="Welcome to the stream!"
                        className="w-full min-h-[38px] px-3 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="w-full min-h-[38px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-bold text-white disabled:opacity-60"
                    >
                      {savingSettings ? 'Saving...' : 'Save Stream Info'}
                    </button>
                  </form>

                  {/* End Live with 2-Step Confirmation */}
                  {isHost && (
                    <div className="rounded-2xl bg-black/35 border border-white/10 p-3.5 space-y-2.5">
                      {!confirmEnd ? (
                        <button
                          type="button"
                          onClick={() => setConfirmEnd(true)}
                          className="w-full min-h-[42px] rounded-xl bg-rose-600/25 border border-rose-400/40 text-xs font-bold text-rose-200 inline-flex items-center justify-center gap-1.5"
                        >
                          <Power className="w-4 h-4" />
                          End Live Broadcast
                        </button>
                      ) : (
                        <div className="rounded-xl bg-rose-600/20 border border-rose-400/45 p-3 space-y-2">
                          <p className="text-xs text-rose-100 font-medium">
                            End this live broadcast for all viewers and view your session summary?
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
                                setShowHostPanel(false);
                                void handleEndLiveForAll();
                              }}
                              className="px-3.5 py-1.5 rounded-lg bg-rose-600 text-xs font-bold text-white"
                            >
                              Confirm End Live
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {hostTab === 'members' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-purple-200">
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      Active Audience ({participants.length})
                    </span>
                    <span>{moderators.length} Moderators</span>
                  </div>

                  {participants.map((p) => {
                    const isTargetHost = p.userId === room.hostId;
                    const isTargetMod = modIdSet.has(p.userId);
                    const canModerateTarget = !isTargetHost && p.userId !== profile.uid && (isHost || !isTargetMod);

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
                              {isTargetHost ? 'Host' : isTargetMod ? 'Moderator' : p.role}
                            </p>
                          </div>
                        </div>

                        {canModerateTarget && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            {isHost && (
                              <button
                                type="button"
                                onClick={() =>
                                  void toggleRoomModerator({
                                    roomType: 'live',
                                    roomId: room.id,
                                    actor: profile,
                                    target: p,
                                    makeModerator: !isTargetMod,
                                  })
                                }
                                className={`px-2 py-1 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 ${
                                  isTargetMod
                                    ? 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
                                    : 'bg-purple-600/25 text-purple-100 border border-purple-400/30'
                                }`}
                              >
                                {isTargetMod ? <ShieldAlert className="w-3 h-3" /> : <Shield className="w-3 h-3" />}
                                {isTargetMod ? 'Unmod' : 'Make Mod'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={async () => {
                                await kickUserFromRoom({
                                  roomType: 'live',
                                  roomId: room.id,
                                  actor: profile,
                                  target: p,
                                });
                                flashPanelNotice(`Removed ${p.username} from stream.`);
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

              {hostTab === 'activity' && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-purple-200 inline-flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-sky-300" />
                    Recent Stream Activity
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
      )}

      {/* SEPARATE NORMAL VIEWER CONTROL PANEL */}
      {showUserPanel && !isHostOrMod && profile && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-md max-h-[86vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#140F22] border border-purple-400/25 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="min-w-0">
                <h3 className="text-sm font-display font-bold text-white truncate">Stream Controls &amp; Info</h3>
                <p className="text-[11px] text-purple-200/75 truncate">
                  Hosted by {room.hostName} · {Math.max(room.viewerCount, participants.length)} watching
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowUserPanel(false)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* Stream Info */}
              <div className="rounded-2xl bg-[#1A132D] border border-white/10 p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
                    <Info className="w-3.5 h-3.5 text-purple-300" />
                    {room.title}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] text-purple-100">
                    {room.category}
                  </span>
                </div>
                {room.description && <p className="text-xs text-purple-200/80">{room.description}</p>}
                {room.announcement && (
                  <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 px-3 py-2 text-[11px] text-amber-100 flex items-start gap-2">
                    <Megaphone className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                    <span>{room.announcement}</span>
                  </div>
                )}
              </div>

              {/* Local Speaker Volume Control */}
              <div className="rounded-2xl bg-[#1A132D] border border-white/10 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                    <Volume2 className="w-4 h-4 text-sky-300" />
                    Stream Audio Volume
                  </span>
                  <span className="font-mono text-purple-200">{speakerVolume}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={speakerVolume}
                  onChange={(e) => {
                    const nextVol = Number(e.target.value);
                    setSpeakerVolume(nextVol);
                    agoraController.setSpeakerVolume(nextVol);
                  }}
                  className="w-full accent-purple-500 cursor-pointer"
                  aria-label="Stream speaker volume"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {onMinimize && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowUserPanel(false);
                      onMinimize();
                    }}
                    className="p-3 rounded-2xl bg-white/[0.06] border border-white/10 text-xs font-medium text-white flex items-center gap-2"
                  >
                    <Minimize2 className="w-4 h-4 text-sky-300" />
                    Minimize Stream
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    void handleShare();
                    setShowUserPanel(false);
                  }}
                  className="p-3 rounded-2xl bg-white/[0.06] border border-white/10 text-xs font-medium text-white flex items-center gap-2"
                >
                  <Share2 className="w-4 h-4 text-purple-300" />
                  Copy Share Link
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowUserPanel(false);
                    setShowReportModal(true);
                  }}
                  className="p-3 rounded-2xl bg-white/[0.06] border border-white/10 text-xs font-medium text-amber-300 flex items-center gap-2"
                >
                  <Flag className="w-4 h-4" />
                  Report Host
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await blockUserAccount(profile.uid, room.hostId, room.hostName);
                    setShowUserPanel(false);
                    void handleLeaveAudience();
                  }}
                  className="p-3 rounded-2xl bg-white/[0.06] border border-white/10 text-xs font-medium text-rose-300 flex items-center gap-2"
                >
                  <Ban className="w-4 h-4" />
                  Block Host
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowUserPanel(false);
                  void handleLeaveAudience();
                }}
                className="w-full min-h-[42px] rounded-xl bg-rose-600/85 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5"
              >
                <LogOut className="w-4 h-4" />
                Leave Live Stream
              </button>
            </div>
          </div>
        </div>
      )}

      <GiftSheetModal
        open={showGiftModal}
        onClose={() => setShowGiftModal(false)}
        receiverId={room.hostId}
        receiverName={room.hostName}
        roomId={room.id}
        roomType="live"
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
        roomType="live"
        currentThemeId={room.themeId}
      />

      {showReportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-w-sm w-full rounded-3xl bg-[#140F22] border border-white/15 p-5 space-y-4">
            <h3 className="text-base font-display font-bold text-white">Report Stream / Host</h3>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#1F1538] border border-white/15 text-xs text-white"
            >
              <option>Inappropriate content</option>
              <option>Harassment or hate speech</option>
              <option>Spam or scam</option>
              <option>Underage safety concern</option>
            </select>
            <textarea
              rows={3}
              maxLength={500}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder="Optional details..."
              className="w-full p-3 rounded-xl bg-black/35 border border-white/15 text-xs text-white"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="px-4 py-2 rounded-xl bg-white/10 text-xs text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!profile) return;
                  await submitModerationReport({
                    reporterId: profile.uid,
                    targetType: 'liveRoom',
                    targetUserId: room.hostId,
                    targetRoomId: room.id,
                    reason: reportReason,
                    details: reportDetails,
                  });
                  setShowReportModal(false);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-xs font-semibold text-white"
              >
                Submit Report
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
