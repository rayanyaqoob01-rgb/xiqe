import React, { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowLeft, ChevronRight, Mic, Plus, Radio, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { COUNTRIES, DEFAULT_THEMES, LIVE_CATEGORIES, PARTY_CATEGORIES } from '../lib/catalogDefaults';
import { db, formatUserFriendlyError } from '../lib/firebase';
import { createLiveRoom, createPartyRoom, ensureUserProfileExists } from '../lib/firestoreService';
import type { LiveRoom, PartyRoom } from '../types/xeqi';

interface MyRoomsViewProps {
  onBack: () => void;
  onEnterLiveRoom: (room: LiveRoom) => void;
  onEnterPartyRoom: (room: PartyRoom) => void;
}

export const MyRoomsView: React.FC<MyRoomsViewProps> = ({
  onBack,
  onEnterLiveRoom,
  onEnterPartyRoom,
}) => {
  const { firebaseUser, profile } = useAuth();
  const [myLiveRooms, setMyLiveRooms] = useState<LiveRoom[]>([]);
  const [myPartyRooms, setMyPartyRooms] = useState<PartyRoom[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [roomKind, setRoomKind] = useState<'party' | 'live'>('party');
  const [roomName, setRoomName] = useState('');
  const [category, setCategory] = useState<string>(PARTY_CATEGORIES[0]);
  const [countryCode, setCountryCode] = useState(
    profile?.countryCode && profile.countryCode !== 'ALL' ? profile.countryCode : 'PK'
  );
  const [maxSeats, setMaxSeats] = useState(8);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  useEffect(() => {
    if (!firebaseUser) return;
    setLoading(true);
    const unsubLive = onSnapshot(
      query(collection(db, 'liveRooms'), where('hostId', '==', firebaseUser.uid), limit(25)),
      (snap) => {
        const rows = snap.docs
          .map((d) => d.data() as LiveRoom)
          .sort((a, b) => (b.startedAt?.toMillis?.() ?? 0) - (a.startedAt?.toMillis?.() ?? 0));
        setMyLiveRooms(rows);
        setLoading(false);
      }
    );
    const unsubParty = onSnapshot(
      query(collection(db, 'partyRooms'), where('ownerId', '==', firebaseUser.uid), limit(25)),
      (snap) => {
        const rows = snap.docs
          .map((d) => d.data() as PartyRoom)
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setMyPartyRooms(rows);
        setLoading(false);
      }
    );
    return () => {
      unsubLive();
      unsubParty();
    };
  }, [firebaseUser]);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setCreating(true);
    setCreateError('');
    try {
      const ownerProfile = profile ?? (await ensureUserProfileExists(firebaseUser));
      const selectedCountry = COUNTRIES.find((c) => c.code === countryCode) || COUNTRIES[1];
      const themeId = DEFAULT_THEMES[0].id;

      if (roomKind === 'party') {
        const { roomId } = await createPartyRoom({
          owner: ownerProfile,
          name: roomName,
          category,
          country: selectedCountry.name,
          countryCode: selectedCountry.code,
          themeId,
          maxSeats,
          micMode: 'open',
        });
        setShowCreateModal(false);
        setRoomName('');
        onEnterPartyRoom({
          id: roomId,
          ownerId: ownerProfile.uid,
          ownerName: ownerProfile.username,
          ownerAvatar: ownerProfile.avatarUrl,
          name: roomName.trim(),
          category,
          country: selectedCountry.name,
          countryCode: selectedCountry.code,
          channelName: `party_${roomId}`,
          themeId,
          status: 'active',
          memberCount: 1,
          maxSeats,
          micMode: 'open',
          createdAt: ownerProfile.createdAt,
          updatedAt: ownerProfile.updatedAt,
        });
      } else {
        const { roomId } = await createLiveRoom({
          host: ownerProfile,
          title: roomName,
          category,
          country: selectedCountry.name,
          countryCode: selectedCountry.code,
          themeId,
        });
        setShowCreateModal(false);
        setRoomName('');
        onEnterLiveRoom({
          id: roomId,
          hostId: ownerProfile.uid,
          hostName: ownerProfile.username,
          hostAvatar: ownerProfile.avatarUrl,
          hostLevel: ownerProfile.level,
          hostVipTier: ownerProfile.vipTier,
          title: roomName.trim(),
          category,
          country: selectedCountry.name,
          countryCode: selectedCountry.code,
          channelName: `live_${roomId}`,
          themeId,
          status: 'live',
          viewerCount: 1,
          likesCount: 0,
          giftTotalCoins: 0,
          startedAt: ownerProfile.createdAt,
          updatedAt: ownerProfile.updatedAt,
        });
      }
    } catch (err) {
      setCreateError(
        formatUserFriendlyError(
          err,
          roomKind === 'party'
            ? 'Unable to create room. Please try again.'
            : 'Unable to start live broadcast. Please try again.'
        )
      );
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="min-h-screen relative overflow-hidden bg-[#080511] text-white flex flex-col pb-12">
      {/* Cosmic Purple & Blue Wave Glow matching Reference */}
      <div className="pointer-events-none absolute -top-24 -left-24 w-80 h-80 rounded-full bg-purple-700/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 right-0 w-[460px] h-72 rounded-full bg-gradient-to-tr from-[#6D28D9]/35 via-[#EC4899]/20 to-[#2563EB]/25 blur-3xl" />

      {/* Header matching Reference Right Panel */}
      <header className="relative z-10 w-full max-w-2xl mx-auto px-4 pt-4 pb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center text-white shrink-0"
            aria-label="Back to profile"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-xl font-display font-bold text-white truncate">My Rooms</h1>
        </div>

        <button
          type="button"
          onClick={() => {
            setRoomKind('party');
            setCategory(PARTY_CATEGORIES[0]);
            setShowCreateModal(true);
          }}
          className="min-h-[38px] px-4 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-semibold text-white inline-flex items-center gap-1.5 shadow-[0_4px_18px_rgba(139,92,246,0.45)] hover:opacity-95 shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Create Room
        </button>
      </header>

      {/* Room Cards List */}
      <div className="relative z-10 w-full max-w-2xl mx-auto px-4 pt-2 space-y-3">
        {loading ? (
          Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="h-20 rounded-2xl bg-[#140F22] animate-pulse border border-purple-500/25" />
          ))
        ) : myPartyRooms.length === 0 && myLiveRooms.length === 0 ? (
          <div className="rounded-3xl bg-[#140F22]/90 border border-purple-500/25 p-10 text-center space-y-3 mt-4">
            <div className="w-12 h-12 rounded-2xl bg-purple-600/20 border border-purple-400/30 flex items-center justify-center mx-auto text-purple-300">
              <Mic className="w-6 h-6" />
            </div>
            <h2 className="text-base font-display font-bold text-white">No rooms created yet</h2>
            <p className="text-xs text-purple-200/75 max-w-xs mx-auto">
              Tap Create Room to launch your own live stream or multi-seat voice party room.
            </p>
          </div>
        ) : (
          <>
            {myPartyRooms.map((room) => (
              <button
                key={room.id}
                type="button"
                onClick={() => {
                  if (room.status === 'active') onEnterPartyRoom(room);
                }}
                className="w-full rounded-2xl bg-[#140F22]/90 hover:bg-[#1B1430] border border-[#8B5CF6]/45 shadow-[0_0_24px_rgba(124,58,237,0.14)] px-3.5 py-3 flex items-center gap-3.5 text-left transition-all"
              >
                <div className="w-14 h-14 rounded-full p-0.5 bg-gradient-to-tr from-[#8B5CF6] via-[#EC4899] to-[#38BDF8] shrink-0">
                  {room.ownerAvatar ? (
                    <img
                      src={room.ownerAvatar}
                      alt={room.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-cover bg-[#130A29]"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-[#130A29] flex items-center justify-center font-display font-bold text-white text-sm">
                      {room.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <p className="text-sm font-display font-bold text-white truncate">{room.name}</p>
                  <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-purple-200/85">
                    <Mic className="w-3.5 h-3.5 text-purple-300" />
                    <span>
                      {room.memberCount}/{room.maxSeats}
                    </span>
                    {room.status !== 'active' && (
                      <span className="ml-1.5 text-[10px] uppercase font-sans text-purple-300/60">Ended</span>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="flex items-end gap-1 h-5">
                    <span className="w-1 h-2.5 rounded-full bg-purple-400" />
                    <span className="w-1 h-4 rounded-full bg-violet-400" />
                    <span className="w-1 h-5 rounded-full bg-fuchsia-400" />
                    <span className="w-1 h-3 rounded-full bg-purple-400" />
                  </div>
                  <ChevronRight className="w-4 h-4 text-white/75" />
                </div>
              </button>
            ))}

            {myLiveRooms.map((room) => (
              <button
                key={room.id}
                type="button"
                onClick={() => {
                  if (room.status === 'live') onEnterLiveRoom(room);
                }}
                className="w-full rounded-2xl bg-[#140F22]/90 hover:bg-[#1B1430] border border-[#EC4899]/40 shadow-[0_0_24px_rgba(236,72,153,0.12)] px-3.5 py-3 flex items-center gap-3.5 text-left transition-all"
              >
                <div className="w-14 h-14 rounded-full p-0.5 bg-gradient-to-tr from-[#EC4899] via-[#8B5CF6] to-[#38BDF8] shrink-0">
                  {room.hostAvatar ? (
                    <img
                      src={room.hostAvatar}
                      alt={room.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-cover bg-[#130A29]"
                    />
                  ) : (
                    <div className="w-full h-full rounded-full bg-[#130A29] flex items-center justify-center font-display font-bold text-white text-sm">
                      {room.title.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <p className="text-sm font-display font-bold text-white truncate">{room.title}</p>
                  <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-pink-200/85">
                    <Radio className="w-3.5 h-3.5 text-pink-400" />
                    <span>{room.viewerCount} watching</span>
                    {room.status !== 'live' && (
                      <span className="ml-1.5 text-[10px] uppercase font-sans text-purple-300/60">Ended</span>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="flex items-end gap-1 h-5">
                    <span className="w-1 h-2.5 rounded-full bg-pink-400" />
                    <span className="w-1 h-4 rounded-full bg-fuchsia-400" />
                    <span className="w-1 h-5 rounded-full bg-purple-400" />
                    <span className="w-1 h-3 rounded-full bg-pink-400" />
                  </div>
                  <ChevronRight className="w-4 h-4 text-white/75" />
                </div>
              </button>
            ))}
          </>
        )}
      </div>

      {/* Create Room Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm px-3 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:p-4">
          <form
            onSubmit={handleCreateRoom}
            className="w-full max-w-md max-h-[85dvh] rounded-3xl bg-[#140F22] border border-[#8B5CF6]/35 flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-5 pt-5 pb-3 border-b border-white/10 flex items-center justify-between shrink-0">
              <h3 className="text-lg font-display font-bold text-white">Create Room</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-white"
                aria-label="Close create room modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRoomKind('party');
                    setCategory(PARTY_CATEGORIES[0]);
                  }}
                  className={`min-h-[38px] rounded-full text-xs font-semibold ${
                    roomKind === 'party'
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white'
                      : 'bg-[#1D1631] text-purple-200/80 border border-white/10'
                  }`}
                >
                  Party Room
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRoomKind('live');
                    setCategory(LIVE_CATEGORIES[0]);
                  }}
                  className={`min-h-[38px] rounded-full text-xs font-semibold ${
                    roomKind === 'live'
                      ? 'bg-gradient-to-r from-[#EC4899] to-[#8B5CF6] text-white'
                      : 'bg-[#1D1631] text-purple-200/80 border border-white/10'
                  }`}
                >
                  Live Stream
                </button>
              </div>

              {createError && (
                <p className="text-xs text-rose-200 bg-rose-500/15 border border-rose-400/30 rounded-xl p-3">
                  {createError}
                </p>
              )}

              <div>
                <label className="block text-xs text-purple-200 mb-1">
                  {roomKind === 'party' ? 'Party Room Name' : 'Live Broadcast Title'}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder={roomKind === 'party' ? 'Funny Party Room, Music Lovers...' : 'Late night acoustic live...'}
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
                    {(roomKind === 'party' ? PARTY_CATEGORIES : LIVE_CATEGORIES).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-purple-200 mb-1">Country</label>
                  <select
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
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

              {roomKind === 'party' && (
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
              )}
            </div>

            <div className="px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] border-t border-white/10 bg-[#140F22] shrink-0">
              <button
                type="submit"
                disabled={creating}
                className="w-full min-h-[48px] rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-sm font-bold text-white shadow-[0_6px_20px_rgba(139,92,246,0.35)] hover:opacity-95 disabled:opacity-60"
              >
                {creating ? 'Creating...' : roomKind === 'party' ? 'Open Party Room' : 'Go Live Now'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
