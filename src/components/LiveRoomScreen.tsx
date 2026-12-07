import React, { useEffect, useRef, useState } from 'react';
import { collection, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import type { IAgoraRTCRemoteUser } from 'agora-rtc-sdk-ng';
import {
  Ban,
  Camera,
  CameraOff,
  Check,
  Coins,
  Eye,
  Flag,
  Gift,
  Heart,
  Mic,
  MicOff,
  Palette,
  Send,
  Share2,
  SwitchCamera,
  UserPlus,
  Volume2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { agoraController } from '../lib/agoraService';
import { db } from '../lib/firebase';
import {
  blockUserAccount,
  endLiveRoom,
  joinLiveRoomRecord,
  leaveLiveRoomRecord,
  likeLiveRoom,
  postLiveComment,
  submitModerationReport,
  toggleFollowUser,
} from '../lib/firestoreService';
import type { GiftItem, LiveRoom, RoomComment } from '../types/xeqi';
import { ActiveGiftBanner, GiftAnimationOverlay } from './GiftEffects';
import { GiftSheetModal } from './GiftSheetModal';
import { ThemeBackdrop } from './ThemeBackdrop';
import { ThemePickerModal } from './ThemePickerModal';

interface LiveRoomScreenProps {
  initialRoom: LiveRoom;
  onExit: () => void;
  onOpenStore: () => void;
}

export const LiveRoomScreen: React.FC<LiveRoomScreenProps> = ({ initialRoom, onExit, onOpenStore }) => {
  const { profile, followingIds, blockedUsers } = useAuth();
  const [room, setRoom] = useState<LiveRoom>(initialRoom);
  const [comments, setComments] = useState<RoomComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [agoraStatus, setAgoraStatus] = useState<'connecting' | 'connected' | 'config_required' | 'error'>('connecting');
  const [agoraNote, setAgoraNote] = useState('');
  const [remoteUsers, setRemoteUsers] = useState<IAgoraRTCRemoteUser[]>([]);
  const [showGiftModal, setShowGiftModal] = useState(false);
  const [showThemeModal, setShowThemeModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportReason, setReportReason] = useState('Inappropriate content');
  const [reportDetails, setReportDetails] = useState('');
  const [activeGiftBanner, setActiveGiftBanner] = useState<ActiveGiftBanner | null>(null);
  const [floatingHearts, setFloatingHearts] = useState<number[]>([]);
  const [shareCopied, setShareCopied] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const localVideoRef = useRef<HTMLDivElement | null>(null);
  const remoteVideoRef = useRef<HTMLDivElement | null>(null);
  const commentsEndRef = useRef<HTMLDivElement | null>(null);

  const isHost = profile?.uid === room.hostId;
  const isFollowing = followingIds.includes(room.hostId);
  const blockedSet = new Set(blockedUsers.map((b) => b.blockedUserId));

  // Subscribe to live room document & comments
  useEffect(() => {
    const unsubRoom = onSnapshot(doc(db, 'liveRooms', initialRoom.id), (snap) => {
      if (snap.exists()) {
        const data = snap.data() as LiveRoom;
        setRoom(data);
        if (data.status === 'ended' && !isHost) {
          onExit();
        }
      }
    });

    const q = query(
      collection(db, 'liveRooms', initialRoom.id, 'comments'),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const unsubComments = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => d.data() as RoomComment).reverse();
      setComments(list);
    });

    return () => {
      unsubRoom();
      unsubComments();
    };
  }, [initialRoom.id, isHost, onExit]);

  // Auto scroll chat
  useEffect(() => {
    commentsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [comments.length]);

  // Join Firestore presence & Agora real-time stream
  useEffect(() => {
    if (!profile) return;
    let active = true;

    void joinLiveRoomRecord(initialRoom.id, profile, isHost);

    (async () => {
      try {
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
          if (isHost && joinResult.audioOnly) {
            setCamOff(true);
          } else if (isHost && localVideoRef.current) {
            agoraController.playLocalVideo(localVideoRef.current);
          }
        }
      } catch (err) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : 'Unable to connect Agora media stream.';
        if (msg.includes('AGORA_NOT_CONFIGURED') || msg.includes('AGORA_APP_ID')) {
          setAgoraStatus('config_required');
          setAgoraNote(msg);
        } else {
          setAgoraStatus('error');
          setAgoraNote(msg);
        }
      }
    })();

    return () => {
      active = false;
      void agoraController.leaveActiveChannel();
      void leaveLiveRoomRecord(initialRoom.id, profile.uid, isHost);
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

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !commentText.trim()) return;
    const msg = commentText;
    setCommentText('');
    await postLiveComment(room.id, profile, msg);
  };

  const handleLike = async () => {
    setFloatingHearts((prev) => [...prev.slice(-8), Date.now()]);
    await likeLiveRoom(room.id, room.hostId);
  };

  const handleLeaveOrEnd = async () => {
    await agoraController.leaveActiveChannel();
    if (isHost) {
      await endLiveRoom(room.id);
    } else if (profile) {
      await leaveLiveRoomRecord(room.id, profile.uid, false);
    }
    onExit();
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
      receiverName: room.hostName,
      gift,
      quantity,
    });
    window.setTimeout(() => setActiveGiftBanner(null), 3400);
  };

  return (
    <div className="fixed inset-0 z-40 bg-[#0B0618] flex flex-col lg:flex-row overflow-hidden">
      <GiftAnimationOverlay banner={activeGiftBanner} />

      {/* Video Stage */}
      <div className="relative flex-1 flex flex-col justify-between overflow-hidden">
        <ThemeBackdrop themeId={room.themeId} />

        {/* Real Agora Video Containers */}
        {isHost ? (
          <div ref={localVideoRef} className="absolute inset-0 z-10 w-full h-full object-cover" />
        ) : (
          <div ref={remoteVideoRef} className="absolute inset-0 z-10 w-full h-full object-cover" />
        )}

        {/* Fallback when camera off or Agora waiting on server credentials */}
        {(camOff || agoraStatus !== 'connected' || (!isHost && !remoteUsers.some((u) => u.hasVideo))) && (
          <div className="relative z-10 flex-1 flex flex-col items-center justify-center p-6 text-center pointer-events-none">
            <div className="w-24 h-24 rounded-full bg-gradient-to-tr from-purple-500 to-pink-500 p-1 shadow-2xl">
              {room.hostAvatar ? (
                <img
                  src={room.hostAvatar}
                  alt={room.hostName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-cover"
                />
              ) : (
                <div className="w-full h-full rounded-full bg-[#190B36] flex items-center justify-center text-2xl font-display font-bold">
                  {room.hostName.slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>
            <p className="mt-3 text-base font-display font-bold text-white">{room.hostName}</p>
            {agoraStatus === 'config_required' && (
              <div className="mt-3 max-w-sm rounded-2xl bg-black/65 border border-amber-400/35 px-4 py-2.5 text-xs text-amber-200 backdrop-blur-md">
                {agoraNote}
              </div>
            )}
            {agoraStatus === 'error' && (
              <div className="mt-3 max-w-sm rounded-2xl bg-black/65 border border-rose-400/35 px-4 py-2.5 text-xs text-rose-200 backdrop-blur-md">
                {agoraNote}
              </div>
            )}
          </div>
        )}

        {autoplayBlocked && (
          <div className="relative z-20 flex justify-center px-4 pb-2">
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

        {/* Floating Likes */}
        <div className="pointer-events-none absolute right-6 bottom-28 z-20 flex flex-col items-center">
          {floatingHearts.map((id) => (
            <Heart key={id} className="animate-xeqi-float w-7 h-7 text-pink-400 fill-pink-400" />
          ))}
        </div>

        {/* Top Bar Overlay */}
        <div className="relative z-20 flex items-center justify-between gap-3 p-4 bg-gradient-to-b from-black/75 to-transparent">
          <div className="flex items-center gap-2.5 min-w-0 bg-black/45 backdrop-blur-md border border-white/15 rounded-full py-1.5 pl-1.5 pr-3">
            <div className="w-9 h-9 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold">
              {room.hostAvatar ? (
                <img src={room.hostAvatar} alt={room.hostName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                room.hostName.slice(0, 2).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-white truncate">{room.hostName}</p>
              <p className="text-[11px] text-purple-200/80 flex items-center gap-1.5 truncate">
                <span>{room.title}</span>
                <span>·</span>
                <span className="inline-flex items-center gap-0.5 font-mono tabular-nums text-amber-300">
                  <Coins className="w-3 h-3" />
                  {room.giftTotalCoins.toLocaleString()}
                </span>
              </p>
            </div>
            {!isHost && profile && (
              <button
                type="button"
                onClick={() => toggleFollowUser(profile, { uid: room.hostId, username: room.hostName }, isFollowing)}
                className={`ml-1 px-3 py-1 rounded-full text-xs font-semibold shrink-0 transition-colors ${
                  isFollowing ? 'bg-white/15 text-white' : 'bg-pink-500 text-white hover:bg-pink-600'
                }`}
              >
                {isFollowing ? 'Following' : 'Follow'}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/50 border border-white/15 text-xs font-mono tabular-nums text-white">
              <Eye className="w-3.5 h-3.5 text-pink-300" />
              {room.viewerCount.toLocaleString()}
            </span>
            <button
              type="button"
              onClick={handleLeaveOrEnd}
              className="w-10 h-10 rounded-full bg-black/55 border border-white/15 hover:bg-rose-600/80 flex items-center justify-center text-white transition-colors"
              aria-label={isHost ? 'End live session' : 'Leave live session'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Bottom Stage Controls */}
        <div className="relative z-20 p-4 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent">
          <div className="flex items-center gap-2">
            {isHost ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const next = !micMuted;
                    setMicMuted(next);
                    void agoraController.toggleMicrophone(next);
                  }}
                  className={`w-11 h-11 rounded-full flex items-center justify-center border ${
                    micMuted ? 'bg-rose-600 border-rose-400 text-white' : 'bg-black/50 border-white/20 text-white'
                  }`}
                  aria-label="Toggle microphone"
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
                  className={`w-11 h-11 rounded-full flex items-center justify-center border ${
                    camOff ? 'bg-rose-600 border-rose-400 text-white' : 'bg-black/50 border-white/20 text-white'
                  }`}
                  aria-label="Toggle camera"
                >
                  {camOff ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => void agoraController.switchCamera()}
                  className="w-11 h-11 rounded-full bg-black/50 border border-white/20 text-white flex items-center justify-center"
                  aria-label="Switch camera"
                >
                  <SwitchCamera className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowThemeModal(true)}
                  className="w-11 h-11 rounded-full bg-black/50 border border-white/20 text-white flex items-center justify-center"
                  aria-label="Change room theme"
                >
                  <Palette className="w-4 h-4" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setShowGiftModal(true)}
                  className="min-h-[44px] px-4 rounded-full bg-gradient-to-r from-pink-500 to-purple-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-lg"
                >
                  <Gift className="w-4 h-4" />
                  Send Gift
                </button>
                <button
                  type="button"
                  onClick={handleLike}
                  className="w-11 h-11 rounded-full bg-black/50 border border-white/20 text-pink-400 flex items-center justify-center hover:scale-105 transition-transform"
                  aria-label="Like stream"
                >
                  <Heart className="w-5 h-5 fill-pink-500" />
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShare}
              className="w-11 h-11 rounded-full bg-black/50 border border-white/20 text-white flex items-center justify-center"
              aria-label="Share live room"
            >
              {shareCopied ? <Check className="w-4 h-4 text-emerald-300" /> : <Share2 className="w-4 h-4" />}
            </button>
            {!isHost && (
              <>
                <button
                  type="button"
                  onClick={() => setShowReportModal(true)}
                  className="w-11 h-11 rounded-full bg-black/50 border border-white/20 text-amber-300 flex items-center justify-center"
                  aria-label="Report user"
                >
                  <Flag className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!profile) return;
                    await blockUserAccount(profile.uid, room.hostId, room.hostName);
                    onExit();
                  }}
                  className="w-11 h-11 rounded-full bg-black/50 border border-white/20 text-rose-300 flex items-center justify-center"
                  aria-label="Block host"
                >
                  <Ban className="w-4 h-4" />
                </button>
              </>
            )}
            {isHost && (
              <button
                type="button"
                onClick={handleLeaveOrEnd}
                className="min-h-[42px] px-4 rounded-full bg-rose-600 hover:bg-rose-700 text-xs font-semibold text-white"
              >
                End Live
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Live Chat Panel */}
      <div className="h-72 lg:h-full lg:w-96 bg-[#130826] border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
          <span className="text-xs font-semibold text-purple-100">Live Chat</span>
          <span className="text-[11px] font-mono tabular-nums text-pink-300">{room.likesCount.toLocaleString()} Likes</span>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
          {comments
            .filter((c) => !blockedSet.has(c.userId))
            .map((c) => (
              <div
                key={c.id}
                className={`rounded-2xl px-3 py-2 text-xs ${
                  c.type === 'gift'
                    ? 'bg-gradient-to-r from-pink-500/20 to-purple-600/20 border border-pink-400/30'
                    : c.type === 'join'
                    ? 'bg-white/[0.04] text-purple-200/80'
                    : 'bg-white/[0.07]'
                }`}
              >
                <span className="font-semibold text-pink-300 mr-1.5">
                  Lv.{c.userLevel || 1} {c.username}
                </span>
                <span className="text-white/95 break-words">{c.text}</span>
              </div>
            ))}
          <div ref={commentsEndRef} />
        </div>

        <form onSubmit={handleSendComment} className="p-3 border-t border-white/10 flex items-center gap-2">
          <input
            type="text"
            maxLength={300}
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="Say hi to the host..."
            className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-black/35 border border-white/15 text-xs text-white placeholder:text-purple-300/50 focus:outline-none focus:border-pink-400"
          />
          <button
            type="submit"
            className="w-11 h-11 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 text-white flex items-center justify-center shrink-0"
            aria-label="Send comment"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>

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
          <div className="max-w-sm w-full rounded-3xl bg-[#160B2E] border border-white/15 p-5 space-y-4">
            <h3 className="text-base font-display font-bold text-white">Report Stream / Host</h3>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#221145] border border-white/15 text-xs text-white"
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
