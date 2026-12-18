import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Coins, Crown, Phone, Search, ShieldAlert, Sparkles, UserCheck, X } from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  adminAdjustUserCoinsAtomic,
  adminAdjustUserPointsAtomic,
  adminUpdateUserSocialMetrics,
  authorizeAdminActionViaApi,
  recordAdminAuditLog,
} from '../../lib/firestoreService';
import { formatCompactScore } from '../../lib/formatters';
import type {
  CoinWallet,
  GiftTransaction,
  PointWallet,
  UserPrivate,
  UserProfile,
} from '../../types/xeqi';

interface AdminUserManagerProps {
  adminUid: string;
  adminEmail: string;
  profiles: UserProfile[];
  privates: Record<string, UserPrivate>;
  wallets: Record<string, CoinWallet>;
  pointWallets: Record<string, PointWallet>;
  giftTransactions: GiftTransaction[];
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminUserManager: React.FC<AdminUserManagerProps> = ({
  adminUid,
  adminEmail,
  profiles,
  privates,
  wallets,
  pointWallets,
  giftTransactions,
  onFeedback,
  onError,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended' | 'banned'>('all');
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);

  const [coinDelta, setCoinDelta] = useState('1000');
  const [coinReason, setCoinReason] = useState('Super Admin Coin Adjustment');
  const [pointDelta, setPointDelta] = useState('250');
  const [pointReason, setPointReason] = useState('Super Admin Audio Call Points');
  const [scoreInput, setScoreInput] = useState('0');
  const [wealthLvInput, setWealthLvInput] = useState('1');
  const [charmLvInput, setCharmLvInput] = useState('1');
  const [isTopGifter, setIsTopGifter] = useState(false);
  const [isHost, setIsHost] = useState(false);
  const [hostVerified, setHostVerified] = useState(false);
  const [busy, setBusy] = useState(false);

  const openInspector = (u: UserProfile) => {
    setSelectedUser(u);
    setScoreInput(String(u.totalScore ?? 0));
    setWealthLvInput(String(u.wealthLevel ?? u.level ?? 1));
    setCharmLvInput(String(u.charmLevel ?? 1));
    setIsTopGifter(Boolean(u.isTopGifter));
    setIsHost(Boolean(u.isHost));
    setHostVerified(Boolean(u.hostVerified));
  };

  const filteredProfiles = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return profiles.filter((p) => {
      const st = privates[p.uid]?.status || 'active';
      if (statusFilter !== 'all' && st !== statusFilter) return false;
      if (!needle) return true;
      return (
        p.username.toLowerCase().includes(needle) ||
        p.xeqiId.toLowerCase().includes(needle) ||
        p.uid.toLowerCase().includes(needle)
      );
    });
  }, [profiles, privates, search, statusFilter]);

  const userGifts = useMemo(() => {
    if (!selectedUser) return [];
    return giftTransactions
      .filter((t) => t.senderId === selectedUser.uid || t.receiverId === selectedUser.uid)
      .slice(0, 10);
  }, [giftTransactions, selectedUser]);

  const handleStatusChange = async (u: UserProfile, nextStatus: 'active' | 'suspended' | 'banned') => {
    setBusy(true);
    onError('');
    try {
      const receipt = await authorizeAdminActionViaApi({
        action: 'suspend_user',
        targetType: 'user',
        targetId: u.uid,
      });
      await updateDoc(doc(db, 'users', u.uid), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await recordAdminAuditLog({
        adminUid,
        adminEmail,
        action: 'suspend_user',
        targetType: 'user',
        targetId: u.uid,
        summary: `Changed ${u.username} account status to ${nextStatus}`,
        receipt,
      });
      onFeedback(`${u.username} status updated to ${nextStatus}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to update user status.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-purple-300/60 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by username, XEQI ID, UID..."
            className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-[#110C1E] border border-white/10 text-xs text-white"
          />
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          {(['all', 'active', 'suspended', 'banned'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-xl capitalize font-semibold ${
                statusFilter === st
                  ? 'bg-purple-600 text-white'
                  : 'bg-[#110C1E] border border-white/10 text-purple-200/80'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl bg-[#110C1E] border border-white/10 overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-white/[0.04] text-purple-200/80 border-b border-white/10">
            <tr>
              <th className="py-3 px-4">User</th>
              <th className="py-3 px-4">XEQI ID</th>
              <th className="py-3 px-4">Coins</th>
              <th className="py-3 px-4">Call Pts</th>
              <th className="py-3 px-4">Score</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4 text-right">Manage</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {filteredProfiles.map((p) => {
              const priv = privates[p.uid];
              const w = wallets[p.uid];
              const pw = pointWallets[p.uid];
              const status = priv?.status || 'active';
              return (
                <tr key={p.uid} className="hover:bg-white/[0.03]">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">{p.username}</span>
                      {p.hostVerified && <Crown className="w-3.5 h-3.5 text-amber-300" />}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-purple-200">{p.xeqiId}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-amber-300">
                    {(w?.coins ?? 0).toLocaleString()}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-sky-300">
                    {(pw?.points ?? 0).toLocaleString()}
                  </td>
                  <td
                    className="py-3 px-4 font-mono tabular-nums text-purple-100"
                    title={`${(p.totalScore ?? 0).toLocaleString()} verified score`}
                  >
                    {formatCompactScore(p.totalScore)}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        status === 'active'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : status === 'suspended'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openInspector(p)}
                      className="px-3 py-1 rounded-lg bg-purple-600/30 hover:bg-purple-600/45 text-purple-100 font-semibold"
                    >
                      Inspect &amp; Edit
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Detailed User Inspector & Server-Authorized Adjustments */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="max-w-2xl w-full rounded-3xl bg-[#110C1E] border border-purple-400/30 p-6 space-y-5 max-h-[90vh] overflow-y-auto text-xs">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-base font-display font-bold text-white">
                  {selectedUser.username}{' '}
                  <span className="font-mono text-purple-300 text-xs">#{selectedUser.xeqiId}</span>
                </h3>
                <p className="text-[11px] font-mono text-purple-300/70">{selectedUser.uid}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Balance Readout */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl bg-black/35 border border-white/10 p-3">
                <p className="text-[11px] text-purple-200/70">Coins</p>
                <p className="mt-1 font-mono font-bold text-amber-300 text-sm">
                  {(wallets[selectedUser.uid]?.coins ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="rounded-xl bg-black/35 border border-white/10 p-3">
                <p className="text-[11px] text-purple-200/70">Audio Call Points</p>
                <p className="mt-1 font-mono font-bold text-sky-300 text-sm">
                  {(pointWallets[selectedUser.uid]?.points ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="rounded-xl bg-black/35 border border-white/10 p-3">
                <p className="text-[11px] text-purple-200/70">Diamonds Earned</p>
                <p className="mt-1 font-mono font-bold text-pink-300 text-sm">
                  {(wallets[selectedUser.uid]?.earnedDiamonds ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="rounded-xl bg-black/35 border border-white/10 p-3">
                <p className="text-[11px] text-purple-200/70">Verified Score</p>
                <p className="mt-1 font-mono font-bold text-white text-sm">
                  {(selectedUser.totalScore ?? 0).toLocaleString()}
                </p>
              </div>
            </div>

            {/* Adjust Coins & Call Points */}
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="rounded-2xl bg-black/30 border border-amber-400/25 p-4 space-y-2.5">
                <div className="flex items-center gap-1.5 font-bold text-amber-300">
                  <Coins className="w-4 h-4" />
                  Adjust Coins (+/-)
                </div>
                <input
                  type="number"
                  value={coinDelta}
                  onChange={(e) => setCoinDelta(e.target.value)}
                  className="w-full min-h-[36px] px-3 rounded-xl bg-black/40 border border-white/15 font-mono text-white"
                />
                <input
                  type="text"
                  maxLength={160}
                  value={coinReason}
                  onChange={(e) => setCoinReason(e.target.value)}
                  placeholder="Reason..."
                  className="w-full min-h-[36px] px-3 rounded-xl bg-black/40 border border-white/15 text-white"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    onError('');
                    try {
                      const next = await adminAdjustUserCoinsAtomic({
                        adminUid,
                        adminEmail,
                        targetUserId: selectedUser.uid,
                        targetUsername: selectedUser.username,
                        deltaCoins: Number(coinDelta),
                        reason: coinReason,
                      });
                      onFeedback(`Coins updated for ${selectedUser.username}: ${next.toLocaleString()}`);
                    } catch (err) {
                      onError(err instanceof Error ? err.message : 'Coin adjustment failed.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="w-full py-2 rounded-xl bg-amber-500 text-slate-950 font-bold disabled:opacity-50"
                >
                  Apply Coin Adjustment
                </button>
              </div>

              <div className="rounded-2xl bg-black/30 border border-sky-400/25 p-4 space-y-2.5">
                <div className="flex items-center gap-1.5 font-bold text-sky-300">
                  <Phone className="w-4 h-4" />
                  Adjust Audio Call Points (+/-)
                </div>
                <input
                  type="number"
                  value={pointDelta}
                  onChange={(e) => setPointDelta(e.target.value)}
                  className="w-full min-h-[36px] px-3 rounded-xl bg-black/40 border border-white/15 font-mono text-white"
                />
                <input
                  type="text"
                  maxLength={160}
                  value={pointReason}
                  onChange={(e) => setPointReason(e.target.value)}
                  placeholder="Reason..."
                  className="w-full min-h-[36px] px-3 rounded-xl bg-black/40 border border-white/15 text-white"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    onError('');
                    try {
                      const next = await adminAdjustUserPointsAtomic({
                        adminUid,
                        adminEmail,
                        targetUserId: selectedUser.uid,
                        targetUsername: selectedUser.username,
                        deltaPoints: Number(pointDelta),
                        reason: pointReason,
                      });
                      onFeedback(`Points updated for ${selectedUser.username}: ${next.toLocaleString()}`);
                    } catch (err) {
                      onError(err instanceof Error ? err.message : 'Point adjustment failed.');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="w-full py-2 rounded-xl bg-sky-500 text-slate-950 font-bold disabled:opacity-50"
                >
                  Apply Point Adjustment
                </button>
              </div>
            </div>

            {/* Social Metrics & Badges */}
            <div className="rounded-2xl bg-black/30 border border-purple-400/25 p-4 space-y-3">
              <div className="flex items-center gap-1.5 font-bold text-purple-200">
                <Sparkles className="w-4 h-4 text-purple-400" />
                Verified Score, Levels &amp; Badges
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-purple-200/75 mb-1">
                    Verified Score (0 – 100M)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000000}
                    value={scoreInput}
                    onChange={(e) => setScoreInput(e.target.value)}
                    className="w-full min-h-[36px] px-3 rounded-xl bg-black/40 border border-white/15 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-purple-200/75 mb-1">Wealth Level</label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={wealthLvInput}
                    onChange={(e) => setWealthLvInput(e.target.value)}
                    className="w-full min-h-[36px] px-3 rounded-xl bg-black/40 border border-white/15 font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-purple-200/75 mb-1">Charm Level</label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    value={charmLvInput}
                    onChange={(e) => setCharmLvInput(e.target.value)}
                    className="w-full min-h-[36px] px-3 rounded-xl bg-black/40 border border-white/15 font-mono text-white"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-purple-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isTopGifter}
                    onChange={(e) => setIsTopGifter(e.target.checked)}
                    className="w-4 h-4 accent-amber-400"
                  />
                  Top Gifter Badge
                </label>
                <label className="inline-flex items-center gap-2 text-purple-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isHost}
                    onChange={(e) => setIsHost(e.target.checked)}
                    className="w-4 h-4 accent-purple-500"
                  />
                  Approved Host
                </label>
                <label className="inline-flex items-center gap-2 text-purple-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hostVerified}
                    onChange={(e) => setHostVerified(e.target.checked)}
                    className="w-4 h-4 accent-sky-400"
                  />
                  Verified Host Badge
                </label>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  onError('');
                  try {
                    await adminUpdateUserSocialMetrics({
                      adminUid,
                      adminEmail,
                      targetUserId: selectedUser.uid,
                      targetUsername: selectedUser.username,
                      totalScore: Number(scoreInput),
                      wealthLevel: Number(wealthLvInput),
                      charmLevel: Number(charmLvInput),
                      isTopGifter,
                      isHost,
                      hostVerified,
                    });
                    onFeedback(`Updated social metrics & badges for ${selectedUser.username}.`);
                  } catch (err) {
                    onError(err instanceof Error ? err.message : 'Unable to update social metrics.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-purple-600 text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <UserCheck className="w-3.5 h-3.5" />
                Save Metrics &amp; Badges
              </button>
            </div>

            {/* Moderation Status Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
              <div className="flex items-center gap-1.5 text-purple-200/80">
                <ShieldAlert className="w-4 h-4 text-rose-400" />
                Account Status: <strong className="text-white uppercase">{privates[selectedUser.uid]?.status || 'active'}</strong>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStatusChange(selectedUser, 'active')}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600/25 text-emerald-200 font-semibold"
                >
                  Activate
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStatusChange(selectedUser, 'suspended')}
                  className="px-3 py-1.5 rounded-xl bg-amber-600/25 text-amber-200 font-semibold"
                >
                  Suspend
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStatusChange(selectedUser, 'banned')}
                  className="px-3 py-1.5 rounded-xl bg-rose-600/30 text-rose-200 font-semibold"
                >
                  Ban
                </button>
              </div>
            </div>

            {/* Recent Gift Activity */}
            {userGifts.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <p className="font-bold text-purple-200">Recent Gift Activity</p>
                <div className="space-y-1 max-h-36 overflow-y-auto">
                  {userGifts.map((gt) => (
                    <div key={gt.id} className="flex items-center justify-between bg-black/30 rounded-lg px-3 py-1.5">
                      <span>
                        {gt.senderId === selectedUser.uid
                          ? `Sent ${gt.quantity}x ${gt.giftName} to ${gt.receiverName || gt.receiverId}`
                          : `Received ${gt.quantity}x ${gt.giftName} from ${gt.senderName || gt.senderId}`}
                      </span>
                      <span className="font-mono text-amber-300">{gt.totalCoins.toLocaleString()} coins</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
