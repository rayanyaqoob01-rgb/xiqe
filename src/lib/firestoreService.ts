import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import type { User } from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType, storage } from './firebase';
import {
  DEFAULT_COIN_PACKAGES,
  DEFAULT_GIFTS,
  DEFAULT_STORE_COSMETICS,
  DEFAULT_THEMES,
  DEFAULT_VIP_PLANS,
} from './catalogDefaults';
import {
  BLUEPRINT_LIMITS,
  type GiftItem,
  type PartyRoom,
  type RoomTheme,
  type StoreCosmeticItem,
  type UserProfile,
  type VipPlanConfig,
} from '../types/xeqi';

export function sanitizeText(value: string, maxLen: number): string {
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

export function generateId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function generateNumericXeqiId(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  const base = 10000000 + (hash % 89999999);
  return String(base);
}

const inFlightUserInit = new Map<string, Promise<void>>();

export async function ensureUserDocuments(
  user: User,
  overrides?: { username?: string; country?: string; countryCode?: string }
): Promise<void> {
  const uid = user.uid;
  const existingPromise = inFlightUserInit.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async () => {
    const userRef = doc(db, 'users', uid);
    const profileRef = doc(db, 'profiles', uid);
    const walletRef = doc(db, 'coinWallets', uid);
    const vipRef = doc(db, 'vipMemberships', uid);

    try {
      const [userSnap, profileSnap, walletSnap, vipSnap] = await Promise.all([
        getDoc(userRef),
        getDoc(profileRef),
        getDoc(walletRef),
        getDoc(vipRef),
      ]);

      const batch = writeBatch(db);
      let hasWrites = false;

      if (!userSnap.exists()) {
        const payload: Record<string, unknown> = {
          uid,
          role: 'user',
          status: 'active',
          ageVerified: true,
          privacySettings: {
            showOnlineStatus: true,
            allowDMs: true,
            allowRoomInvites: true,
          },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (user.email) payload.email = user.email.slice(0, 200);
        if (user.phoneNumber) payload.phone = user.phoneNumber.slice(0, 32);
        batch.set(userRef, payload);
        hasWrites = true;
      }

      if (!profileSnap.exists()) {
        const fallbackName =
          overrides?.username ||
          user.displayName ||
          (user.email ? user.email.split('@')[0] : 'Creator');
        const cleanName = sanitizeText(fallbackName, BLUEPRINT_LIMITS.USERNAME_MAX) || 'Creator';
        const payload: Record<string, unknown> = {
          uid,
          xeqiId: generateNumericXeqiId(uid),
          username: cleanName.length >= 2 ? cleanName : `${cleanName}01`,
          bio: 'Live creator on XEQI LIVE.',
          avatarUrl: user.photoURL ? user.photoURL.slice(0, 512) : '',
          coverUrl: '',
          country: overrides?.country || 'Global',
          countryCode: overrides?.countryCode || 'ALL',
          level: 1,
          xp: 0,
          vipTier: 'none',
          activeFrameId: '',
          activeEntryEffectId: '',
          followersCount: 0,
          followingCount: 0,
          likesCount: 0,
          isOnline: true,
          lastActiveAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        batch.set(profileRef, payload);
        hasWrites = true;
      }

      if (!walletSnap.exists()) {
        batch.set(walletRef, {
          userId: uid,
          coins: 0,
          earnedDiamonds: 0,
          totalSpent: 0,
          totalPurchased: 0,
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      }

      if (!vipSnap.exists()) {
        batch.set(vipRef, {
          userId: uid,
          tier: 'none',
          planId: 'free',
          status: 'active',
          updatedAt: serverTimestamp(),
        });
        hasWrites = true;
      }

      if (hasWrites) {
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  })().finally(() => {
    inFlightUserInit.delete(uid);
  });

  inFlightUserInit.set(uid, run);
  return run;
}

export async function ensureUserProfileExists(user: User): Promise<UserProfile> {
  await ensureUserDocuments(user);
  const snap = await getDoc(doc(db, 'profiles', user.uid));
  if (!snap.exists()) {
    throw new Error('User profile could not be loaded. Please sign out and sign back in.');
  }
  return snap.data() as UserProfile;
}

export async function initializeAdminCatalog(adminUid: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const gift of DEFAULT_GIFTS) {
      batch.set(doc(db, 'gifts', gift.id), {
        ...gift,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const theme of DEFAULT_THEMES) {
      batch.set(doc(db, 'themes', theme.id), {
        ...theme,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'adminSettings', 'global'), {
      id: 'global',
      vipPlans: DEFAULT_VIP_PLANS,
      coinPackages: DEFAULT_COIN_PACKAGES,
      storeItems: DEFAULT_STORE_COSMETICS,
      appConfig: {
        maintenanceMode: false,
        allowNewRooms: true,
        receiverShareRate: 0.7,
      },
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'gifts');
  }
}

export async function uploadProfileAsset(
  uid: string,
  assetType: 'avatar' | 'cover',
  file: File
): Promise<string> {
  const safeExt = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const storageRef = ref(storage, `users/${uid}/${assetType}/${Date.now()}.${safeExt}`);
  await uploadBytes(storageRef, file, { contentType: file.type });
  const url = await getDownloadURL(storageRef);

  const profileRef = doc(db, 'profiles', uid);
  try {
    await updateDoc(profileRef, {
      [assetType === 'avatar' ? 'avatarUrl' : 'coverUrl']: url.slice(0, 512),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `profiles/${uid}`);
  }
  return url;
}

export async function updateProfileInfo(
  uid: string,
  updates: Partial<Pick<UserProfile, 'username' | 'bio' | 'country' | 'countryCode' | 'activeFrameId' | 'activeEntryEffectId' | 'isOnline'>>
): Promise<void> {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof updates.username === 'string') {
    const u = sanitizeText(updates.username, BLUEPRINT_LIMITS.USERNAME_MAX);
    if (u.length < BLUEPRINT_LIMITS.USERNAME_MIN) throw new Error('Username must be at least 2 characters.');
    clean.username = u;
  }
  if (typeof updates.bio === 'string') {
    clean.bio = sanitizeText(updates.bio, BLUEPRINT_LIMITS.BIO_MAX);
  }
  if (typeof updates.country === 'string') clean.country = sanitizeText(updates.country, 64);
  if (typeof updates.countryCode === 'string') clean.countryCode = sanitizeText(updates.countryCode, 8);
  if (typeof updates.activeFrameId === 'string') clean.activeFrameId = updates.activeFrameId.slice(0, 64);
  if (typeof updates.activeEntryEffectId === 'string') clean.activeEntryEffectId = updates.activeEntryEffectId.slice(0, 64);
  if (typeof updates.isOnline === 'boolean') {
    clean.isOnline = updates.isOnline;
    clean.lastActiveAt = serverTimestamp();
  }

  try {
    await updateDoc(doc(db, 'profiles', uid), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `profiles/${uid}`);
  }
}

export async function createLiveRoom(params: {
  host: UserProfile;
  title: string;
  category: string;
  country: string;
  countryCode: string;
  themeId: string;
}): Promise<{ roomId: string; channelName: string }> {
  const current = auth.currentUser;
  if (!current || current.uid !== params.host.uid) {
    throw new Error('Authentication session mismatch. Please sign in again.');
  }
  const profileSnap = await getDoc(doc(db, 'profiles', current.uid));
  if (!profileSnap.exists()) {
    throw new Error('Your creator profile is not initialized yet. Please wait a moment and try again.');
  }
  const liveProfile = profileSnap.data() as UserProfile;

  const roomId = generateId('live');
  const channelName = `live_${roomId}`.slice(0, 64);
  const cleanTitle = sanitizeText(params.title, BLUEPRINT_LIMITS.ROOM_TITLE_MAX);
  if (cleanTitle.length < BLUEPRINT_LIMITS.ROOM_TITLE_MIN) {
    throw new Error('Room title must be at least 2 characters.');
  }
  const cleanHostName = sanitizeText(liveProfile.username || 'Creator', 64) || 'Creator';
  const cleanAvatar = (liveProfile.avatarUrl || '').slice(0, 512);
  const cleanCover = (liveProfile.coverUrl || liveProfile.avatarUrl || '').slice(0, 512);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'liveRooms', roomId), {
      id: roomId,
      hostId: current.uid,
      hostName: cleanHostName,
      hostAvatar: cleanAvatar,
      hostLevel: Math.max(1, Number(liveProfile.level || 1)),
      hostVipTier: liveProfile.vipTier || 'none',
      title: cleanTitle,
      category: sanitizeText(params.category, 32) || 'Chatting',
      country: sanitizeText(params.country, 64) || 'Global',
      countryCode: sanitizeText(params.countryCode, 8) || 'ALL',
      channelName,
      themeId: params.themeId.slice(0, 64) || 'theme_purple_aurora',
      coverUrl: cleanCover,
      status: 'live',
      viewerCount: 1,
      likesCount: 0,
      giftTotalCoins: 0,
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'liveRooms', roomId, 'participants', current.uid), {
      userId: current.uid,
      roomId,
      username: cleanHostName,
      avatarUrl: cleanAvatar,
      role: 'host',
      joinedAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });
    await batch.commit();
    return { roomId, channelName };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `liveRooms/${roomId}`);
  }
}

export async function joinLiveRoomRecord(roomId: string, user: UserProfile, isHost: boolean): Promise<void> {
  try {
    const partRef = doc(db, 'liveRooms', roomId, 'participants', user.uid);
    const existing = await getDoc(partRef);
    const existingData = existing.exists() ? existing.data() : null;
    const cleanName = sanitizeText(user.username || 'Viewer', 64) || 'Viewer';
    const cleanAvatar = (user.avatarUrl || '').slice(0, 512);
    const batch = writeBatch(db);
    batch.set(partRef, {
      userId: user.uid,
      roomId,
      username: cleanName,
      avatarUrl: cleanAvatar,
      role: isHost ? 'host' : 'audience',
      joinedAt: existingData?.joinedAt || serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });
    if (!existing.exists() && !isHost) {
      batch.update(doc(db, 'liveRooms', roomId), {
        viewerCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      const joinCommentId = generateId('msg');
      batch.set(doc(db, 'liveRooms', roomId, 'comments', joinCommentId), {
        id: joinCommentId,
        roomId,
        userId: user.uid,
        username: cleanName,
        userAvatar: cleanAvatar,
        userLevel: Math.max(1, Number(user.level || 1)),
        vipTier: user.vipTier || 'none',
        type: 'join',
        text: `${cleanName} joined the live room`.slice(0, 300),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `liveRooms/${roomId}`);
  }
}

export async function leaveLiveRoomRecord(roomId: string, uid: string, isHost: boolean): Promise<void> {
  try {
    const partRef = doc(db, 'liveRooms', roomId, 'participants', uid);
    const roomRef = doc(db, 'liveRooms', roomId);
    const [snap, roomSnap] = await Promise.all([getDoc(partRef), getDoc(roomRef)]);
    if (!snap.exists() || isHost) return;
    const batch = writeBatch(db);
    batch.delete(partRef);
    if (roomSnap.exists() && roomSnap.data().status === 'live' && Number(roomSnap.data().viewerCount || 0) > 0) {
      batch.update(roomRef, {
        viewerCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch {
    // Non-fatal on room exit
  }
}

export async function endLiveRoom(roomId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'liveRooms', roomId), {
      status: 'ended',
      endedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `liveRooms/${roomId}`);
  }
}

export async function postLiveComment(
  roomId: string,
  user: UserProfile,
  text: string
): Promise<void> {
  const clean = sanitizeText(text, BLUEPRINT_LIMITS.COMMENT_MAX);
  if (!clean) return;
  const commentId = generateId('cmt');
  try {
    await setDoc(doc(db, 'liveRooms', roomId, 'comments', commentId), {
      id: commentId,
      roomId,
      userId: user.uid,
      username: user.username,
      userAvatar: user.avatarUrl || '',
      userLevel: user.level || 1,
      vipTier: user.vipTier || 'none',
      type: 'chat',
      text: clean,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `liveRooms/${roomId}/comments/${commentId}`);
  }
}

export async function likeLiveRoom(roomId: string, hostId: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'liveRooms', roomId), {
      likesCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'profiles', hostId), {
      likesCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `liveRooms/${roomId}`);
  }
}

export async function createPartyRoom(params: {
  owner: UserProfile;
  name: string;
  category: string;
  country: string;
  countryCode: string;
  themeId: string;
  maxSeats?: number;
  micMode?: PartyRoom['micMode'];
}): Promise<{ roomId: string; channelName: string }> {
  const current = auth.currentUser;
  if (!current || current.uid !== params.owner.uid) {
    throw new Error('Authentication session mismatch. Please sign in again.');
  }
  const profileSnap = await getDoc(doc(db, 'profiles', current.uid));
  if (!profileSnap.exists()) {
    throw new Error('Your creator profile is not initialized yet. Please wait a moment and try again.');
  }
  const ownerProfile = profileSnap.data() as UserProfile;

  const roomId = generateId('party');
  const channelName = `party_${roomId}`.slice(0, 64);
  const cleanName = sanitizeText(params.name, BLUEPRINT_LIMITS.ROOM_TITLE_MAX);
  if (cleanName.length < BLUEPRINT_LIMITS.ROOM_TITLE_MIN) {
    throw new Error('Party room name must be at least 2 characters.');
  }
  const seatsCount = Math.min(8, Math.max(4, params.maxSeats || 8));
  const cleanOwnerName = sanitizeText(ownerProfile.username || 'Host', 64) || 'Host';
  const cleanOwnerAvatar = (ownerProfile.avatarUrl || '').slice(0, 512);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'partyRooms', roomId), {
      id: roomId,
      ownerId: current.uid,
      ownerName: cleanOwnerName,
      ownerAvatar: cleanOwnerAvatar,
      name: cleanName,
      category: sanitizeText(params.category, 32) || 'Chatting',
      country: sanitizeText(params.country, 64) || 'Global',
      countryCode: sanitizeText(params.countryCode, 8) || 'ALL',
      channelName,
      themeId: params.themeId.slice(0, 64) || 'theme_purple_aurora',
      status: 'active',
      memberCount: 1,
      maxSeats: seatsCount,
      micMode: params.micMode || 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (let i = 0; i < seatsCount; i++) {
      const isHostSeat = i === 0;
      batch.set(doc(db, 'partyRooms', roomId, 'seats', String(i)), {
        seatIndex: i,
        roomId,
        occupantId: isHostSeat ? current.uid : '',
        occupantName: isHostSeat ? cleanOwnerName : '',
        occupantAvatar: isHostSeat ? cleanOwnerAvatar : '',
        isMuted: false,
        isLocked: false,
        micGranted: isHostSeat,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'partyRooms', roomId, 'participants', current.uid), {
      userId: current.uid,
      roomId,
      username: cleanOwnerName,
      avatarUrl: cleanOwnerAvatar,
      role: 'owner',
      joinedAt: serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });

    await batch.commit();
    return { roomId, channelName };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `partyRooms/${roomId}`);
  }
}

export async function joinPartyRoomRecord(roomId: string, user: UserProfile, isOwner: boolean): Promise<void> {
  try {
    const partRef = doc(db, 'partyRooms', roomId, 'participants', user.uid);
    const existing = await getDoc(partRef);
    const existingData = existing.exists() ? existing.data() : null;
    const cleanName = sanitizeText(user.username || 'Member', 64) || 'Member';
    const cleanAvatar = (user.avatarUrl || '').slice(0, 512);
    const batch = writeBatch(db);
    batch.set(partRef, {
      userId: user.uid,
      roomId,
      username: cleanName,
      avatarUrl: cleanAvatar,
      role: isOwner ? 'owner' : 'listener',
      joinedAt: existingData?.joinedAt || serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });
    if (!existing.exists() && !isOwner) {
      batch.update(doc(db, 'partyRooms', roomId), {
        memberCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `partyRooms/${roomId}`);
  }
}

export async function leavePartyRoomRecord(roomId: string, uid: string, isOwner: boolean): Promise<void> {
  try {
    const partRef = doc(db, 'partyRooms', roomId, 'participants', uid);
    const roomRef = doc(db, 'partyRooms', roomId);
    const [snap, roomSnap] = await Promise.all([getDoc(partRef), getDoc(roomRef)]);
    if (!snap.exists() || isOwner) return;

    const batch = writeBatch(db);
    batch.delete(partRef);

    if (roomSnap.exists() && roomSnap.data().status === 'active') {
      const seatsSnap = await getDocs(
        query(collection(db, 'partyRooms', roomId, 'seats'), where('occupantId', '==', uid), limit(2))
      );
      seatsSnap.forEach((s) => {
        batch.update(s.ref, {
          occupantId: '',
          occupantName: '',
          occupantAvatar: '',
          isMuted: false,
          micGranted: false,
          updatedAt: serverTimestamp(),
        });
      });
      if (Number(roomSnap.data().memberCount || 0) > 0) {
        batch.update(roomRef, {
          memberCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch {
    // Non-fatal on exit
  }
}

export async function postPartyMessage(roomId: string, user: UserProfile, text: string): Promise<void> {
  const clean = sanitizeText(text, BLUEPRINT_LIMITS.COMMENT_MAX);
  if (!clean) return;
  const msgId = generateId('pmsg');
  try {
    await setDoc(doc(db, 'partyRooms', roomId, 'messages', msgId), {
      id: msgId,
      roomId,
      userId: user.uid,
      username: user.username,
      userAvatar: user.avatarUrl || '',
      userLevel: user.level || 1,
      vipTier: user.vipTier || 'none',
      type: 'chat',
      text: clean,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `partyRooms/${roomId}/messages/${msgId}`);
  }
}

export async function sendGiftAtomic(params: {
  sender: UserProfile;
  receiverId: string;
  receiverName: string;
  roomId: string;
  roomType: 'live' | 'party' | 'profile';
  gift: GiftItem;
  quantity: number;
}): Promise<{ txId: string; totalCoins: number }> {
  const qty = Math.max(1, Math.min(999, Math.floor(params.quantity)));
  if (params.sender.uid === params.receiverId) {
    throw new Error('You cannot send a gift to yourself.');
  }

  const txId = generateId('gtx');
  const senderCoinTxId = generateId('ctx');
  const receiverCoinTxId = generateId('ctx');
  const notifId = generateId('ntf');
  const commentId = generateId('gmsg');

  try {
    const result = await runTransaction(db, async (tx) => {
      const giftRef = doc(db, 'gifts', params.gift.id);
      const senderWalletRef = doc(db, 'coinWallets', params.sender.uid);
      const receiverWalletRef = doc(db, 'coinWallets', params.receiverId);

      const [giftSnap, senderWalletSnap, receiverWalletSnap] = await Promise.all([
        tx.get(giftRef),
        tx.get(senderWalletRef),
        tx.get(receiverWalletRef),
      ]);

      if (!giftSnap.exists() || !giftSnap.data().isActive) {
        throw new Error('Selected gift is currently unavailable.');
      }

      const unitPrice = Number(giftSnap.data().price);
      const totalCoins = unitPrice * qty;
      const receiverEarnedCoins = Math.floor(totalCoins * 0.7);

      const senderCoins = Number(senderWalletSnap.data()?.coins || 0);
      if (senderCoins < totalCoins) {
        throw new Error(`Insufficient coins. Need ${totalCoins.toLocaleString()} coins.`);
      }

      const newSenderBalance = senderCoins - totalCoins;

      tx.set(doc(db, 'giftTransactions', txId), {
        id: txId,
        senderId: params.sender.uid,
        senderName: params.sender.username,
        receiverId: params.receiverId,
        receiverName: params.receiverName,
        roomId: params.roomId,
        roomType: params.roomType,
        giftId: params.gift.id,
        giftName: params.gift.name,
        unitPrice,
        quantity: qty,
        totalCoins,
        receiverEarnedCoins,
        createdAt: serverTimestamp(),
      });

      tx.update(senderWalletRef, {
        coins: newSenderBalance,
        totalSpent: Number(senderWalletSnap.data()?.totalSpent || 0) + totalCoins,
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'coinTransactions', senderCoinTxId), {
        id: senderCoinTxId,
        userId: params.sender.uid,
        type: 'gift_sent',
        amount: -totalCoins,
        balanceAfter: newSenderBalance,
        referenceId: txId,
        description: `Sent ${qty}x ${params.gift.name} to ${params.receiverName}`,
        createdAt: serverTimestamp(),
      });

      if (receiverWalletSnap.exists()) {
        const currentDiamonds = Number(receiverWalletSnap.data()?.earnedDiamonds || 0);
        tx.update(receiverWalletRef, {
          earnedDiamonds: currentDiamonds + receiverEarnedCoins,
          lastTxId: txId,
          updatedAt: serverTimestamp(),
        });

        tx.set(doc(db, 'coinTransactions', receiverCoinTxId), {
          id: receiverCoinTxId,
          userId: params.receiverId,
          type: 'gift_received',
          amount: receiverEarnedCoins,
          balanceAfter: currentDiamonds + receiverEarnedCoins,
          referenceId: txId,
          description: `Received ${qty}x ${params.gift.name} from ${params.sender.username}`,
          createdAt: serverTimestamp(),
        });
      }

      if (params.roomType === 'live') {
        tx.update(doc(db, 'liveRooms', params.roomId), {
          giftTotalCoins: increment(totalCoins),
          lastGiftTxId: txId,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'liveRooms', params.roomId, 'comments', commentId), {
          id: commentId,
          roomId: params.roomId,
          userId: params.sender.uid,
          username: params.sender.username,
          userAvatar: params.sender.avatarUrl || '',
          userLevel: params.sender.level || 1,
          vipTier: params.sender.vipTier || 'none',
          type: 'gift',
          text: `sent ${qty}x ${params.gift.name} (${totalCoins.toLocaleString()} coins)`,
          giftId: params.gift.id,
          giftName: params.gift.name,
          giftQuantity: qty,
          createdAt: serverTimestamp(),
        });
      } else if (params.roomType === 'party') {
        tx.set(doc(db, 'partyRooms', params.roomId, 'messages', commentId), {
          id: commentId,
          roomId: params.roomId,
          userId: params.sender.uid,
          username: params.sender.username,
          userAvatar: params.sender.avatarUrl || '',
          userLevel: params.sender.level || 1,
          vipTier: params.sender.vipTier || 'none',
          type: 'gift',
          text: `sent ${qty}x ${params.gift.name} to ${params.receiverName}`,
          giftId: params.gift.id,
          giftName: params.gift.name,
          giftQuantity: qty,
          createdAt: serverTimestamp(),
        });
      }

      tx.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: params.receiverId,
        actorId: params.sender.uid,
        actorName: params.sender.username,
        actorAvatar: params.sender.avatarUrl || '',
        type: 'gift',
        title: 'Gift Received',
        body: `${params.sender.username} sent you ${qty}x ${params.gift.name}!`,
        targetRoomId: params.roomId,
        targetRoomType: params.roomType === 'profile' ? 'live' : params.roomType,
        read: false,
        createdAt: serverTimestamp(),
      });

      return { txId, totalCoins };
    });

    return result;
  } catch (err) {
    if (err instanceof Error && err.message.includes('Insufficient coins')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `giftTransactions/${txId}`);
  }
}

export async function purchaseCosmeticAtomic(params: {
  uid: string;
  item: StoreCosmeticItem | { id: string; itemType: 'theme'; name: string; coinPrice: number };
}): Promise<void> {
  const txId = generateId('stx');
  const invId = `${params.item.itemType}_${params.item.id}`;
  try {
    await runTransaction(db, async (tx) => {
      const walletRef = doc(db, 'coinWallets', params.uid);
      const walletSnap = await tx.get(walletRef);
      const currentCoins = Number(walletSnap.data()?.coins || 0);
      if (currentCoins < params.item.coinPrice) {
        throw new Error(`Insufficient coins. Need ${params.item.coinPrice.toLocaleString()} coins.`);
      }
      const nextCoins = currentCoins - params.item.coinPrice;

      tx.set(doc(db, 'coinTransactions', txId), {
        id: txId,
        userId: params.uid,
        type: 'store_purchase',
        amount: -params.item.coinPrice,
        balanceAfter: nextCoins,
        referenceId: invId,
        description: `Purchased ${params.item.name}`,
        createdAt: serverTimestamp(),
      });

      tx.update(walletRef, {
        coins: nextCoins,
        totalSpent: Number(walletSnap.data()?.totalSpent || 0) + params.item.coinPrice,
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'userInventory', params.uid, 'items', invId), {
        id: invId,
        userId: params.uid,
        itemType: params.item.itemType,
        itemId: params.item.id,
        itemName: params.item.name,
        txId,
        purchasedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('Insufficient coins')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `userInventory/${params.uid}/items/${invId}`);
  }
}

export async function purchaseVipWithCoinsAtomic(uid: string, plan: VipPlanConfig): Promise<void> {
  const txId = generateId('vtx');
  try {
    await runTransaction(db, async (tx) => {
      const walletRef = doc(db, 'coinWallets', uid);
      const walletSnap = await tx.get(walletRef);
      const currentCoins = Number(walletSnap.data()?.coins || 0);
      if (currentCoins < plan.coinPrice) {
        throw new Error(`Insufficient coins. ${plan.name} requires ${plan.coinPrice.toLocaleString()} coins.`);
      }
      const nextCoins = currentCoins - plan.coinPrice;
      const expiresDate = new Date(Date.now() + plan.durationDays * 86_400_000);

      tx.set(doc(db, 'coinTransactions', txId), {
        id: txId,
        userId: uid,
        type: 'vip_purchase',
        amount: -plan.coinPrice,
        balanceAfter: nextCoins,
        referenceId: plan.id,
        description: `Activated ${plan.name}`,
        createdAt: serverTimestamp(),
      });

      tx.update(walletRef, {
        coins: nextCoins,
        totalSpent: Number(walletSnap.data()?.totalSpent || 0) + plan.coinPrice,
        lastTxId: txId,
        updatedAt: serverTimestamp(),
      });

      tx.update(doc(db, 'vipMemberships', uid), {
        userId: uid,
        tier: plan.tier,
        planId: plan.id,
        status: 'active',
        planTxId: txId,
        startedAt: serverTimestamp(),
        expiresAt: Timestamp.fromDate(expiresDate),
        updatedAt: serverTimestamp(),
      });

      tx.update(doc(db, 'profiles', uid), {
        vipTier: plan.tier,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('Insufficient coins')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `vipMemberships/${uid}`);
  }
}

export async function toggleFollowUser(
  currentUser: UserProfile,
  targetUser: { uid: string; username: string },
  currentlyFollowing: boolean
): Promise<void> {
  if (currentUser.uid === targetUser.uid) return;
  try {
    const followerDoc = doc(db, 'profiles', targetUser.uid, 'followers', currentUser.uid);
    const followingDoc = doc(db, 'profiles', currentUser.uid, 'following', targetUser.uid);
    const batch = writeBatch(db);

    if (currentlyFollowing) {
      batch.delete(followerDoc);
      batch.delete(followingDoc);
      batch.update(doc(db, 'profiles', targetUser.uid), {
        followersCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'profiles', currentUser.uid), {
        followingCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(followerDoc, {
        followerId: currentUser.uid,
        targetId: targetUser.uid,
        followerName: currentUser.username,
        targetName: targetUser.username,
        createdAt: serverTimestamp(),
      });
      batch.set(followingDoc, {
        followerId: currentUser.uid,
        targetId: targetUser.uid,
        followerName: currentUser.username,
        targetName: targetUser.username,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'profiles', targetUser.uid), {
        followersCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'profiles', currentUser.uid), {
        followingCount: increment(1),
        updatedAt: serverTimestamp(),
      });

      const notifId = generateId('fntf');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: targetUser.uid,
        actorId: currentUser.uid,
        actorName: currentUser.username,
        actorAvatar: currentUser.avatarUrl || '',
        type: 'follow',
        title: 'New Follower',
        body: `${currentUser.username} started following you.`,
        read: false,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `profiles/${targetUser.uid}/followers`);
  }
}

export async function blockUserAccount(blockerUid: string, targetUid: string, targetUsername: string): Promise<void> {
  try {
    await setDoc(doc(db, 'users', blockerUid, 'blocked', targetUid), {
      blockerId: blockerUid,
      blockedUserId: targetUid,
      blockedUsername: targetUsername.slice(0, 64),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${blockerUid}/blocked/${targetUid}`);
  }
}

export async function unblockUserAccount(blockerUid: string, targetUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', blockerUid, 'blocked', targetUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${blockerUid}/blocked/${targetUid}`);
  }
}

export async function submitModerationReport(params: {
  reporterId: string;
  targetType: 'user' | 'liveRoom' | 'partyRoom' | 'message';
  targetUserId?: string;
  targetRoomId?: string;
  reason: string;
  details?: string;
}): Promise<void> {
  const reportId = generateId('rep');
  try {
    await setDoc(doc(db, 'reports', reportId), {
      id: reportId,
      reporterId: params.reporterId,
      targetType: params.targetType,
      targetUserId: params.targetUserId || '',
      targetRoomId: params.targetRoomId || '',
      reason: sanitizeText(params.reason, BLUEPRINT_LIMITS.REPORT_REASON_MAX),
      details: sanitizeText(params.details || '', BLUEPRINT_LIMITS.REPORT_DETAILS_MAX),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reports/${reportId}`);
  }
}

export async function sendDirectMessage(params: {
  sender: UserProfile;
  receiverId: string;
  text: string;
}): Promise<void> {
  const clean = sanitizeText(params.text, BLUEPRINT_LIMITS.DM_MAX);
  if (!clean) return;
  const msgId = generateId('dm');
  try {
    await setDoc(doc(db, 'messages', msgId), {
      id: msgId,
      senderId: params.sender.uid,
      receiverId: params.receiverId,
      participantIds: [params.sender.uid, params.receiverId],
      senderName: params.sender.username,
      senderAvatar: params.sender.avatarUrl || '',
      text: clean,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `messages/${msgId}`);
  }
}

export async function sendRoomInvitation(params: {
  sender: UserProfile;
  recipientId: string;
  roomId: string;
  roomName: string;
  roomType: 'live' | 'party';
}): Promise<void> {
  const notifId = generateId('inv');
  try {
    await setDoc(doc(db, 'notifications', notifId), {
      id: notifId,
      userId: params.recipientId,
      actorId: params.sender.uid,
      actorName: params.sender.username,
      actorAvatar: params.sender.avatarUrl || '',
      type: params.roomType === 'live' ? 'live_invite' : 'party_invite',
      title: params.roomType === 'live' ? 'Live Stream Invitation' : 'Party Room Invitation',
      body: `${params.sender.username} invited you to join "${params.roomName}"`,
      targetRoomId: params.roomId,
      targetRoomType: params.roomType,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notifications/${notifId}`);
  }
}

export async function applyRoomTheme(
  roomType: 'live' | 'party',
  roomId: string,
  theme: RoomTheme
): Promise<void> {
  const colName = roomType === 'live' ? 'liveRooms' : 'partyRooms';
  try {
    await updateDoc(doc(db, colName, roomId), {
      themeId: theme.id,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${colName}/${roomId}`);
  }
}
