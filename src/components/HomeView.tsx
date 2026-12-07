import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Eye, Radio, Search, Sparkles, Video, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { COUNTRIES, DEFAULT_THEMES, LIVE_CATEGORIES } from '../lib/catalogDefaults';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { createLiveRoom, ensureUserProfileExists } from '../lib/firestoreService';
import type { LiveRoom } from '../types/xeqi';

interface HomeViewProps {
  onEnterRoom: (room: LiveRoom) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({ onEnterRoom }) => {
  const { authReady, firebaseUser, profile, followingIds, blockedUsers } = useAuth();
  const [tab, setTab] = useState<'explore' | 'following'>('explore');
  const [countryCode, setCountryCode] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Create live form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>(LIVE_CATEGORIES[0]);
  const [roomCountry, setRoomCountry] = useState(profile?.countryCode && profile.countryCode !== 'ALL' ? profile.countryCode : 'PK');
  const [themeId, setThemeId] = useState(DEFAULT_THEMES[0].id);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    setLoading(true);
    const q = query(
      collection(db, 'liveRooms'),
      where('status', '==', 'live'),
      limit(60)
    );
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
    return rooms.filter((r) => {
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
      setCreateError(err instanceof Error ? err.message : 'Unable to start live stream.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-5 pb-24">
      {/* Discovery Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-xl bg-white/[0.06] border border-white/10 self-start">
          <button
            type="button"
            onClick={() => setTab('following')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'following'
                ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white'
                : 'text-purple-200/80 hover:text-white'
            }`}
          >
            Following
          </button>
          <button
            type="button"
            onClick={() => setTab('explore')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'explore'
                ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white'
                : 'text-purple-200/80 hover:text-white'
            }`}
          >
            Explore
          </button>
        </div>

        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-purple-300/60 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search creators, titles, or categories..."
            className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-white/[0.06] border border-white/10 text-sm text-white placeholder:text-purple-300/50 focus:outline-none focus:border-pink-400"
          />
        </div>
      </div>

      {/* Country Filter Strip */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {COUNTRIES.map((c) => (
          <button
            key={c.code}
            type="button"
            onClick={() => setCountryCode(c.code)}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 border transition-colors ${
              countryCode === c.code
                ? 'bg-white text-slate-900 border-white font-semibold'
                : 'bg-white/[0.05] text-purple-100/85 border-white/10 hover:bg-white/10'
            }`}
          >
            <span>{c.flag}</span>
            <span>{c.name}</span>
          </button>
        ))}
      </div>

      {/* Live Grid */}
      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="aspect-[3/4] rounded-2xl bg-white/[0.05] animate-pulse border border-white/10" />
          ))}
        </div>
      ) : filteredRooms.length === 0 ? (
        <div className="rounded-3xl bg-white/[0.04] border border-white/10 p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-purple-500/20 border border-purple-400/30 flex items-center justify-center mx-auto text-pink-300">
            <Radio className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-display font-bold text-white">
            {tab === 'following' ? 'No followed creators are live right now' : 'No active live streams match your filter'}
          </h3>
          <p className="text-xs text-purple-200/75 max-w-sm mx-auto">
            Tap the LIVE button below to start broadcasting with your real camera and microphone, or clear filters to explore.
          </p>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 via-pink-500 to-blue-500 text-xs font-semibold text-white"
          >
            <Video className="w-4 h-4" />
            Start Live Stream
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {filteredRooms.map((room) => {
            const countryObj = COUNTRIES.find((c) => c.code === room.countryCode);
            return (
              <button
                key={room.id}
                type="button"
                onClick={() => onEnterRoom(room)}
                className="group relative aspect-[3/4] rounded-2xl overflow-hidden bg-gradient-to-br from-purple-900/60 via-fuchsia-900/40 to-blue-950/70 border border-white/15 text-left transition-transform active:scale-[0.98]"
              >
                {room.coverUrl || room.hostAvatar ? (
                  <img
                    src={room.coverUrl || room.hostAvatar}
                    alt={room.hostName}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-purple-700/40 via-pink-600/30 to-blue-700/40">
                    <span className="text-4xl font-display font-bold text-white/40">
                      {room.hostName.slice(0, 2).toUpperCase()}
                    </span>
                  </div>
                )}

                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/35" />

                {/* Top Metadata Bar */}
                <div className="relative z-10 flex items-center justify-between p-2.5 text-[11px] font-medium text-white">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600/90 text-white font-semibold">
                    LIVE
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-white/95 bg-black/45 px-2 py-0.5 rounded-md">
                    <Eye className="w-3 h-3" />
                    {room.viewerCount.toLocaleString()}
                  </span>
                </div>

                {/* Bottom Info */}
                <div className="absolute bottom-0 inset-x-0 z-10 p-3 space-y-1">
                  <p className="text-sm font-display font-bold text-white truncate">{room.title}</p>
                  <div className="flex items-center gap-1.5 text-xs text-purple-100/90">
                    <span className="truncate font-medium">{room.hostName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">{countryObj?.flag || '🌍'} {room.countryCode}</span>
                  </div>
                  <p className="text-[11px] text-purple-200/75 truncate">{room.category}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Floating LIVE Action Button (bottom-right) */}
      <button
        type="button"
        onClick={() => setShowCreateModal(true)}
        className="fixed bottom-20 right-4 lg:bottom-8 lg:right-8 z-30 min-h-[50px] px-5 rounded-full bg-gradient-to-r from-pink-500 via-fuchsia-500 to-purple-600 text-white font-display font-bold text-sm shadow-[0_10px_30px_rgba(236,72,153,0.5)] flex items-center gap-2 hover:scale-[1.03] active:scale-[0.97] transition-transform"
      >
        <Video className="w-4 h-4" />
        LIVE
      </button>

      {/* Go Live Creation Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4">
          <form
            onSubmit={handleGoLive}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#160B2E] border border-white/15 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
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
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-black/30 border border-white/15 text-sm text-white focus:outline-none focus:border-pink-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-purple-200 mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#1F0F40] border border-white/15 text-sm text-white focus:outline-none focus:border-pink-400"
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
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#1F0F40] border border-white/15 text-sm text-white focus:outline-none focus:border-pink-400"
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
                      themeId === t.id ? 'border-pink-400 bg-pink-500/20 text-white' : 'border-white/15 bg-white/5 text-purple-200'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 text-pink-300" />
                    {t.name}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-purple-600 via-pink-500 to-blue-500 text-sm font-bold text-white hover:opacity-95 disabled:opacity-60"
            >
              {creating ? 'Opening Room...' : 'Go Live Now'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
