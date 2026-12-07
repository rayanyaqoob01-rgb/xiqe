import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Mic, Search, Users, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { COUNTRIES, DEFAULT_THEMES, PARTY_CATEGORIES } from '../lib/catalogDefaults';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { createPartyRoom, ensureUserProfileExists } from '../lib/firestoreService';
import type { PartyRoom } from '../types/xeqi';

interface PartyViewProps {
  onEnterParty: (room: PartyRoom) => void;
}

export const PartyView: React.FC<PartyViewProps> = ({ onEnterParty }) => {
  const { authReady, firebaseUser, profile, followingIds, blockedUsers } = useAuth();
  const [tab, setTab] = useState<'party' | 'following'>('party');
  const [countryCode, setCountryCode] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [rooms, setRooms] = useState<PartyRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>(PARTY_CATEGORIES[0]);
  const [roomCountry, setRoomCountry] = useState(profile?.countryCode && profile.countryCode !== 'ALL' ? profile.countryCode : 'PK');
  const [maxSeats, setMaxSeats] = useState(8);
  const [micMode, setMicMode] = useState<PartyRoom['micMode']>('open');
  const [themeId, setThemeId] = useState(DEFAULT_THEMES[0].id);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    setLoading(true);
    const q = query(
      collection(db, 'partyRooms'),
      where('status', '==', 'active'),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as PartyRoom)
          .sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));
        setRooms(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'partyRooms');
      }
    );
    return unsub;
  }, [authReady, firebaseUser]);

  const blockedSet = useMemo(() => new Set(blockedUsers.map((b) => b.blockedUserId)), [blockedUsers]);
  const followingSet = useMemo(() => new Set(followingIds), [followingIds]);

  const filteredRooms = useMemo(() => {
    return rooms.filter((r) => {
      if (blockedSet.has(r.ownerId)) return false;
      if (tab === 'following' && !followingSet.has(r.ownerId)) return false;
      if (countryCode !== 'ALL' && r.countryCode !== countryCode) return false;
      if (searchQuery.trim()) {
        const needle = searchQuery.toLowerCase();
        return (
          r.name.toLowerCase().includes(needle) ||
          r.ownerName.toLowerCase().includes(needle) ||
          r.category.toLowerCase().includes(needle)
        );
      }
      return true;
    });
  }, [rooms, blockedSet, tab, followingSet, countryCode, searchQuery]);

  const handleCreateParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      setCreateError('Please sign in with a verified account to create a party room.');
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      const ownerProfile = profile ?? (await ensureUserProfileExists(firebaseUser));
      const selectedCountry = COUNTRIES.find((c) => c.code === roomCountry) || COUNTRIES[1];
      const { roomId } = await createPartyRoom({
        owner: ownerProfile,
        name,
        category,
        country: selectedCountry.name,
        countryCode: selectedCountry.code,
        themeId,
        maxSeats,
        micMode,
      });
      setShowCreateModal(false);
      setName('');
      onEnterParty({
        id: roomId,
        ownerId: ownerProfile.uid,
        ownerName: ownerProfile.username,
        ownerAvatar: ownerProfile.avatarUrl,
        name: name.trim(),
        category,
        country: selectedCountry.name,
        countryCode: selectedCountry.code,
        channelName: `party_${roomId}`,
        themeId,
        status: 'active',
        memberCount: 1,
        maxSeats,
        micMode,
        createdAt: ownerProfile.createdAt,
        updatedAt: ownerProfile.updatedAt,
      });
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create party room.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-5 pb-24">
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
            onClick={() => setTab('party')}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'party'
                ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white'
                : 'text-purple-200/80 hover:text-white'
            }`}
          >
            Party
          </button>
        </div>

        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-purple-300/60 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search party rooms, hosts, or topics..."
            className="w-full min-h-[42px] pl-10 pr-4 rounded-xl bg-white/[0.06] border border-white/10 text-sm text-white placeholder:text-purple-300/50 focus:outline-none focus:border-pink-400"
          />
        </div>
      </div>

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

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-white/[0.05] animate-pulse border border-white/10" />
          ))}
        </div>
      ) : filteredRooms.length === 0 ? (
        <div className="rounded-3xl bg-white/[0.04] border border-white/10 p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center mx-auto text-blue-300">
            <Mic className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-display font-bold text-white">No active voice party rooms</h3>
          <p className="text-xs text-purple-200/75 max-w-sm mx-auto">
            Create a multi-seat voice party room with custom themes, mic permissions, and isolated room audio.
          </p>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 via-pink-500 to-blue-500 text-xs font-semibold text-white"
          >
            <Mic className="w-4 h-4" />
            Create Party Room
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {filteredRooms.map((room) => {
            const countryObj = COUNTRIES.find((c) => c.code === room.countryCode);
            const theme = DEFAULT_THEMES.find((t) => t.id === room.themeId) || DEFAULT_THEMES[0];
            return (
              <button
                key={room.id}
                type="button"
                onClick={() => onEnterParty(room)}
                className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/12 text-left transition-all"
              >
                <div
                  className="w-16 h-16 rounded-2xl p-0.5 shrink-0"
                  style={{ background: `linear-gradient(135deg, ${theme.previewColors[1]}, ${theme.previewColors[2]})` }}
                >
                  {room.ownerAvatar ? (
                    <img
                      src={room.ownerAvatar}
                      alt={room.ownerName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-[14px] object-cover"
                    />
                  ) : (
                    <div className="w-full h-full rounded-[14px] bg-[#160B2E] flex items-center justify-center font-display font-bold text-white">
                      {room.ownerName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-display font-bold text-white truncate">{room.name}</p>
                    <span className="shrink-0 text-xs">{countryObj?.flag || '🌍'}</span>
                  </div>
                  <p className="text-xs text-purple-200/80 truncate">
                    {room.category} · Hosted by {room.ownerName}
                  </p>
                  <div className="flex items-center justify-between text-[11px] text-purple-300/75 pt-0.5">
                    <span>{room.maxSeats} Voice Seats</span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-white font-semibold">
                      <Users className="w-3.5 h-3.5 text-pink-300" />
                      {room.memberCount}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Floating PARTY Action Button */}
      <button
        type="button"
        onClick={() => setShowCreateModal(true)}
        className="fixed bottom-20 right-4 lg:bottom-8 lg:right-8 z-30 min-h-[50px] px-5 rounded-full bg-gradient-to-r from-blue-600 via-purple-600 to-pink-500 text-white font-display font-bold text-sm shadow-[0_10px_30px_rgba(59,130,246,0.45)] flex items-center gap-2 hover:scale-[1.03] active:scale-[0.97] transition-transform"
      >
        <Mic className="w-4 h-4" />
        PARTY
      </button>

      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4">
          <form
            onSubmit={handleCreateParty}
            className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-[#160B2E] border border-white/15 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold text-white">Create Voice Party Room</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-white"
                aria-label="Close party modal"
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
              <label className="block text-xs text-purple-200 mb-1">Party Room Name</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Midnight Lounge, Music Jam..."
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-black/30 border border-white/15 text-sm text-white focus:outline-none focus:border-pink-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-purple-200 mb-1">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#1F0F40] border border-white/15 text-sm text-white"
                >
                  {PARTY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-purple-200 mb-1">Country</label>
                <select
                  value={roomCountry}
                  onChange={(e) => setRoomCountry(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#1F0F40] border border-white/15 text-sm text-white"
                >
                  {COUNTRIES.filter((c) => c.code !== 'ALL').map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.flag} {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-purple-200 mb-1">Voice Seats</label>
                <select
                  value={maxSeats}
                  onChange={(e) => setMaxSeats(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#1F0F40] border border-white/15 text-sm text-white"
                >
                  <option value={4}>4 Seats</option>
                  <option value={6}>6 Seats</option>
                  <option value={8}>8 Seats</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-purple-200 mb-1">Mic Permission</label>
                <select
                  value={micMode}
                  onChange={(e) => setMicMode(e.target.value as PartyRoom['micMode'])}
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#1F0F40] border border-white/15 text-sm text-white"
                >
                  <option value="open">Open Seats</option>
                  <option value="request">Approval Required</option>
                  <option value="host_only">Host Only</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {DEFAULT_THEMES.filter((t) => !t.isPremium).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setThemeId(t.id)}
                  className={`p-2.5 rounded-xl border text-left text-xs font-medium ${
                    themeId === t.id ? 'border-pink-400 bg-pink-500/20 text-white' : 'border-white/15 bg-white/5 text-purple-200'
                  }`}
                >
                  {t.name}
                </button>
              ))}
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-blue-600 via-purple-600 to-pink-500 text-sm font-bold text-white"
            >
              {creating ? 'Creating Party...' : 'Open Party Room'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
