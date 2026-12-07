import React, { useEffect, useState } from 'react';
import { collection, doc, getDoc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Home, Mail, Mic, ShoppingBag, User } from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AuthScreen } from './components/AuthScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeView } from './components/HomeView';
import { InboxView } from './components/InboxView';
import { LiveRoomScreen } from './components/LiveRoomScreen';
import { PartyRoomScreen } from './components/PartyRoomScreen';
import { PartyView } from './components/PartyView';
import { ProfileView } from './components/ProfileView';
import { StoreView } from './components/StoreView';
import { XeqiLogo } from './components/XeqiLogo';
import { AuthProvider, useAuth } from './context/AuthContext';
import { agoraController } from './lib/agoraService';
import { getApiUrl, parseApiJson } from './lib/api';
import { db, getAuthIdToken } from './lib/firebase';
import type { LiveRoom, NavTab, PartyRoom } from './types/xeqi';

const MainShell: React.FC = () => {
  const { authReady, firebaseUser, isVerified, isAdmin, userPrivate } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [activeLiveRoom, setActiveLiveRoom] = useState<LiveRoom | null>(null);
  const [activePartyRoom, setActivePartyRoom] = useState<PartyRoom | null>(null);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [unreadInboxCount, setUnreadInboxCount] = useState(0);
  const [paymentBanner, setPaymentBanner] = useState('');

  // Verify unread notifications count for Inbox badge
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const q = query(
      collection(db, 'notifications'),
      where('userId', '==', firebaseUser.uid),
      limit(50)
    );
    const unsub = onSnapshot(q, (snap) => {
      const unread = snap.docs.filter((d) => d.data().read === false).length;
      setUnreadInboxCount(unread);
    });
    return unsub;
  }, [authReady, firebaseUser]);

  // Verify Stripe Checkout return if ?payment_session_id=... is present
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('payment_session_id');
    const liveParam = params.get('live');

    if (sessionId) {
      (async () => {
        try {
          const token = await getAuthIdToken();
          const res = await fetch(getApiUrl('/api/payments/verify'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ sessionId }),
          });
          const data = await parseApiJson<{ verified?: boolean; coins?: number; message?: string }>(
            res,
            'Payment verification endpoint'
          );
          if (data.verified) {
            setPaymentBanner(`Payment verified for ${Number(data.coins || 0).toLocaleString()} coins.`);
          } else {
            setPaymentBanner(data.message || 'Payment verification pending.');
          }
        } catch (err) {
          setPaymentBanner(err instanceof Error ? err.message : 'Could not verify payment session.');
        } finally {
          window.history.replaceState({}, '', window.location.pathname);
        }
      })();
    }

    if (liveParam) {
      void (async () => {
        const snap = await getDoc(doc(db, 'liveRooms', liveParam));
        if (snap.exists() && snap.data().status === 'live') {
          setActiveLiveRoom(snap.data() as LiveRoom);
        }
      })();
    }
  }, [authReady, firebaseUser]);

  // Enforce strict audio isolation when switching rooms
  const handleEnterLiveRoom = async (room: LiveRoom) => {
    await agoraController.leaveActiveChannel();
    setActivePartyRoom(null);
    setActiveLiveRoom(room);
  };

  const handleEnterPartyRoom = async (room: PartyRoom) => {
    await agoraController.leaveActiveChannel();
    setActiveLiveRoom(null);
    setActivePartyRoom(room);
  };

  const handleOpenRoomById = async (roomType: 'live' | 'party', roomId: string) => {
    const col = roomType === 'live' ? 'liveRooms' : 'partyRooms';
    const snap = await getDoc(doc(db, col, roomId));
    if (!snap.exists()) return;
    if (roomType === 'live' && snap.data().status === 'live') {
      await handleEnterLiveRoom(snap.data() as LiveRoom);
    } else if (roomType === 'party' && snap.data().status === 'active') {
      await handleEnterPartyRoom(snap.data() as PartyRoom);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0618] flex items-center justify-center">
        <XeqiLogo size="lg" showTagline />
      </div>
    );
  }

  if (!firebaseUser) {
    return <AuthScreen />;
  }

  if (!isVerified) {
    return <AuthScreen needsVerificationOnly />;
  }

  if (userPrivate?.status === 'banned' || userPrivate?.status === 'suspended') {
    return (
      <div className="min-h-screen bg-[#0B0618] flex items-center justify-center p-6 text-center">
        <div className="max-w-md rounded-3xl bg-white/[0.06] border border-rose-500/30 p-7 space-y-3">
          <h1 className="text-xl font-display font-bold text-white">Account {userPrivate.status}</h1>
          <p className="text-xs text-purple-200/80">
            Your account has been restricted by moderation. Contact XEQI LIVE support if you believe this was an error.
          </p>
        </div>
      </div>
    );
  }

  if (showAdminPanel && isAdmin) {
    return <AdminPanel onClose={() => setShowAdminPanel(false)} />;
  }

  // Exactly 5 bottom navigation tabs: Home, Party, Store, Inbox, Me (No central + button!)
  const navTabs: { id: NavTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'home', label: 'Home', icon: <Home className="w-5 h-5" /> },
    { id: 'party', label: 'Party', icon: <Mic className="w-5 h-5" /> },
    { id: 'store', label: 'Store', icon: <ShoppingBag className="w-5 h-5" /> },
    { id: 'inbox', label: 'Inbox', icon: <Mail className="w-5 h-5" />, badge: unreadInboxCount },
    { id: 'me', label: 'Me', icon: <User className="w-5 h-5" /> },
  ];

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#13072C] via-[#0E0720] to-[#080514] text-white flex flex-col">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 bg-[#120728]/85 backdrop-blur-xl border-b border-white/10 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          className="whitespace-nowrap shrink-0 text-left"
        >
          <XeqiLogo size="sm" />
        </button>

        {/* Desktop Single-Line Navigation Links */}
        <nav className="hidden lg:flex items-center gap-6">
          {navTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`relative text-sm font-medium whitespace-nowrap shrink-0 py-1 transition-colors ${
                activeTab === t.id
                  ? 'text-white border-b-2 border-pink-500'
                  : 'text-purple-200/75 hover:text-white'
              }`}
            >
              {t.label}
              {t.badge && t.badge > 0 ? (
                <span className="ml-1.5 text-[11px] font-mono text-pink-300">({t.badge})</span>
              ) : null}
            </button>
          ))}
        </nav>

        <div className="shrink-0 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('store')}
            className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-pink-500 text-xs font-semibold text-white whitespace-nowrap shrink-0 hover:opacity-95"
          >
            Recharge
          </button>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-5">
        {paymentBanner && (
          <div className="mb-4 rounded-2xl bg-purple-600/20 border border-pink-400/35 px-4 py-3 text-xs text-white flex items-center justify-between">
            <span>{paymentBanner}</span>
            <button type="button" onClick={() => setPaymentBanner('')} className="text-pink-300 font-semibold">
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'home' && <HomeView onEnterRoom={(room) => void handleEnterLiveRoom(room)} />}
        {activeTab === 'party' && <PartyView onEnterParty={(room) => void handleEnterPartyRoom(room)} />}
        {activeTab === 'store' && <StoreView />}
        {activeTab === 'inbox' && <InboxView onOpenRoomById={(t, id) => void handleOpenRoomById(t, id)} />}
        {activeTab === 'me' && (
          <ProfileView
            onOpenVipStore={() => setActiveTab('store')}
            onOpenAdminPanel={() => setShowAdminPanel(true)}
          />
        )}
      </main>

      {/* Fixed 5-Tab Bottom Navigation Bar (Mobile & Tablet) */}
      <nav
        aria-label="Primary Bottom Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-[#130829]/95 backdrop-blur-xl border-t border-white/10 grid grid-cols-5 items-center"
      >
        {navTabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active ? 'text-pink-400' : 'text-purple-200/70 hover:text-white'
              }`}
            >
              <div className="relative">
                {t.icon}
                {t.badge && t.badge > 0 ? (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-[10px] font-mono font-bold text-white flex items-center justify-center">
                    {t.badge > 9 ? '9+' : t.badge}
                  </span>
                ) : null}
              </div>
              <span className="text-[11px] font-medium tracking-tight">{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Full-Screen Live Stream Room */}
      {activeLiveRoom && (
        <LiveRoomScreen
          initialRoom={activeLiveRoom}
          onExit={() => setActiveLiveRoom(null)}
          onOpenStore={() => {
            setActiveLiveRoom(null);
            setActiveTab('store');
          }}
        />
      )}

      {/* Active Full-Screen Party Room */}
      {activePartyRoom && (
        <PartyRoomScreen
          initialRoom={activePartyRoom}
          onExit={() => setActivePartyRoom(null)}
          onOpenStore={() => {
            setActivePartyRoom(null);
            setActiveTab('store');
          }}
        />
      )}
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <MainShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
