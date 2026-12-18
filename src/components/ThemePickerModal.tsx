import React, { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Check, Lock, Sparkles, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_THEMES } from '../lib/catalogDefaults';
import { db } from '../lib/firebase';
import { applyRoomTheme, purchaseCosmeticAtomic } from '../lib/firestoreService';
import type { RoomTheme, ThemeCategory } from '../types/xeqi';

const THEME_CATS: ('All' | ThemeCategory)[] = ['All', 'Free', 'Gradient', 'Royal', 'Neon', 'Space', 'Luxury'];

interface ThemePickerModalProps {
  open: boolean;
  onClose: () => void;
  roomId?: string;
  roomType?: 'live' | 'party';
  currentThemeId: string;
  onSelectTheme?: (theme: RoomTheme) => void;
}

export const ThemePickerModal: React.FC<ThemePickerModalProps> = ({
  open,
  onClose,
  roomId,
  roomType,
  currentThemeId,
  onSelectTheme,
}) => {
  const { firebaseUser, inventory } = useAuth();
  const [themes, setThemes] = useState<RoomTheme[]>(DEFAULT_THEMES);
  const [category, setCategory] = useState<'All' | ThemeCategory>('All');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    const q = query(collection(db, 'themes'), where('isActive', '==', true), limit(30));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          setThemes(snap.docs.map((d) => d.data() as RoomTheme));
        }
      },
      () => {
        setThemes(DEFAULT_THEMES);
      }
    );
    return unsub;
  }, [open]);

  if (!open) return null;

  const ownedThemeIds = new Set(inventory.filter((i) => i.itemType === 'theme').map((i) => i.itemId));
  const filtered = category === 'All' ? themes : themes.filter((t) => t.category === category);

  const handleApplyOrBuy = async (theme: RoomTheme) => {
    if (!firebaseUser) return;
    setErrorMsg('');
    const isUnlocked = !theme.isPremium || theme.coinPrice === 0 || ownedThemeIds.has(theme.id);
    setBusyId(theme.id);
    try {
      if (!isUnlocked) {
        await purchaseCosmeticAtomic({
          uid: firebaseUser.uid,
          item: {
            id: theme.id,
            itemType: 'theme',
            name: theme.name,
            coinPrice: theme.coinPrice,
          },
        });
      }
      if (roomId && roomType) {
        await applyRoomTheme(roomType, roomId, theme);
      }
      onSelectTheme?.(theme);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to apply theme.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-[#140F22] border border-[#8B5CF6]/30 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-pink-300" />
            <h3 className="text-base font-display font-bold text-white">Room Themes</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/15 flex items-center justify-center text-white"
            aria-label="Close themes"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 px-4 py-2.5 overflow-x-auto border-b border-white/10">
          {THEME_CATS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                category === c
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white'
                  : 'text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="mx-4 mt-3 rounded-xl bg-rose-500/15 border border-rose-400/30 px-3 py-2 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-80 overflow-y-auto">
          {filtered.map((theme) => {
            const isActive = currentThemeId === theme.id;
            const isUnlocked = !theme.isPremium || theme.coinPrice === 0 || ownedThemeIds.has(theme.id);
            const [c1, c2, c3] = theme.previewColors;
            return (
              <button
                key={theme.id}
                type="button"
                disabled={busyId === theme.id}
                onClick={() => handleApplyOrBuy(theme)}
                className={`group rounded-2xl overflow-hidden border text-left transition-all ${
                  isActive ? 'border-[#8B5CF6] ring-2 ring-[#8B5CF6]/40' : 'border-white/15 hover:border-white/30'
                }`}
              >
                <div
                  className="h-24 relative flex items-end p-2.5"
                  style={{
                    background: `linear-gradient(135deg, ${c1} 0%, ${c2} 55%, ${c3} 100%)`,
                  }}
                >
                  {isActive && (
                    <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-pink-500 text-white flex items-center justify-center shadow">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  )}
                  {!isUnlocked && (
                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/55 text-[10px] font-mono tabular-nums text-amber-300">
                      <Lock className="w-2.5 h-2.5" />
                      {theme.coinPrice.toLocaleString()}
                    </span>
                  )}
                  <span className="text-[11px] font-medium text-white/90 drop-shadow">{theme.category}</span>
                </div>
                <div className="p-2.5 bg-white/[0.04]">
                  <p className="text-xs font-semibold text-white truncate">{theme.name}</p>
                  <p className="text-[11px] text-purple-200/70 mt-0.5">
                    {isActive ? 'Applied' : isUnlocked ? 'Apply Theme' : 'Unlock & Apply'}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
