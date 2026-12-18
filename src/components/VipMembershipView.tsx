import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { ArrowLeft, CheckCircle2, Crown, DoorOpen, Gift, ShieldAlert, Sparkles, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_VIP_PLANS } from '../lib/catalogDefaults';
import { db } from '../lib/firebase';
import { purchaseVipWithCoinsAtomic } from '../lib/firestoreService';
import type { VipPlanConfig } from '../types/xeqi';

interface VipMembershipViewProps {
  onBack: () => void;
  onOpenCoinsStore: () => void;
}

const VIP_PRIVILEGES = [
  {
    icon: <Crown className="w-4 h-4 text-amber-300" />,
    label: 'Special VIP Badge',
    glow: 'from-amber-500/30 to-yellow-600/20 border-amber-400/30',
  },
  {
    icon: <Gift className="w-4 h-4 text-pink-300" />,
    label: 'Exclusive Gifts',
    glow: 'from-pink-500/30 to-purple-600/20 border-pink-400/30',
  },
  {
    icon: <DoorOpen className="w-4 h-4 text-sky-300" />,
    label: 'Create More Party Rooms',
    glow: 'from-blue-500/30 to-indigo-600/20 border-blue-400/30',
  },
  {
    icon: <Users className="w-4 h-4 text-purple-300" />,
    label: 'Higher Room Capacity',
    glow: 'from-purple-500/30 to-fuchsia-600/20 border-purple-400/30',
  },
  {
    icon: <Sparkles className="w-4 h-4 text-amber-200" />,
    label: 'Unique Entrance Effect',
    glow: 'from-amber-400/25 to-purple-600/25 border-amber-300/30',
  },
];

export const VipMembershipView: React.FC<VipMembershipViewProps> = ({ onBack, onOpenCoinsStore }) => {
  const { firebaseUser, vip, wallet } = useAuth();
  const [plans, setPlans] = useState<VipPlanConfig[]>(DEFAULT_VIP_PLANS);
  const [selectedPlan, setSelectedPlan] = useState<VipPlanConfig>(DEFAULT_VIP_PLANS[1]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    if (!firebaseUser) return;
    const unsub = onSnapshot(doc(db, 'adminSettings', 'global'), (snap) => {
      if (snap.exists() && Array.isArray(snap.data().vipPlans) && snap.data().vipPlans.length > 0) {
        const nextPlans = snap.data().vipPlans as VipPlanConfig[];
        setPlans(nextPlans);
        setSelectedPlan((curr) => nextPlans.find((p) => p.id === curr.id) || nextPlans[0]);
      }
    });
    return unsub;
  }, [firebaseUser]);

  const isCurrentTier = vip?.tier === selectedPlan.tier && vip.status === 'active';

  const handleUpgrade = async () => {
    if (!firebaseUser) return;
    setBusy(true);
    setFeedback(null);
    try {
      await purchaseVipWithCoinsAtomic(firebaseUser.uid, selectedPlan);
      setFeedback({ type: 'success', text: `${selectedPlan.name} activated!` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Unable to activate VIP.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen relative overflow-hidden bg-[#080511] text-white flex flex-col pb-24">
      {/* Cosmic Purple & Gold Radial Glows */}
      <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[520px] h-72 rounded-full bg-purple-700/25 blur-3xl" />
      <div className="pointer-events-none absolute top-24 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full bg-amber-500/15 blur-3xl" />

      {/* Header */}
      <header className="relative z-10 h-14 px-4 flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center text-white"
          aria-label="Back"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-base font-display font-bold text-white">VIP Membership</h1>
        <button
          type="button"
          onClick={onOpenCoinsStore}
          className="text-xs font-mono font-semibold text-amber-300 bg-[#191326] border border-white/10 rounded-full px-3 py-1"
        >
          {(wallet?.coins ?? 0).toLocaleString()} Coins
        </button>
      </header>

      <div className="relative z-10 flex-1 w-full max-w-md mx-auto px-5 pt-2 flex flex-col items-center">
        {/* Golden Winged VIP Crown Emblem matching Reference Screen 8 */}
        <div className="w-52 h-36 flex items-center justify-center drop-shadow-[0_10px_30px_rgba(245,158,11,0.45)]">
          <svg viewBox="0 0 220 150" fill="none" className="w-full h-full">
            <defs>
              <linearGradient id="vipWingGold" x1="20" y1="20" x2="200" y2="120" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FEF9C3" />
                <stop offset="42%" stopColor="#FBBF24" />
                <stop offset="100%" stopColor="#B45309" />
              </linearGradient>
              <linearGradient id="vipShieldDark" x1="75" y1="55" x2="145" y2="120" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#3B2512" />
                <stop offset="100%" stopColor="#140B06" />
              </linearGradient>
            </defs>
            {/* Left & Right Wings */}
            <path d="M68 72L18 46C24 62 34 71 58 79L68 72Z" fill="url(#vipWingGold)" />
            <path d="M64 84L26 68C32 82 42 89 60 93L64 84Z" fill="url(#vipWingGold)" fillOpacity="0.9" />
            <path d="M64 96L36 88C42 98 50 103 63 105L64 96Z" fill="url(#vipWingGold)" fillOpacity="0.8" />
            <path d="M152 72L202 46C196 62 186 71 162 79L152 72Z" fill="url(#vipWingGold)" />
            <path d="M156 84L194 68C188 82 178 89 160 93L156 84Z" fill="url(#vipWingGold)" fillOpacity="0.9" />
            <path d="M156 96L184 88C178 98 170 103 157 105L156 96Z" fill="url(#vipWingGold)" fillOpacity="0.8" />
            {/* Crown Top */}
            <path d="M74 52L64 26L90 40L110 16L130 40L156 26L146 52H74Z" fill="url(#vipWingGold)" stroke="#FEF08A" strokeWidth="1.5" strokeLinejoin="round" />
            <circle cx="110" cy="14" r="4" fill="#FEF9C3" />
            <circle cx="64" cy="24" r="3" fill="#FEF9C3" />
            <circle cx="156" cy="24" r="3" fill="#FEF9C3" />
            {/* Center Shield */}
            <path
              d="M68 56H152V84C152 106 130 120 110 128C90 120 68 106 68 84V56Z"
              fill="url(#vipShieldDark)"
              stroke="url(#vipWingGold)"
              strokeWidth="4.5"
              strokeLinejoin="round"
            />
            <text
              x="110"
              y="98"
              textAnchor="middle"
              fill="url(#vipWingGold)"
              fontSize="30"
              fontWeight="800"
              fontFamily="Outfit, sans-serif"
              letterSpacing="2"
            >
              VIP
            </text>
          </svg>
        </div>

        <h2 className="text-2xl font-display font-extrabold text-white">Upgrade to VIP</h2>
        <p className="mt-1 text-sm font-medium text-purple-300">Unlock Exclusive Privileges</p>

        {/* Tier Selector */}
        <div className="mt-4 w-full grid grid-cols-3 gap-2">
          {plans.map((plan) => {
            const active = selectedPlan.id === plan.id;
            return (
              <button
                key={plan.id}
                type="button"
                onClick={() => {
                  setSelectedPlan(plan);
                  setFeedback(null);
                }}
                className={`py-2 px-2 rounded-xl border text-center transition-all ${
                  active
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-[#141021] border-white/10 text-purple-200/75 hover:text-white'
                }`}
              >
                <p className="text-xs font-bold truncate">{plan.badgeLabel}</p>
                <p className="text-[11px] font-mono tabular-nums text-amber-300 mt-0.5">{plan.displayPrice}</p>
              </button>
            );
          })}
        </div>

        {/* 5 Exclusive Privileges Card matching Reference Screen 8 */}
        <div className="mt-4 w-full rounded-2xl bg-[#140F22]/90 border border-purple-500/25 divide-y divide-white/[0.06] overflow-hidden shadow-xl">
          {VIP_PRIVILEGES.map((item) => (
            <div key={item.label} className="px-4 py-3.5 flex items-center gap-3.5">
              <div className={`w-9 h-9 rounded-xl bg-gradient-to-br ${item.glow} border flex items-center justify-center shrink-0`}>
                {item.icon}
              </div>
              <span className="text-sm font-medium text-white">{item.label}</span>
            </div>
          ))}
        </div>

        {feedback && (
          <div
            className={`mt-3 w-full flex items-start gap-2 rounded-xl p-3 text-xs border ${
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
            <div className="flex-1">
              <span>{feedback.text}</span>
              {feedback.type === 'error' && feedback.text.toLowerCase().includes('coin') && (
                <button
                  type="button"
                  onClick={onOpenCoinsStore}
                  className="ml-2 underline font-semibold text-amber-300"
                >
                  Recharge Coins
                </button>
              )}
            </div>
          </div>
        )}

        {/* Metallic Gold Upgrade Now Button */}
        <button
          type="button"
          disabled={busy || isCurrentTier}
          onClick={handleUpgrade}
          className="mt-5 w-full min-h-[50px] rounded-full bg-gradient-to-r from-[#FDE68A] via-[#F59E0B] to-[#D97706] text-slate-950 font-display font-extrabold text-base shadow-[0_8px_24px_rgba(245,158,11,0.35)] hover:opacity-95 active:scale-[0.99] transition-all disabled:opacity-55"
        >
          {busy
            ? 'Activating VIP...'
            : isCurrentTier
            ? `${selectedPlan.badgeLabel} Active`
            : `Upgrade Now · ${selectedPlan.displayPrice}`}
        </button>
      </div>
    </div>
  );
};
