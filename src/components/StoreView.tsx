import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  CheckCircle2,
  Coins,
  Crown,
  History,
  Palette,
  Plus,
  ShieldAlert,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  DEFAULT_COIN_PACKAGES,
  DEFAULT_GIFTS,
  DEFAULT_STORE_COSMETICS,
  DEFAULT_THEMES,
  DEFAULT_VIP_PLANS,
} from '../lib/catalogDefaults';
import { getApiUrl, parseApiJson } from '../lib/api';
import { db, getAuthIdToken, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  purchaseCosmeticAtomic,
  purchaseVipWithCoinsAtomic,
  updateProfileInfo,
} from '../lib/firestoreService';
import type {
  CoinPackage,
  CoinTransaction,
  GiftItem,
  RoomTheme,
  StoreCosmeticItem,
  VipPlanConfig,
} from '../types/xeqi';
import { GiftThumbnailVisual } from './GiftEffects';

type StoreTab = 'gifts' | 'coins' | 'vip' | 'frames' | 'entry' | 'themes' | 'history';
type GiftFilter = 'popular' | 'luxury' | 'special' | 'event';

interface StoreViewProps {
  initialTab?: StoreTab;
  onOpenVipMembership?: () => void;
}

export const StoreView: React.FC<StoreViewProps> = ({ initialTab = 'gifts', onOpenVipMembership }) => {
  const { authReady, firebaseUser, profile, wallet, vip, inventory } = useAuth();
  const [tab, setTab] = useState<StoreTab>(initialTab);
  const [giftFilter, setGiftFilter] = useState<GiftFilter>('popular');
  const [coinPackages, setCoinPackages] = useState<CoinPackage[]>(DEFAULT_COIN_PACKAGES);
  const [vipPlans, setVipPlans] = useState<VipPlanConfig[]>(DEFAULT_VIP_PLANS);
  const [gifts, setGifts] = useState<GiftItem[]>(DEFAULT_GIFTS);
  const [themes, setThemes] = useState<RoomTheme[]>(DEFAULT_THEMES);
  const [cosmetics, setCosmetics] = useState<StoreCosmeticItem[]>(DEFAULT_STORE_COSMETICS);
  const [transactions, setTransactions] = useState<CoinTransaction[]>([]);
  const [selectedPack, setSelectedPack] = useState<CoinPackage>(DEFAULT_COIN_PACKAGES[3]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const unsubSettings = onSnapshot(doc(db, 'adminSettings', 'global'), (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (Array.isArray(data.coinPackages) && data.coinPackages.length > 0) {
          const nextPacks = data.coinPackages as CoinPackage[];
          setCoinPackages(nextPacks);
          setSelectedPack((curr) => nextPacks.find((p) => p.id === curr.id) || nextPacks[0]);
        }
        if (Array.isArray(data.vipPlans) && data.vipPlans.length > 0) {
          setVipPlans(data.vipPlans as VipPlanConfig[]);
        }
        if (Array.isArray(data.storeItems) && data.storeItems.length > 0) {
          setCosmetics(data.storeItems as StoreCosmeticItem[]);
        }
      }
    });

    const unsubGifts = onSnapshot(
      query(collection(db, 'gifts'), where('isActive', '==', true), limit(60)),
      (snap) => {
        if (!snap.empty) {
          setGifts(
            snap.docs
              .map((d) => d.data() as GiftItem)
              .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
          );
        }
      }
    );

    const unsubThemes = onSnapshot(
      query(collection(db, 'themes'), where('isActive', '==', true), limit(40)),
      (snap) => {
        if (!snap.empty) {
          setThemes(snap.docs.map((d) => d.data() as RoomTheme));
        }
      }
    );

    const unsubTx = onSnapshot(
      query(collection(db, 'coinTransactions'), where('userId', '==', firebaseUser.uid), limit(40)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as CoinTransaction)
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setTransactions(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'coinTransactions')
    );

    return () => {
      unsubSettings();
      unsubGifts();
      unsubThemes();
      unsubTx();
    };
  }, [authReady, firebaseUser]);

  const ownedKeys = new Set(inventory.map((i) => `${i.itemType}_${i.itemId}`));

  const filteredGifts = useMemo(() => {
    const byFilter = gifts.filter((g) => {
      const cat = g.category.toLowerCase();
      if (giftFilter === 'popular') return cat === 'popular' || cat === 'romance' || cat === 'royal' || cat === 'vehicles' || cat === 'animals';
      if (giftFilter === 'luxury') return cat === 'luxury' || cat === 'royal' || cat === 'vehicles';
      if (giftFilter === 'special') return cat === 'animals' || cat === 'universe' || cat === 'premium';
      if (giftFilter === 'event') return cat === 'culture' || cat === 'premium' || cat === 'romance';
      return true;
    });
    return byFilter.length > 0 ? byFilter : gifts;
  }, [gifts, giftFilter]);

  const handleCheckout = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const idToken = await getAuthIdToken();
      const res = await fetch(getApiUrl('/api/payments/create-checkout'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          packageId: selectedPack.id,
          coins: selectedPack.coins + selectedPack.bonusCoins,
          priceUsdCents: selectedPack.priceUsdCents,
          label: `${selectedPack.coins} Coins`,
        }),
      });
      const data = await parseApiJson<{ checkoutUrl?: string; message?: string }>(res, 'Checkout endpoint');
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Checkout request failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleBuyVip = async (plan: VipPlanConfig) => {
    if (!firebaseUser) return;
    setBusy(true);
    setFeedback(null);
    try {
      await purchaseVipWithCoinsAtomic(firebaseUser.uid, plan);
      setFeedback({ type: 'success', text: `${plan.name} activated!` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to activate VIP.' });
    } finally {
      setBusy(false);
    }
  };

  const handleBuyOrEquipCosmetic = async (item: StoreCosmeticItem) => {
    if (!firebaseUser || !profile) return;
    setBusy(true);
    setFeedback(null);
    const key = `${item.itemType}_${item.id}`;
    try {
      if (!ownedKeys.has(key)) {
        await purchaseCosmeticAtomic({ uid: firebaseUser.uid, item });
      }
      await updateProfileInfo(
        firebaseUser.uid,
        item.itemType === 'frame' ? { activeFrameId: item.id } : { activeEntryEffectId: item.id }
      );
      setFeedback({ type: 'success', text: `${item.name} equipped on your profile!` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Purchase failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleBuyTheme = async (theme: RoomTheme) => {
    if (!firebaseUser) return;
    setBusy(true);
    setFeedback(null);
    try {
      await purchaseCosmeticAtomic({
        uid: firebaseUser.uid,
        item: { id: theme.id, itemType: 'theme', name: theme.name, coinPrice: theme.coinPrice },
      });
      setFeedback({ type: 'success', text: `${theme.name} unlocked for your rooms!` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to unlock theme.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 pb-24">
      {/* Header matching Reference Screen 5 */}
      <div className="flex items-center justify-between pt-1">
        <h1 className="text-xl font-display font-bold text-white">Store</h1>
        <button
          type="button"
          onClick={() => setTab('coins')}
          className="inline-flex items-center gap-2 pl-2.5 pr-1.5 py-1 rounded-full bg-[#181326] border border-white/10"
        >
          <span className="w-5 h-5 rounded-full bg-gradient-to-br from-[#FDE047] to-[#D97706] flex items-center justify-center">
            <Coins className="w-3 h-3 text-slate-950" />
          </span>
          <span className="text-sm font-mono font-bold tabular-nums text-white">
            {(wallet?.coins ?? 0).toLocaleString()}
          </span>
          <span className="w-6 h-6 rounded-full bg-white/10 hover:bg-purple-500/40 flex items-center justify-center text-white">
            <Plus className="w-3.5 h-3.5" />
          </span>
        </button>
      </div>

      {/* Primary Segment Pills matching Reference Screen 5: Gifts | Coins | VIP */}
      <div className="grid grid-cols-3 gap-2.5">
        {(
          [
            ['gifts', 'Gifts'],
            ['coins', 'Coins'],
            ['vip', 'VIP'],
          ] as [StoreTab, string][]
        ).map(([id, label]) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setFeedback(null);
              }}
              className={`min-h-[38px] rounded-full text-xs font-semibold transition-all ${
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

      {/* Secondary Cosmetics & History Strip */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {(
          [
            ['frames', 'Frames'],
            ['entry', 'Entry Effects'],
            ['themes', 'Themes'],
            ['history', 'History'],
          ] as [StoreTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setFeedback(null);
            }}
            className={`px-3 py-1.5 rounded-full text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
              tab === id
                ? 'bg-purple-500/25 border border-purple-400 text-white'
                : 'bg-[#141021] text-purple-200/70 border border-white/[0.06] hover:text-white'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2.5 rounded-2xl p-3.5 text-xs border ${
            feedback.type === 'error'
              ? 'bg-rose-500/15 border-rose-400/30 text-rose-200'
              : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
          }`}
        >
          {feedback.type === 'error' ? (
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Gifts Tab matching Reference Screen 5 */}
      {tab === 'gifts' && (
        <div className="space-y-3.5">
          <div className="grid grid-cols-4 gap-2">
            {(
              [
                ['popular', 'Popular'],
                ['luxury', 'Luxury'],
                ['special', 'Special'],
                ['event', 'Event'],
              ] as [GiftFilter, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setGiftFilter(id)}
                className={`min-h-[34px] rounded-full text-xs font-medium transition-colors ${
                  giftFilter === id
                    ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white'
                    : 'bg-[#181326] text-purple-200/75 border border-white/[0.06]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
            {filteredGifts.map((g) => (
              <div
                key={g.id}
                className="rounded-2xl bg-[#151121] border border-white/10 p-3 flex flex-col items-center text-center hover:border-purple-400/40 transition-colors"
              >
                <div className="w-16 h-16 rounded-xl bg-black/20 flex items-center justify-center mb-2">
                  <GiftThumbnailVisual gift={g} className="w-12 h-12" />
                </div>
                <p className="text-xs font-semibold text-white truncate w-full">{g.name}</p>
                <p className="mt-1 inline-flex items-center gap-1 text-xs font-mono tabular-nums text-amber-300">
                  <span className="w-3.5 h-3.5 rounded-full bg-gradient-to-br from-[#FDE047] to-[#D97706] inline-flex items-center justify-center">
                    <Coins className="w-2 h-2 text-slate-950" />
                  </span>
                  {g.price.toLocaleString()}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Coins Recharge */}
      {tab === 'coins' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {coinPackages.map((pack) => {
              const active = selectedPack.id === pack.id;
              return (
                <button
                  key={pack.id}
                  type="button"
                  onClick={() => setSelectedPack(pack)}
                  className={`relative rounded-2xl p-4 border text-left transition-all ${
                    active
                      ? 'bg-gradient-to-b from-purple-600/35 to-pink-600/20 border-purple-400 shadow-lg'
                      : 'bg-[#151121] border-white/10 hover:border-white/20'
                  }`}
                >
                  {pack.discountLabel && (
                    <span className="absolute top-2.5 right-2.5 text-[11px] font-bold text-rose-300">
                      {pack.discountLabel}
                    </span>
                  )}
                  <div className="flex items-center gap-2 text-amber-300">
                    <Coins className="w-5 h-5" />
                    <span className="text-lg font-display font-bold font-mono tabular-nums text-white">
                      {pack.coins.toLocaleString()}
                    </span>
                  </div>
                  {pack.bonusCoins > 0 && <p className="text-[11px] text-emerald-300 mt-1">+{pack.bonusCoins} Bonus</p>}
                  <p className="mt-3 text-sm font-mono font-semibold text-purple-100">{pack.displayPrice}</p>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleCheckout}
            className="w-full sm:w-auto min-h-[48px] px-8 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-bold text-white shadow-lg hover:opacity-95 disabled:opacity-60"
          >
            {busy ? 'Connecting Payment Provider...' : `Recharge ${selectedPack.coins.toLocaleString()} Coins (${selectedPack.displayPrice})`}
          </button>
        </div>
      )}

      {/* VIP Plans */}
      {tab === 'vip' && (
        <div className="space-y-4">
          {onOpenVipMembership && (
            <button
              type="button"
              onClick={onOpenVipMembership}
              className="w-full rounded-2xl bg-gradient-to-r from-[#1A1328] via-[#271C36] to-[#302026] border border-amber-400/35 p-4 flex items-center justify-between text-left"
            >
              <div className="flex items-center gap-3">
                <Crown className="w-6 h-6 text-amber-300" />
                <div>
                  <p className="text-sm font-display font-bold text-[#FDE68A]">Open VIP Membership Showcase</p>
                  <p className="text-xs text-purple-200/80">Explore exclusive VIP crest, entrance effects, and capacity perks</p>
                </div>
              </div>
              <span className="text-xs font-bold text-amber-300">View →</span>
            </button>
          )}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {vipPlans.map((plan) => {
              const isCurrent = vip?.tier === plan.tier && vip.status === 'active';
              return (
                <div
                  key={plan.id}
                  className="rounded-2xl bg-[#151121] border border-white/10 p-5 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-sm font-display font-bold text-amber-300">
                        <Crown className="w-4 h-4" />
                        {plan.badgeLabel}
                      </span>
                      <span className="text-xs font-mono tabular-nums text-purple-200">{plan.durationDays}d</span>
                    </div>
                    <h3 className="text-lg font-display font-bold text-white">{plan.name}</h3>
                    <ul className="space-y-1.5 text-xs text-purple-100/85">
                      {plan.benefits.map((b) => (
                        <li key={b} className="flex items-center gap-2">
                          <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={busy || isCurrent}
                    onClick={() => handleBuyVip(plan)}
                    className="w-full min-h-[44px] rounded-full bg-gradient-to-r from-[#FDE68A] via-[#F59E0B] to-[#D97706] text-xs font-bold text-slate-950 disabled:opacity-50"
                  >
                    {isCurrent ? 'Active VIP Tier' : `Upgrade Now · ${plan.displayPrice}`}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Frames & Entry Effects */}
      {(tab === 'frames' || tab === 'entry') && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {cosmetics
            .filter((item) => item.itemType === (tab === 'frames' ? 'frame' : 'entry'))
            .map((item) => {
              const owned = ownedKeys.has(`${item.itemType}_${item.id}`);
              const equipped =
                item.itemType === 'frame'
                  ? profile?.activeFrameId === item.id
                  : profile?.activeEntryEffectId === item.id;
              return (
                <div key={item.id} className="rounded-2xl bg-[#151121] border border-white/10 p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 rounded-full bg-gradient-to-tr ${item.accentGradient} p-0.5`}>
                      <div className="w-full h-full rounded-full bg-[#151121] flex items-center justify-center">
                        <UserCheck className="w-5 h-5 text-white" />
                      </div>
                    </div>
                    <div>
                      <p className="text-sm font-display font-bold text-white">{item.name}</p>
                      <p className="text-xs font-mono tabular-nums text-amber-300">
                        {owned ? 'Owned' : `${item.coinPrice.toLocaleString()} coins`}
                      </p>
                    </div>
                  </div>
                  <p className="text-xs text-purple-200/80">{item.description}</p>
                  <button
                    type="button"
                    disabled={busy || equipped}
                    onClick={() => handleBuyOrEquipCosmetic(item)}
                    className="w-full min-h-[42px] rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {equipped ? 'Equipped' : owned ? 'Equip Now' : `Unlock (${item.coinPrice.toLocaleString()} coins)`}
                  </button>
                </div>
              );
            })}
        </div>
      )}

      {/* Themes Store */}
      {tab === 'themes' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {themes.map((t) => {
            const owned = !t.isPremium || t.coinPrice === 0 || ownedKeys.has(`theme_${t.id}`);
            return (
              <div key={t.id} className="rounded-2xl overflow-hidden bg-[#151121] border border-white/10">
                <div
                  className="h-28 p-4 flex flex-col justify-between"
                  style={{
                    background: `linear-gradient(135deg, ${t.previewColors[0]}, ${t.previewColors[1]}, ${t.previewColors[2]})`,
                  }}
                >
                  <span className="text-xs font-medium text-white/90">{t.category}</span>
                  <div className="flex items-center gap-1.5 text-white font-display font-bold">
                    <Palette className="w-4 h-4" />
                    {t.name}
                  </div>
                </div>
                <div className="p-4 flex items-center justify-between">
                  <span className="text-xs font-mono tabular-nums text-amber-300">
                    {owned ? 'Unlocked' : `${t.coinPrice.toLocaleString()} coins`}
                  </span>
                  <button
                    type="button"
                    disabled={busy || owned}
                    onClick={() => handleBuyTheme(t)}
                    className="px-4 py-2 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-semibold text-white disabled:bg-white/15"
                  >
                    {owned ? 'Ready in Rooms' : 'Unlock Theme'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Transaction History */}
      {tab === 'history' && (
        <div className="rounded-2xl bg-[#151121] border border-white/10 divide-y divide-white/[0.06]">
          {transactions.length === 0 ? (
            <div className="p-8 text-center text-xs text-purple-200/70 space-y-2">
              <History className="w-6 h-6 mx-auto text-purple-300/60" />
              <p>No coin transactions recorded yet.</p>
            </div>
          ) : (
            transactions.map((tx) => (
              <div key={tx.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{tx.description}</p>
                  <p className="text-[11px] text-purple-300/70">{tx.type.replace('_', ' ')}</p>
                </div>
                <div className="text-right shrink-0">
                  <p
                    className={`text-xs font-mono font-bold tabular-nums ${
                      tx.amount >= 0 ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {tx.amount >= 0 ? `+${tx.amount.toLocaleString()}` : tx.amount.toLocaleString()}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-purple-300/60">
                    Bal: {tx.balanceAfter.toLocaleString()}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
