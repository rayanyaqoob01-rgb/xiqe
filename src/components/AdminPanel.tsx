import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getCountFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Bell,
  Coins,
  Crown,
  Database,
  Flag,
  Gift,
  LayoutDashboard,
  Palette,
  Radio,
  Receipt,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DEFAULT_COIN_PACKAGES, DEFAULT_STORE_COSMETICS, DEFAULT_VIP_PLANS } from '../lib/catalogDefaults';
import { getApiUrl, parseApiJson } from '../lib/api';
import { db, getAuthIdToken } from '../lib/firebase';
import { generateId, initializeAdminCatalog } from '../lib/firestoreService';
import type {
  CoinPackage,
  CoinTransaction,
  GiftCategory,
  GiftItem,
  LiveRoom,
  ModerationReport,
  PartyRoom,
  RoomTheme,
  UserPrivate,
  UserProfile,
  VipPlanConfig,
} from '../types/xeqi';

type AdminSection =
  | 'overview'
  | 'users'
  | 'rooms'
  | 'gifts'
  | 'packages'
  | 'themes'
  | 'reports'
  | 'transactions'
  | 'notifications'
  | 'settings';

export const AdminPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { firebaseUser, isAdmin } = useAuth();
  const [section, setSection] = useState<AdminSection>('overview');
  const [serverVerified, setServerVerified] = useState<boolean | null>(null);
  const [stats, setStats] = useState({ totalUsers: 0, activeLive: 0, activeParty: 0, pendingReports: 0 });
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [privates, setPrivates] = useState<Record<string, UserPrivate>>({});
  const [liveRooms, setLiveRooms] = useState<LiveRoom[]>([]);
  const [partyRooms, setPartyRooms] = useState<PartyRoom[]>([]);
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [themes, setThemes] = useState<RoomTheme[]>([]);
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [transactions, setTransactions] = useState<CoinTransaction[]>([]);
  const [coinPackages, setCoinPackages] = useState<CoinPackage[]>(DEFAULT_COIN_PACKAGES);
  const [vipPlans, setVipPlans] = useState<VipPlanConfig[]>(DEFAULT_VIP_PLANS);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [allowNewRooms, setAllowNewRooms] = useState(true);
  const [userSearch, setUserSearch] = useState('');
  const [coinAdjustTarget, setCoinAdjustTarget] = useState<{ uid: string; amount: string }>({ uid: '', amount: '1000' });
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');
  const [newGift, setNewGift] = useState<{ name: string; category: GiftCategory; price: number; animationType: 'normal' | 'fullscreen' }>({
    name: '',
    category: 'Popular',
    price: 500,
    animationType: 'normal',
  });
  const [feedback, setFeedback] = useState('');

  // Server-side admin token check
  useEffect(() => {
    if (!firebaseUser) return;
    (async () => {
      try {
        const token = await getAuthIdToken();
        const res = await fetch(getApiUrl('/api/admin/verify'), {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await parseApiJson<{ isBootstrappedAdmin?: boolean }>(
          res,
          'Admin verification endpoint'
        );
        setServerVerified(Boolean(data.isBootstrappedAdmin || isAdmin));
      } catch {
        setServerVerified(false);
      }
    })();
  }, [firebaseUser, isAdmin]);

  useEffect(() => {
    if (!isAdmin) return;
    void (async () => {
      try {
        const totalSnap = await getCountFromServer(collection(db, 'profiles'));
        setStats((s) => ({ ...s, totalUsers: totalSnap.data().count }));
      } catch {
        // Ignore count error
      }
    })();

    const unsubProfiles = onSnapshot(query(collection(db, 'profiles'), limit(50)), (s) => {
      setProfiles(s.docs.map((d) => d.data() as UserProfile));
    });
    const unsubUsers = onSnapshot(query(collection(db, 'users'), limit(50)), (s) => {
      const map: Record<string, UserPrivate> = {};
      s.docs.forEach((d) => {
        map[d.id] = d.data() as UserPrivate;
      });
      setPrivates(map);
    });
    const unsubLive = onSnapshot(query(collection(db, 'liveRooms'), limit(30)), (s) => {
      const list = s.docs.map((d) => d.data() as LiveRoom);
      setLiveRooms(list);
      setStats((st) => ({ ...st, activeLive: list.filter((r) => r.status === 'live').length }));
    });
    const unsubParty = onSnapshot(query(collection(db, 'partyRooms'), limit(30)), (s) => {
      const list = s.docs.map((d) => d.data() as PartyRoom);
      setPartyRooms(list);
      setStats((st) => ({ ...st, activeParty: list.filter((r) => r.status === 'active').length }));
    });
    const unsubGifts = onSnapshot(query(collection(db, 'gifts'), limit(50)), (s) => {
      setGifts(s.docs.map((d) => d.data() as GiftItem));
    });
    const unsubThemes = onSnapshot(query(collection(db, 'themes'), limit(30)), (s) => {
      setThemes(s.docs.map((d) => d.data() as RoomTheme));
    });
    const unsubReports = onSnapshot(query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(40)), (s) => {
      const list = s.docs.map((d) => d.data() as ModerationReport);
      setReports(list);
      setStats((st) => ({ ...st, pendingReports: list.filter((r) => r.status === 'pending').length }));
    });
    const unsubTx = onSnapshot(query(collection(db, 'coinTransactions'), orderBy('createdAt', 'desc'), limit(40)), (s) => {
      setTransactions(s.docs.map((d) => d.data() as CoinTransaction));
    });
    const unsubSettings = onSnapshot(doc(db, 'adminSettings', 'global'), (s) => {
      if (s.exists()) {
        const d = s.data();
        if (Array.isArray(d.coinPackages)) setCoinPackages(d.coinPackages);
        if (Array.isArray(d.vipPlans)) setVipPlans(d.vipPlans);
        if (d.appConfig) {
          setMaintenanceMode(Boolean(d.appConfig.maintenanceMode));
          setAllowNewRooms(d.appConfig.allowNewRooms !== false);
        }
      }
    });

    return () => {
      unsubProfiles();
      unsubUsers();
      unsubLive();
      unsubParty();
      unsubGifts();
      unsubThemes();
      unsubReports();
      unsubTx();
      unsubSettings();
    };
  }, [isAdmin]);

  if (!isAdmin || serverVerified === false) {
    return (
      <div className="min-h-screen bg-[#0B0618] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-white/[0.05] border border-rose-500/30 p-6 text-center space-y-4">
          <ShieldCheck className="w-10 h-10 text-rose-400 mx-auto" />
          <h2 className="text-xl font-display font-bold text-white">Administrator Access Required</h2>
          <p className="text-xs text-purple-200/80">
            Access to the XEQI LIVE Admin Console is enforced by verified Firebase identity claims and Firestore security rules.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-white/10 text-xs font-semibold text-white"
          >
            Return to App
          </button>
        </div>
      </div>
    );
  }

  const handleSeedCatalog = async () => {
    if (!firebaseUser) return;
    await initializeAdminCatalog(firebaseUser.uid);
    setFeedback('Default Gift, Theme, VIP, and Store catalogs published to Firestore.');
  };

  const handleAdjustUserCoins = async (uid: string, delta: number) => {
    if (!firebaseUser || !Number.isFinite(delta) || delta === 0) return;
    const txId = generateId('adm');
    const walletRef = doc(db, 'coinWallets', uid);
    // Read current balance via profile/wallet? Admin update via Firestore
    const currentSnap = await import('firebase/firestore').then(({ getDoc }) => getDoc(walletRef));
    const currentCoins = Number(currentSnap.data()?.coins || 0);
    const nextCoins = Math.max(0, currentCoins + delta);
    await updateDoc(walletRef, {
      coins: nextCoins,
      lastTxId: txId,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'coinTransactions', txId), {
      id: txId,
      userId: uid,
      type: 'admin_adjustment',
      amount: delta,
      balanceAfter: nextCoins,
      referenceId: firebaseUser.uid,
      description: `Admin adjustment (${delta >= 0 ? '+' : ''}${delta} coins)`,
      createdAt: serverTimestamp(),
    });
    setFeedback(`Updated coin balance for ${uid} to ${nextCoins.toLocaleString()} coins.`);
  };

  const handleSaveSettings = async () => {
    if (!firebaseUser) return;
    await setDoc(doc(db, 'adminSettings', 'global'), {
      id: 'global',
      vipPlans,
      coinPackages,
      storeItems: DEFAULT_STORE_COSMETICS,
      appConfig: { maintenanceMode, allowNewRooms, receiverShareRate: 0.7 },
      updatedBy: firebaseUser.uid,
      updatedAt: serverTimestamp(),
    });
    setFeedback('Platform settings saved to Firestore.');
  };

  const navItems: [AdminSection, string, React.ReactNode][] = [
    ['overview', 'Dashboard', <LayoutDashboard className="w-4 h-4" key="ov" />],
    ['users', 'Users', <Users className="w-4 h-4" key="us" />],
    ['rooms', 'Rooms', <Radio className="w-4 h-4" key="rm" />],
    ['gifts', 'Gifts', <Gift className="w-4 h-4" key="gf" />],
    ['packages', 'Coins & VIP', <Crown className="w-4 h-4" key="pk" />],
    ['themes', 'Themes', <Palette className="w-4 h-4" key="th" />],
    ['reports', 'Reports', <Flag className="w-4 h-4" key="rp" />],
    ['transactions', 'Transactions', <Receipt className="w-4 h-4" key="tx" />],
    ['notifications', 'Broadcast', <Bell className="w-4 h-4" key="nt" />],
    ['settings', 'App Settings', <Settings className="w-4 h-4" key="st" />],
  ];

  return (
    <div className="min-h-screen bg-[#0B0618] text-white flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-64 border-b lg:border-b-0 lg:border-r border-white/10 bg-[#120826] p-4 flex flex-col justify-between gap-4">
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-pink-400" />
              <span className="font-display font-bold text-sm">XEQI Admin</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 text-xs text-white inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Exit
            </button>
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1">
            {navItems.map(([id, label, icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setSection(id);
                  setFeedback('');
                }}
                className={`px-3 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2.5 whitespace-nowrap shrink-0 transition-colors ${
                  section === id
                    ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white'
                    : 'text-purple-200/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </nav>
        </div>
      </aside>

      {/* Main Console Viewport */}
      <main className="flex-1 p-5 sm:p-8 max-w-6xl space-y-6 overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <p className="text-xs text-purple-300/75">Admin Console / {section}</p>
            <h1 className="text-2xl font-display font-bold capitalize">{section}</h1>
          </div>
          <button
            type="button"
            onClick={() => void handleSeedCatalog()}
            className="min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold inline-flex items-center gap-2"
          >
            <Database className="w-4 h-4 text-pink-300" />
            Sync Default Catalog
          </button>
        </div>

        {feedback && (
          <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 px-4 py-3 text-xs text-emerald-200">
            {feedback}
          </div>
        )}

        {section === 'overview' && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4">
              <p className="text-xs text-purple-200/75">Total Users</p>
              <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums">{stats.totalUsers}</p>
            </div>
            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4">
              <p className="text-xs text-purple-200/75">Active Users Online</p>
              <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums">
                {profiles.filter((p) => p.isOnline).length}
              </p>
            </div>
            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4">
              <p className="text-xs text-purple-200/75">Live / Party Rooms</p>
              <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums">
                {stats.activeLive} / {stats.activeParty}
              </p>
            </div>
            <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-4">
              <p className="text-xs text-purple-200/75">Pending Reports</p>
              <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums text-amber-300">
                {stats.pendingReports}
              </p>
            </div>
          </div>
        )}

        {section === 'users' && (
          <div className="space-y-4">
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Filter users by username or XEQI ID..."
              className="w-full max-w-sm min-h-[42px] px-3.5 rounded-xl bg-white/[0.06] border border-white/15 text-xs text-white"
            />
            <div className="rounded-2xl border border-white/10 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/[0.04] text-purple-200/80 border-b border-white/10">
                  <tr>
                    <th className="py-3 px-4">User</th>
                    <th className="py-3 px-4">XEQI ID</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {profiles
                    .filter(
                      (p) =>
                        !userSearch ||
                        p.username.toLowerCase().includes(userSearch.toLowerCase()) ||
                        p.xeqiId.includes(userSearch)
                    )
                    .map((p) => {
                      const priv = privates[p.uid];
                      return (
                        <tr key={p.uid} className="hover:bg-white/[0.03]">
                          <td className="py-3 px-4 font-semibold text-white">{p.username}</td>
                          <td className="py-3 px-4 font-mono tabular-nums text-purple-200">{p.xeqiId}</td>
                          <td className="py-3 px-4">{priv?.role || 'user'}</td>
                          <td className="py-3 px-4">{priv?.status || 'active'}</td>
                          <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setCoinAdjustTarget({ uid: p.uid, amount: '1000' })}
                              className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-200"
                            >
                              +Coins
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const next = priv?.status === 'suspended' ? 'active' : 'suspended';
                                await updateDoc(doc(db, 'users', p.uid), {
                                  status: next,
                                  updatedAt: serverTimestamp(),
                                });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/20 text-rose-200"
                            >
                              {priv?.status === 'suspended' ? 'Activate' : 'Suspend'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            {coinAdjustTarget.uid && (
              <div className="rounded-2xl bg-white/[0.05] border border-amber-400/30 p-4 flex flex-wrap items-center gap-3">
                <Coins className="w-4 h-4 text-amber-300" />
                <span className="text-xs">Adjust coins for {coinAdjustTarget.uid}:</span>
                <input
                  type="number"
                  value={coinAdjustTarget.amount}
                  onChange={(e) => setCoinAdjustTarget((s) => ({ ...s, amount: e.target.value }))}
                  className="w-28 px-3 py-1.5 rounded-lg bg-black/40 border border-white/15 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => void handleAdjustUserCoins(coinAdjustTarget.uid, Number(coinAdjustTarget.amount))}
                  className="px-4 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold"
                >
                  Apply
                </button>
              </div>
            )}
          </div>
        )}

        {section === 'rooms' && (
          <div className="grid md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-white/10 p-4 space-y-3">
              <h3 className="text-sm font-display font-bold">Live Rooms ({liveRooms.length})</h3>
              {liveRooms.map((r) => (
                <div key={r.id} className="flex items-center justify-between text-xs bg-white/5 rounded-xl p-3">
                  <div>
                    <p className="font-semibold">{r.title}</p>
                    <p className="text-purple-200/70">Host: {r.hostName} · Status: {r.status}</p>
                  </div>
                  {r.status === 'live' && (
                    <button
                      type="button"
                      onClick={() =>
                        void updateDoc(doc(db, 'liveRooms', r.id), {
                          status: 'ended',
                          endedAt: serverTimestamp(),
                          updatedAt: serverTimestamp(),
                        })
                      }
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
                    >
                      Force End
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-white/10 p-4 space-y-3">
              <h3 className="text-sm font-display font-bold">Party Rooms ({partyRooms.length})</h3>
              {partyRooms.map((r) => (
                <div key={r.id} className="flex items-center justify-between text-xs bg-white/5 rounded-xl p-3">
                  <div>
                    <p className="font-semibold">{r.name}</p>
                    <p className="text-purple-200/70">Owner: {r.ownerName} · Status: {r.status}</p>
                  </div>
                  {r.status === 'active' && (
                    <button
                      type="button"
                      onClick={() =>
                        void updateDoc(doc(db, 'partyRooms', r.id), {
                          status: 'ended',
                          endedAt: serverTimestamp(),
                          updatedAt: serverTimestamp(),
                        })
                      }
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
                    >
                      Force End
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {section === 'gifts' && (
          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newGift.name.trim()) return;
                const id = generateId('gift');
                await setDoc(doc(db, 'gifts', id), {
                  id,
                  name: newGift.name.trim(),
                  category: newGift.category,
                  price: Number(newGift.price),
                  animationType: newGift.animationType,
                  iconKey: 'crown',
                  isActive: true,
                  sortOrder: gifts.length + 1,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
                setNewGift({ name: '', category: 'Popular', price: 500, animationType: 'normal' });
                setFeedback('New gift added to Firestore catalog.');
              }}
              className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 flex flex-wrap items-end gap-3"
            >
              <div>
                <label className="block text-[11px] text-purple-200 mb-1">Gift Name</label>
                <input
                  type="text"
                  required
                  value={newGift.name}
                  onChange={(e) => setNewGift((s) => ({ ...s, name: e.target.value }))}
                  className="min-h-[38px] px-3 rounded-lg bg-black/40 border border-white/15 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-purple-200 mb-1">Price</label>
                <input
                  type="number"
                  min={1}
                  value={newGift.price}
                  onChange={(e) => setNewGift((s) => ({ ...s, price: Number(e.target.value) }))}
                  className="w-24 min-h-[38px] px-3 rounded-lg bg-black/40 border border-white/15 text-xs font-mono"
                />
              </div>
              <button type="submit" className="min-h-[38px] px-4 rounded-lg bg-pink-500 text-xs font-semibold">
                Add Gift
              </button>
            </form>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {gifts.map((g) => (
                <div key={g.id} className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold">{g.name}</p>
                    <p className="text-purple-200/70 font-mono tabular-nums">
                      {g.category} · {g.price.toLocaleString()} coins
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void updateDoc(doc(db, 'gifts', g.id), {
                        isActive: !g.isActive,
                        updatedAt: serverTimestamp(),
                      })
                    }
                    className={`px-3 py-1 rounded-lg font-semibold ${g.isActive ? 'bg-emerald-500/20 text-emerald-200' : 'bg-white/10 text-purple-300'}`}
                  >
                    {g.isActive ? 'Active' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {section === 'packages' && (
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {vipPlans.map((plan, idx) => (
                <div key={plan.id} className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 space-y-2 text-xs">
                  <p className="font-display font-bold">{plan.name}</p>
                  <label className="block text-purple-200/75">Coin Price</label>
                  <input
                    type="number"
                    value={plan.coinPrice}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setVipPlans((prev) => prev.map((p, i) => (i === idx ? { ...p, coinPrice: val, displayPrice: `${val.toLocaleString()} Coins` } : p)));
                    }}
                    className="w-full min-h-[38px] px-3 rounded-lg bg-black/40 border border-white/15 font-mono"
                  />
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void handleSaveSettings()}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 text-xs font-bold"
            >
              Save Coin &amp; VIP Configuration
            </button>
          </div>
        )}

        {section === 'themes' && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {themes.map((t) => (
              <div key={t.id} className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold">{t.name}</p>
                  <p className="text-purple-200/70">{t.category} · {t.coinPrice} coins</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void updateDoc(doc(db, 'themes', t.id), {
                      isActive: !t.isActive,
                      updatedAt: serverTimestamp(),
                    })
                  }
                  className={`px-3 py-1 rounded-lg ${t.isActive ? 'bg-emerald-500/20 text-emerald-200' : 'bg-white/10'}`}
                >
                  {t.isActive ? 'Enabled' : 'Hidden'}
                </button>
              </div>
            ))}
          </div>
        )}

        {section === 'reports' && (
          <div className="space-y-3">
            {reports.map((r) => (
              <div key={r.id} className="rounded-2xl bg-white/[0.04] border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-semibold text-white">{r.reason}</p>
                  <p className="text-purple-200/75">Type: {r.targetType} · Status: {r.status}</p>
                  {r.details && <p className="text-purple-300/80 mt-1">{r.details}</p>}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void updateDoc(doc(db, 'reports', r.id), {
                        status: 'resolved',
                        reviewedBy: firebaseUser?.uid || '',
                        updatedAt: serverTimestamp(),
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                  >
                    Resolve
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void updateDoc(doc(db, 'reports', r.id), {
                        status: 'dismissed',
                        reviewedBy: firebaseUser?.uid || '',
                        updatedAt: serverTimestamp(),
                      })
                    }
                    className="px-3 py-1.5 rounded-lg bg-white/10 text-white"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {section === 'transactions' && (
          <div className="rounded-2xl border border-white/10 divide-y divide-white/10">
            {transactions.map((tx) => (
              <div key={tx.id} className="px-4 py-3 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold">{tx.description}</p>
                  <p className="text-purple-300/70 font-mono">User: {tx.userId}</p>
                </div>
                <span className={`font-mono tabular-nums font-bold ${tx.amount >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                </span>
              </div>
            ))}
          </div>
        )}

        {section === 'notifications' && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!firebaseUser || !notifTitle.trim() || !notifBody.trim()) return;
              for (const u of profiles) {
                const nid = generateId('sys');
                await setDoc(doc(db, 'notifications', nid), {
                  id: nid,
                  userId: u.uid,
                  actorId: firebaseUser.uid,
                  actorName: 'XEQI LIVE',
                  type: 'system',
                  title: notifTitle.trim(),
                  body: notifBody.trim(),
                  read: false,
                  createdAt: serverTimestamp(),
                });
              }
              setNotifTitle('');
              setNotifBody('');
              setFeedback(`Broadcast sent to ${profiles.length} users.`);
            }}
            className="max-w-lg rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-3"
          >
            <h3 className="text-sm font-display font-bold">Broadcast System Notification</h3>
            <input
              type="text"
              required
              maxLength={100}
              value={notifTitle}
              onChange={(e) => setNotifTitle(e.target.value)}
              placeholder="Announcement title"
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-black/40 border border-white/15 text-xs"
            />
            <textarea
              rows={3}
              required
              maxLength={300}
              value={notifBody}
              onChange={(e) => setNotifBody(e.target.value)}
              placeholder="Message to community..."
              className="w-full p-3.5 rounded-xl bg-black/40 border border-white/15 text-xs"
            />
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-pink-500 text-xs font-semibold text-white">
              Send Broadcast
            </button>
          </form>
        )}

        {section === 'settings' && (
          <div className="max-w-lg rounded-2xl bg-white/[0.04] border border-white/10 p-5 space-y-4 text-xs">
            <label className="flex items-center justify-between cursor-pointer">
              <span>Maintenance Mode</span>
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={(e) => setMaintenanceMode(e.target.checked)}
                className="w-4 h-4 accent-pink-500"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Allow New Live &amp; Party Rooms</span>
              <input
                type="checkbox"
                checked={allowNewRooms}
                onChange={(e) => setAllowNewRooms(e.target.checked)}
                className="w-4 h-4 accent-pink-500"
              />
            </label>
            <button
              type="button"
              onClick={() => void handleSaveSettings()}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-pink-500 font-bold text-white"
            >
              Save Settings
            </button>
          </div>
        )}
      </main>
    </div>
  );
};
