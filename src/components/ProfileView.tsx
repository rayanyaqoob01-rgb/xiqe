import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import {
  Award,
  Camera,
  ChevronRight,
  Coins,
  Crown,
  Edit3,
  Eye,
  FileWarning,
  Flame,
  Heart,
  Home,
  Image as ImageIcon,
  LogOut,
  Phone,
  Plus,
  QrCode,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserX,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { COUNTRIES, DEFAULT_STORE_COSMETICS, LIVE_CATEGORIES } from '../lib/catalogDefaults';
import { db } from '../lib/firebase';
import {
  removeFriendRelation,
  removeWallMedia,
  submitHostApplication,
  unblockUserAccount,
  updateProfileInfo,
  uploadProfileAsset,
  uploadWallMedia,
} from '../lib/firestoreService';
import { buildProfileQrMatrix, deriveUserBadges, formatCompactScore } from '../lib/formatters';
import type {
  FollowRelation,
  FriendRelation,
  LiveRoom,
  ModerationReport,
  PartyRoom,
  ProfileVisitor,
} from '../types/xeqi';

interface ProfileViewProps {
  onOpenWallet: () => void;
  onOpenVipMembership: () => void;
  onOpenMyRooms: () => void;
  onOpenAdminPanel: () => void;
  onOpenUserProfile?: (userId: string) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  onOpenWallet,
  onOpenVipMembership,
  onOpenMyRooms,
  onOpenAdminPanel,
  onOpenUserProfile,
}) => {
  const {
    firebaseUser,
    isAdmin,
    userPrivate,
    profile,
    wallet,
    pointWallet,
    vip,
    blockedUsers,
    logout,
    deleteAccount,
  } = useAuth();

  const [showEditModal, setShowEditModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showVisitorsModal, setShowVisitorsModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showMediaWallModal, setShowMediaWallModal] = useState<'photo' | 'video' | null>(null);
  const [showSocialModal, setShowSocialModal] = useState<'followers' | 'following' | 'friends' | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [myLiveRooms, setMyLiveRooms] = useState<LiveRoom[]>([]);
  const [myPartyRooms, setMyPartyRooms] = useState<PartyRoom[]>([]);
  const [visitors, setVisitors] = useState<ProfileVisitor[]>([]);
  const [followers, setFollowers] = useState<FollowRelation[]>([]);
  const [following, setFollowing] = useState<FollowRelation[]>([]);
  const [friends, setFriends] = useState<FriendRelation[]>([]);

  const [editUsername, setEditUsername] = useState(profile?.username || '');
  const [editBio, setEditBio] = useState(profile?.bio || '');
  const [editCountryCode, setEditCountryCode] = useState(profile?.countryCode || 'ALL');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [hostAppOpen, setHostAppOpen] = useState(false);
  const [hostCategory, setHostCategory] = useState<string>(LIVE_CATEGORIES[0]);
  const [hostBio, setHostBio] = useState('');
  const [hostSchedule, setHostSchedule] = useState('');
  const [hostSubmitting, setHostSubmitting] = useState(false);
  const [hostFeedback, setHostFeedback] = useState('');

  useEffect(() => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    const unsubReports = onSnapshot(
      query(collection(db, 'reports'), where('reporterId', '==', uid), limit(25)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as ModerationReport)
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setReports(list);
      }
    );
    const unsubLive = onSnapshot(
      query(collection(db, 'liveRooms'), where('hostId', '==', uid), limit(15)),
      (snap) => setMyLiveRooms(snap.docs.map((d) => d.data() as LiveRoom))
    );
    const unsubParty = onSnapshot(
      query(collection(db, 'partyRooms'), where('ownerId', '==', uid), limit(15)),
      (snap) => setMyPartyRooms(snap.docs.map((d) => d.data() as PartyRoom))
    );
    const unsubVisitors = onSnapshot(
      query(collection(db, 'profiles', uid, 'visitors'), limit(30)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as ProfileVisitor)
          .sort((a, b) => (b.visitedAt?.toMillis?.() ?? 0) - (a.visitedAt?.toMillis?.() ?? 0));
        setVisitors(list);
      }
    );
    const unsubFollowers = onSnapshot(
      query(collection(db, 'profiles', uid, 'followers'), limit(60)),
      (snap) => setFollowers(snap.docs.map((d) => d.data() as FollowRelation))
    );
    const unsubFollowing = onSnapshot(
      query(collection(db, 'profiles', uid, 'following'), limit(60)),
      (snap) => setFollowing(snap.docs.map((d) => d.data() as FollowRelation))
    );
    const unsubFriends = onSnapshot(
      query(collection(db, 'profiles', uid, 'friends'), limit(60)),
      (snap) => setFriends(snap.docs.map((d) => d.data() as FriendRelation))
    );

    return () => {
      unsubReports();
      unsubLive();
      unsubParty();
      unsubVisitors();
      unsubFollowers();
      unsubFollowing();
      unsubFriends();
    };
  }, [firebaseUser]);

  useEffect(() => {
    if (profile) {
      setEditUsername(profile.username);
      setEditBio(profile.bio || '');
      setEditCountryCode(profile.countryCode || 'ALL');
    }
  }, [profile]);

  const qrMatrix = useMemo(
    () => buildProfileQrMatrix(`xeqi://user/${profile?.xeqiId || profile?.uid || 'xeqi'}`),
    [profile?.xeqiId, profile?.uid]
  );

  if (!profile || !firebaseUser) return null;

  const activeFrame = DEFAULT_STORE_COSMETICS.find((f) => f.id === profile.activeFrameId);
  const badges = deriveUserBadges(profile);
  const scoreValue = Math.max(0, Number(profile.totalScore ?? 0));
  const wealthLv = Math.max(1, Number(profile.wealthLevel ?? profile.level ?? 1));
  const charmLv = Math.max(1, Number(profile.charmLevel ?? 1));
  const bestFriends = friends.filter((f) => f.isBestFriend);
  const photos = profile.photoWall || [];
  const videos = profile.videoWall || [];

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatusMsg('');
    try {
      const c = COUNTRIES.find((x) => x.code === editCountryCode) || COUNTRIES[0];
      await updateProfileInfo(profile.uid, {
        username: editUsername,
        bio: editBio,
        country: c.name,
        countryCode: c.code,
      });
      setShowEditModal(false);
      setStatusMsg('Profile updated.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = async (assetType: 'avatar' | 'cover', file?: File) => {
    if (!file) return;
    setUploading(true);
    setStatusMsg('');
    try {
      await uploadProfileAsset(profile.uid, assetType, file);
      setStatusMsg(`${assetType === 'avatar' ? 'Profile photo' : 'Cover image'} updated.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Storage upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleWallUpload = async (mediaType: 'photo' | 'video', file?: File) => {
    if (!file) return;
    setUploading(true);
    setStatusMsg('');
    try {
      await uploadWallMedia(profile.uid, mediaType, file);
      setStatusMsg(`${mediaType === 'photo' ? 'Photo' : 'Video'} added to your Profile Wall.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Media upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const togglePrivacy = async (key: 'showOnlineStatus' | 'allowDMs' | 'allowRoomInvites' | 'allowCalls') => {
    if (!userPrivate) return;
    const currentVal = key === 'allowCalls' ? userPrivate.privacySettings?.allowCalls ?? true : Boolean(userPrivate.privacySettings?.[key]);
    await updateDoc(doc(db, 'users', profile.uid), {
      privacySettings: {
        ...userPrivate.privacySettings,
        [key]: !currentVal,
      },
      updatedAt: serverTimestamp(),
    });
  };

  return (
    <div className="space-y-5 pb-24 -mx-4 sm:mx-0">
      {/* Top Cosmic Cover Header preserving Reference Screen 7 */}
      <div className="relative overflow-hidden sm:rounded-3xl bg-[#0C071B]">
        <div className="relative h-44 sm:h-48 overflow-hidden">
          {profile.coverUrl ? (
            <img src={profile.coverUrl} alt="Profile cover" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full relative bg-[#0A0618]">
              <div className="absolute -top-10 -left-10 w-64 h-64 rounded-full bg-blue-600/35 blur-3xl" />
              <div className="absolute top-0 right-0 w-72 h-72 rounded-full bg-fuchsia-600/30 blur-3xl" />
              <div className="absolute bottom-0 left-1/3 w-64 h-40 rounded-full bg-purple-700/40 blur-3xl" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-[#080511]" />

          {/* Top-right QR & Edit buttons */}
          <div className="absolute top-3 right-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="w-10 h-10 rounded-xl bg-black/35 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:bg-black/55"
              aria-label="User QR Code"
            >
              <QrCode className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowEditModal(true)}
              className="w-10 h-10 rounded-xl bg-black/35 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:bg-black/55"
              aria-label="Edit profile"
            >
              <Edit3 className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Profile Identity Row matching Reference Screen 7 */}
        <div className="px-5 pb-4 -mt-20 relative z-10">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <div className="absolute -top-2.5 -left-1.5 z-10 w-7 h-7 rounded-full bg-[#0A0618] flex items-center justify-center shadow">
                <Crown className="w-4 h-4 text-amber-400 fill-amber-400" />
              </div>
              <div
                className={`w-20 h-20 rounded-full p-0.5 ${
                  activeFrame
                    ? `bg-gradient-to-tr ${activeFrame.accentGradient} shadow-[0_0_22px_rgba(168,85,247,0.65)] animate-pulse`
                    : vip && vip.tier !== 'none'
                    ? 'bg-gradient-to-tr from-[#F59E0B] via-[#EC4899] to-[#38BDF8] shadow-[0_0_22px_rgba(245,158,11,0.55)] animate-pulse'
                    : 'bg-gradient-to-tr from-[#F59E0B] via-[#FDE68A] to-[#D97706]'
                }`}
              >
                {profile.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.username}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-cover bg-[#140F22]"
                  />
                ) : (
                  <div className="w-full h-full rounded-full bg-[#140F22] flex items-center justify-center text-xl font-display font-bold text-white">
                    {profile.username.slice(0, 2).toUpperCase()}
                  </div>
                )}
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-xl font-display font-bold text-white truncate">{profile.username}</h2>
                {profile.isTopGifter && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-300 to-orange-500 text-[10px] font-bold text-slate-950">
                    <Sparkles className="w-3 h-3" />
                    Top Gifter
                  </span>
                )}
              </div>
              <p className="text-xs font-mono text-purple-200/75 mt-0.5">ID: {profile.xeqiId}</p>
              <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-[#FDE68A] to-[#D97706] text-[11px] font-bold text-slate-950 uppercase">
                  <Crown className="w-3 h-3" />
                  {vip && vip.tier !== 'none' ? vip.tier : 'VIP'}
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-[11px] font-bold text-white font-mono">
                  Lv.{profile.level}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-[10px] font-bold text-amber-200">
                  <Flame className="w-2.5 h-2.5" />W.{wealthLv}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-pink-500/20 border border-pink-400/35 text-[10px] font-bold text-pink-200">
                  <Heart className="w-2.5 h-2.5" />C.{charmLv}
                </span>
              </div>
            </div>
          </div>

          {profile.bio && <p className="mt-3 text-xs text-purple-100/80">{profile.bio}</p>}

          {/* Achievement Badges */}
          {badges.length > 0 && (
            <div className="mt-2.5 flex items-center gap-1.5 flex-wrap">
              {badges.map((b) => (
                <span
                  key={b.id}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-purple-600/25 border border-purple-400/30 text-[10px] font-semibold text-purple-100"
                >
                  <Award className="w-3 h-3 text-amber-300" />
                  {b.label}
                </span>
              ))}
            </div>
          )}

          {statusMsg && <p className="mt-2 text-xs text-emerald-300">{statusMsg}</p>}

          {/* Stats Strip: Following, Followers, Likes, Total Score */}
          <div className="mt-5 grid grid-cols-4 text-center">
            <button type="button" onClick={() => setShowSocialModal('following')} className="hover:opacity-85">
              <p className="text-lg font-display font-bold font-mono tabular-nums text-white">
                {formatCompactScore(profile.followingCount)}
              </p>
              <p className="text-[11px] text-purple-200/70 mt-0.5">Following</p>
            </button>
            <button type="button" onClick={() => setShowSocialModal('followers')} className="hover:opacity-85">
              <p className="text-lg font-display font-bold font-mono tabular-nums text-white">
                {formatCompactScore(profile.followersCount)}
              </p>
              <p className="text-[11px] text-purple-200/70 mt-0.5">Followers</p>
            </button>
            <div>
              <p className="text-lg font-display font-bold font-mono tabular-nums text-white">
                {formatCompactScore(profile.likesCount)}
              </p>
              <p className="text-[11px] text-purple-200/70 mt-0.5">Likes</p>
            </div>
            <div title={`Verified Score: ${scoreValue.toLocaleString()} / 100,000,000`}>
              <p className="text-lg font-display font-bold font-mono tabular-nums text-amber-300">
                {formatCompactScore(scoreValue)}
              </p>
              <p className="text-[11px] text-purple-200/70 mt-0.5">Score</p>
            </div>
          </div>

          {/* Photo Wall, Video Wall & Best Friends Quick Row */}
          <div className="mt-4 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setShowMediaWallModal('photo')}
              className="py-2 px-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-[11px] font-medium text-purple-100 flex items-center justify-center gap-1.5 hover:bg-white/[0.09]"
            >
              <ImageIcon className="w-3.5 h-3.5 text-purple-300" />
              Photos ({photos.length})
            </button>
            <button
              type="button"
              onClick={() => setShowMediaWallModal('video')}
              className="py-2 px-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-[11px] font-medium text-purple-100 flex items-center justify-center gap-1.5 hover:bg-white/[0.09]"
            >
              <Video className="w-3.5 h-3.5 text-sky-300" />
              Videos ({videos.length})
            </button>
            <button
              type="button"
              onClick={() => setShowSocialModal('friends')}
              className="py-2 px-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-[11px] font-medium text-purple-100 flex items-center justify-center gap-1.5 hover:bg-white/[0.09]"
            >
              <Heart className="w-3.5 h-3.5 text-pink-400" />
              Besties ({bestFriends.length})
            </button>
          </div>
        </div>
      </div>

      {/* Grouped Menu List Card preserving Reference Screen 7 */}
      <div className="px-4 sm:px-0">
        <div className="rounded-2xl bg-[#141021] border border-white/10 divide-y divide-white/[0.06] overflow-hidden">
          <button
            type="button"
            onClick={onOpenWallet}
            className="w-full px-4 py-4 flex items-center justify-between text-left hover:bg-white/[0.03] transition-colors"
          >
            <div className="flex items-center gap-3.5">
              <Wallet className="w-5 h-5 text-purple-200/80" />
              <div>
                <span className="text-sm font-medium text-white block">My Wallet &amp; Call Points</span>
                <span className="text-[11px] text-purple-300/75 font-mono">
                  Audio Call Balance: {(pointWallet?.points ?? 0).toLocaleString()} pts
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-5 h-5 rounded-full bg-gradient-to-br from-[#FDE047] to-[#D97706] inline-flex items-center justify-center">
                <Coins className="w-3 h-3 text-slate-950" />
              </span>
              <span className="text-sm font-mono font-bold tabular-nums text-white">
                {(wallet?.coins ?? 0).toLocaleString()}
              </span>
              <ChevronRight className="w-4 h-4 text-purple-200/60" />
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenVipMembership}
            className="w-full px-4 py-4 flex items-center justify-between text-left hover:bg-white/[0.03] transition-colors"
          >
            <div className="flex items-center gap-3.5">
              <Crown className="w-5 h-5 text-amber-400" />
              <span className="text-sm font-medium text-white">VIP Membership</span>
            </div>
            <ChevronRight className="w-4 h-4 text-purple-200/60" />
          </button>

          <button
            type="button"
            onClick={onOpenMyRooms}
            className="w-full px-4 py-4 flex items-center justify-between text-left hover:bg-white/[0.03] transition-colors"
          >
            <div className="flex items-center gap-3.5">
              <Home className="w-5 h-5 text-purple-200/80" />
              <span className="text-sm font-medium text-white">My Rooms</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-purple-300/70">
                {myLiveRooms.length + myPartyRooms.length}
              </span>
              <ChevronRight className="w-4 h-4 text-purple-200/60" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setShowVisitorsModal(true)}
            className="w-full px-4 py-4 flex items-center justify-between text-left hover:bg-white/[0.03] transition-colors"
          >
            <div className="flex items-center gap-3.5">
              <Eye className="w-5 h-5 text-purple-200/80" />
              <span className="text-sm font-medium text-white">Visitors</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-purple-300/70">
                {profile.visitorsCount ?? visitors.length}
              </span>
              <ChevronRight className="w-4 h-4 text-purple-200/60" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setShowSettingsModal(true)}
            className="w-full px-4 py-4 flex items-center justify-between text-left hover:bg-white/[0.03] transition-colors"
          >
            <div className="flex items-center gap-3.5">
              <Settings className="w-5 h-5 text-purple-200/80" />
              <span className="text-sm font-medium text-white">Settings</span>
            </div>
            <ChevronRight className="w-4 h-4 text-purple-200/60" />
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdminPanel}
              className="w-full px-4 py-4 flex items-center justify-between text-left hover:bg-white/[0.03] transition-colors"
            >
              <div className="flex items-center gap-3.5">
                <ShieldCheck className="w-5 h-5 text-purple-400" />
                <span className="text-sm font-medium text-purple-200">Admin Console</span>
              </div>
              <ChevronRight className="w-4 h-4 text-purple-200/60" />
            </button>
          )}
        </div>
      </div>

      {/* Edit Profile Modal */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleSaveProfile}
            className="max-w-md w-full rounded-3xl bg-[#140F22] border border-purple-400/25 p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-white">Edit Profile</h3>
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="min-h-[42px] px-3 rounded-xl bg-white/10 border border-white/15 text-xs font-medium text-white flex items-center justify-center gap-2 cursor-pointer">
                <Camera className="w-4 h-4" />
                {uploading ? 'Uploading...' : 'Change Avatar'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleFileUpload('avatar', e.target.files?.[0])}
                />
              </label>
              <label className="min-h-[42px] px-3 rounded-xl bg-white/10 border border-white/15 text-xs font-medium text-white flex items-center justify-center gap-2 cursor-pointer">
                <Camera className="w-4 h-4" />
                {uploading ? 'Uploading...' : 'Change Cover'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleFileUpload('cover', e.target.files?.[0])}
                />
              </label>
            </div>

            <div>
              <label className="block text-xs text-purple-200 mb-1">Username</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={32}
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-black/35 border border-white/15 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-purple-200 mb-1">Bio</label>
              <textarea
                rows={3}
                maxLength={240}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                className="w-full p-3 rounded-xl bg-black/35 border border-white/15 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-purple-200 mb-1">Country</label>
              <select
                value={editCountryCode}
                onChange={(e) => setEditCountryCode(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#1F1538] border border-white/15 text-sm text-white"
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[46px] rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-sm font-bold text-white"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </form>
        </div>
      )}

      {/* Profile QR Modal */}
      {showQrModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="max-w-xs w-full rounded-3xl bg-[#140F22] border border-purple-400/25 p-6 text-center space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-white">My XEQI QR Code</h3>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="mx-auto w-44 h-44 rounded-2xl bg-white p-3">
              <svg viewBox={`0 0 ${qrMatrix.length} ${qrMatrix.length}`} className="w-full h-full">
                {qrMatrix.map((row, r) =>
                  row.map((on, c) =>
                    on ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#080511" /> : null
                  )
                )}
              </svg>
            </div>
            <div>
              <p className="text-sm font-display font-bold text-white">{profile.username}</p>
              <p className="text-xs font-mono text-purple-300/80">ID: {profile.xeqiId}</p>
            </div>
          </div>
        </div>
      )}

      {/* Photo & Video Wall Modal */}
      {showMediaWallModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="max-w-md w-full rounded-3xl bg-[#140F22] border border-purple-400/25 p-6 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-white">
                {showMediaWallModal === 'photo' ? 'Profile Photo Wall' : 'Profile Video Wall'}
              </h3>
              <button
                type="button"
                onClick={() => setShowMediaWallModal(null)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="w-full min-h-[44px] rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-bold text-white flex items-center justify-center gap-2 cursor-pointer">
              <Plus className="w-4 h-4" />
              {uploading
                ? 'Uploading...'
                : showMediaWallModal === 'photo'
                ? 'Upload Photo to Wall'
                : 'Upload Video (MP4 / WebM)'}
              <input
                type="file"
                accept={showMediaWallModal === 'photo' ? 'image/png,image/jpeg,image/webp' : 'video/mp4,video/webm,video/quicktime'}
                className="hidden"
                onChange={(e) => void handleWallUpload(showMediaWallModal, e.target.files?.[0])}
              />
            </label>

            {showMediaWallModal === 'photo' ? (
              photos.length === 0 ? (
                <p className="text-xs text-purple-200/70 text-center py-6">No photos on your wall yet.</p>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {photos.map((p) => (
                    <div key={p.id} className="relative aspect-square rounded-xl overflow-hidden bg-black/40 border border-white/10 group">
                      <img src={p.url} alt={p.caption || 'Wall photo'} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => void removeWallMedia(profile.uid, 'photo', p.id)}
                        className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-rose-300 flex items-center justify-center opacity-90"
                        aria-label="Delete photo"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )
            ) : videos.length === 0 ? (
              <p className="text-xs text-purple-200/70 text-center py-6">No videos on your wall yet.</p>
            ) : (
              <div className="space-y-3">
                {videos.map((v) => (
                  <div key={v.id} className="relative rounded-2xl overflow-hidden bg-black border border-white/10">
                    <video src={v.url} controls className="w-full max-h-56 object-cover" />
                    <button
                      type="button"
                      onClick={() => void removeWallMedia(profile.uid, 'video', v.id)}
                      className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/75 text-rose-300 flex items-center justify-center"
                      aria-label="Delete video"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Visitors Modal */}
      {showVisitorsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-w-md w-full rounded-3xl bg-[#140F22] border border-purple-400/25 p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-white">Profile Visitors &amp; Reach</h3>
              <button
                type="button"
                onClick={() => setShowVisitorsModal(false)}
                className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-center">
                <p className="text-[11px] text-purple-200/75">Visitors</p>
                <p className="mt-1 text-lg font-mono font-bold text-white">{visitors.length}</p>
              </div>
              <div className="p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-center">
                <p className="text-[11px] text-purple-200/75">Followers</p>
                <p className="mt-1 text-lg font-mono font-bold text-white">{profile.followersCount}</p>
              </div>
              <div className="p-3 rounded-2xl bg-white/[0.05] border border-white/10 text-center">
                <p className="text-[11px] text-purple-200/75">Diamonds</p>
                <p className="mt-1 text-lg font-mono font-bold text-pink-300">
                  {formatCompactScore(wallet?.earnedDiamonds ?? 0)}
                </p>
              </div>
            </div>

            {visitors.length === 0 ? (
              <p className="text-xs text-purple-200/70 text-center py-4">
                No recorded profile visitors yet.
              </p>
            ) : (
              <div className="space-y-2">
                {visitors.map((v) => (
                  <button
                    key={v.visitorId}
                    type="button"
                    onClick={() => {
                      setShowVisitorsModal(false);
                      onOpenUserProfile?.(v.visitorId);
                    }}
                    className="w-full flex items-center justify-between p-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-left"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold">
                        {v.visitorAvatar ? (
                          <img src={v.visitorAvatar} alt={v.visitorName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        ) : (
                          v.visitorName.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">{v.visitorName}</p>
                        <p className="text-[10px] text-purple-300/70">Lv.{v.visitorLevel || 1} · {v.visitCount} visits</p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-purple-300/60 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Followers / Following / Best Friends Modal */}
      {showSocialModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-w-md w-full rounded-3xl bg-[#140F22] border border-purple-400/25 p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-white capitalize flex items-center gap-2">
                <Users className="w-4 h-4 text-purple-300" />
                {showSocialModal === 'friends' ? 'Friends & Best Friends' : showSocialModal}
              </h3>
              <button
                type="button"
                onClick={() => setShowSocialModal(null)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {showSocialModal === 'friends' ? (
              friends.length === 0 ? (
                <p className="text-xs text-purple-200/70 text-center py-6">
                  Add friends from any user profile or the Inbox Friends tab.
                </p>
              ) : (
                <div className="space-y-2">
                  {friends.map((fr) => (
                    <div
                      key={fr.friendId}
                      className="flex items-center justify-between p-3 rounded-2xl bg-white/[0.04] border border-white/10"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShowSocialModal(null);
                          onOpenUserProfile?.(fr.friendId);
                        }}
                        className="flex items-center gap-2.5 text-left min-w-0"
                      >
                        <div className="w-9 h-9 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold">
                          {fr.friendAvatar ? (
                            <img src={fr.friendAvatar} alt={fr.friendName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                          ) : (
                            fr.friendName.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{fr.friendName}</p>
                          <p className="text-[10px] text-amber-300">{fr.isBestFriend ? 'Best Friend' : 'Friend'}</p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeFriendRelation(profile.uid, fr.friendId)}
                        className="text-[11px] text-rose-300 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )
            ) : (showSocialModal === 'followers' ? followers : following).length === 0 ? (
              <p className="text-xs text-purple-200/70 text-center py-6">List is empty.</p>
            ) : (
              <div className="space-y-2">
                {(showSocialModal === 'followers' ? followers : following).map((rel) => {
                  const targetUid = showSocialModal === 'followers' ? rel.followerId : rel.targetId;
                  const targetName =
                    (showSocialModal === 'followers' ? rel.followerName : rel.targetName) || targetUid;
                  return (
                    <button
                      key={targetUid}
                      type="button"
                      onClick={() => {
                        setShowSocialModal(null);
                        onOpenUserProfile?.(targetUid);
                      }}
                      className="w-full flex items-center justify-between p-3 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-left"
                    >
                      <span className="text-xs font-semibold text-white truncate">{targetName}</span>
                      <ChevronRight className="w-4 h-4 text-purple-300/60" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Settings Modal */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-w-md w-full rounded-3xl bg-[#140F22] border border-purple-400/25 p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-white">Settings</h3>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-purple-200 uppercase tracking-wide">
                <Shield className="w-4 h-4 text-purple-400" />
                Privacy &amp; Safety
              </div>
              {(
                [
                  ['showOnlineStatus', 'Show Online Status'],
                  ['allowDMs', 'Allow Direct Messages'],
                  ['allowRoomInvites', 'Allow Live & Party Invites'],
                  ['allowCalls', 'Allow 1-to-1 Audio & Video Calls'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center justify-between py-2 text-xs text-purple-100 cursor-pointer border-b border-white/[0.06]">
                  <span className="flex items-center gap-2">
                    {key === 'allowCalls' && <Phone className="w-3.5 h-3.5 text-purple-300" />}
                    {label}
                  </span>
                  <input
                    type="checkbox"
                    checked={
                      key === 'allowCalls'
                        ? userPrivate?.privacySettings?.allowCalls ?? true
                        : Boolean(userPrivate?.privacySettings?.[key])
                    }
                    onChange={() => void togglePrivacy(key)}
                    className="w-4 h-4 accent-purple-500"
                  />
                </label>
              ))}
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-purple-200 uppercase tracking-wide">
                <UserX className="w-4 h-4 text-rose-300" />
                Blocked Users ({blockedUsers.length})
              </div>
              {blockedUsers.length === 0 ? (
                <p className="text-xs text-purple-200/70">No blocked accounts.</p>
              ) : (
                <div className="space-y-2 max-h-32 overflow-y-auto">
                  {blockedUsers.map((b) => (
                    <div key={b.blockedUserId} className="flex items-center justify-between text-xs bg-white/5 rounded-xl px-3 py-2">
                      <span className="text-white">{b.blockedUsername || b.blockedUserId}</span>
                      <button
                        type="button"
                        onClick={() => void unblockUserAccount(profile.uid, b.blockedUserId)}
                        className="text-pink-300 hover:underline font-medium"
                      >
                        Unblock
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-purple-200 uppercase tracking-wide">
                <FileWarning className="w-4 h-4 text-amber-300" />
                Report History ({reports.length})
              </div>
              {reports.length === 0 ? (
                <p className="text-xs text-purple-200/70">No reports submitted.</p>
              ) : (
                <div className="space-y-2 max-h-32 overflow-y-auto">
                  {reports.map((r) => (
                    <div key={r.id} className="flex items-center justify-between text-xs bg-white/5 rounded-xl px-3 py-2">
                      <span className="text-white truncate">{r.reason}</span>
                      <span className="text-[11px] font-semibold uppercase text-amber-300">{r.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2 pt-1 border-t border-white/10">
              <button
                type="button"
                onClick={() => {
                  setHostAppOpen((v) => !v);
                  setHostFeedback('');
                }}
                className="w-full flex items-center justify-between py-2 text-xs font-bold text-amber-300"
              >
                <span className="flex items-center gap-2">
                  <Crown className="w-4 h-4" />
                  {profile.hostVerified
                    ? 'Verified Host Status: Active'
                    : 'Apply as Verified XEQI Host'}
                </span>
                <ChevronRight
                  className={`w-4 h-4 transition-transform ${hostAppOpen ? 'rotate-90' : ''}`}
                />
              </button>

              {hostAppOpen && !profile.hostVerified && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setHostSubmitting(true);
                    setHostFeedback('');
                    try {
                      await submitHostApplication({
                        profile,
                        category: hostCategory,
                        bio: hostBio,
                        sampleSchedule: hostSchedule,
                      });
                      setHostBio('');
                      setHostSchedule('');
                      setHostFeedback('Host application submitted to Super Admin for review.');
                    } catch (err) {
                      setHostFeedback(
                        err instanceof Error ? err.message : 'Unable to submit host application.'
                      );
                    } finally {
                      setHostSubmitting(false);
                    }
                  }}
                  className="space-y-2.5 rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 text-xs"
                >
                  <div>
                    <label className="block text-[11px] text-purple-200/75 mb-1">Primary Category</label>
                    <select
                      value={hostCategory}
                      onChange={(e) => setHostCategory(e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
                    >
                      {LIVE_CATEGORIES.map((c) => (
                        <option key={c} value={c} className="bg-[#140F22]">
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-purple-200/75 mb-1">Streaming Bio</label>
                    <textarea
                      rows={2}
                      required
                      minLength={5}
                      maxLength={400}
                      value={hostBio}
                      onChange={(e) => setHostBio(e.target.value)}
                      placeholder="Describe your live shows, talents, or party hosting style..."
                      className="w-full p-2.5 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-purple-200/75 mb-1">Schedule (Optional)</label>
                    <input
                      type="text"
                      maxLength={160}
                      value={hostSchedule}
                      onChange={(e) => setHostSchedule(e.target.value)}
                      placeholder="e.g. Daily 8 PM - 11 PM PKT"
                      className="w-full min-h-[38px] px-3 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
                    />
                  </div>
                  {hostFeedback && (
                    <p className="text-[11px] text-emerald-300">{hostFeedback}</p>
                  )}
                  <button
                    type="submit"
                    disabled={hostSubmitting}
                    className="w-full min-h-[38px] rounded-xl bg-gradient-to-r from-amber-400 to-amber-600 text-slate-950 font-bold text-xs disabled:opacity-50"
                  >
                    {hostSubmitting ? 'Submitting...' : 'Submit Host Application'}
                  </button>
                </form>
              )}
            </div>

            <div className="pt-2 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full min-h-[44px] rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white inline-flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowSettingsModal(false);
                  setShowDeleteConfirm(true);
                }}
                className="w-full min-h-[44px] rounded-full bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/30 text-xs font-semibold text-rose-200 inline-flex items-center justify-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                Delete Account
              </button>
            </div>
          </div>
        </div>
      )}

      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="max-w-sm w-full rounded-3xl bg-[#140F22] border border-rose-500/35 p-6 space-y-4">
            <h3 className="text-lg font-display font-bold text-white">Delete Account Permanently?</h3>
            <p className="text-xs text-purple-200/80">
              This removes your XEQI LIVE profile and authentication account. Firebase requires a recent sign-in to complete deletion.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="px-4 py-2 rounded-xl bg-white/10 text-xs text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await deleteAccount();
                  } catch (err) {
                    setStatusMsg(err instanceof Error ? err.message : 'Please re-authenticate before deleting account.');
                    setShowDeleteConfirm(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-xs font-semibold text-white"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
