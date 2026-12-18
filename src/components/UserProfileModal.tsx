import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import {
  Award,
  Check,
  Copy,
  Crown,
  Flame,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  Phone,
  QrCode,
  ShieldAlert,
  Sparkles,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_STORE_COSMETICS } from '../lib/catalogDefaults';
import { db } from '../lib/firebase';
import {
  blockUserAccount,
  recordProfileVisitor,
  removeFriendRelation,
  setFriendRelation,
  submitModerationReport,
  toggleFollowUser,
} from '../lib/firestoreService';
import {
  AUDIO_CALL_POINT_COST,
  buildProfileQrMatrix,
  deriveUserBadges,
  formatCompactScore,
} from '../lib/formatters';
import type { CallType, UserProfile } from '../types/xeqi';

interface UserProfileModalProps {
  userId: string;
  initialProfile?: Partial<UserProfile>;
  onClose: () => void;
  onStartChat?: (userId: string) => void;
  onStartCall?: (target: UserProfile, callType: CallType) => void;
}

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  userId,
  initialProfile,
  onClose,
  onStartChat,
  onStartCall,
}) => {
  const { profile: myProfile, followingIds } = useAuth();
  const [target, setTarget] = useState<UserProfile | null>(
    initialProfile && initialProfile.uid ? (initialProfile as UserProfile) : null
  );
  const [loading, setLoading] = useState(true);
  const [isFriend, setIsFriend] = useState(false);
  const [isBestFriend, setIsBestFriend] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const [wallTab, setWallTab] = useState<'photos' | 'videos'>('photos');
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'profiles', userId));
        if (active && snap.exists()) {
          setTarget(snap.data() as UserProfile);
        }
        if (myProfile && myProfile.uid !== userId) {
          const friendSnap = await getDoc(doc(db, 'profiles', myProfile.uid, 'friends', userId));
          if (active && friendSnap.exists()) {
            setIsFriend(true);
            setIsBestFriend(Boolean(friendSnap.data().isBestFriend));
          }
          void recordProfileVisitor(userId, myProfile);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [userId, myProfile]);

  const qrMatrix = useMemo(
    () => buildProfileQrMatrix(`xeqi://user/${target?.xeqiId || userId}`),
    [target?.xeqiId, userId]
  );

  if (!target && loading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
        <div className="w-10 h-10 rounded-full border-2 border-purple-500/30 border-t-purple-400 animate-spin" />
      </div>
    );
  }

  if (!target) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
        <div className="max-w-sm w-full rounded-3xl bg-[#140F22] border border-purple-400/25 p-6 text-center space-y-4">
          <p className="text-sm text-purple-200">User profile not found.</p>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-full bg-purple-600 text-xs font-bold text-white"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  const isMe = myProfile?.uid === target.uid;
  const isFollowing = followingIds.includes(target.uid);
  const frame = DEFAULT_STORE_COSMETICS.find((f) => f.id === target.activeFrameId);
  const badges = deriveUserBadges(target);
  const scoreValue = Math.max(0, Number(target.totalScore ?? 0));
  const wealthLv = Math.max(1, Number(target.wealthLevel ?? target.level ?? 1));
  const charmLv = Math.max(1, Number(target.charmLevel ?? 1));
  const photos = target.photoWall || [];
  const videos = target.videoWall || [];

  const handleToggleFriend = async (bestFriend: boolean) => {
    if (!myProfile || isMe) return;
    if (isFriend && isBestFriend === bestFriend) {
      await removeFriendRelation(myProfile.uid, target.uid);
      setIsFriend(false);
      setIsBestFriend(false);
      setStatusMsg('Removed from Friends.');
    } else {
      await setFriendRelation({
        currentUserId: myProfile.uid,
        target,
        isBestFriend: bestFriend,
      });
      setIsFriend(true);
      setIsBestFriend(bestFriend);
      setStatusMsg(bestFriend ? 'Marked as Best Friend.' : 'Added to Friends.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="max-w-lg w-full rounded-3xl bg-[#120D20] border border-purple-400/25 overflow-hidden max-h-[92vh] overflow-y-auto shadow-2xl">
        {/* Cover */}
        <div className="relative h-36 bg-[#0B0617]">
          {target.coverUrl ? (
            <img
              src={target.coverUrl}
              alt={target.username}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-purple-900/50 via-[#150B2E] to-blue-900/40" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#120D20] via-transparent to-black/30" />

          <div className="absolute top-3 right-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowQr((v) => !v)}
              className="w-9 h-9 rounded-full bg-black/50 border border-white/15 flex items-center justify-center text-white"
              aria-label="User QR Code"
            >
              <QrCode className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-black/50 border border-white/15 flex items-center justify-center text-white"
              aria-label="Close profile"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 pb-6 -mt-12 relative space-y-4">
          {/* Avatar + Identity */}
          <div className="flex items-end gap-3.5">
            <div
              className={`w-20 h-20 rounded-full p-1 shrink-0 ${
                frame
                  ? `bg-gradient-to-tr ${frame.accentGradient} animate-pulse`
                  : target.vipTier !== 'none'
                  ? 'bg-gradient-to-tr from-amber-300 via-fuchsia-500 to-cyan-400 animate-pulse'
                  : 'bg-gradient-to-tr from-purple-500 to-indigo-500'
              }`}
            >
              {target.avatarUrl ? (
                <img
                  src={target.avatarUrl}
                  alt={target.username}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-cover bg-[#140F22]"
                />
              ) : (
                <div className="w-full h-full rounded-full bg-[#140F22] flex items-center justify-center text-lg font-display font-bold text-white">
                  {target.username.slice(0, 2).toUpperCase()}
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 pb-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg font-display font-bold text-white truncate">{target.username}</h3>
                {target.isTopGifter && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-300 to-orange-500 text-[10px] font-bold text-slate-950">
                    <Sparkles className="w-2.5 h-2.5" />
                    Top Gifter
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(target.xeqiId);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
                className="mt-0.5 inline-flex items-center gap-1.5 text-xs font-mono text-purple-200/75 hover:text-white"
              >
                ID: {target.xeqiId}
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              </button>
            </div>
          </div>

          {/* Badges Row */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {target.vipTier !== 'none' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#FDE68A] to-[#D97706] text-[10px] font-bold text-slate-950 uppercase">
                <Crown className="w-3 h-3" />
                {target.vipTier}
              </span>
            )}
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-[10px] font-bold text-amber-200">
              <Flame className="w-3 h-3" />
              Wealth Lv.{wealthLv}
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-pink-500/20 border border-pink-400/35 text-[10px] font-bold text-pink-200">
              <Heart className="w-3 h-3" />
              Charm Lv.{charmLv}
            </span>
            {badges.map((b) => (
              <span
                key={b.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-600/25 border border-purple-400/30 text-[10px] font-semibold text-purple-100"
              >
                <Award className="w-2.5 h-2.5 text-purple-300" />
                {b.label}
              </span>
            ))}
          </div>

          {target.bio && <p className="text-xs text-purple-100/80">{target.bio}</p>}

          {/* Stats Grid including Total Score (up to 100M compact formatting) */}
          <div className="grid grid-cols-4 gap-2 rounded-2xl bg-[#181229] border border-white/10 p-3 text-center">
            <div>
              <p className="text-sm font-mono font-bold text-amber-300" title={scoreValue.toLocaleString()}>
                {formatCompactScore(scoreValue)}
              </p>
              <p className="text-[10px] text-purple-200/70">Score</p>
            </div>
            <div>
              <p className="text-sm font-mono font-bold text-white">{formatCompactScore(target.followersCount)}</p>
              <p className="text-[10px] text-purple-200/70">Followers</p>
            </div>
            <div>
              <p className="text-sm font-mono font-bold text-white">{formatCompactScore(target.followingCount)}</p>
              <p className="text-[10px] text-purple-200/70">Following</p>
            </div>
            <div>
              <p className="text-sm font-mono font-bold text-white">
                {formatCompactScore(target.visitorsCount ?? 0)}
              </p>
              <p className="text-[10px] text-purple-200/70">Visitors</p>
            </div>
          </div>

          {/* QR Drawer */}
          {showQr && (
            <div className="rounded-2xl bg-[#19132B] border border-purple-400/30 p-4 flex items-center gap-4">
              <svg
                viewBox={`0 0 ${qrMatrix.length} ${qrMatrix.length}`}
                className="w-24 h-24 rounded-xl bg-white p-1.5 shrink-0"
              >
                {qrMatrix.map((row, r) =>
                  row.map((on, c) =>
                    on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#080511" /> : null
                  )
                )}
              </svg>
              <div className="space-y-1 text-xs">
                <p className="font-display font-bold text-white">{target.username}&apos;s XEQI QR</p>
                <p className="text-purple-200/75 font-mono">ID: {target.xeqiId}</p>
                <p className="text-[11px] text-purple-300/70">Scan or copy ID to connect instantly.</p>
              </div>
            </div>
          )}

          {/* Primary Actions for Visitors */}
          {!isMe && myProfile && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2.5">
                {onStartCall && (
                  <>
                    <button
                      type="button"
                      onClick={() => onStartCall(target, 'audio')}
                      className="min-h-[44px] px-3 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-bold text-white inline-flex items-center justify-center gap-2"
                    >
                      <Phone className="w-4 h-4" />
                      Audio Call ({AUDIO_CALL_POINT_COST} pts)
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall(target, 'video')}
                      className="min-h-[44px] px-3 rounded-2xl bg-gradient-to-r from-sky-500 to-indigo-600 text-xs font-bold text-white inline-flex items-center justify-center gap-2"
                    >
                      <Video className="w-4 h-4" />
                      Video Call (Free)
                    </button>
                  </>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => void toggleFollowUser(myProfile, target, isFollowing)}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                    isFollowing
                      ? 'bg-white/10 text-purple-200 border border-white/15'
                      : 'bg-pink-600 text-white'
                  }`}
                >
                  {isFollowing ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                  {isFollowing ? 'Following' : 'Follow'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleFriend(!isBestFriend)}
                  className={`min-h-[38px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                    isBestFriend
                      ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                      : 'bg-white/10 text-white border border-white/15'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${isBestFriend ? 'fill-amber-300 text-amber-300' : ''}`} />
                  {isBestFriend ? 'Bestie' : isFriend ? 'Bestie+' : 'Add Friend'}
                </button>

                {onStartChat && (
                  <button
                    type="button"
                    onClick={() => {
                      onStartChat(target.uid);
                      onClose();
                    }}
                    className="min-h-[38px] rounded-xl bg-white/10 border border-white/15 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Message
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between pt-1 text-[11px] text-purple-300/70">
                <button
                  type="button"
                  onClick={async () => {
                    await submitModerationReport({
                      reporterId: myProfile.uid,
                      targetType: 'user',
                      targetUserId: target.uid,
                      reason: 'Inappropriate profile behavior',
                    });
                    setStatusMsg('Report submitted to moderation team.');
                  }}
                  className="inline-flex items-center gap-1 hover:text-amber-300"
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Report
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await blockUserAccount(myProfile.uid, target.uid, target.username);
                    setStatusMsg('User blocked.');
                  }}
                  className="hover:text-rose-300"
                >
                  Block User
                </button>
              </div>
            </div>
          )}

          {statusMsg && <p className="text-xs text-emerald-300 text-center">{statusMsg}</p>}

          {/* Photo Wall & Video Wall */}
          <div className="space-y-2.5 pt-2 border-t border-white/10">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setWallTab('photos')}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold ${
                  wallTab === 'photos' ? 'bg-purple-600 text-white' : 'bg-white/5 text-purple-200/70'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5 inline mr-1" />
                Photo Wall ({photos.length})
              </button>
              <button
                type="button"
                onClick={() => setWallTab('videos')}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold ${
                  wallTab === 'videos' ? 'bg-purple-600 text-white' : 'bg-white/5 text-purple-200/70'
                }`}
              >
                <Video className="w-3.5 h-3.5 inline mr-1" />
                Video Wall ({videos.length})
              </button>
            </div>

            {wallTab === 'photos' ? (
              photos.length === 0 ? (
                <p className="text-xs text-purple-200/60 py-4 text-center">No photos added yet.</p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {photos.map((item) => (
                    <div key={item.id} className="aspect-square rounded-xl overflow-hidden bg-black/40 border border-white/10">
                      <img
                        src={item.url}
                        alt={item.caption || 'Photo'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              )
            ) : videos.length === 0 ? (
              <p className="text-xs text-purple-200/60 py-4 text-center">No videos added yet.</p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {videos.map((item) => (
                  <div key={item.id} className="aspect-video rounded-xl overflow-hidden bg-black border border-white/10">
                    <video src={item.url} controls className="w-full h-full object-cover" />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
