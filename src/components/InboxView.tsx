import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { Bell, Gift, Heart, Mail, Radio, Send, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { sendDirectMessage } from '../lib/firestoreService';
import type { AppNotification, DirectMessage, UserProfile } from '../types/xeqi';

interface InboxViewProps {
  onOpenRoomById?: (roomType: 'live' | 'party', roomId: string) => void;
}

export const InboxView: React.FC<InboxViewProps> = ({ onOpenRoomById }) => {
  const { authReady, firebaseUser, profile, blockedUsers } = useAuth();
  const [section, setSection] = useState<'all' | 'system' | 'activity' | 'messages'>('all');
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [activePeerId, setActivePeerId] = useState<string | null>(null);
  const [dmText, setDmText] = useState('');

  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const unsubNotifs = onSnapshot(
      query(
        collection(db, 'notifications'),
        where('userId', '==', firebaseUser.uid),
        limit(50)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as AppNotification)
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setNotifications(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );

    const unsubDms = onSnapshot(
      query(
        collection(db, 'messages'),
        where('participantIds', 'array-contains', firebaseUser.uid),
        limit(80)
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as DirectMessage)
          .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
        setMessages(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'messages')
    );

    const unsubProfiles = onSnapshot(
      query(collection(db, 'profiles'), where('level', '>=', 1), limit(30)),
      (snap) => {
        setUsers(snap.docs.map((d) => d.data() as UserProfile).filter((p) => p.uid !== firebaseUser.uid));
      }
    );

    return () => {
      unsubNotifs();
      unsubDms();
      unsubProfiles();
    };
  }, [authReady, firebaseUser]);

  const blockedSet = useMemo(() => new Set(blockedUsers.map((b) => b.blockedUserId)), [blockedUsers]);

  const unreadNotifCount = notifications.filter((n) => !n.read).length;
  const unreadDmCount = messages.filter((m) => m.receiverId === firebaseUser?.uid && !m.read).length;

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (section === 'system') return n.type === 'system';
      if (section === 'activity') return n.type !== 'system';
      return true;
    });
  }, [notifications, section]);

  const conversationList = useMemo(() => {
    const map = new Map<string, { peerId: string; peerName: string; peerAvatar?: string; lastText: string; unread: number }>();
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
          peerAvatar: peerProfile?.avatarUrl || '',
          lastText: m.text,
          unread: isUnread,
        });
      } else {
        existing.unread += isUnread;
      }
    });
    return Array.from(map.values());
  }, [messages, firebaseUser?.uid, blockedSet, users]);

  const activeThread = useMemo(() => {
    if (!activePeerId) return [];
    return messages
      .filter((m) => m.participantIds.includes(activePeerId))
      .slice()
      .reverse();
  }, [messages, activePeerId]);

  const markNotifRead = async (n: AppNotification) => {
    if (!n.read) {
      await updateDoc(doc(db, 'notifications', n.id), { read: true });
    }
    if (n.targetRoomId && n.targetRoomType && onOpenRoomById) {
      onOpenRoomById(n.targetRoomType, n.targetRoomId);
    }
  };

  // Mark incoming messages read when opening a thread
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

  return (
    <div className="space-y-5 pb-24">
      {/* Category Filter Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <button
          type="button"
          onClick={() => setSection('all')}
          className={`p-3.5 rounded-2xl border text-left transition-colors ${
            section === 'all' ? 'bg-purple-600/30 border-pink-400' : 'bg-white/[0.05] border-white/10'
          }`}
        >
          <div className="flex items-center justify-between">
            <Bell className="w-4 h-4 text-pink-300" />
            {unreadNotifCount > 0 && (
              <span className="text-xs font-mono font-bold text-pink-300">{unreadNotifCount}</span>
            )}
          </div>
          <p className="mt-2 text-xs font-semibold text-white">All Activity</p>
        </button>

        <button
          type="button"
          onClick={() => setSection('system')}
          className={`p-3.5 rounded-2xl border text-left transition-colors ${
            section === 'system' ? 'bg-purple-600/30 border-pink-400' : 'bg-white/[0.05] border-white/10'
          }`}
        >
          <Radio className="w-4 h-4 text-blue-300" />
          <p className="mt-2 text-xs font-semibold text-white">System Notice</p>
        </button>

        <button
          type="button"
          onClick={() => setSection('activity')}
          className={`p-3.5 rounded-2xl border text-left transition-colors ${
            section === 'activity' ? 'bg-purple-600/30 border-pink-400' : 'bg-white/[0.05] border-white/10'
          }`}
        >
          <Heart className="w-4 h-4 text-rose-300" />
          <p className="mt-2 text-xs font-semibold text-white">Gifts &amp; Invites</p>
        </button>

        <button
          type="button"
          onClick={() => setSection('messages')}
          className={`p-3.5 rounded-2xl border text-left transition-colors ${
            section === 'messages' ? 'bg-purple-600/30 border-pink-400' : 'bg-white/[0.05] border-white/10'
          }`}
        >
          <div className="flex items-center justify-between">
            <Mail className="w-4 h-4 text-emerald-300" />
            {unreadDmCount > 0 && (
              <span className="text-xs font-mono font-bold text-emerald-300">{unreadDmCount}</span>
            )}
          </div>
          <p className="mt-2 text-xs font-semibold text-white">Direct Chats</p>
        </button>
      </div>

      {/* Main Content */}
      {section !== 'messages' ? (
        <div className="rounded-3xl bg-white/[0.04] border border-white/10 divide-y divide-white/10">
          {filteredNotifications.length === 0 ? (
            <div className="p-10 text-center text-xs text-purple-200/70">
              No notifications yet. Follows, gifts, and room invitations appear here in real time.
            </div>
          ) : (
            filteredNotifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => void markNotifRead(n)}
                className={`w-full px-4 py-3.5 flex items-start gap-3 text-left hover:bg-white/[0.04] transition-colors ${
                  !n.read ? 'bg-purple-500/10' : ''
                }`}
              >
                <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center shrink-0">
                  {n.type === 'gift' ? (
                    <Gift className="w-4 h-4 text-amber-300" />
                  ) : n.type === 'follow' ? (
                    <UserPlus className="w-4 h-4 text-pink-300" />
                  ) : (
                    <Bell className="w-4 h-4 text-blue-300" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-white truncate">{n.title}</p>
                    {!n.read && <span className="text-[10px] font-semibold text-pink-300">New</span>}
                  </div>
                  <p className="text-xs text-purple-200/80 mt-0.5">{n.body}</p>
                </div>
              </button>
            ))
          )}
        </div>
      ) : (
        <div className="grid md:grid-cols-5 gap-4">
          {/* Conversations & Creators */}
          <div className="md:col-span-2 rounded-3xl bg-white/[0.04] border border-white/10 p-3 space-y-2">
            <p className="px-2 py-1 text-xs font-semibold text-purple-200/80">Conversations</p>
            {conversationList.map((c) => (
              <button
                key={c.peerId}
                type="button"
                onClick={() => setActivePeerId(c.peerId)}
                className={`w-full p-2.5 rounded-2xl flex items-center justify-between gap-2 text-left transition-colors ${
                  activePeerId === c.peerId ? 'bg-pink-500/20 border border-pink-400/40' : 'hover:bg-white/[0.06]'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{c.peerName}</p>
                  <p className="text-[11px] text-purple-200/70 truncate">{c.lastText}</p>
                </div>
                {c.unread > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-pink-500 text-[10px] font-mono text-white">
                    {c.unread}
                  </span>
                )}
              </button>
            ))}

            <p className="px-2 pt-3 pb-1 text-xs font-semibold text-purple-200/80">Start New Chat</p>
            <div className="max-h-48 overflow-y-auto space-y-1">
              {users
                .filter((u) => !blockedSet.has(u.uid))
                .map((u) => (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => setActivePeerId(u.uid)}
                    className="w-full px-2.5 py-2 rounded-xl hover:bg-white/[0.06] flex items-center justify-between text-left"
                  >
                    <span className="text-xs text-white truncate">{u.username}</span>
                    <span className="text-[10px] font-mono text-purple-300/70">ID {u.xeqiId}</span>
                  </button>
                ))}
            </div>
          </div>

          {/* Active Chat Thread */}
          <div className="md:col-span-3 rounded-3xl bg-white/[0.04] border border-white/10 flex flex-col min-h-[360px]">
            {!activePeerId ? (
              <div className="flex-1 flex items-center justify-center p-6 text-xs text-purple-200/70">
                Select a conversation or creator to start messaging.
              </div>
            ) : (
              <>
                <div className="px-4 py-3 border-b border-white/10 text-xs font-semibold text-white">
                  Chat with {users.find((u) => u.uid === activePeerId)?.username || 'Creator'}
                </div>
                <div className="flex-1 p-4 space-y-2.5 overflow-y-auto max-h-80">
                  {activeThread.map((m) => {
                    const isMine = m.senderId === firebaseUser?.uid;
                    return (
                      <div key={m.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-xs ${
                            isMine
                              ? 'bg-gradient-to-r from-purple-600 to-pink-500 text-white'
                              : 'bg-white/10 text-purple-50'
                          }`}
                        >
                          {m.text}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <form onSubmit={handleSendDm} className="p-3 border-t border-white/10 flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={1000}
                    value={dmText}
                    onChange={(e) => setDmText(e.target.value)}
                    placeholder="Write a message..."
                    className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-black/30 border border-white/15 text-xs text-white focus:outline-none focus:border-pink-400"
                  />
                  <button
                    type="submit"
                    className="w-11 h-11 rounded-xl bg-pink-500 text-white flex items-center justify-center"
                    aria-label="Send message"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
