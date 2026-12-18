import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import {
  ArrowLeft,
  Bell,
  Gift,
  Heart,
  MessageCircle,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Radio,
  Search,
  Send,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { sendDirectMessage, setFriendRelation } from '../lib/firestoreService';
import { formatDurationClock } from '../lib/formatters';
import type {
  AppNotification,
  CallSession,
  CallType,
  DirectMessage,
  FriendRelation,
  UserProfile,
} from '../types/xeqi';

export type InboxSection = 'messages' | 'friends' | 'audio' | 'video' | 'missed' | 'notifications';

interface InboxViewProps {
  initialSection?: InboxSection;
  initialPeerId?: string | null;
  onOpenRoomById?: (roomType: 'live' | 'party', roomId: string) => void;
  onStartCall?: (target: Pick<UserProfile, 'uid' | 'username' | 'avatarUrl'>, callType: CallType) => void;
  onOpenUserProfile?: (userId: string) => void;
}

function formatRelativeTime(ts?: { toMillis?: () => number }): string {
  const ms = ts?.toMillis?.();
  if (!ms) return 'now';
  const diffMin = Math.max(1, Math.floor((Date.now() - ms) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

export const InboxView: React.FC<InboxViewProps> = ({
  initialSection = 'messages',
  initialPeerId = null,
  onOpenRoomById,
  onStartCall,
  onOpenUserProfile,
}) => {
  const { authReady, firebaseUser, profile, pointWallet, blockedUsers } = useAuth();
  const [section, setSection] = useState<InboxSection>(initialSection);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [calls, setCalls] = useState<CallSession[]>([]);
  const [friends, setFriends] = useState<FriendRelation[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [activePeerId, setActivePeerId] = useState<string | null>(initialPeerId);
  const [dmText, setDmText] = useState('');

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (initialPeerId) {
      setActivePeerId(initialPeerId);
      setSection('messages');
    }
  }, [initialPeerId]);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const uid = firebaseUser.uid;

    const unsubNotifs = onSnapshot(
      query(collection(db, 'notifications'), where('userId', '==', uid), limit(50)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as AppNotification)
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setNotifications(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );

    const unsubDms = onSnapshot(
      query(collection(db, 'messages'), where('participantIds', 'array-contains', uid), limit(80)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as DirectMessage)
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setMessages(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'messages')
    );

    const unsubCalls = onSnapshot(
      query(collection(db, 'calls'), where('participantIds', 'array-contains', uid), limit(60)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as CallSession)
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setCalls(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'calls')
    );

    const unsubFriends = onSnapshot(
      query(collection(db, 'profiles', uid, 'friends'), limit(60)),
      (snap) => {
        setFriends(snap.docs.map((d) => d.data() as FriendRelation));
      }
    );

    const unsubProfiles = onSnapshot(
      query(collection(db, 'profiles'), where('level', '>=', 1), limit(40)),
      (snap) => {
        setUsers(snap.docs.map((d) => d.data() as UserProfile).filter((p) => p.uid !== uid));
      }
    );

    return () => {
      unsubNotifs();
      unsubDms();
      unsubCalls();
      unsubFriends();
      unsubProfiles();
    };
  }, [authReady, firebaseUser]);

  const blockedSet = useMemo(() => new Set(blockedUsers.map((b) => b.blockedUserId)), [blockedUsers]);
  const unreadNotifCount = notifications.filter((n) => !n.read).length;

  const conversationList = useMemo(() => {
    const map = new Map<
      string,
      {
        peerId: string;
        peerName: string;
        peerAvatar?: string;
        lastText: string;
        timeLabel: string;
        unread: number;
      }
    >();
    messages.forEach((m) => {
      const peerId = m.senderId === firebaseUser?.uid ? m.receiverId : m.senderId;
      if (blockedSet.has(peerId)) return;
      const peerProfile = users.find((u) => u.uid === peerId);
      const existing = map.get(peerId);
      const isUnread = m.receiverId === firebaseUser?.uid && !m.read ? 1 : 0;
      if (!existing) {
        map.set(peerId, {
          peerId,
          peerName: peerProfile?.username || (m.senderId === peerId ? m.senderName : 'Creator'),
          peerAvatar: peerProfile?.avatarUrl || m.senderAvatar || '',
          lastText: m.text,
          timeLabel: formatRelativeTime(m.createdAt),
          unread: isUnread,
        });
      } else {
        existing.unread += isUnread;
      }
    });
    const list = Array.from(map.values());
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return list.filter((c) => c.peerName.toLowerCase().includes(q) || c.lastText.toLowerCase().includes(q));
    }
    return list;
  }, [messages, firebaseUser?.uid, blockedSet, users, searchQuery]);

  const audioCalls = useMemo(() => calls.filter((c) => c.callType === 'audio'), [calls]);
  const videoCalls = useMemo(() => calls.filter((c) => c.callType === 'video'), [calls]);
  const missedCalls = useMemo(
    () => calls.filter((c) => c.status === 'missed' || c.status === 'rejected' || c.status === 'failed'),
    [calls]
  );

  const filteredNotifications = useMemo(() => {
    if (!searchQuery.trim()) return notifications;
    const q = searchQuery.toLowerCase();
    return notifications.filter((n) => n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q));
  }, [notifications, searchQuery]);

  const activeThread = useMemo(() => {
    if (!activePeerId) return [];
    return messages.filter((m) => m.participantIds.includes(activePeerId)).slice().reverse();
  }, [messages, activePeerId]);

  const markNotifRead = async (n: AppNotification) => {
    if (!n.read) {
      await updateDoc(doc(db, 'notifications', n.id), { read: true });
    }
    if (n.targetRoomId && n.targetRoomType && onOpenRoomById) {
      onOpenRoomById(n.targetRoomType, n.targetRoomId);
    }
  };

  useEffect(() => {
    if (!activePeerId || !firebaseUser) return;
    activeThread
      .filter((m) => m.receiverId === firebaseUser.uid && !m.read)
      .forEach((m) => {
        void updateDoc(doc(db, 'messages', m.id), { read: true });
      });
  }, [activePeerId, activeThread, firebaseUser]);

  const handleSendDm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !activePeerId || !dmText.trim()) return;
    const text = dmText;
    setDmText('');
    await sendDirectMessage({ sender: profile, receiverId: activePeerId, text });
  };

  // Active Direct Message Thread View with quick Call buttons
  if (activePeerId) {
    const peer = users.find((u) => u.uid === activePeerId);
    const peerName = peer?.username || 'Creator';
    const peerTarget = { uid: activePeerId, username: peerName, avatarUrl: peer?.avatarUrl || '' };

    return (
      <div className="pb-24 flex flex-col min-h-[calc(100vh-8rem)]">
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setActivePeerId(null)}
              className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center text-white shrink-0"
              aria-label="Back to inbox"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => onOpenUserProfile?.(activePeerId)}
              className="flex items-center gap-2.5 min-w-0 text-left"
            >
              <div className="w-9 h-9 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold">
                {peer?.avatarUrl ? (
                  <img src={peer.avatarUrl} alt={peerName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  peerName.slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-display font-bold text-white truncate">{peerName}</p>
                {peer?.xeqiId && <p className="text-[11px] font-mono text-purple-300/70">ID: {peer.xeqiId}</p>}
              </div>
            </button>
          </div>

          {onStartCall && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onStartCall(peerTarget, 'audio')}
                className="w-9 h-9 rounded-full bg-purple-600/30 border border-purple-400/40 text-purple-100 flex items-center justify-center"
                title="Audio Call (50 pts)"
                aria-label="Start Audio Call"
              >
                <Phone className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onStartCall(peerTarget, 'video')}
                className="w-9 h-9 rounded-full bg-sky-500/25 border border-sky-400/40 text-sky-100 flex items-center justify-center"
                title="Video Call (Free)"
                aria-label="Start Video Call"
              >
                <Video className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 py-4 space-y-2.5 overflow-y-auto">
          {activeThread.length === 0 ? (
            <p className="text-center text-xs text-purple-200/70 py-10">Say hello to start a conversation.</p>
          ) : (
            activeThread.map((m) => {
              const isMine = m.senderId === firebaseUser?.uid;
              return (
                <div key={m.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-xs ${
                      isMine
                        ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white'
                        : 'bg-[#181326] border border-white/10 text-purple-50'
                    }`}
                  >
                    {m.text}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <form onSubmit={handleSendDm} className="pt-3 border-t border-white/10 flex items-center gap-2">
          <input
            type="text"
            maxLength={1000}
            value={dmText}
            onChange={(e) => setDmText(e.target.value)}
            placeholder="Write a message..."
            className="flex-1 min-h-[44px] px-4 rounded-full bg-[#151121] border border-white/10 text-xs text-white focus:outline-none focus:border-purple-400"
          />
          <button
            type="submit"
            className="w-11 h-11 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white flex items-center justify-center shrink-0"
            aria-label="Send message"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    );
  }

  const renderCallList = (list: CallSession[], emptyText: string) => {
    const filtered = searchQuery.trim()
      ? list.filter((c) => {
          const peerName = c.callerId === firebaseUser?.uid ? c.receiverName : c.callerName;
          return peerName.toLowerCase().includes(searchQuery.toLowerCase());
        })
      : list;

    if (filtered.length === 0) {
      return (
        <div className="rounded-2xl bg-[#140F22] border border-white/10 p-8 text-center text-xs text-purple-200/75">
          {emptyText}
        </div>
      );
    }

    return (
      <div className="divide-y divide-white/[0.06]">
        {filtered.map((c) => {
          const isOutgoing = c.callerId === firebaseUser?.uid;
          const peerId = isOutgoing ? c.receiverId : c.callerId;
          const peerName = isOutgoing ? c.receiverName : c.callerName;
          const peerAvatar = isOutgoing ? c.receiverAvatar : c.callerAvatar;
          const isMissed = c.status === 'missed' || c.status === 'rejected' || c.status === 'failed';

          return (
            <div key={c.id} className="py-3.5 px-1 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => onOpenUserProfile?.(peerId)}
                className="flex items-center gap-3 min-w-0 text-left flex-1"
              >
                <div className="w-11 h-11 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold">
                  {peerAvatar ? (
                    <img src={peerAvatar} alt={peerName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                  ) : (
                    peerName.slice(0, 2).toUpperCase()
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {isMissed ? (
                      <PhoneMissed className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    ) : isOutgoing ? (
                      <PhoneOutgoing className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <PhoneIncoming className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    )}
                    <p className={`text-sm font-display font-bold truncate ${isMissed ? 'text-rose-200' : 'text-white'}`}>
                      {peerName}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-purple-300/75 mt-0.5">
                    <span className="capitalize">{c.callType}</span>
                    <span>·</span>
                    <span className="capitalize">{c.status}</span>
                    {c.durationSec > 0 && <span>· {formatDurationClock(c.durationSec)}</span>}
                    {c.callType === 'audio' ? (
                      <span className={c.chargeProcessed ? 'text-amber-300 font-mono' : 'text-emerald-300 font-mono'}>
                        · {c.chargeProcessed ? '-50 pts' : '0 pts'}
                      </span>
                    ) : (
                      <span className="text-sky-300 font-mono">· Free</span>
                    )}
                  </div>
                </div>
              </button>

              {onStartCall && (
                <button
                  type="button"
                  onClick={() => onStartCall({ uid: peerId, username: peerName, avatarUrl: peerAvatar }, c.callType)}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-purple-600/40 flex items-center justify-center text-white shrink-0"
                  aria-label="Call back"
                >
                  {c.callType === 'video' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                </button>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-4 pb-24">
      {/* Header matching Reference Screen 6 */}
      <div className="relative flex items-center justify-center pt-1 h-10">
        <h1 className="text-xl font-display font-bold text-white">Inbox</h1>
        <div className="absolute right-0 flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSection('notifications')}
            className={`relative w-9 h-9 rounded-full flex items-center justify-center ${
              section === 'notifications' ? 'bg-purple-600/35 text-white' : 'text-purple-200 hover:bg-white/10'
            }`}
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {unreadNotifCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowSearch((v) => !v)}
            className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center text-white"
            aria-label="Search inbox"
          >
            {showSearch ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {showSearch && (
        <div className="relative">
          <Search className="w-4 h-4 text-purple-300/60 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search messages, friends, calls or alerts..."
            className="w-full min-h-[42px] pl-10 pr-4 rounded-2xl bg-[#151121] border border-purple-500/30 text-sm text-white placeholder:text-purple-300/50 focus:outline-none focus:border-purple-400"
          />
        </div>
      )}

      {/* 5 Core Inbox Sections: Messages | Friends | Audio Calls | Video Calls | Missed Calls */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {(
          [
            { id: 'messages', label: 'Messages', icon: <MessageCircle className="w-3.5 h-3.5" /> },
            { id: 'friends', label: 'Friends', icon: <Users className="w-3.5 h-3.5" /> },
            { id: 'audio', label: 'Audio Calls', icon: <Phone className="w-3.5 h-3.5" /> },
            { id: 'video', label: 'Video Calls', icon: <Video className="w-3.5 h-3.5" /> },
            { id: 'missed', label: `Missed${missedCalls.length ? ` (${missedCalls.length})` : ''}`, icon: <PhoneMissed className="w-3.5 h-3.5" /> },
          ] as { id: InboxSection; label: string; icon: React.ReactNode }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSection(tab.id)}
            className={`px-3.5 min-h-[38px] rounded-full text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all ${
              section === tab.id
                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-white shadow-[0_4px_16px_rgba(124,58,237,0.4)]'
                : 'bg-[#181326] text-purple-200/80 border border-white/[0.06] hover:text-white'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* Audio Call Balance Strip inside Audio/Video tabs */}
      {(section === 'audio' || section === 'video') && (
        <div className="rounded-2xl bg-[#140F22] border border-purple-400/20 px-4 py-2.5 flex items-center justify-between text-xs">
          <span className="text-purple-200/80">
            {section === 'audio'
              ? 'Audio Calls deduct 50 points only upon accept'
              : '1-to-1 Video Calls are Free (0 points)'}
          </span>
          <span className="font-mono font-bold text-amber-300">
            {(pointWallet?.points ?? 0).toLocaleString()} pts
          </span>
        </div>
      )}

      {section === 'messages' && (
        <div className="space-y-5">
          {conversationList.length === 0 ? (
            <div className="rounded-2xl bg-[#140F22] border border-white/10 p-8 text-center text-xs text-purple-200/75">
              No direct messages yet. Pick a creator below to start chatting.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {conversationList.map((c) => (
                <button
                  key={c.peerId}
                  type="button"
                  onClick={() => setActivePeerId(c.peerId)}
                  className="w-full py-3.5 px-1 flex items-center gap-3.5 text-left hover:bg-white/[0.03] transition-colors"
                >
                  <div className="w-12 h-12 rounded-full p-0.5 bg-gradient-to-tr from-purple-500 to-amber-400 shrink-0">
                    {c.peerAvatar ? (
                      <img src={c.peerAvatar} alt={c.peerName} referrerPolicy="no-referrer" className="w-full h-full rounded-full object-cover bg-[#130A29]" />
                    ) : (
                      <div className="w-full h-full rounded-full bg-[#130A29] flex items-center justify-center text-sm font-display font-bold text-white">
                        {c.peerName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-display font-bold text-white truncate">{c.peerName}</p>
                      <span className="text-[11px] text-purple-300/65 shrink-0">{c.timeLabel}</span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p className="text-xs text-purple-200/75 truncate">{c.lastText}</p>
                      {c.unread > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#8B5CF6] text-[11px] font-mono font-bold text-white flex items-center justify-center shrink-0">
                          {c.unread}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}

          {users.filter((u) => !blockedSet.has(u.uid)).length > 0 && (
            <div className="pt-2 space-y-2">
              <p className="text-xs font-semibold text-purple-200/70 px-1">Creators Online</p>
              <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                {users
                  .filter((u) => !blockedSet.has(u.uid))
                  .slice(0, 14)
                  .map((u) => (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => setActivePeerId(u.uid)}
                      className="flex flex-col items-center gap-1.5 min-w-[70px] p-2 rounded-2xl bg-[#140F22] border border-white/[0.08] hover:border-purple-400/40 shrink-0"
                    >
                      <div className="w-10 h-10 rounded-full bg-purple-700 overflow-hidden flex items-center justify-center text-xs font-bold text-white">
                        {u.avatarUrl ? (
                          <img src={u.avatarUrl} alt={u.username} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                        ) : (
                          u.username.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      <span className="text-[11px] text-white truncate max-w-[62px]">{u.username}</span>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}

      {section === 'friends' && (
        <div className="space-y-4">
          {friends.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-purple-200/75 px-1">Your Friends ({friends.length})</p>
              <div className="divide-y divide-white/[0.06]">
                {friends.map((f) => {
                  const target = { uid: f.friendId, username: f.friendName, avatarUrl: f.friendAvatar || '' };
                  return (
                    <div key={f.friendId} className="py-3 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenUserProfile?.(f.friendId)}
                        className="flex items-center gap-3 min-w-0 text-left flex-1"
                      >
                        <div className="w-11 h-11 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold">
                          {f.friendAvatar ? (
                            <img src={f.friendAvatar} alt={f.friendName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                          ) : (
                            f.friendName.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-display font-bold text-white truncate flex items-center gap-1.5">
                            {f.friendName}
                            {f.isBestFriend && <Heart className="w-3.5 h-3.5 text-pink-400 fill-pink-400" />}
                          </p>
                          <p className="text-[11px] font-mono text-purple-300/70">
                            {f.isBestFriend ? 'Best Friend' : 'Friend'} {f.friendXeqiId ? `· ID ${f.friendXeqiId}` : ''}
                          </p>
                        </div>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setActivePeerId(f.friendId)}
                          className="w-9 h-9 rounded-full bg-white/10 text-white flex items-center justify-center"
                          title="Message"
                        >
                          <MessageCircle className="w-4 h-4" />
                        </button>
                        {onStartCall && (
                          <>
                            <button
                              type="button"
                              onClick={() => onStartCall(target, 'audio')}
                              className="w-9 h-9 rounded-full bg-purple-600/30 text-purple-100 flex items-center justify-center"
                              title="Audio Call (50 pts)"
                            >
                              <Phone className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onStartCall(target, 'video')}
                              className="w-9 h-9 rounded-full bg-sky-500/25 text-sky-100 flex items-center justify-center"
                              title="Video Call (Free)"
                            >
                              <Video className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs font-semibold text-purple-200/75 px-1">Discover &amp; Call Creators</p>
            <div className="space-y-2">
              {users
                .filter((u) => !blockedSet.has(u.uid))
                .slice(0, 20)
                .map((u) => {
                  const isAdded = friends.some((fr) => fr.friendId === u.uid);
                  return (
                    <div
                      key={u.uid}
                      className="p-3 rounded-2xl bg-[#140F22] border border-white/10 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenUserProfile?.(u.uid)}
                        className="flex items-center gap-3 min-w-0 text-left flex-1"
                      >
                        <div className="w-10 h-10 rounded-full bg-purple-700 overflow-hidden shrink-0 flex items-center justify-center text-xs font-bold">
                          {u.avatarUrl ? (
                            <img src={u.avatarUrl} alt={u.username} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                          ) : (
                            u.username.slice(0, 2).toUpperCase()
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{u.username}</p>
                          <p className="text-[10px] font-mono text-purple-300/70">ID: {u.xeqiId} · Lv.{u.level}</p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isAdded && profile && (
                          <button
                            type="button"
                            onClick={() =>
                              void setFriendRelation({
                                currentUserId: profile.uid,
                                target: u,
                                isBestFriend: false,
                              })
                            }
                            className="px-2.5 py-1.5 rounded-full bg-white/10 text-[11px] font-semibold text-white"
                          >
                            + Friend
                          </button>
                        )}
                        {onStartCall && (
                          <>
                            <button
                              type="button"
                              onClick={() => onStartCall(u, 'audio')}
                              className="w-8 h-8 rounded-full bg-purple-600/35 text-purple-100 flex items-center justify-center"
                              title="Audio Call (50 pts)"
                            >
                              <Phone className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onStartCall(u, 'video')}
                              className="w-8 h-8 rounded-full bg-sky-500/30 text-sky-100 flex items-center justify-center"
                              title="Video Call (Free)"
                            >
                              <Video className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {section === 'audio' && renderCallList(audioCalls, 'No private audio calls yet. Call any creator from Friends or their Profile.')}
      {section === 'video' && renderCallList(videoCalls, 'No video calls yet. Video calls are free across XEQI LIVE.')}
      {section === 'missed' && renderCallList(missedCalls, 'No missed or rejected calls.')}

      {section === 'notifications' && (
        <div className="divide-y divide-white/[0.06]">
          {filteredNotifications.length === 0 ? (
            <div className="rounded-2xl bg-[#140F22] border border-white/10 p-10 text-center text-xs text-purple-200/70">
              No notifications yet. Follows, gifts, calls, and room invitations appear here in real time.
            </div>
          ) : (
            filteredNotifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => void markNotifRead(n)}
                className={`w-full py-3.5 px-2 flex items-start gap-3 text-left hover:bg-white/[0.03] transition-colors ${
                  !n.read ? 'bg-purple-600/10' : ''
                }`}
              >
                <div className="w-11 h-11 rounded-full bg-[#191326] border border-white/10 flex items-center justify-center shrink-0">
                  {n.type === 'gift' ? (
                    <Gift className="w-4 h-4 text-amber-300" />
                  ) : n.type === 'follow' ? (
                    <UserPlus className="w-4 h-4 text-pink-300" />
                  ) : n.type === 'audio_call' ? (
                    <Phone className="w-4 h-4 text-purple-300" />
                  ) : n.type === 'video_call' ? (
                    <Video className="w-4 h-4 text-sky-300" />
                  ) : n.type === 'missed_call' ? (
                    <PhoneMissed className="w-4 h-4 text-rose-400" />
                  ) : n.type === 'live_invite' || n.type === 'party_invite' ? (
                    <Radio className="w-4 h-4 text-purple-300" />
                  ) : (
                    <Bell className="w-4 h-4 text-sky-300" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-white truncate">{n.title}</p>
                    <span className="text-[11px] text-purple-300/65 shrink-0">{formatRelativeTime(n.createdAt)}</span>
                  </div>
                  <p className="text-xs text-purple-200/80 mt-0.5">{n.body}</p>
                </div>
                {!n.read && <span className="w-2 h-2 rounded-full bg-purple-400 mt-1.5 shrink-0" />}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};
