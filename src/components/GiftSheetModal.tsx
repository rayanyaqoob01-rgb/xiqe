import React, { useEffect, useMemo, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Coins, Send, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_GIFTS } from '../lib/catalogDefaults';
import { db } from '../lib/firebase';
import { sendGiftAtomic } from '../lib/firestoreService';
import type { GiftCategory, GiftItem } from '../types/xeqi';
import { GiftThumbnailVisual } from './GiftEffects';

const GIFT_CATEGORIES: GiftCategory[] = [
  'Popular',
  'Romance',
  'Luxury',
  'Royal',
  'Animals',
  'Vehicles',
  'Culture',
  'Universe',
  'Premium',
];

const QUANTITIES = [1, 10, 50, 99] as const;

interface GiftSheetModalProps {
  open: boolean;
  onClose: () => void;
  receiverId: string;
  receiverName: string;
  roomId: string;
  roomType: 'live' | 'party' | 'profile';
  onGiftSent?: (gift: GiftItem, quantity: number) => void;
  onOpenStore?: () => void;
}

export const GiftSheetModal: React.FC<GiftSheetModalProps> = ({
  open,
  onClose,
  receiverId,
  receiverName,
  roomId,
  roomType,
  onGiftSent,
  onOpenStore,
}) => {
  const { profile, wallet } = useAuth();
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [catalogLive, setCatalogLive] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<GiftCategory>('Popular');
  const [selectedGift, setSelectedGift] = useState<GiftItem | null>(null);
  const [quantity, setQuantity] = useState<number>(1);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    const q = query(
      collection(db, 'gifts'),
      where('isActive', '==', true),
      limit(60)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          const rows = snap.docs
            .map((d) => d.data() as GiftItem)
            .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
          setGifts(rows);
          setCatalogLive(true);
        } else {
          setGifts(DEFAULT_GIFTS);
          setCatalogLive(false);
        }
      },
      () => {
        setGifts(DEFAULT_GIFTS);
        setCatalogLive(false);
      }
    );
    return unsub;
  }, [open]);

  const filteredGifts = useMemo(() => {
    const list = gifts.filter((g) => g.category === selectedCategory);
    if (list.length > 0) return list;
    return gifts;
  }, [gifts, selectedCategory]);

  useEffect(() => {
    if (filteredGifts.length > 0 && (!selectedGift || !filteredGifts.some((g) => g.id === selectedGift.id))) {
      setSelectedGift(filteredGifts[0]);
    }
  }, [filteredGifts, selectedGift]);

  if (!open) return null;

  const totalCost = selectedGift ? selectedGift.price * quantity : 0;
  const userCoins = wallet?.coins ?? 0;

  const handleSend = async () => {
    if (!profile || !selectedGift) return;
    setErrorMsg('');
    if (!catalogLive) {
      setErrorMsg('Gift catalog has not been initialized in Firestore yet. An Admin can publish the catalog from the Admin Panel.');
      return;
    }
    setSending(true);
    try {
      await sendGiftAtomic({
        sender: profile,
        receiverId,
        receiverName,
        roomId,
        roomType,
        gift: selectedGift,
        quantity,
      });
      onGiftSent?.(selectedGift, quantity);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send gift.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#140F22] border border-[#8B5CF6]/30 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h3 className="text-base font-display font-bold text-white">Send Gift</h3>
            <p className="text-xs text-purple-200/75">To {receiverName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white"
            aria-label="Close gift panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Strip */}
        <div className="flex items-center gap-1.5 px-4 py-2.5 overflow-x-auto border-b border-white/10">
          {GIFT_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === cat
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white'
                  : 'text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Gift Grid */}
        <div className="p-4 grid grid-cols-3 sm:grid-cols-4 gap-2.5 max-h-64 overflow-y-auto">
          {filteredGifts.map((gift) => {
            const active = selectedGift?.id === gift.id;
            return (
              <button
                key={gift.id}
                type="button"
                onClick={() => setSelectedGift(gift)}
                className={`rounded-2xl p-3 flex flex-col items-center text-center border transition-all ${
                  active
                    ? 'bg-gradient-to-b from-[#8B5CF6]/25 to-[#EC4899]/20 border-[#8B5CF6] shadow-lg'
                    : 'bg-[#1D1631]/80 border-white/10 hover:border-white/25'
                }`}
              >
                <div className="w-11 h-11 rounded-xl bg-black/25 flex items-center justify-center mb-2">
                  <GiftThumbnailVisual gift={gift} className="w-7 h-7" />
                </div>
                <span className="text-xs font-semibold text-white truncate w-full">{gift.name}</span>
                <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-amber-300">
                  <Coins className="w-3 h-3" />
                  {gift.price.toLocaleString()}
                </span>
                {gift.animationType === 'fullscreen' && (
                  <span className="mt-1 text-[10px] text-pink-300">Full Effect</span>
                )}
              </button>
            );
          })}
        </div>

        {errorMsg && (
          <div className="mx-4 mb-2 rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {/* Footer Controls */}
        <div className="px-4 py-3.5 bg-black/30 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums text-amber-300">
              <Coins className="w-4 h-4" />
              {userCoins.toLocaleString()}
            </span>
            {onOpenStore && (
              <button
                type="button"
                onClick={onOpenStore}
                className="text-xs font-semibold text-pink-300 hover:text-pink-200 underline"
              >
                Top Up
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-xl bg-white/10 p-0.5">
              {QUANTITIES.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setQuantity(q)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-mono tabular-nums transition-colors ${
                    quantity === q ? 'bg-[#8B5CF6] text-white font-semibold' : 'text-white/70 hover:text-white'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={sending || !selectedGift}
              onClick={handleSend}
              className="min-h-[42px] px-4 rounded-xl bg-gradient-to-r from-[#EC4899] via-[#A855F7] to-[#7C3AED] text-xs font-semibold text-white inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {sending ? 'Sending...' : `Send (${totalCost.toLocaleString()})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
