import React, { useEffect, useRef, useState } from 'react';
import { collection, doc, getDoc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Headphones, Home, Mail, ShieldAlert, ShoppingBag, User } from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AuthScreen } from './components/AuthScreen';
import { CallConfirmModal, CallOverlay } from './components/CallOverlay';
import { ErrorBoundary } from './components/ErrorBoundary';
import { HomeView } from './components/HomeView';
import { InboxView, type InboxSection } from './components/InboxView';
import {
  LiveRoomScreen,
  type LiveRoomControlHandle,
  type LiveRoomEndedSummary,
  type LiveRoomStateSnapshot,
} from './components/LiveRoomScreen';
import { MinimizedRoomOverlay } from './components/MinimizedRoomOverlay';
import { MyRoomsView } from './components/MyRoomsView';
import {
  PartyRoomScreen,
  type PartyRoomControlHandle,
  type PartyRoomEndedSummary,
  type PartyRoomStateSnapshot,
} from './components/PartyRoomScreen';
import { PartyView } from './components/PartyView';
import { ProfileView } from './components/ProfileView';
import { RoomEndedScreen } from './components/RoomEndedScreen';
import { StoreView } from './components/StoreView';
import { UserProfileModal } from './components/UserProfileModal';
import { VipMembershipView } from './components/VipMembershipView';
import { XeqiLogo } from './components/XeqiLogo';
import { AuthProvider, useAuth } from './context/AuthContext';
import { agoraController } from './lib/agoraService';
import { getApiUrl, parseApiJson } from './lib/api';
import { db, getAuthIdToken } from './lib/firebase';
import { initiateCallSession } from './lib/firestoreService';
import type { CallType, LiveRoom, NavTab, PartyRoom, UserProfile } from './types/xeqi';

type EndedRoomSummaryState =
  | ({ roomType: 'live' } & LiveRoomEndedSummary)
  | ({ roomType: 'party' } & PartyRoomEndedSummary);

function isAdminRouteUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  return path === '/admin' || path.startsWith('/admin/') || params.get('admin') === '1';
}

const MainShell: React.FC = () => {
  const { authReady, firebaseUser, profile, pointWallet, isVerified, isAdmin, userPrivate } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [storeTab, setStoreTab] = useState<'gifts' | 'coins' | 'vip'>('gifts');
  const [inboxSection, setInboxSection] = useState<InboxSection>('messages');
  const [inboxPeerId, setInboxPeerId] = useState<string | null>(null);
  const [showVipMembership, setShowVipMembership] = useState(false);
  const [showMyRooms, setShowMyRooms] = useState(false);
  const [activeLiveRoom, setActiveLiveRoom] = useState<LiveRoom | null>(null);
  const [activePartyRoom, setActivePartyRoom] = useState<PartyRoom | null>(null);
  const [isLiveMinimized, setIsLiveMinimized] = useState(false);
  const [isPartyMinimized, setIsPartyMinimized] = useState(false);
  const [liveMiniSnapshot, setLiveMiniSnapshot] = useState<LiveRoomStateSnapshot | null>(null);
  const [partyMiniSnapshot, setPartyMiniSnapshot] = useState<PartyRoomStateSnapshot | null>(null);
  const [endedRoomSummary, setEndedRoomSummary] = useState<EndedRoomSummaryState | null>(null);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [adminRouteDenied, setAdminRouteDenied] = useState(false);
  const [unreadInboxCount, setUnreadInboxCount] = useState(0);
  const [paymentBanner, setPaymentBanner] = useState('');

  // Social profile modal + 1-to-1 call confirmation state
  const [profileModalUserId, setProfileModalUserId] = useState<string | null>(null);
  const [pendingCallTarget, setPendingCallTarget] = useState<{
    target: Pick<UserProfile, 'uid' | 'username' | 'avatarUrl'>;
    callType: CallType;
  } | null>(null);
  const [callStarting, setCallStarting] = useState(false);
  const [callError, setCallError] = useState('');

  const liveControlRef = useRef<LiveRoomControlHandle | null>(null);
  const partyControlRef = useRef<PartyRoomControlHandle | null>(null);

  // Detect direct /admin or ?admin=1 navigation
  useEffect(() => {
    if (!authReady) return;
    if (isAdminRouteUrl()) {
      if (firebaseUser && isVerified && isAdmin) {
        setAdminRouteDenied(false);
        setShowAdminPanel(true);
      } else if (firebaseUser && isVerified && !isAdmin) {
        setShowAdminPanel(false);
        setAdminRouteDenied(true);
      }
    }
  }, [authReady, firebaseUser, isVerified, isAdmin]);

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
    const partyParam = params.get('party');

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
    } else if (partyParam) {
      void (async () => {
        const snap = await getDoc(doc(db, 'partyRooms', partyParam));
        if (snap.exists() && snap.data().status === 'active') {
          setActivePartyRoom(snap.data() as PartyRoom);
        }
      })();
    }
  }, [authReady, firebaseUser]);

  const handleCloseAdmin = () => {
    setShowAdminPanel(false);
    setAdminRouteDenied(false);
    if (isAdminRouteUrl()) {
      window.history.replaceState({}, '', '/');
    }
  };

  // Enforce strict audio isolation when switching rooms
  const handleEnterLiveRoom = async (room: LiveRoom) => {
    await agoraController.leaveActiveChannel();
    setEndedRoomSummary(null);
    setActivePartyRoom(null);
    setIsPartyMinimized(false);
    setPartyMiniSnapshot(null);
    setIsLiveMinimized(false);
    setActiveLiveRoom(room);
  };

  const handleEnterPartyRoom = async (room: PartyRoom) => {
    await agoraController.leaveActiveChannel();
    setEndedRoomSummary(null);
    setActiveLiveRoom(null);
    setIsLiveMinimized(false);
    setLiveMiniSnapshot(null);
    setIsPartyMinimized(false);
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

  const handleRequestCall = (
    target: Pick<UserProfile, 'uid' | 'username' | 'avatarUrl'>,
    callType: CallType
  ) => {
    setCallError('');
    setPendingCallTarget({ target, callType });
  };

  const handleConfirmCall = async () => {
    if (!profile || !pendingCallTarget) return;
    setCallStarting(true);
    setCallError('');
    try {
      await initiateCallSession({
        caller: profile,
        target: pendingCallTarget.target,
        callType: pendingCallTarget.callType,
      });
      setPendingCallTarget(null);
    } catch (err) {
      setCallError(err instanceof Error ? err.message : 'Unable to start call.');
    } finally {
      setCallStarting(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen relative overflow-hidden bg-[#080511] flex flex-col items-center justify-center">
        <div className="pointer-events-none absolute -top-28 -left-24 w-96 h-96 rounded-full bg-blue-600/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/4 w-96 h-96 rounded-full bg-purple-700/30 blur-3xl" />
        <XeqiLogo size="splash" showTagline />
        <div className="mt-10 w-8 h-8 rounded-full border-2 border-purple-500/25 border-t-purple-400 animate-spin" />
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
      <div className="min-h-screen bg-[#080511] flex items-center justify-center p-6 text-center">
        <div className="max-w-md rounded-3xl bg-[#140F22] border border-rose-500/30 p-7 space-y-3">
          <h1 className="text-xl font-display font-bold text-white">Account {userPrivate.status}</h1>
          <p className="text-xs text-purple-200/80">
            Your account has been restricted by moderation. Contact XEQI LIVE support if you believe this was an error.
          </p>
        </div>
      </div>
    );
  }

  if (adminRouteDenied) {
    return (
      <div className="min-h-screen bg-[#080511] flex items-center justify-center p-6 text-center">
        <div className="max-w-md w-full rounded-3xl bg-[#140F22] border border-rose-500/35 p-7 space-y-4">
          <ShieldAlert className="w-10 h-10 text-rose-400 mx-auto" />
          <h1 className="text-xl font-display font-bold text-white">Super Admin Access Denied</h1>
          <p className="text-xs text-purple-200/80">
            Access to the XEQI LIVE Super Admin Panel is strictly restricted to the verified owner account.
          </p>
          <button
            type="button"
            onClick={handleCloseAdmin}
            className="px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
          >
            Return to XEQI LIVE
          </button>
        </div>
      </div>
    );
  }

  if (showAdminPanel && isAdmin) {
    return <AdminPanel onClose={handleCloseAdmin} />;
  }

  if (showVipMembership) {
    return (
      <VipMembershipView
        onBack={() => setShowVipMembership(false)}
        onOpenCoinsStore={() => {
          setShowVipMembership(false);
          setStoreTab('coins');
          setActiveTab('store');
        }}
      />
    );
  }

  if (showMyRooms) {
    return (
      <MyRoomsView
        onBack={() => setShowMyRooms(false)}
        onEnterLiveRoom={(room) => {
          setShowMyRooms(false);
          void handleEnterLiveRoom(room);
        }}
        onEnterPartyRoom={(room) => {
          setShowMyRooms(false);
          void handleEnterPartyRoom(room);
        }}
      />
    );
  }

  // Exactly 5 bottom navigation tabs matching Reference: Home, Party, Store, Inbox, Me (No center + button!)
  const navTabs: { id: NavTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'home', label: 'Home', icon: <Home className="w-5 h-5" /> },
    { id: 'party', label: 'Party', icon: <Headphones className="w-5 h-5" /> },
    { id: 'store', label: 'Store', icon: <ShoppingBag className="w-5 h-5" /> },
    { id: 'inbox', label: 'Inbox', icon: <Mail className="w-5 h-5" />, badge: unreadInboxCount },
    { id: 'me', label: 'Me', icon: <User className="w-5 h-5" /> },
  ];

  const handleSelectTab = (id: NavTab) => {
    setActiveTab(id);
    if (id === 'store') setStoreTab('gifts');
    if (id === 'inbox') setInboxSection('messages');
  };

  return (
    <div className="min-h-screen relative bg-[#080511] text-white flex flex-col overflow-x-hidden">
      {/* Subtle Cosmic Ambient Glow */}
      <div className="pointer-events-none fixed -top-24 -left-24 w-80 h-80 rounded-full bg-purple-700/20 blur-3xl" />
      <div className="pointer-events-none fixed top-1/3 -right-24 w-80 h-80 rounded-full bg-blue-700/15 blur-3xl" />

      {/* Desktop Navigation Top Bar (lg+ only so mobile matches reference custom screen headers) */}
      <header className="hidden lg:flex sticky top-0 z-30 h-14 px-6 bg-[#0B0716]/90 backdrop-blur-xl border-b border-white/10 items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => handleSelectTab('home')}
          className="whitespace-nowrap shrink-0 text-left"
        >
          <XeqiLogo size="sm" />
        </button>

        <nav className="flex items-center gap-7">
          {navTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => handleSelectTab(t.id)}
              className={`relative text-sm font-medium whitespace-nowrap shrink-0 py-1 transition-colors ${
                activeTab === t.id
                  ? 'text-white border-b-2 border-[#8B5CF6]'
                  : 'text-purple-200/70 hover:text-white'
              }`}
            >
              {t.label}
              {t.badge && t.badge > 0 ? (
                <span className="ml-1.5 text-[11px] font-mono text-pink-300">({t.badge})</span>
              ) : null}
            </button>
          ))}
        </nav>

        <button
          type="button"
          onClick={() => setShowVipMembership(true)}
          className="px-4 py-1.5 rounded-full bg-gradient-to-r from-[#FDE68A] to-[#D97706] text-xs font-bold text-slate-950 whitespace-nowrap shrink-0 hover:opacity-95"
        >
          Join VIP
        </button>
      </header>

      {/* Main Content Container */}
      <main className="relative z-10 flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-3 lg:pt-5">
        {paymentBanner && (
          <div className="mb-4 rounded-2xl bg-purple-600/20 border border-purple-400/35 px-4 py-3 text-xs text-white flex items-center justify-between">
            <span>{paymentBanner}</span>
            <button type="button" onClick={() => setPaymentBanner('')} className="text-pink-300 font-semibold">
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'home' && (
          <HomeView
            onEnterRoom={(room) => void handleEnterLiveRoom(room)}
            onOpenVip={() => setShowVipMembership(true)}
            onOpenNotifications={() => {
              setInboxSection('notifications');
              setActiveTab('inbox');
            }}
            unreadCount={unreadInboxCount}
          />
        )}
        {activeTab === 'party' && <PartyView onEnterParty={(room) => void handleEnterPartyRoom(room)} />}
        {activeTab === 'store' && (
          <StoreView initialTab={storeTab} onOpenVipMembership={() => setShowVipMembership(true)} />
        )}
        {activeTab === 'inbox' && (
          <InboxView
            initialSection={inboxSection}
            initialPeerId={inboxPeerId}
            onOpenRoomById={(t, id) => void handleOpenRoomById(t, id)}
            onStartCall={handleRequestCall}
            onOpenUserProfile={(uid) => setProfileModalUserId(uid)}
          />
        )}
        {activeTab === 'me' && (
          <ProfileView
            onOpenWallet={() => {
              setStoreTab('coins');
              setActiveTab('store');
            }}
            onOpenVipMembership={() => setShowVipMembership(true)}
            onOpenMyRooms={() => setShowMyRooms(true)}
            onOpenAdminPanel={() => {
              if (isAdmin) {
                setShowAdminPanel(true);
              }
            }}
            onOpenUserProfile={(uid) => setProfileModalUserId(uid)}
          />
        )}
      </main>

      {/* Fixed 5-Tab Bottom Navigation Bar (Mobile & Tablet) matching Reference */}
      <nav
        aria-label="Primary Bottom Navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-16 bg-[#0B0716]/95 backdrop-blur-xl border-t border-white/10 grid grid-cols-5 items-center"
      >
        {navTabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => handleSelectTab(t.id)}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active ? 'text-[#A855F7]' : 'text-purple-200/65 hover:text-white'
              }`}
            >
              <div className="relative">
                {t.icon}
                {t.badge && t.badge > 0 ? (
                  <span className="absolute -top-1 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-[10px] font-mono font-bold text-white flex items-center justify-center">
                    {t.badge > 9 ? '9+' : t.badge}
                  </span>
                ) : null}
              </div>
              <span className={`text-[11px] tracking-tight ${active ? 'font-bold text-white' : 'font-medium'}`}>
                {t.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Active Full-Screen Live Stream Room (kept mounted while minimized) */}
      {activeLiveRoom && (
        <LiveRoomScreen
          key={activeLiveRoom.id}
          initialRoom={activeLiveRoom}
          isMinimized={isLiveMinimized}
          onMinimize={() => setIsLiveMinimized(true)}
          onStateSync={setLiveMiniSnapshot}
          controlHandleRef={liveControlRef}
          onEndedSummary={(summary) => {
            setActiveLiveRoom(null);
            setIsLiveMinimized(false);
            setLiveMiniSnapshot(null);
            setEndedRoomSummary({ roomType: 'live', ...summary });
          }}
          onExit={() => {
            setActiveLiveRoom(null);
            setIsLiveMinimized(false);
            setLiveMiniSnapshot(null);
          }}
          onOpenStore={() => {
            setIsLiveMinimized(true);
            setStoreTab('coins');
            setActiveTab('store');
          }}
        />
      )}

      {/* Active Full-Screen Party Room (kept mounted while minimized) */}
      {activePartyRoom && (
        <PartyRoomScreen
          key={activePartyRoom.id}
          initialRoom={activePartyRoom}
          isMinimized={isPartyMinimized}
          onMinimize={() => setIsPartyMinimized(true)}
          onStateSync={setPartyMiniSnapshot}
          controlHandleRef={partyControlRef}
          onEndedSummary={(summary) => {
            setActivePartyRoom(null);
            setIsPartyMinimized(false);
            setPartyMiniSnapshot(null);
            setEndedRoomSummary({ roomType: 'party', ...summary });
          }}
          onExit={() => {
            setActivePartyRoom(null);
            setIsPartyMinimized(false);
            setPartyMiniSnapshot(null);
          }}
          onOpenStore={() => {
            setIsPartyMinimized(true);
            setStoreTab('coins');
            setActiveTab('store');
          }}
        />
      )}

      {/* Persistent Minimized Floating Overlay */}
      {activeLiveRoom && isLiveMinimized && liveMiniSnapshot && (
        <MinimizedRoomOverlay
          roomType="live"
          title={liveMiniSnapshot.title}
          hostName={liveMiniSnapshot.hostName}
          avatarUrl={liveMiniSnapshot.avatarUrl}
          count={liveMiniSnapshot.count}
          isOwnerOrHost={liveMiniSnapshot.isOwnerOrHost}
          canControlMic={liveMiniSnapshot.canControlMic}
          micMuted={liveMiniSnapshot.micMuted}
          onToggleMic={() => liveControlRef.current?.toggleMic()}
          onRestore={() => setIsLiveMinimized(false)}
          onLeave={() => liveControlRef.current?.leave()}
          onEndRoom={() => liveControlRef.current?.end()}
        />
      )}

      {activePartyRoom && isPartyMinimized && partyMiniSnapshot && (
        <MinimizedRoomOverlay
          roomType="party"
          title={partyMiniSnapshot.title}
          hostName={partyMiniSnapshot.hostName}
          avatarUrl={partyMiniSnapshot.avatarUrl}
          count={partyMiniSnapshot.count}
          isOwnerOrHost={partyMiniSnapshot.isOwnerOrHost}
          canControlMic={partyMiniSnapshot.canControlMic}
          micMuted={partyMiniSnapshot.micMuted}
          cinemaActive={partyMiniSnapshot.cinemaActive}
          onToggleMic={() => partyControlRef.current?.toggleMic()}
          onRestore={() => setIsPartyMinimized(false)}
          onLeave={() => partyControlRef.current?.leave()}
          onEndRoom={() => partyControlRef.current?.end()}
        />
      )}

      {/* Clean Dedicated Room Ended Screen */}
      {endedRoomSummary && (
        <RoomEndedScreen
          roomType={endedRoomSummary.roomType}
          roomTitle={endedRoomSummary.roomTitle}
          hostName={endedRoomSummary.hostName}
          hostAvatar={endedRoomSummary.hostAvatar}
          endedReason={endedRoomSummary.reason}
          durationLabel={endedRoomSummary.durationLabel}
          participantCount={endedRoomSummary.participantCount}
          likesCount={endedRoomSummary.roomType === 'live' ? endedRoomSummary.likesCount : undefined}
          giftTotalCoins={endedRoomSummary.roomType === 'live' ? endedRoomSummary.giftTotalCoins : undefined}
          onReturnHome={() => {
            setEndedRoomSummary(null);
            setActiveTab('home');
          }}
          onReturnParty={
            endedRoomSummary.roomType === 'party'
              ? () => {
                  setEndedRoomSummary(null);
                  setActiveTab('party');
                }
              : undefined
          }
        />
      )}

      {/* User Social Profile Modal */}
      {profileModalUserId && (
        <UserProfileModal
          userId={profileModalUserId}
          onClose={() => setProfileModalUserId(null)}
          onStartChat={(uid) => {
            setProfileModalUserId(null);
            setInboxPeerId(uid);
            setInboxSection('messages');
            setActiveTab('inbox');
          }}
          onStartCall={(target, callType) => {
            setProfileModalUserId(null);
            handleRequestCall(target, callType);
          }}
        />
      )}

      {/* 1-to-1 Call Confirmation Modal (50-Point Audio Rule) */}
      {pendingCallTarget && (
        <CallConfirmModal
          target={pendingCallTarget.target}
          callType={pendingCallTarget.callType}
          currentPoints={pointWallet?.points ?? 0}
          loading={callStarting}
          error={callError}
          onConfirm={() => void handleConfirmCall()}
          onCancel={() => {
            setPendingCallTarget(null);
            setCallError('');
          }}
        />
      )}

      {/* Active / Incoming Private 1-to-1 Audio & Video Call Overlay */}
      <CallOverlay />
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
