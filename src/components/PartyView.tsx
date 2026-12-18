import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Lock, Mic, PlusSquare, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { COUNTRIES, DEFAULT_THEMES, PARTY_CATEGORIES } from '../lib/catalogDefaults';
import { db, formatUserFriendlyError, handleFirestoreError, OperationType } from '../lib/firebase';
import { createPartyRoom, ensureUserProfileExists } from '../lib/firestoreService';
import type { PartyRoom } from '../types/xeqi';

interface PartyViewProps {
  onEnterParty: (room: PartyRoom) => void;
}

const FILTER_TABS = [
  { id: 'all', label: 'All' },
  { id: 'chat', label: 'Chat' },
  { id: 'music', label: 'Music' },
  { id: 'friends', label: 'Friends' },
] as const;

type PartyFilter = (typeof FILTER_TABS)[number]['id'];

export const PartyView: React.FC<PartyViewProps> = ({ onEnterParty }) => {
  const { authReady, firebaseUser, profile, blockedUsers } = useAuth();
  const [filter, setFilter] = useState<PartyFilter>('all');
  const [rooms, setRooms] = useState<PartyRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>(PARTY_CATEGORIES[0]);
  const [roomCountry, setRoomCountry] = useState(
    profile?.countryCode && profile.countryCode !== 'ALL' ? profile.countryCode : 'PK'
  );
  const [maxSeats, setMaxSeats] = useState(8);
  const [micMode, setMicMode] = useState<PartyRoom['micMode']>('open');
  const [themeId, setThemeId] = useState(DEFAULT_THEMES[0].id);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    setLoading(true);
    const q = query(collection(db, 'partyRooms'), where('status', '==', 'active'), limit(60));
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

  const filteredRooms = useMemo(() => {
    return rooms.filter((r) => {
      if (blockedSet.has(r.ownerId)) return false;
      const cat = r.category.toLowerCase();
      if (filter === 'chat') return cat.includes('chat') || cat.includes('radio');
      if (filter === 'music') return cat.includes('sing') || cat.includes('music');
      if (filter === 'friends') return cat.includes('friend') || cat.includes('chill') || cat.includes('game');
      return true;
    });
  }, [rooms, blockedSet, filter]);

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
      setCreateError(formatUserFriendlyError(err, 'Unable to create room. Please try again.'));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4 pb-24">
      {/* Top Glowing Microphone Emblem & Waveform Header matching Reference Screen 3 */}
      <div className="relative pt-2 flex flex-col items-center">
        <button
          type="button"
          onClick={() => setShowCreateModal(true)}
          className="absolute right-0 top-1 w-10 h-10 rounded-xl hover:bg-white/10 flex items-center justify-center text-white"
          aria-label="Create party room"
        >
          <PlusSquare className="w-5 h-5" />
        </button>

        {/* Neon Mic Crest + Symmetric Audio Bars */}
        <div className="flex items-center justify-center gap-3">
          <div className="flex items-center gap-1 h-8 opacity-75">
            {[10, 16, 22, 14, 24, 18, 12].map((h, i) => (
              <span
                key={`l-${i}`}
                className="w-0.5 rounded-full bg-gradient-to-t from-purple-600 to-cyan-400"
                style={{ height: `${h}px` }}
              />
            ))}
          </div>
          <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#8B5CF6] via-[#6D28D9] to-[#2563EB] p-0.5 shadow-[0_0_28px_rgba(139,92,246,0.65)]">
            <div className="w-full h-full rounded-full bg-[#130A29] flex items-center justify-center">
              <Mic className="w-7 h-7 text-purple-200" />
            </div>
          </div>
          <div className="flex items-center gap-1 h-8 opacity-75">
            {[12, 18, 24, 14, 22, 16, 10].map((h, i) => (
              <span
                key={`r-${i}`}
                className="w-0.5 rounded-full bg-gradient-to-t from-purple-600 to-cyan-400"
                style={{ height: `${h}px` }}
              />
            ))}
          </div>
        </div>

        <h1 className="mt-2.5 text-xl font-display font-bold text-white">Party Rooms</h1>
      </div>

      {/* Category Filter Pills: All | Chat | Music | Friends */}
      <div className="grid grid-cols-4 gap-2">
        {FILTER_TABS.map((t) => {
          const active = filter === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`min-h-[36px] rounded-full text-xs font-semibold transition-all whitespace-nowrap ${
                active
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white shadow-[0_4px_14px_rgba(124,58,237,0.4)]'
                  : 'bg-[#181326] text-purple-200/80 border border-white/[0.06] hover:text-white'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Party Room List Cards matching Reference Screen 3 */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-20 rounded-2xl bg-[#140F22] animate-pulse border border-purple-500/20" />
          ))}
        </div>
      ) : filteredRooms.length === 0 ? (
        <div className="rounded-3xl bg-[#140F22] border border-purple-500/25 p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-purple-600/20 border border-purple-400/30 flex items-center justify-center mx-auto text-purple-300">
            <Mic className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-display font-bold text-white">No active voice party rooms</h3>
          <p className="text-xs text-purple-200/75 max-w-sm mx-auto">
            Create a multi-seat voice party room with isolated room audio and live speaker seats.
          </p>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="mt-2 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-semibold text-white"
          >
            <Mic className="w-4 h-4" />
            Create Party Room
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredRooms.map((room) => (
            <button
              key={room.id}
              type="button"
              onClick={() => onEnterParty(room)}
              className="w-full rounded-2xl bg-[#140F22]/90 hover:bg-[#1A132C] border border-purple-500/35 shadow-[0_0_20px_rgba(124,58,237,0.1)] px-3.5 py-3 flex items-center gap-3.5 text-left transition-all"
            >
              {/* Circular Avatar with Neon Ring */}
              <div className="w-14 h-14 rounded-full p-0.5 bg-gradient-to-tr from-purple-500 via-pink-500 to-blue-500 shrink-0">
                {room.ownerAvatar ? (
                  <img
                    src={room.ownerAvatar}
                    alt={room.ownerName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full rounded-full object-cover bg-[#130A29]"
                  />
                ) : (
                  <div className="w-full h-full rounded-full bg-[#130A29] flex items-center justify-center font-display font-bold text-white text-sm">
                    {room.ownerName.slice(0, 2).toUpperCase()}
                  </div>
                )}
              </div>

              {/* Room Title & Capacity */}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-display font-bold text-white truncate flex items-center gap-1.5">
                  {room.isLocked && <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                  <span className="truncate">{room.name}</span>
                </p>
                <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-purple-200/80">
                  <Mic className="w-3.5 h-3.5 text-purple-300" />
                  <span>
                    {room.memberCount}/{room.maxSeats}
                  </span>
                  <span className="text-purple-400/60">·</span>
                  <span className="font-sans truncate text-purple-200/70">{room.category}</span>
                </p>
              </div>

              {/* Right Equalizer Bars matching Reference Screen 3 */}
              <div className="flex items-end gap-1 h-5 shrink-0 pr-1">
                <span className="w-1 h-2.5 rounded-full bg-purple-400" />
                <span className="w-1 h-4 rounded-full bg-violet-400" />
                <span className="w-1 h-5 rounded-full bg-fuchsia-400" />
                <span className="w-1 h-3 rounded-full bg-purple-400" />
              </div>
            </button>
          ))}
        </div>
      )}

      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm px-3 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-4">
          <form
            onSubmit={handleCreateParty}
            className="w-full max-w-md max-h-[85dvh] rounded-3xl bg-[#140F22] border border-purple-400/25 flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-5 pt-5 pb-3 border-b border-white/10 flex items-center justify-between shrink-0">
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

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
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
                  placeholder="Funny Party Room, Music Lovers..."
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-black/35 border border-white/15 text-sm text-white focus:outline-none focus:border-purple-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-purple-200 mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#1F1538] border border-white/15 text-sm text-white"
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
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#1F1538] border border-white/15 text-sm text-white"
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
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#1F1538] border border-white/15 text-sm text-white"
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
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#1F1538] border border-white/15 text-sm text-white"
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
                      themeId === t.id ? 'border-purple-400 bg-purple-500/20 text-white' : 'border-white/15 bg-white/5 text-purple-200'
                    }`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] border-t border-white/10 bg-[#140F22] shrink-0">
              <button
                type="submit"
                disabled={creating}
                className="w-full min-h-[48px] rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-sm font-bold text-white shadow-[0_6px_20px_rgba(139,92,246,0.35)] hover:opacity-95 disabled:opacity-60"
              >
                {creating ? 'Creating Party...' : 'Open Party Room'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
