import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Bell, ChevronRight, Lock, Play, Radio, Search, Sparkles, User, Video, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { COUNTRIES, DEFAULT_THEMES, LIVE_CATEGORIES } from '../lib/catalogDefaults';
import { db, formatUserFriendlyError, handleFirestoreError, OperationType } from '../lib/firebase';
import { createLiveRoom, ensureUserProfileExists } from '../lib/firestoreService';
import type { LiveRoom } from '../types/xeqi';
import { XeqiLogo } from './XeqiLogo';

interface HomeViewProps {
  onEnterRoom: (room: LiveRoom) => void;
  onOpenVip?: () => void;
  onOpenNotifications?: () => void;
  unreadCount?: number;
}

function formatCompactCount(val: number): string {
  if (val >= 1000) {
    return `${(val / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(val);
}

export const HomeView: React.FC<HomeViewProps> = ({
  onEnterRoom,
  onOpenVip,
  onOpenNotifications,
  unreadCount = 0,
}) => {
  const { authReady, firebaseUser, profile, followingIds, blockedUsers } = useAuth();
  const [tab, setTab] = useState<'live' | 'following' | 'trending'>('live');
  const [countryCode, setCountryCode] = useState('ALL');
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create live form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>(LIVE_CATEGORIES[0]);
  const [roomCountry, setRoomCountry] = useState(
    profile?.countryCode && profile.countryCode !== 'ALL' ? profile.countryCode : 'PK'
  );
  const [themeId, setThemeId] = useState(DEFAULT_THEMES[0].id);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    setLoading(true);
    const q = query(collection(db, 'liveRooms'), where('status', '==', 'live'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as LiveRoom)
          .sort((a, b) => (b.viewerCount || 0) - (a.viewerCount || 0));
        setRooms(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'liveRooms');
      }
    );
    return unsub;
  }, [authReady, firebaseUser]);

  const blockedSet = useMemo(() => new Set(blockedUsers.map((b) => b.blockedUserId)), [blockedUsers]);
  const followingSet = useMemo(() => new Set(followingIds), [followingIds]);

  const filteredRooms = useMemo(() => {
    const base = rooms.filter((r) => {
      if (blockedSet.has(r.hostId)) return false;
      if (tab === 'following' && !followingSet.has(r.hostId)) return false;
      if (countryCode !== 'ALL' && r.countryCode !== countryCode) return false;
      if (searchQuery.trim()) {
        const needle = searchQuery.toLowerCase();
        return (
          r.title.toLowerCase().includes(needle) ||
          r.hostName.toLowerCase().includes(needle) ||
          r.category.toLowerCase().includes(needle)
        );
      }
      return true;
    });
    if (tab === 'trending') {
      return [...base].sort(
        (a, b) => (b.giftTotalCoins || 0) + (b.likesCount || 0) - ((a.giftTotalCoins || 0) + (a.likesCount || 0))
      );
    }
    return base;
  }, [rooms, blockedSet, tab, followingSet, countryCode, searchQuery]);

  const handleGoLive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      setCreateError('Please sign in with a verified account to start a live broadcast.');
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      const hostProfile = profile ?? (await ensureUserProfileExists(firebaseUser));
      const selectedCountry = COUNTRIES.find((c) => c.code === roomCountry) || COUNTRIES[1];
      const { roomId } = await createLiveRoom({
        host: hostProfile,
        title,
        category,
        country: selectedCountry.name,
        countryCode: selectedCountry.code,
        themeId,
      });
      setShowCreateModal(false);
      setTitle('');
      onEnterRoom({
        id: roomId,
        hostId: hostProfile.uid,
        hostName: hostProfile.username,
        hostAvatar: hostProfile.avatarUrl,
        hostLevel: hostProfile.level,
        hostVipTier: hostProfile.vipTier,
        title: title.trim(),
        category,
        country: selectedCountry.name,
        countryCode: selectedCountry.code,
        channelName: `live_${roomId}`,
        themeId,
        status: 'live',
        viewerCount: 1,
        likesCount: 0,
        giftTotalCoins: 0,
        startedAt: hostProfile.createdAt,
        updatedAt: hostProfile.updatedAt,
      });
    } catch (err) {
      setCreateError(formatUserFriendlyError(err, 'Unable to start live broadcast. Please try again.'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4 pb-24">
      {/* Top Header matching Reference Screen 2 */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <XeqiLogo size="sm" />
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowSearch((v) => !v)}
            className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center text-white transition-colors"
            aria-label="Search live streams"
          >
            <Search className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => onOpenNotifications?.()}
            className="relative w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center text-white transition-colors"
            aria-label="Notifications"
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-rose-500" />
            )}
          </button>
        </div>
      </div>

      {/* Expandable Search + Country Filters */}
      {showSearch && (
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-purple-300/60 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search creators, titles, or categories..."
              className="w-full min-h-[42px] pl-10 pr-4 rounded-2xl bg-[#161024] border border-purple-500/30 text-sm text-white placeholder:text-purple-300/50 focus:outline-none focus:border-purple-400"
            />
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {COUNTRIES.map((c) => (
              <button
                key={c.code}
                type="button"
                onClick={() => setCountryCode(c.code)}
                className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                  countryCode === c.code
                    ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white font-semibold'
                    : 'bg-[#181226] text-purple-200/80 border border-white/10 hover:text-white'
                }`}
              >
                <span>{c.flag}</span>
                <span>{c.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Segmented Pill Tabs: Live | Following | Trending matching Reference Screen 2 */}
      <div className="grid grid-cols-3 gap-2.5">
        {(
          [
            ['live', 'Live'],
            ['following', 'Following'],
            ['trending', 'Trending'],
          ] as const
        ).map(([id, label]) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[38px] rounded-full text-xs font-semibold transition-all whitespace-nowrap ${
                active
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white shadow-[0_4px_16px_rgba(124,58,237,0.4)]'
                  : 'bg-[#181326] text-purple-200/80 border border-white/[0.06] hover:text-white'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Join VIP Promotional Card matching Reference Screen 2 */}
      <button
        type="button"
        onClick={() => onOpenVip?.()}
        className="w-full rounded-2xl bg-gradient-to-r from-[#1A1328] via-[#271C36] to-[#302026] border border-amber-400/35 p-3.5 flex items-center justify-between gap-3 text-left shadow-[0_8px_24px_rgba(0,0,0,0.45)] hover:border-amber-300/60 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-12 h-12 rounded-xl bg-black/35 border border-amber-400/30 flex items-center justify-center shrink-0">
            <svg viewBox="0 0 64 56" fill="none" className="w-10 h-10">
              <defs>
                <linearGradient id="homeVipGold" x1="10" y1="8" x2="54" y2="48" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#FEF08A" />
                  <stop offset="50%" stopColor="#FBBF24" />
                  <stop offset="100%" stopColor="#B45309" />
                </linearGradient>
              </defs>
              <path d="M18 26L4 16C7 22 11 26 17 29L18 26Z" fill="url(#homeVipGold)" />
              <path d="M46 26L60 16C57 22 53 26 47 29L46 26Z" fill="url(#homeVipGold)" />
              <path d="M21 18L17 9L26 14L32 6L38 14L47 9L43 18H21Z" fill="url(#homeVipGold)" />
              <path d="M18 20H46V31C46 39 38 44 32 47C26 44 18 39 18 31V20Z" fill="#211408" stroke="url(#homeVipGold)" strokeWidth="2.5" />
              <text x="32" y="36" textAnchor="middle" fill="url(#homeVipGold)" fontSize="11" fontWeight="800" fontFamily="Outfit, sans-serif">
                VIP
              </text>
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-base font-display font-extrabold text-[#FDE68A] leading-tight">Join VIP</p>
            <p className="text-xs text-purple-100/80 truncate mt-0.5">Unlock Exclusive Benefits</p>
          </div>
        </div>
        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#FDE68A] to-[#D97706] flex items-center justify-center text-slate-950 shrink-0 shadow">
          <ChevronRight className="w-4 h-4 stroke-[2.5]" />
        </div>
      </button>

      {/* Live Stream 2-Column Grid matching Reference Screen 2 */}
      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="aspect-[3/4] rounded-2xl bg-[#151022] animate-pulse border border-white/10" />
          ))}
        </div>
      ) : filteredRooms.length === 0 ? (
        <div className="rounded-3xl bg-[#140F22] border border-purple-500/20 p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-purple-600/20 border border-purple-400/30 flex items-center justify-center mx-auto text-pink-300">
            <Radio className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-display font-bold text-white">
            {tab === 'following' ? 'No followed creators are live right now' : 'No active live streams yet'}
          </h3>
          <p className="text-xs text-purple-200/75 max-w-sm mx-auto">
            Tap Go Live to start broadcasting with your real camera and microphone.
          </p>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#EC4899] to-[#8B5CF6] text-xs font-semibold text-white shadow-lg"
          >
            <Video className="w-4 h-4" />
            Go Live
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
          {filteredRooms.map((room) => (
            <button
              key={room.id}
              type="button"
              onClick={() => onEnterRoom(room)}
              className="group relative aspect-[3/4] rounded-2xl overflow-hidden bg-[#151022] border border-white/10 text-left transition-transform active:scale-[0.98]"
            >
              {room.coverUrl || room.hostAvatar ? (
                <img
                  src={room.coverUrl || room.hostAvatar}
                  alt={room.hostName}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-purple-800/50 via-fuchsia-700/30 to-blue-800/40">
                  <span className="text-4xl font-display font-bold text-white/40">
                    {room.hostName.slice(0, 2).toUpperCase()}
                  </span>
                </div>
              )}

              {/* Bottom Scrim */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-black/30" />

              {/* Top Badges matching Reference Screen 2 */}
              <div className="relative z-10 flex items-center justify-between p-2.5">
                <div className="flex items-center gap-1">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gradient-to-r from-[#EC4899] to-[#E11D48] text-[10px] font-bold text-white shadow">
                    <Play className="w-2.5 h-2.5 fill-white" />
                    LIVE
                  </span>
                  {room.isLocked && (
                    <span
                      className="w-5 h-5 rounded-full bg-amber-500/85 text-slate-950 flex items-center justify-center shadow"
                      title="Locked live stream"
                    >
                      <Lock className="w-2.5 h-2.5" />
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-md text-[11px] font-mono tabular-nums text-white">
                  <User className="w-3 h-3" />
                  {formatCompactCount(room.viewerCount)}
                </span>
              </div>

              {/* Bottom Host Name + Title */}
              <div className="absolute bottom-0 inset-x-0 z-10 p-3">
                <p className="text-sm font-display font-bold text-white truncate">{room.hostName}</p>
                {room.title && (
                  <p className="text-[11px] text-purple-100/80 truncate mt-0.5">{room.title}</p>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Floating Go Live Trigger (elevated cleanly above 5-tab bar & safe area) */}
      <button
        type="button"
        onClick={() => {
          setCreateError('');
          setShowCreateModal(true);
        }}
        className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 lg:bottom-8 lg:right-8 z-30 min-h-[46px] px-4 rounded-full bg-gradient-to-r from-[#EC4899] to-[#8B5CF6] text-white font-display font-bold text-xs shadow-[0_8px_24px_rgba(236,72,153,0.45)] flex items-center gap-1.5 hover:scale-[1.03] active:scale-[0.97] transition-transform"
      >
        <Video className="w-4 h-4" />
        LIVE
      </button>

      {/* Go Live Creation Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm px-3 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-4">
          <form
            onSubmit={handleGoLive}
            className="w-full max-w-md max-h-[85dvh] rounded-3xl bg-[#140F22] border border-purple-400/25 flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-5 pt-5 pb-3 border-b border-white/10 flex items-center justify-between shrink-0">
              <h3 className="text-lg font-display font-bold text-white">Start Live Broadcast</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-white"
                aria-label="Close go live modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
              {createError && (
                <p className="text-xs text-rose-200 bg-rose-500/15 border border-rose-400/30 rounded-xl p-3">
                  {createError}
                </p>
              )}

              <div>
                <label className="block text-xs text-purple-200 mb-1">Broadcast Title</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Acoustic session, late-night chat..."
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-black/35 border border-white/15 text-sm text-white focus:outline-none focus:border-purple-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-purple-200 mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#1F1538] border border-white/15 text-sm text-white focus:outline-none focus:border-purple-400"
                  >
                    {LIVE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-purple-200 mb-1">Country</label>
                  <select
                    value={roomCountry}
                    onChange={(e) => setRoomCountry(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#1F1538] border border-white/15 text-sm text-white focus:outline-none focus:border-purple-400"
                  >
                    {COUNTRIES.filter((c) => c.code !== 'ALL').map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-purple-200 mb-1.5">Animated Backdrop Theme</label>
                <div className="grid grid-cols-2 gap-2">
                  {DEFAULT_THEMES.filter((t) => !t.isPremium).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setThemeId(t.id)}
                      className={`p-2.5 rounded-xl border text-left text-xs font-medium flex items-center gap-2 ${
                        themeId === t.id ? 'border-purple-400 bg-purple-500/20 text-white' : 'border-white/15 bg-white/5 text-purple-200'
                      }`}
                    >
                      <Sparkles className="w-3.5 h-3.5 text-pink-300" />
                      {t.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] border-t border-white/10 bg-[#140F22] shrink-0">
              <button
                type="submit"
                disabled={creating}
                className="w-full min-h-[48px] rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-bold text-white shadow-[0_6px_20px_rgba(236,72,153,0.35)] hover:opacity-95 disabled:opacity-60"
              >
                {creating ? 'Opening Room...' : 'Go Live Now'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
