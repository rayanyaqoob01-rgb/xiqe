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
  BarChart3,
  Bell,
  Coins,
  Crown,
  Database,
  Gift,
  LayoutDashboard,
  Radio,
  Receipt,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { EXCLUSIVE_SUPER_ADMIN_EMAIL, useAuth } from '../context/AuthContext';
import { getApiUrl, parseApiJson } from '../lib/api';
import {
  DEFAULT_COIN_PACKAGES,
  DEFAULT_STORE_COSMETICS,
  DEFAULT_VIP_PLANS,
} from '../lib/catalogDefaults';
import { db, getAuthIdToken } from '../lib/firebase';
import {
  authorizeAdminActionViaApi,
  generateId,
  initializeAdminCatalog,
  recordAdminAuditLog,
} from '../lib/firestoreService';
import type {
  AdminAuditLog,
  CoinPackage,
  CoinTransaction,
  CoinWallet,
  GiftItem,
  GiftTransaction,
  HostApplication,
  LiveRoom,
  LoginHistoryRecord,
  ModerationReport,
  PartyRoom,
  PointTransaction,
  PointWallet,
  RoomTheme,
  StoreCosmeticItem,
  SuspiciousActivityRecord,
  UserPrivate,
  UserProfile,
  VipPlanConfig,
} from '../types/xeqi';
import { AdminAdMobManager } from './admin/AdminAdMobManager';
import { AdminGiftManager } from './admin/AdminGiftManager';
import { AdminHostManager } from './admin/AdminHostManager';
import { AdminSecurityManager } from './admin/AdminSecurityManager';
import { AdminUserManager } from './admin/AdminUserManager';

type AdminSection =
  | 'overview'
  | 'hosts'
  | 'gifts'
  | 'admob'
  | 'users'
  | 'finance'
  | 'rooms'
  | 'catalog'
  | 'security'
  | 'broadcast';

export const AdminPanel: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { firebaseUser, isAdmin } = useAuth();
  const [section, setSection] = useState<AdminSection>('overview');
  const [serverVerified, setServerVerified] = useState<boolean | null>(null);

  const [totalUsersCount, setTotalUsersCount] = useState(0);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [privates, setPrivates] = useState<Record<string, UserPrivate>>({});
  const [wallets, setWallets] = useState<Record<string, CoinWallet>>({});
  const [pointWallets, setPointWallets] = useState<Record<string, PointWallet>>({});
  const [liveRooms, setLiveRooms] = useState<LiveRoom[]>([]);
  const [partyRooms, setPartyRooms] = useState<PartyRoom[]>([]);
  const [gifts, setGifts] = useState<GiftItem[]>([]);
  const [themes, setThemes] = useState<RoomTheme[]>([]);
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [hostApps, setHostApps] = useState<HostApplication[]>([]);
  const [coinTx, setCoinTx] = useState<CoinTransaction[]>([]);
  const [pointTx, setPointTx] = useState<PointTransaction[]>([]);
  const [giftTx, setGiftTx] = useState<GiftTransaction[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryRecord[]>([]);
  const [suspiciousEvents, setSuspiciousEvents] = useState<SuspiciousActivityRecord[]>([]);

  const [coinPackages, setCoinPackages] = useState<CoinPackage[]>(DEFAULT_COIN_PACKAGES);
  const [vipPlans, setVipPlans] = useState<VipPlanConfig[]>(DEFAULT_VIP_PLANS);
  const [storeItems, setStoreItems] = useState<StoreCosmeticItem[]>(DEFAULT_STORE_COSMETICS);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [allowNewRooms, setAllowNewRooms] = useState(true);
  const [receiverShareRate, setReceiverShareRate] = useState(0.7);
  const [admobAppIdPreview, setAdmobAppIdPreview] = useState('');

  const [financeTab, setFinanceTab] = useState<'coins' | 'points' | 'gifts'>('coins');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const verifiedEmail = firebaseUser?.email?.trim().toLowerCase() || '';
  const clientAuthorized = Boolean(
    isAdmin && firebaseUser?.emailVerified && verifiedEmail === EXCLUSIVE_SUPER_ADMIN_EMAIL
  );

  // Strict Server-Side Super Admin Token Verification
  useEffect(() => {
    if (!firebaseUser || !clientAuthorized) {
      setServerVerified(false);
      return;
    }
    let active = true;
    (async () => {
      try {
        const token = await getAuthIdToken();
        const res = await fetch(getApiUrl('/api/admin/verify'), {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await parseApiJson<{ isSuperAdmin?: boolean }>(
          res,
          'Super Admin verification endpoint'
        );
        if (active) {
          setServerVerified(res.ok && data.isSuperAdmin === true);
        }
      } catch {
        if (active) setServerVerified(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [firebaseUser, clientAuthorized]);

  // Subscribe to Firestore Admin Collections ONLY after Dual Gate passes
  useEffect(() => {
    if (!clientAuthorized || serverVerified !== true) return;

    void (async () => {
      try {
        const snap = await getCountFromServer(collection(db, 'profiles'));
        setTotalUsersCount(snap.data().count);
      } catch {
        // Non-fatal count fallback
      }
    })();

    const unsubs = [
      onSnapshot(query(collection(db, 'profiles'), limit(100)), (s) => {
        setProfiles(s.docs.map((d) => d.data() as UserProfile));
      }),
      onSnapshot(query(collection(db, 'users'), limit(100)), (s) => {
        const map: Record<string, UserPrivate> = {};
        s.docs.forEach((d) => {
          map[d.id] = d.data() as UserPrivate;
        });
        setPrivates(map);
      }),
      onSnapshot(query(collection(db, 'coinWallets'), limit(100)), (s) => {
        const map: Record<string, CoinWallet> = {};
        s.docs.forEach((d) => {
          map[d.id] = d.data() as CoinWallet;
        });
        setWallets(map);
      }),
      onSnapshot(query(collection(db, 'pointWallets'), limit(100)), (s) => {
        const map: Record<string, PointWallet> = {};
        s.docs.forEach((d) => {
          map[d.id] = d.data() as PointWallet;
        });
        setPointWallets(map);
      }),
      onSnapshot(query(collection(db, 'liveRooms'), limit(60)), (s) => {
        setLiveRooms(s.docs.map((d) => d.data() as LiveRoom));
      }),
      onSnapshot(query(collection(db, 'partyRooms'), limit(60)), (s) => {
        setPartyRooms(s.docs.map((d) => d.data() as PartyRoom));
      }),
      onSnapshot(query(collection(db, 'gifts'), limit(80)), (s) => {
        setGifts(s.docs.map((d) => d.data() as GiftItem));
      }),
      onSnapshot(query(collection(db, 'themes'), limit(40)), (s) => {
        setThemes(s.docs.map((d) => d.data() as RoomTheme));
      }),
      onSnapshot(query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(60)), (s) => {
        setReports(s.docs.map((d) => d.data() as ModerationReport));
      }),
      onSnapshot(query(collection(db, 'hostApplications'), orderBy('createdAt', 'desc'), limit(60)), (s) => {
        setHostApps(s.docs.map((d) => d.data() as HostApplication));
      }),
      onSnapshot(query(collection(db, 'coinTransactions'), orderBy('createdAt', 'desc'), limit(60)), (s) => {
        setCoinTx(s.docs.map((d) => d.data() as CoinTransaction));
      }),
      onSnapshot(query(collection(db, 'pointTransactions'), orderBy('createdAt', 'desc'), limit(60)), (s) => {
        setPointTx(s.docs.map((d) => d.data() as PointTransaction));
      }),
      onSnapshot(query(collection(db, 'giftTransactions'), orderBy('createdAt', 'desc'), limit(60)), (s) => {
        setGiftTx(s.docs.map((d) => d.data() as GiftTransaction));
      }),
      onSnapshot(query(collection(db, 'adminAuditLogs'), orderBy('createdAt', 'desc'), limit(80)), (s) => {
        setAuditLogs(s.docs.map((d) => d.data() as AdminAuditLog));
      }),
      onSnapshot(query(collection(db, 'loginHistory'), orderBy('createdAt', 'desc'), limit(80)), (s) => {
        setLoginHistory(s.docs.map((d) => d.data() as LoginHistoryRecord));
      }),
      onSnapshot(query(collection(db, 'suspiciousActivity'), orderBy('createdAt', 'desc'), limit(60)), (s) => {
        setSuspiciousEvents(s.docs.map((d) => d.data() as SuspiciousActivityRecord));
      }),
      onSnapshot(doc(db, 'adminSettings', 'global'), (s) => {
        if (s.exists()) {
          const d = s.data();
          if (Array.isArray(d.coinPackages) && d.coinPackages.length > 0) setCoinPackages(d.coinPackages);
          if (Array.isArray(d.vipPlans) && d.vipPlans.length > 0) setVipPlans(d.vipPlans);
          if (Array.isArray(d.storeItems) && d.storeItems.length > 0) setStoreItems(d.storeItems);
          if (d.appConfig) {
            setMaintenanceMode(Boolean(d.appConfig.maintenanceMode));
            setAllowNewRooms(d.appConfig.allowNewRooms !== false);
            if (typeof d.appConfig.receiverShareRate === 'number') {
              setReceiverShareRate(d.appConfig.receiverShareRate);
            }
          }
        }
      }),
      onSnapshot(doc(db, 'adminSettings', 'admob'), (s) => {
        if (s.exists()) {
          setAdmobAppIdPreview(String(s.data().appId || ''));
        }
      }),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [clientAuthorized, serverVerified]);

  if (!clientAuthorized || serverVerified === false) {
    return (
      <div className="min-h-screen bg-[#090612] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl bg-[#110C1E] border border-rose-500/35 p-7 text-center space-y-4">
          <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto" />
          <h2 className="text-xl font-display font-bold text-white">Super Admin Access Denied</h2>
          <p className="text-xs text-purple-200/80">
            The XEQI LIVE Super Admin Panel is restricted exclusively to the verified owner identity and enforced server-side.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
          >
            Return to App
          </button>
        </div>
      </div>
    );
  }

  if (serverVerified === null || !firebaseUser) {
    return (
      <div className="min-h-screen bg-[#090612] flex flex-col items-center justify-center gap-3 text-xs text-purple-200">
        <div className="w-8 h-8 rounded-full border-2 border-purple-500/30 border-t-purple-400 animate-spin" />
        <span>Verifying Super Admin server credentials...</span>
      </div>
    );
  }

  const adminUid = firebaseUser.uid;
  const adminEmail = verifiedEmail;

  const handleSeedCatalog = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      const receipt = await authorizeAdminActionViaApi({
        action: 'save_vip_catalog',
        targetType: 'catalog',
        targetId: 'global',
      });
      await initializeAdminCatalog(adminUid);
      await recordAdminAuditLog({
        adminUid,
        adminEmail,
        action: 'save_vip_catalog',
        targetType: 'catalog',
        targetId: 'global',
        summary: 'Synchronized default Gift, Theme, VIP, and Store catalog',
        receipt,
      });
      setFeedback('Default Gift, Theme, VIP, and Store catalogs synced to Firestore.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sync default catalog.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCatalogSettings = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      const receipt = await authorizeAdminActionViaApi({
        action: 'save_vip_catalog',
        targetType: 'adminSettings',
        targetId: 'global',
      });
      await setDoc(doc(db, 'adminSettings', 'global'), {
        id: 'global',
        vipPlans,
        coinPackages,
        storeItems,
        appConfig: { maintenanceMode, allowNewRooms, receiverShareRate },
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
      await recordAdminAuditLog({
        adminUid,
        adminEmail,
        action: 'save_vip_catalog',
        targetType: 'adminSettings',
        targetId: 'global',
        summary: 'Saved VIP Plans, Coin Packages, Store Cosmetics, and App Rules',
        receipt,
      });
      setFeedback('Catalog & Platform settings saved live to Store and App.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save catalog settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleForceEndRoom = async (roomType: 'live' | 'party', roomId: string, label: string) => {
    setBusy(true);
    setErrorMsg('');
    try {
      const receipt = await authorizeAdminActionViaApi({
        action: 'suspend_room',
        targetType: roomType === 'live' ? 'liveRoom' : 'partyRoom',
        targetId: roomId,
      });
      const col = roomType === 'live' ? 'liveRooms' : 'partyRooms';
      await updateDoc(doc(db, col, roomId), {
        status: 'ended',
        endedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await recordAdminAuditLog({
        adminUid,
        adminEmail,
        action: 'suspend_room',
        targetType: col,
        targetId: roomId,
        summary: `Force ended ${roomType} room "${label}"`,
        receipt,
      });
      setFeedback(`Ended ${roomType} room "${label}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to end room.');
    } finally {
      setBusy(false);
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifTitle.trim() || !notifBody.trim()) return;
    setBusy(true);
    setErrorMsg('');
    try {
      const receipt = await authorizeAdminActionViaApi({
        action: 'broadcast_notification',
        targetType: 'notifications',
        targetId: 'all_users',
      });
      for (const u of profiles) {
        const nid = generateId('sys');
        await setDoc(doc(db, 'notifications', nid), {
          id: nid,
          userId: u.uid,
          actorId: adminUid,
          actorName: 'XEQI LIVE',
          type: 'system',
          title: notifTitle.trim(),
          body: notifBody.trim(),
          read: false,
          createdAt: serverTimestamp(),
        });
      }
      await recordAdminAuditLog({
        adminUid,
        adminEmail,
        action: 'broadcast_notification',
        targetType: 'notifications',
        targetId: 'all_users',
        summary: `Broadcast "${notifTitle.trim()}" to ${profiles.length} user(s)`,
        receipt,
      });
      setNotifTitle('');
      setNotifBody('');
      setFeedback(`System broadcast delivered to ${profiles.length} user(s).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Broadcast failed.');
    } finally {
      setBusy(false);
    }
  };

  const activeLiveCount = liveRooms.filter((r) => r.status === 'live').length;
  const activePartyCount = partyRooms.filter((r) => r.status === 'active').length;
  const pendingHostCount = hostApps.filter((a) => a.status === 'pending').length;
  const pendingReportsCount = reports.filter((r) => r.status === 'pending').length;
  const openSuspiciousCount = suspiciousEvents.filter((s) => s.status === 'open').length;

  const navItems: [AdminSection, string, React.ReactNode, number?][] = [
    ['overview', 'Dashboard', <LayoutDashboard className="w-4 h-4" key="ov" />],
    ['hosts', 'Hosts', <Crown className="w-4 h-4" key="hs" />, pendingHostCount],
    ['gifts', 'Gifts (PNG/WEBM)', <Gift className="w-4 h-4" key="gf" />],
    ['admob', 'Google AdMob', <BarChart3 className="w-4 h-4" key="ad" />],
    ['users', 'Users & Wallets', <Users className="w-4 h-4" key="us" />],
    ['finance', 'Finance Ledger', <Coins className="w-4 h-4" key="fn" />],
    ['rooms', 'Live & Party', <Radio className="w-4 h-4" key="rm" />],
    ['catalog', 'VIP, Coins & Rules', <Sparkles className="w-4 h-4" key="ct" />],
    ['security', 'Security & Audits', <ShieldCheck className="w-4 h-4" key="sc" />, pendingReportsCount + openSuspiciousCount],
    ['broadcast', 'Broadcast', <Bell className="w-4 h-4" key="bc" />],
  ];

  return (
    <div className="min-h-screen bg-[#090612] text-white flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-64 border-b lg:border-b-0 lg:border-r border-white/10 bg-[#110C1E] p-4 flex flex-col justify-between gap-4 shrink-0">
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-pink-400" />
                <span className="font-display font-bold text-sm">XEQI Super Admin</span>
              </div>
              <p className="text-[10px] font-mono text-emerald-300/90 mt-0.5 truncate max-w-[160px]">
                {adminEmail}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-white inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Exit
            </button>
          </div>

          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1">
            {navItems.map(([id, label, icon, badge]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setSection(id);
                  setFeedback('');
                  setErrorMsg('');
                }}
                className={`px-3 py-2.5 rounded-xl text-xs font-medium flex items-center justify-between gap-2 whitespace-nowrap shrink-0 transition-colors ${
                  section === id
                    ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white shadow-lg'
                    : 'text-purple-200/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  {icon}
                  <span>{label}</span>
                </span>
                {badge && badge > 0 ? (
                  <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-[10px] font-mono font-bold text-white">
                    {badge}
                  </span>
                ) : null}
              </button>
            ))}
          </nav>
        </div>
      </aside>

      {/* Main Workspace */}
      <main className="flex-1 p-5 sm:p-8 max-w-6xl space-y-6 overflow-y-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div>
            <p className="text-[11px] font-mono text-purple-300/75 uppercase">
              Exclusive Super Admin / {section}
            </p>
            <h1 className="text-2xl font-display font-bold capitalize">{section}</h1>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSeedCatalog()}
            className="min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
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

        {errorMsg && (
          <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 px-4 py-3 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}

        {section === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-4">
                <p className="text-xs text-purple-200/75">Total Users</p>
                <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums">
                  {totalUsersCount || profiles.length}
                </p>
              </div>
              <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-4">
                <p className="text-xs text-purple-200/75">Online Now / Verified Hosts</p>
                <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums">
                  {profiles.filter((p) => p.isOnline).length}{' '}
                  <span className="text-sm text-amber-300">
                    / {profiles.filter((p) => p.isHost).length} hosts
                  </span>
                </p>
              </div>
              <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-4">
                <p className="text-xs text-purple-200/75">Active Live / Party</p>
                <p className="mt-2 text-2xl font-display font-bold font-mono tabular-nums">
                  {activeLiveCount} / {activePartyCount}
                </p>
              </div>
              <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-4">
                <p className="text-xs text-purple-200/75">Pending Queues</p>
                <p className="mt-2 text-lg font-display font-bold font-mono tabular-nums text-amber-300">
                  {pendingHostCount} hosts · {pendingReportsCount} reports
                </p>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-4 text-xs">
              <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-sm">Recent Gift Transactions</span>
                  <button
                    type="button"
                    onClick={() => setSection('finance')}
                    className="text-pink-300 hover:underline"
                  >
                    View Ledger →
                  </button>
                </div>
                {giftTx.length === 0 ? (
                  <p className="text-purple-200/60">No gift transactions recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {giftTx.slice(0, 6).map((gt) => (
                      <div key={gt.id} className="flex items-center justify-between bg-black/30 rounded-xl px-3 py-2">
                        <span className="truncate">
                          {gt.senderName || gt.senderId} → {gt.receiverName || gt.receiverId} ({gt.quantity}× {gt.giftName})
                        </span>
                        <span className="font-mono text-amber-300 shrink-0 ml-2">
                          {gt.totalCoins.toLocaleString()}c
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-display font-bold text-sm">Platform Status &amp; AdMob</span>
                  <button
                    type="button"
                    onClick={() => setSection('admob')}
                    className="text-sky-300 hover:underline"
                  >
                    Open AdMob →
                  </button>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between bg-black/30 rounded-xl px-3 py-2">
                    <span className="text-purple-200/80">Active Gifts in Store</span>
                    <span className="font-mono font-bold text-white">
                      {gifts.filter((g) => g.isActive).length} / {gifts.length}
                    </span>
                  </div>
                  <div className="flex justify-between bg-black/30 rounded-xl px-3 py-2">
                    <span className="text-purple-200/80">AdMob App ID Configured</span>
                    <span className="font-mono text-sky-300">
                      {admobAppIdPreview ? admobAppIdPreview : 'Not configured yet'}
                    </span>
                  </div>
                  <div className="flex justify-between bg-black/30 rounded-xl px-3 py-2">
                    <span className="text-purple-200/80">Open Security Alerts</span>
                    <span className="font-mono font-bold text-amber-300">{openSuspiciousCount}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {section === 'hosts' && (
          <AdminHostManager
            adminUid={adminUid}
            adminEmail={adminEmail}
            applications={hostApps}
            profiles={profiles}
            wallets={wallets}
            onFeedback={setFeedback}
            onError={setErrorMsg}
          />
        )}

        {section === 'gifts' && (
          <AdminGiftManager
            adminUid={adminUid}
            adminEmail={adminEmail}
            gifts={gifts}
            onFeedback={setFeedback}
            onError={setErrorMsg}
          />
        )}

        {section === 'admob' && (
          <AdminAdMobManager
            adminUid={adminUid}
            adminEmail={adminEmail}
            onFeedback={setFeedback}
            onError={setErrorMsg}
          />
        )}

        {section === 'users' && (
          <AdminUserManager
            adminUid={adminUid}
            adminEmail={adminEmail}
            profiles={profiles}
            privates={privates}
            wallets={wallets}
            pointWallets={pointWallets}
            giftTransactions={giftTx}
            onFeedback={setFeedback}
            onError={setErrorMsg}
          />
        )}

        {section === 'finance' && (
          <div className="space-y-4 text-xs">
            <div className="flex gap-2">
              {(
                [
                  ['coins', `Coin Ledger (${coinTx.length})`],
                  ['points', `Audio Call Point Ledger (${pointTx.length})`],
                  ['gifts', `Gift Transfers (${giftTx.length})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFinanceTab(id)}
                  className={`px-4 py-2 rounded-xl font-semibold ${
                    financeTab === id
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                      : 'bg-[#110C1E] border border-white/10 text-purple-200/80'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="rounded-2xl bg-[#110C1E] border border-white/10 divide-y divide-white/[0.06]">
              {financeTab === 'coins' &&
                (coinTx.length === 0 ? (
                  <div className="p-8 text-center text-purple-200/60">
                    <Receipt className="w-6 h-6 mx-auto mb-2" />
                    No coin transactions recorded yet.
                  </div>
                ) : (
                  coinTx.map((tx) => (
                    <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-white">{tx.description}</p>
                        <p className="text-[11px] font-mono text-purple-300/70">
                          {tx.type} · User: {tx.userId}
                        </p>
                      </div>
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          tx.amount >= 0 ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {tx.amount >= 0 ? `+${tx.amount.toLocaleString()}` : tx.amount.toLocaleString()}
                      </span>
                    </div>
                  ))
                ))}

              {financeTab === 'points' &&
                (pointTx.length === 0 ? (
                  <div className="p-8 text-center text-purple-200/60">No point transactions yet.</div>
                ) : (
                  pointTx.map((tx) => (
                    <div key={tx.id} className="px-4 py-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-white">{tx.description}</p>
                        <p className="text-[11px] font-mono text-purple-300/70">
                          {tx.type} · User: {tx.userId}
                        </p>
                      </div>
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          tx.amount >= 0 ? 'text-sky-300' : 'text-rose-300'
                        }`}
                      >
                        {tx.amount >= 0 ? `+${tx.amount.toLocaleString()} pts` : `${tx.amount.toLocaleString()} pts`}
                      </span>
                    </div>
                  ))
                ))}

              {financeTab === 'gifts' &&
                (giftTx.length === 0 ? (
                  <div className="p-8 text-center text-purple-200/60">No gift transfers yet.</div>
                ) : (
                  giftTx.map((gt) => (
                    <div key={gt.id} className="px-4 py-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-white">
                          {gt.senderName || gt.senderId} sent {gt.quantity}× {gt.giftName} to{' '}
                          {gt.receiverName || gt.receiverId}
                        </p>
                        <p className="text-[11px] font-mono text-purple-300/70">
                          {gt.roomType} room: {gt.roomId}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <p className="text-amber-300 font-bold">{gt.totalCoins.toLocaleString()} coins</p>
                        <p className="text-[11px] text-pink-300">
                          +{gt.receiverEarnedCoins.toLocaleString()} host diamonds
                        </p>
                      </div>
                    </div>
                  ))
                ))}
            </div>
          </div>
        )}

        {section === 'rooms' && (
          <div className="grid md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-4 space-y-3">
              <h3 className="text-sm font-display font-bold">Live Rooms ({liveRooms.length})</h3>
              {liveRooms.map((r) => (
                <div key={r.id} className="flex items-center justify-between bg-black/30 rounded-xl p-3">
                  <div className="min-w-0 pr-2">
                    <p className="font-semibold text-white truncate">{r.title}</p>
                    <p className="text-purple-200/70">
                      Host: {r.hostName} · {r.viewerCount} viewers · {r.status}
                    </p>
                  </div>
                  {r.status === 'live' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleForceEndRoom('live', r.id, r.title)}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold shrink-0 disabled:opacity-50"
                    >
                      Force End
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-4 space-y-3">
              <h3 className="text-sm font-display font-bold">Party Rooms ({partyRooms.length})</h3>
              {partyRooms.map((r) => (
                <div key={r.id} className="flex items-center justify-between bg-black/30 rounded-xl p-3">
                  <div className="min-w-0 pr-2">
                    <p className="font-semibold text-white truncate">{r.name}</p>
                    <p className="text-purple-200/70">
                      Owner: {r.ownerName} · {r.memberCount} members · {r.status}
                    </p>
                  </div>
                  {r.status === 'active' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleForceEndRoom('party', r.id, r.name)}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold shrink-0 disabled:opacity-50"
                    >
                      Force End
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {section === 'catalog' && (
          <div className="space-y-6 text-xs">
            {/* VIP Plan Coin Pricing */}
            <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-5 space-y-3">
              <h3 className="text-sm font-display font-bold">VIP Plans</h3>
              <div className="grid sm:grid-cols-3 gap-3">
                {vipPlans.map((plan, idx) => (
                  <div key={plan.id} className="rounded-xl bg-black/30 border border-white/10 p-3.5 space-y-2">
                    <p className="font-bold text-amber-300">{plan.name}</p>
                    <label className="block text-[11px] text-purple-200/75">Coin Price</label>
                    <input
                      type="number"
                      min={500}
                      value={plan.coinPrice}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setVipPlans((prev) =>
                          prev.map((p, i) =>
                            i === idx ? { ...p, coinPrice: val, displayPrice: `${val.toLocaleString()} Coins` } : p
                          )
                        );
                      }}
                      className="w-full min-h-[36px] px-3 rounded-lg bg-black/40 border border-white/15 font-mono text-white"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Coin Packages */}
            <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-5 space-y-3">
              <h3 className="text-sm font-display font-bold">Coin Packages</h3>
              <div className="grid sm:grid-cols-3 gap-3">
                {coinPackages.map((pack, idx) => (
                  <div key={pack.id} className="rounded-xl bg-black/30 border border-white/10 p-3.5 space-y-2">
                    <p className="font-bold text-white">{pack.coins.toLocaleString()} Coins</p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-purple-200/70 mb-1">Bonus Coins</label>
                        <input
                          type="number"
                          min={0}
                          value={pack.bonusCoins}
                          onChange={(e) => {
                            const bonus = Number(e.target.value);
                            setCoinPackages((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, bonusCoins: bonus } : p))
                            );
                          }}
                          className="w-full min-h-[34px] px-2.5 rounded-lg bg-black/40 border border-white/15 font-mono text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-purple-200/70 mb-1">Price Label</label>
                        <input
                          type="text"
                          value={pack.displayPrice}
                          onChange={(e) => {
                            const displayPrice = e.target.value;
                            setCoinPackages((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, displayPrice } : p))
                            );
                          }}
                          className="w-full min-h-[34px] px-2.5 rounded-lg bg-black/40 border border-white/15 font-mono text-white"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Store Cosmetics + Room Themes */}
            <div className="grid md:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-5 space-y-3">
                <h3 className="text-sm font-display font-bold">Frames &amp; Entry Effects</h3>
                {storeItems.map((item, idx) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 bg-black/30 rounded-xl px-3 py-2">
                    <span className="font-semibold text-white">{item.name} ({item.itemType})</span>
                    <input
                      type="number"
                      min={1}
                      value={item.coinPrice}
                      onChange={(e) => {
                        const coinPrice = Number(e.target.value);
                        setStoreItems((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, coinPrice } : x))
                        );
                      }}
                      className="w-24 min-h-[32px] px-2 rounded-lg bg-black/40 border border-white/15 font-mono text-right text-amber-300"
                    />
                  </div>
                ))}
              </div>

              <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-5 space-y-3">
                <h3 className="text-sm font-display font-bold">Room Themes ({themes.length})</h3>
                {themes.map((t) => (
                  <div key={t.id} className="flex items-center justify-between bg-black/30 rounded-xl px-3 py-2">
                    <div>
                      <p className="font-semibold text-white">{t.name}</p>
                      <p className="text-[11px] text-purple-200/70">{t.category} · {t.coinPrice} coins</p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void updateDoc(doc(db, 'themes', t.id), {
                          isActive: !t.isActive,
                          updatedAt: serverTimestamp(),
                        })
                      }
                      className={`px-3 py-1 rounded-lg font-semibold ${
                        t.isActive ? 'bg-emerald-500/20 text-emerald-200' : 'bg-white/10 text-purple-300'
                      }`}
                    >
                      {t.isActive ? 'Enabled' : 'Hidden'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Platform App Controls */}
            <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-5 space-y-3 max-w-xl">
              <h3 className="text-sm font-display font-bold">Platform Rules</h3>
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
              <div className="flex items-center justify-between">
                <span>Host Gift Share Rate (0.1 – 0.9)</span>
                <input
                  type="number"
                  step="0.05"
                  min={0.1}
                  max={0.9}
                  value={receiverShareRate}
                  onChange={(e) => setReceiverShareRate(Number(e.target.value))}
                  className="w-24 min-h-[34px] px-2.5 rounded-lg bg-black/40 border border-white/15 font-mono text-white"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveCatalogSettings()}
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] font-bold text-white disabled:opacity-50"
            >
              {busy ? 'Saving...' : 'Publish VIP, Coins, Store & App Rules'}
            </button>
          </div>
        )}

        {section === 'security' && (
          <AdminSecurityManager
            adminUid={adminUid}
            adminEmail={adminEmail}
            reports={reports}
            auditLogs={auditLogs}
            loginHistory={loginHistory}
            suspiciousEvents={suspiciousEvents}
            profiles={profiles}
            privates={privates}
            onFeedback={setFeedback}
            onError={setErrorMsg}
          />
        )}

        {section === 'broadcast' && (
          <form
            onSubmit={(e) => void handleBroadcast(e)}
            className="max-w-lg rounded-2xl bg-[#110C1E] border border-white/10 p-5 space-y-3 text-xs"
          >
            <h3 className="text-sm font-display font-bold">Broadcast System Notification</h3>
            <p className="text-purple-200/75">
              Delivers an official XEQI LIVE announcement to all active user inboxes and logs an immutable Super Admin audit record.
            </p>
            <input
              type="text"
              required
              maxLength={100}
              value={notifTitle}
              onChange={(e) => setNotifTitle(e.target.value)}
              placeholder="Announcement title"
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-black/40 border border-white/15 text-white"
            />
            <textarea
              rows={3}
              required
              maxLength={300}
              value={notifBody}
              onChange={(e) => setNotifBody(e.target.value)}
              placeholder="Message to community..."
              className="w-full p-3.5 rounded-xl bg-black/40 border border-white/15 text-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] font-bold text-white disabled:opacity-50"
            >
              {busy ? 'Sending...' : `Send Broadcast (${profiles.length} Users)`}
            </button>
          </form>
        )}
      </main>
    </div>
  );
};
