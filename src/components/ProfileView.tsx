import React, { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import {
  Camera,
  Coins,
  Crown,
  Edit3,
  FileWarning,
  Gem,
  LogOut,
  Shield,
  ShieldCheck,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { COUNTRIES, DEFAULT_STORE_COSMETICS } from '../lib/catalogDefaults';
import { db } from '../lib/firebase';
import { unblockUserAccount, updateProfileInfo, uploadProfileAsset } from '../lib/firestoreService';
import type { ModerationReport } from '../types/xeqi';

interface ProfileViewProps {
  onOpenVipStore: () => void;
  onOpenAdminPanel: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({ onOpenVipStore, onOpenAdminPanel }) => {
  const {
    firebaseUser,
    isAdmin,
    userPrivate,
    profile,
    wallet,
    vip,
    blockedUsers,
    logout,
    deleteAccount,
  } = useAuth();

  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [editUsername, setEditUsername] = useState(profile?.username || '');
  const [editBio, setEditBio] = useState(profile?.bio || '');
  const [editCountryCode, setEditCountryCode] = useState(profile?.countryCode || 'ALL');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (!firebaseUser) return;
    const q = query(
      collection(db, 'reports'),
      where('reporterId', '==', firebaseUser.uid),
      limit(25)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs
        .map((d) => d.data() as ModerationReport)
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      setReports(list);
    });
    return unsub;
  }, [firebaseUser]);

  useEffect(() => {
    if (profile) {
      setEditUsername(profile.username);
      setEditBio(profile.bio || '');
      setEditCountryCode(profile.countryCode || 'ALL');
    }
  }, [profile]);

  if (!profile || !firebaseUser) return null;

  const activeFrame = DEFAULT_STORE_COSMETICS.find((f) => f.id === profile.activeFrameId);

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

  const togglePrivacy = async (key: 'showOnlineStatus' | 'allowDMs' | 'allowRoomInvites') => {
    if (!userPrivate) return;
    await updateDoc(doc(db, 'users', profile.uid), {
      privacySettings: {
        ...userPrivate.privacySettings,
        [key]: !userPrivate.privacySettings[key],
      },
      updatedAt: serverTimestamp(),
    });
  };

  return (
    <div className="space-y-5 pb-24">
      {/* Cover + Profile Header */}
      <div className="rounded-3xl overflow-hidden bg-white/[0.05] border border-white/12">
        <div className="relative h-36 sm:h-44 bg-gradient-to-r from-purple-700 via-pink-600 to-blue-700">
          {profile.coverUrl && (
            <img src={profile.coverUrl} alt="Profile cover" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
          )}
          <label className="absolute top-3 right-3 px-3 py-1.5 rounded-xl bg-black/55 border border-white/20 text-xs text-white cursor-pointer inline-flex items-center gap-1.5">
            <Camera className="w-3.5 h-3.5" />
            {uploading ? 'Uploading...' : 'Cover'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => void handleFileUpload('cover', e.target.files?.[0])}
            />
          </label>
        </div>

        <div className="px-5 pb-5">
          <div className="flex flex-wrap items-end justify-between gap-4 -mt-10">
            <div className="flex items-end gap-4">
              <div
                className={`relative w-20 h-20 rounded-full p-1 ${
                  activeFrame ? `bg-gradient-to-tr ${activeFrame.accentGradient}` : 'bg-gradient-to-tr from-purple-500 to-pink-500'
                }`}
              >
                {profile.avatarUrl ? (
                  <img
                    src={profile.avatarUrl}
                    alt={profile.username}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-cover bg-[#160B2E]"
                  />
                ) : (
                  <div className="w-full h-full rounded-full bg-[#160B2E] flex items-center justify-center text-xl font-display font-bold text-white">
                    {profile.username.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <label className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-pink-500 border-2 border-[#160B2E] flex items-center justify-center text-white cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleFileUpload('avatar', e.target.files?.[0])}
                  />
                </label>
              </div>

              <div className="pb-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-display font-bold text-white">{profile.username}</h2>
                  {vip && vip.tier !== 'none' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-400/20 border border-amber-300/35 text-[10px] font-bold text-amber-300 uppercase">
                      <Crown className="w-3 h-3" />
                      {vip.tier}
                    </span>
                  )}
                </div>
                <p className="text-xs text-purple-200/80 font-mono">
                  ID: {profile.xeqiId} · Lv.{profile.level} · {profile.country || 'Global'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowEditModal(true)}
                className="min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-1.5"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit Profile
              </button>
              {isAdmin && (
                <button
                  type="button"
                  onClick={onOpenAdminPanel}
                  className="min-h-[40px] px-4 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Admin Panel
                </button>
              )}
            </div>
          </div>

          {profile.bio && <p className="mt-3 text-xs text-purple-100/85">{profile.bio}</p>}
          {statusMsg && <p className="mt-2 text-xs text-emerald-300">{statusMsg}</p>}

          {/* Social & Wallet KPI Row */}
          <div className="mt-5 grid grid-cols-3 sm:grid-cols-5 gap-3 pt-4 border-t border-white/10">
            <div>
              <p className="text-base font-display font-bold font-mono tabular-nums text-white">{profile.followersCount}</p>
              <p className="text-[11px] text-purple-200/70">Followers</p>
            </div>
            <div>
              <p className="text-base font-display font-bold font-mono tabular-nums text-white">{profile.followingCount}</p>
              <p className="text-[11px] text-purple-200/70">Following</p>
            </div>
            <div>
              <p className="text-base font-display font-bold font-mono tabular-nums text-white">{profile.likesCount}</p>
              <p className="text-[11px] text-purple-200/70">Likes</p>
            </div>
            <div>
              <p className="text-base font-display font-bold font-mono tabular-nums text-amber-300 inline-flex items-center gap-1">
                <Coins className="w-4 h-4" />
                {(wallet?.coins ?? 0).toLocaleString()}
              </p>
              <p className="text-[11px] text-purple-200/70">Coins</p>
            </div>
            <div>
              <p className="text-base font-display font-bold font-mono tabular-nums text-pink-300 inline-flex items-center gap-1">
                <Gem className="w-4 h-4" />
                {(wallet?.earnedDiamonds ?? 0).toLocaleString()}
              </p>
              <p className="text-[11px] text-purple-200/70">Diamonds</p>
            </div>
          </div>
        </div>
      </div>

      {/* VIP CTA */}
      <button
        type="button"
        onClick={onOpenVipStore}
        className="w-full rounded-2xl bg-gradient-to-r from-amber-500/20 via-pink-500/20 to-purple-600/20 border border-amber-300/30 p-4 flex items-center justify-between text-left hover:bg-amber-500/25 transition-colors"
      >
        <div className="flex items-center gap-3">
          <Crown className="w-6 h-6 text-amber-300" />
          <div>
            <p className="text-sm font-display font-bold text-white">XEQI VIP Membership</p>
            <p className="text-xs text-purple-200/80">Unlock animated frames, entry spotlights, and priority exposure</p>
          </div>
        </div>
        <span className="text-xs font-semibold text-amber-300">Explore →</span>
      </button>

      {/* Privacy & Account Settings */}
      <div className="grid md:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-display font-bold text-white">
            <Shield className="w-4 h-4 text-purple-300" />
            Privacy &amp; Safety Settings
          </div>
          {(
            [
              ['showOnlineStatus', 'Show Online Status'],
              ['allowDMs', 'Allow Direct Messages'],
              ['allowRoomInvites', 'Allow Live & Party Invites'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center justify-between py-1.5 text-xs text-purple-100 cursor-pointer">
              <span>{label}</span>
              <input
                type="checkbox"
                checked={Boolean(userPrivate?.privacySettings?.[key])}
                onChange={() => void togglePrivacy(key)}
                className="w-4 h-4 accent-pink-500"
              />
            </label>
          ))}
        </div>

        {/* Blocked Users */}
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-display font-bold text-white">
            <UserX className="w-4 h-4 text-rose-300" />
            Blocked Users ({blockedUsers.length})
          </div>
          {blockedUsers.length === 0 ? (
            <p className="text-xs text-purple-200/70">No blocked accounts.</p>
          ) : (
            <div className="space-y-2 max-h-36 overflow-y-auto">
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
      </div>

      {/* Report History */}
      <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-display font-bold text-white">
          <FileWarning className="w-4 h-4 text-amber-300" />
          Your Report History ({reports.length})
        </div>
        {reports.length === 0 ? (
          <p className="text-xs text-purple-200/70">You have not submitted any safety reports.</p>
        ) : (
          <div className="space-y-2">
            {reports.map((r) => (
              <div key={r.id} className="flex items-center justify-between text-xs bg-white/5 rounded-xl px-3 py-2.5">
                <div>
                  <p className="text-white font-medium">{r.reason}</p>
                  <p className="text-[11px] text-purple-300/70">{r.targetType}</p>
                </div>
                <span className="text-[11px] font-semibold uppercase text-amber-300">{r.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Logout & Delete Account */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={() => void logout()}
          className="min-h-[44px] px-5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white inline-flex items-center gap-2"
        >
          <LogOut className="w-4 h-4" />
          Sign Out
        </button>

        <button
          type="button"
          onClick={() => setShowDeleteConfirm(true)}
          className="min-h-[44px] px-5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/30 text-xs font-semibold text-rose-200 inline-flex items-center gap-2"
        >
          <Trash2 className="w-4 h-4" />
          Delete Account
        </button>
      </div>

      {showEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleSaveProfile}
            className="max-w-md w-full rounded-3xl bg-[#160B2E] border border-white/15 p-6 space-y-4"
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
            <div>
              <label className="block text-xs text-purple-200 mb-1">Username</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={32}
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-black/30 border border-white/15 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-purple-200 mb-1">Bio</label>
              <textarea
                rows={3}
                maxLength={240}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                className="w-full p-3 rounded-xl bg-black/30 border border-white/15 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-purple-200 mb-1">Country</label>
              <select
                value={editCountryCode}
                onChange={(e) => setEditCountryCode(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#201042] border border-white/15 text-sm text-white"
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
              className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 text-sm font-bold text-white"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </form>
        </div>
      )}

      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="max-w-sm w-full rounded-3xl bg-[#160B2E] border border-rose-500/35 p-6 space-y-4">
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
