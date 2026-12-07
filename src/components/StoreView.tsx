import React, { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  CheckCircle2,
  Coins,
  Crown,
  Gem,
  History,
  Palette,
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
import { GiftArtIcon } from './GiftEffects';

type StoreTab = 'coins' | 'gifts' | 'vip' | 'frames' | 'entry' | 'themes' | 'history';

export const StoreView: React.FC = () => {
  const { authReady, firebaseUser, profile, wallet, vip, inventory } = useAuth();
  const [tab, setTab] = useState<StoreTab>('coins');
  const [coinPackages, setCoinPackages] = useState<CoinPackage[]>(DEFAULT_COIN_PACKAGES);
  const [vipPlans, setVipPlans] = useState<VipPlanConfig[]>(DEFAULT_VIP_PLANS);
  const [cosmetics, setCosmetics] = useState<StoreCosmeticItem[]>(DEFAULT_STORE_COSMETICS);
  const [gifts, setGifts] = useState<GiftItem[]>(DEFAULT_GIFTS);
  const [themes, setThemes] = useState<RoomTheme[]>(DEFAULT_THEMES);
  const [transactions, setTransactions] = useState<CoinTransaction[]>([]);
  const [selectedPack, setSelectedPack] = useState<CoinPackage>(DEFAULT_COIN_PACKAGES[1]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const unsubSettings = onSnapshot(doc(db, 'adminSettings', 'global'), (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        if (Array.isArray(d.coinPackages) && d.coinPackages.length > 0) setCoinPackages(d.coinPackages);
        if (Array.isArray(d.vipPlans) && d.vipPlans.length > 0) setVipPlans(d.vipPlans);
        if (Array.isArray(d.storeItems) && d.storeItems.length > 0) setCosmetics(d.storeItems);
      }
    });

    const unsubGifts = onSnapshot(
      query(collection(db, 'gifts'), where('isActive', '==', true), limit(50)),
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
      query(collection(db, 'themes'), where('isActive', '==', true), limit(30)),
      (snap) => {
        if (!snap.empty) setThemes(snap.docs.map((d) => d.data() as RoomTheme));
      }
    );

    const unsubTx = onSnapshot(
      query(
        collection(db, 'coinTransactions'),
        where('userId', '==', firebaseUser.uid),
        limit(40)
      ),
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
      const data = await parseApiJson<{ checkoutUrl?: string; message?: string }>(
        res,
        'Checkout endpoint'
      );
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
    <div className="space-y-5 pb-24">
      {/* Wallet Summary Banner */}
      <div className="rounded-3xl bg-gradient-to-r from-[#2D105E] via-[#4C147D] to-[#1D2D7A] border border-white/15 p-5 flex flex-wrap items-center justify-between gap-4 shadow-xl">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-400/20 border border-amber-300/30 flex items-center justify-center text-amber-300">
            <Coins className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs text-purple-200/80">Coin Balance</p>
            <p className="text-2xl font-display font-extrabold font-mono tabular-nums text-white">
              {(wallet?.coins ?? 0).toLocaleString()}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-6">
          <div>
            <p className="text-xs text-purple-200/80">Earned Diamonds</p>
            <p className="text-lg font-display font-bold font-mono tabular-nums text-pink-300 flex items-center gap-1">
              <Gem className="w-4 h-4" />
              {(wallet?.earnedDiamonds ?? 0).toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-xs text-purple-200/80">VIP Status</p>
            <p className="text-sm font-display font-bold text-amber-300 uppercase flex items-center gap-1">
              <Crown className="w-4 h-4" />
              {vip?.tier && vip.tier !== 'none' ? vip.tier : 'Standard'}
            </p>
          </div>
        </div>
      </div>

      {/* Store Sub-Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            ['coins', 'Coins'],
            ['vip', 'VIP'],
            ['gifts', 'Gift Store'],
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
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              tab === id
                ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white'
                : 'bg-white/[0.06] text-purple-200/80 hover:text-white'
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
                      ? 'bg-gradient-to-b from-purple-600/35 to-pink-600/25 border-pink-400 shadow-lg'
                      : 'bg-white/[0.05] border-white/10 hover:bg-white/[0.08]'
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
                  {pack.bonusCoins > 0 && (
                    <p className="text-[11px] text-emerald-300 mt-1">+{pack.bonusCoins} Bonus</p>
                  )}
                  <p className="mt-3 text-sm font-mono font-semibold text-purple-100">{pack.displayPrice}</p>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleCheckout}
            className="w-full sm:w-auto min-h-[48px] px-8 rounded-full bg-gradient-to-r from-purple-600 via-pink-500 to-blue-500 text-sm font-bold text-white shadow-lg hover:opacity-95 disabled:opacity-60"
          >
            {busy ? 'Connecting Payment Provider...' : `Recharge ${selectedPack.coins.toLocaleString()} Coins (${selectedPack.displayPrice})`}
          </button>
        </div>
      )}

      {/* VIP Plans */}
      {tab === 'vip' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {vipPlans.map((plan) => {
            const isCurrent = vip?.tier === plan.tier && vip.status === 'active';
            return (
              <div
                key={plan.id}
                className="rounded-3xl bg-white/[0.05] border border-white/12 p-5 flex flex-col justify-between space-y-4"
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
                        <Sparkles className="w-3.5 h-3.5 text-pink-300 shrink-0" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={busy || isCurrent}
                  onClick={() => handleBuyVip(plan)}
                  className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-amber-500 via-pink-500 to-purple-600 text-xs font-bold text-white disabled:opacity-50"
                >
                  {isCurrent ? 'Active VIP Tier' : `Activate for ${plan.displayPrice}`}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Gift Store Catalog */}
      {tab === 'gifts' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
          {gifts.map((g) => (
            <div key={g.id} className="rounded-2xl bg-white/[0.05] border border-white/10 p-3.5 flex flex-col items-center text-center">
              <div className="w-12 h-12 rounded-xl bg-black/30 flex items-center justify-center mb-2">
                <GiftArtIcon iconKey={g.iconKey} className="w-7 h-7" />
              </div>
              <p className="text-xs font-semibold text-white truncate w-full">{g.name}</p>
              <p className="text-[11px] text-purple-200/70">{g.category}</p>
              <p className="mt-1.5 text-xs font-mono tabular-nums text-amber-300">{g.price.toLocaleString()} coins</p>
            </div>
          ))}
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
                <div key={item.id} className="rounded-2xl bg-white/[0.05] border border-white/12 p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className={`w-12 h-12 rounded-full bg-gradient-to-tr ${item.accentGradient} p-0.5`}>
                      <div className="w-full h-full rounded-full bg-[#160B2E] flex items-center justify-center">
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
                    className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 text-xs font-semibold text-white disabled:opacity-50"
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
              <div key={t.id} className="rounded-2xl overflow-hidden bg-white/[0.05] border border-white/12">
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
                    className="px-4 py-2 rounded-xl bg-pink-500 text-xs font-semibold text-white disabled:bg-white/15"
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
        <div className="rounded-2xl bg-white/[0.04] border border-white/10 divide-y divide-white/10">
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
