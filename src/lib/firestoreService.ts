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
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { reload, type User } from 'firebase/auth';
import { auth, db, getAuthIdToken, handleFirestoreError, OperationType, storage } from './firebase';
import { getApiUrl, parseApiJson } from './api';
import {
  DEFAULT_COIN_PACKAGES,
  DEFAULT_GIFTS,
  DEFAULT_STORE_COSMETICS,
  DEFAULT_THEMES,
  DEFAULT_VIP_PLANS,
} from './catalogDefaults';
import {
  BLUEPRINT_LIMITS,
  type AdminActionReceipt,
  type CallSession,
  type CallType,
  type CinemaState,
  type GiftItem,
  type HostApplication,
  type LiveRoom,
  type PartyRoom,
  type PartySeat,
  type RoomTheme,
  type SeatRequest,
  type StoreCosmeticItem,
  type UserProfile,
  type VipPlanConfig,
  type WallMediaItem,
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
    const pointWalletRef = doc(db, 'pointWallets', uid);
    const vipRef = doc(db, 'vipMemberships', uid);

    try {
      const [userSnap, profileSnap, walletSnap, pointWalletSnap, vipSnap] = await Promise.all([
        getDoc(userRef),
        getDoc(profileRef),
        getDoc(walletRef),
        getDoc(pointWalletRef),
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
            allowCalls: true,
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
          wealthLevel: 1,
          wealthXp: 0,
          charmLevel: 1,
          charmXp: 0,
          totalScore: 0,
          isTopGifter: false,
          isHost: false,
          hostVerified: false,
          vipTier: 'none',
          activeFrameId: '',
          activeEntryEffectId: '',
          followersCount: 0,
          followingCount: 0,
          likesCount: 0,
          visitorsCount: 0,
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

      if (!pointWalletSnap.exists()) {
        batch.set(pointWalletRef, {
          userId: uid,
          points: 0,
          totalEarned: 0,
          totalSpent: 0,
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
  if (!current.emailVerified && !current.phoneNumber) {
    await reload(current);
    if (!current.emailVerified && !current.phoneNumber) {
      throw new Error('Please verify your email or phone number before starting a live broadcast.');
    }
    await current.getIdToken(true);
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
    const roomRef = doc(db, 'liveRooms', roomId);
    const kickedRef = doc(db, 'liveRooms', roomId, 'kicked', user.uid);
    const modRef = doc(db, 'liveRooms', roomId, 'moderators', user.uid);
    const partRef = doc(db, 'liveRooms', roomId, 'participants', user.uid);

    const [roomSnap, kickedSnap, modSnap, existing] = await Promise.all([
      getDoc(roomRef),
      getDoc(kickedRef),
      getDoc(modRef),
      getDoc(partRef),
    ]);

    if (!roomSnap.exists() || roomSnap.data().status !== 'live') {
      throw new Error('This live stream has ended.');
    }
    if (kickedSnap.exists()) {
      throw new Error('You have been removed from this live room by the host or a moderator.');
    }
    if (roomSnap.data().isLocked && !isHost && !modSnap.exists()) {
      throw new Error('This live room is currently locked by the host.');
    }

    const existingData = existing.exists() ? existing.data() : null;
    const cleanName = sanitizeText(user.username || 'Viewer', 64) || 'Viewer';
    const cleanAvatar = (user.avatarUrl || '').slice(0, 512);
    const batch = writeBatch(db);
    batch.set(partRef, {
      userId: user.uid,
      roomId,
      username: cleanName,
      avatarUrl: cleanAvatar,
      role: isHost ? 'host' : modSnap.exists() ? 'moderator' : 'audience',
      joinedAt: existingData?.joinedAt || serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });
    if (!existing.exists() && !isHost) {
      batch.update(roomRef, {
        viewerCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      const joinCommentId = generateId('join');
      batch.set(doc(db, 'liveRooms', roomId, 'comments', joinCommentId), {
        id: joinCommentId,
        roomId,
        userId: user.uid,
        username: cleanName,
        userAvatar: cleanAvatar,
        userLevel: Math.max(1, Number(user.level || 1)),
        vipTier: user.vipTier || 'none',
        type: 'join',
        text: `${cleanName} joined the room`.slice(0, 300),
        createdAt: serverTimestamp(),
      });
      const actId = generateId('act');
      batch.set(doc(db, 'liveRooms', roomId, 'activity', actId), {
        id: actId,
        roomId,
        actorId: user.uid,
        actorName: cleanName,
        actorAvatar: cleanAvatar,
        action: 'join',
        detail: `${cleanName} joined the live room`,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('removed') || err.message.includes('locked') || err.message.includes('ended'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `liveRooms/${roomId}`);
  }
}

export async function leaveLiveRoomRecord(
  roomId: string,
  uid: string,
  isHost: boolean,
  username?: string,
  avatarUrl?: string
): Promise<void> {
  try {
    const partRef = doc(db, 'liveRooms', roomId, 'participants', uid);
    const roomRef = doc(db, 'liveRooms', roomId);
    const [snap, roomSnap] = await Promise.all([getDoc(partRef), getDoc(roomRef)]);
    if (!snap.exists() || isHost) return;

    const batch = writeBatch(db);
    const displayName = sanitizeText(username || snap.data()?.username || 'Viewer', 64) || 'Viewer';
    const cleanAvatar = (avatarUrl || snap.data()?.avatarUrl || '').slice(0, 512);

    if (roomSnap.exists() && roomSnap.data().status === 'live') {
      const leaveCommentId = generateId('leave');
      batch.set(doc(db, 'liveRooms', roomId, 'comments', leaveCommentId), {
        id: leaveCommentId,
        roomId,
        userId: uid,
        username: displayName,
        userAvatar: cleanAvatar,
        type: 'leave',
        text: `${displayName} left the room`.slice(0, 300),
        createdAt: serverTimestamp(),
      });
      if (Number(roomSnap.data().viewerCount || 0) > 0) {
        batch.update(roomRef, {
          viewerCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
      }
    }
    batch.delete(partRef);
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
  if (!current.emailVerified && !current.phoneNumber) {
    await reload(current);
    if (!current.emailVerified && !current.phoneNumber) {
      throw new Error('Please verify your email or phone number before creating a party room.');
    }
    await current.getIdToken(true);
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
    const roomRef = doc(db, 'partyRooms', roomId);
    const kickedRef = doc(db, 'partyRooms', roomId, 'kicked', user.uid);
    const modRef = doc(db, 'partyRooms', roomId, 'moderators', user.uid);
    const partRef = doc(db, 'partyRooms', roomId, 'participants', user.uid);

    const [roomSnap, kickedSnap, modSnap, existing] = await Promise.all([
      getDoc(roomRef),
      getDoc(kickedRef),
      getDoc(modRef),
      getDoc(partRef),
    ]);

    if (!roomSnap.exists() || roomSnap.data().status !== 'active') {
      throw new Error('This party room has ended.');
    }
    if (kickedSnap.exists()) {
      throw new Error('You have been removed from this party room.');
    }
    if (roomSnap.data().isLocked && !isOwner && !modSnap.exists()) {
      throw new Error('This party room is locked by the host.');
    }

    const existingData = existing.exists() ? existing.data() : null;
    const cleanName = sanitizeText(user.username || 'Member', 64) || 'Member';
    const cleanAvatar = (user.avatarUrl || '').slice(0, 512);
    const batch = writeBatch(db);
    batch.set(partRef, {
      userId: user.uid,
      roomId,
      username: cleanName,
      avatarUrl: cleanAvatar,
      role: isOwner ? 'owner' : modSnap.exists() ? 'moderator' : 'listener',
      joinedAt: existingData?.joinedAt || serverTimestamp(),
      lastSeenAt: serverTimestamp(),
    });
    if (!existing.exists() && !isOwner) {
      batch.update(roomRef, {
        memberCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      const joinMsgId = generateId('pjoin');
      batch.set(doc(db, 'partyRooms', roomId, 'messages', joinMsgId), {
        id: joinMsgId,
        roomId,
        userId: user.uid,
        username: cleanName,
        userAvatar: cleanAvatar,
        userLevel: Math.max(1, Number(user.level || 1)),
        vipTier: user.vipTier || 'none',
        type: 'join',
        text: `${cleanName} joined the room`.slice(0, 300),
        createdAt: serverTimestamp(),
      });
      const actId = generateId('pact');
      batch.set(doc(db, 'partyRooms', roomId, 'activity', actId), {
        id: actId,
        roomId,
        actorId: user.uid,
        actorName: cleanName,
        actorAvatar: cleanAvatar,
        action: 'join',
        detail: `${cleanName} joined the party room`,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('removed') || err.message.includes('locked') || err.message.includes('ended'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `partyRooms/${roomId}`);
  }
}

export async function leavePartyRoomRecord(
  roomId: string,
  uid: string,
  isOwner: boolean,
  options?: { allowOwnerStepOut?: boolean; username?: string; avatarUrl?: string }
): Promise<void> {
  try {
    const partRef = doc(db, 'partyRooms', roomId, 'participants', uid);
    const roomRef = doc(db, 'partyRooms', roomId);
    const [snap, roomSnap] = await Promise.all([getDoc(partRef), getDoc(roomRef)]);
    if (!snap.exists()) return;
    if (isOwner && !options?.allowOwnerStepOut) return;

    const displayName = sanitizeText(options?.username || snap.data()?.username || 'Member', 64) || 'Member';
    const cleanAvatar = (options?.avatarUrl || snap.data()?.avatarUrl || '').slice(0, 512);
    const batch = writeBatch(db);

    if (roomSnap.exists() && roomSnap.data().status === 'active') {
      const leaveMsgId = generateId('pleave');
      batch.set(doc(db, 'partyRooms', roomId, 'messages', leaveMsgId), {
        id: leaveMsgId,
        roomId,
        userId: uid,
        username: displayName,
        userAvatar: cleanAvatar,
        type: 'leave',
        text: `${displayName} left the room`.slice(0, 300),
        createdAt: serverTimestamp(),
      });

      if (!isOwner) {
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
    }

    batch.delete(partRef);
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

export async function logRoomActivity(params: {
  roomType: 'live' | 'party';
  roomId: string;
  actor: UserProfile;
  action: string;
  detail: string;
}): Promise<void> {
  const col = params.roomType === 'live' ? 'liveRooms' : 'partyRooms';
  const eventId = generateId('act');
  try {
    await setDoc(doc(db, col, params.roomId, 'activity', eventId), {
      id: eventId,
      roomId: params.roomId,
      actorId: params.actor.uid,
      actorName: sanitizeText(params.actor.username, 64) || 'User',
      actorAvatar: (params.actor.avatarUrl || '').slice(0, 512),
      action: sanitizeText(params.action, 48),
      detail: sanitizeText(params.detail, 240),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal audit write
  }
}

export async function postRoomSystemMessage(params: {
  roomType: 'live' | 'party';
  roomId: string;
  actor: UserProfile;
  text: string;
}): Promise<void> {
  const col = params.roomType === 'live' ? 'liveRooms' : 'partyRooms';
  const sub = params.roomType === 'live' ? 'comments' : 'messages';
  const msgId = generateId('sys');
  try {
    await setDoc(doc(db, col, params.roomId, sub, msgId), {
      id: msgId,
      roomId: params.roomId,
      userId: params.actor.uid,
      username: sanitizeText(params.actor.username, 64) || 'Host',
      userAvatar: (params.actor.avatarUrl || '').slice(0, 512),
      type: 'system',
      text: sanitizeText(params.text, BLUEPRINT_LIMITS.COMMENT_MAX),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal system banner
  }
}

export async function updatePartyRoomSettings(
  roomId: string,
  actor: UserProfile,
  updates: Partial<Pick<PartyRoom, 'name' | 'description' | 'announcement' | 'micMode' | 'isLocked' | 'chatEnabled'>>
): Promise<void> {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  const changedLabels: string[] = [];

  if (typeof updates.name === 'string') {
    const cleanName = sanitizeText(updates.name, BLUEPRINT_LIMITS.ROOM_TITLE_MAX);
    if (cleanName.length < BLUEPRINT_LIMITS.ROOM_TITLE_MIN) {
      throw new Error('Room title must be at least 2 characters.');
    }
    clean.name = cleanName;
    changedLabels.push('title');
  }
  if (typeof updates.description === 'string') {
    clean.description = sanitizeText(updates.description, BLUEPRINT_LIMITS.ROOM_DESC_MAX);
    changedLabels.push('description');
  }
  if (typeof updates.announcement === 'string') {
    clean.announcement = sanitizeText(updates.announcement, BLUEPRINT_LIMITS.ANNOUNCEMENT_MAX);
    changedLabels.push('announcement');
  }
  if (updates.micMode) {
    clean.micMode = updates.micMode;
    changedLabels.push(`mic mode (${updates.micMode})`);
  }
  if (typeof updates.isLocked === 'boolean') {
    clean.isLocked = updates.isLocked;
    changedLabels.push(updates.isLocked ? 'locked room' : 'unlocked room');
  }
  if (typeof updates.chatEnabled === 'boolean') {
    clean.chatEnabled = updates.chatEnabled;
    changedLabels.push(updates.chatEnabled ? 'enabled chat' : 'paused chat');
  }

  try {
    await updateDoc(doc(db, 'partyRooms', roomId), clean);
    if (changedLabels.length > 0) {
      await logRoomActivity({
        roomType: 'party',
        roomId,
        actor,
        action: 'room_settings',
        detail: `${actor.username} updated ${changedLabels.join(', ')}`,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `partyRooms/${roomId}`);
  }
}

export async function updateLiveRoomSettings(
  roomId: string,
  actor: UserProfile,
  updates: Partial<Pick<LiveRoom, 'title' | 'description' | 'announcement' | 'isLocked' | 'chatEnabled'>>
): Promise<void> {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  const changedLabels: string[] = [];

  if (typeof updates.title === 'string') {
    const cleanTitle = sanitizeText(updates.title, BLUEPRINT_LIMITS.ROOM_TITLE_MAX);
    if (cleanTitle.length < BLUEPRINT_LIMITS.ROOM_TITLE_MIN) {
      throw new Error('Broadcast title must be at least 2 characters.');
    }
    clean.title = cleanTitle;
    changedLabels.push('title');
  }
  if (typeof updates.description === 'string') {
    clean.description = sanitizeText(updates.description, BLUEPRINT_LIMITS.ROOM_DESC_MAX);
    changedLabels.push('description');
  }
  if (typeof updates.announcement === 'string') {
    clean.announcement = sanitizeText(updates.announcement, BLUEPRINT_LIMITS.ANNOUNCEMENT_MAX);
    changedLabels.push('announcement');
  }
  if (typeof updates.isLocked === 'boolean') {
    clean.isLocked = updates.isLocked;
    changedLabels.push(updates.isLocked ? 'locked stream' : 'unlocked stream');
  }
  if (typeof updates.chatEnabled === 'boolean') {
    clean.chatEnabled = updates.chatEnabled;
    changedLabels.push(updates.chatEnabled ? 'enabled chat' : 'paused chat');
  }

  try {
    await updateDoc(doc(db, 'liveRooms', roomId), clean);
    if (changedLabels.length > 0) {
      await logRoomActivity({
        roomType: 'live',
        roomId,
        actor,
        action: 'room_settings',
        detail: `${actor.username} updated ${changedLabels.join(', ')}`,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `liveRooms/${roomId}`);
  }
}

export async function endPartyRoom(roomId: string, actor: UserProfile): Promise<void> {
  try {
    await updateDoc(doc(db, 'partyRooms', roomId), {
      status: 'ended',
      endedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logRoomActivity({
      roomType: 'party',
      roomId,
      actor,
      action: 'room_ended',
      detail: `${actor.username} ended the party room`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `partyRooms/${roomId}`);
  }
}

export async function transferPartyOwnership(
  roomId: string,
  currentOwner: UserProfile,
  newOwner: { userId: string; username: string; avatarUrl?: string }
): Promise<void> {
  if (currentOwner.uid === newOwner.userId) return;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'partyRooms', roomId), {
      ownerId: newOwner.userId,
      ownerName: sanitizeText(newOwner.username, 64) || 'Host',
      ownerAvatar: (newOwner.avatarUrl || '').slice(0, 512),
      updatedAt: serverTimestamp(),
    });
    const sysId = generateId('own');
    batch.set(doc(db, 'partyRooms', roomId, 'messages', sysId), {
      id: sysId,
      roomId,
      userId: currentOwner.uid,
      username: currentOwner.username,
      userAvatar: currentOwner.avatarUrl || '',
      type: 'system',
      text: `transferred host ownership to ${newOwner.username}`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    await logRoomActivity({
      roomType: 'party',
      roomId,
      actor: currentOwner,
      action: 'transfer_host',
      detail: `${currentOwner.username} transferred host ownership to ${newOwner.username}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `partyRooms/${roomId}`);
  }
}

export async function toggleRoomModerator(params: {
  roomType: 'live' | 'party';
  roomId: string;
  actor: UserProfile;
  target: { userId: string; username: string; avatarUrl?: string };
  makeModerator: boolean;
}): Promise<void> {
  const col = params.roomType === 'live' ? 'liveRooms' : 'partyRooms';
  const modRef = doc(db, col, params.roomId, 'moderators', params.target.userId);
  try {
    if (params.makeModerator) {
      await setDoc(modRef, {
        userId: params.target.userId,
        roomId: params.roomId,
        username: sanitizeText(params.target.username, 64) || 'Moderator',
        avatarUrl: (params.target.avatarUrl || '').slice(0, 512),
        assignedBy: params.actor.uid,
        createdAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(modRef);
    }
    await postRoomSystemMessage({
      roomType: params.roomType,
      roomId: params.roomId,
      actor: params.actor,
      text: params.makeModerator
        ? `assigned ${params.target.username} as room moderator`
        : `removed moderator role from ${params.target.username}`,
    });
    await logRoomActivity({
      roomType: params.roomType,
      roomId: params.roomId,
      actor: params.actor,
      action: params.makeModerator ? 'add_mod' : 'remove_mod',
      detail: `${params.actor.username} ${params.makeModerator ? 'promoted' : 'demoted'} ${params.target.username}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${col}/${params.roomId}/moderators/${params.target.userId}`);
  }
}

export async function kickUserFromRoom(params: {
  roomType: 'live' | 'party';
  roomId: string;
  actor: UserProfile;
  target: { userId: string; username: string };
  reason?: string;
}): Promise<void> {
  const col = params.roomType === 'live' ? 'liveRooms' : 'partyRooms';
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, col, params.roomId, 'kicked', params.target.userId), {
      userId: params.target.userId,
      roomId: params.roomId,
      username: sanitizeText(params.target.username, 64) || 'User',
      kickedBy: params.actor.uid,
      reason: sanitizeText(params.reason || 'Removed by host/moderator', 160),
      createdAt: serverTimestamp(),
    });
    batch.delete(doc(db, col, params.roomId, 'participants', params.target.userId));

    if (params.roomType === 'party') {
      const seatsSnap = await getDocs(
        query(collection(db, 'partyRooms', params.roomId, 'seats'), where('occupantId', '==', params.target.userId), limit(2))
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
    }

    const msgSub = params.roomType === 'live' ? 'comments' : 'messages';
    const sysId = generateId('kick');
    batch.set(doc(db, col, params.roomId, msgSub, sysId), {
      id: sysId,
      roomId: params.roomId,
      userId: params.actor.uid,
      username: params.actor.username,
      userAvatar: params.actor.avatarUrl || '',
      type: 'system',
      text: `removed ${params.target.username} from the room`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    await logRoomActivity({
      roomType: params.roomType,
      roomId: params.roomId,
      actor: params.actor,
      action: 'kick_user',
      detail: `${params.actor.username} removed ${params.target.username}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${col}/${params.roomId}/kicked/${params.target.userId}`);
  }
}

export async function requestPartySeat(roomId: string, user: UserProfile, seatIndex?: number): Promise<void> {
  try {
    await setDoc(doc(db, 'partyRooms', roomId, 'seatRequests', user.uid), {
      userId: user.uid,
      roomId,
      username: sanitizeText(user.username, 64) || 'Member',
      avatarUrl: (user.avatarUrl || '').slice(0, 512),
      ...(typeof seatIndex === 'number' ? { seatIndex } : {}),
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logRoomActivity({
      roomType: 'party',
      roomId,
      actor: user,
      action: 'seat_request',
      detail: `${user.username} requested a speaker seat`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `partyRooms/${roomId}/seatRequests/${user.uid}`);
  }
}

export async function cancelPartySeatRequest(roomId: string, uid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'partyRooms', roomId, 'seatRequests', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `partyRooms/${roomId}/seatRequests/${uid}`);
  }
}

export async function resolveSeatRequest(params: {
  roomId: string;
  actor: UserProfile;
  request: SeatRequest;
  seats: PartySeat[];
  approve: boolean;
}): Promise<void> {
  const reqRef = doc(db, 'partyRooms', params.roomId, 'seatRequests', params.request.userId);
  try {
    if (!params.approve) {
      await updateDoc(reqRef, {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
      await logRoomActivity({
        roomType: 'party',
        roomId: params.roomId,
        actor: params.actor,
        action: 'seat_rejected',
        detail: `${params.actor.username} declined ${params.request.username}'s seat request`,
      });
      return;
    }

    const preferred =
      typeof params.request.seatIndex === 'number'
        ? params.seats.find(
            (s) => s.seatIndex === params.request.seatIndex && s.seatIndex > 0 && !s.occupantId && !s.isLocked
          )
        : undefined;
    const openSeat =
      preferred || params.seats.find((s) => s.seatIndex > 0 && !s.occupantId && !s.isLocked);
    if (!openSeat) {
      throw new Error('No open unlocked seats are available right now.');
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'partyRooms', params.roomId, 'seats', String(openSeat.seatIndex)), {
      occupantId: params.request.userId,
      occupantName: sanitizeText(params.request.username, 64) || 'Speaker',
      occupantAvatar: (params.request.avatarUrl || '').slice(0, 512),
      isMuted: false,
      micGranted: true,
      updatedAt: serverTimestamp(),
    });
    batch.update(reqRef, {
      seatIndex: openSeat.seatIndex,
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await postRoomSystemMessage({
      roomType: 'party',
      roomId: params.roomId,
      actor: params.actor,
      text: `approved ${params.request.username} onto Seat ${openSeat.seatIndex + 1}`,
    });
    await logRoomActivity({
      roomType: 'party',
      roomId: params.roomId,
      actor: params.actor,
      action: 'seat_approved',
      detail: `${params.actor.username} approved ${params.request.username} on Seat ${openSeat.seatIndex + 1}`,
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('No open')) throw err;
    handleFirestoreError(err, OperationType.UPDATE, `partyRooms/${params.roomId}/seatRequests/${params.request.userId}`);
  }
}

export async function controlPartySeatByManager(params: {
  roomId: string;
  actor: UserProfile;
  seat: PartySeat;
  action: 'mute' | 'unmute' | 'remove' | 'lock' | 'unlock';
}): Promise<void> {
  const seatRef = doc(db, 'partyRooms', params.roomId, 'seats', String(params.seat.seatIndex));
  try {
    if (params.action === 'mute' || params.action === 'unmute') {
      await updateDoc(seatRef, {
        isMuted: params.action === 'mute',
        updatedAt: serverTimestamp(),
      });
      await logRoomActivity({
        roomType: 'party',
        roomId: params.roomId,
        actor: params.actor,
        action: `seat_${params.action}`,
        detail: `${params.actor.username} ${params.action}d ${params.seat.occupantName || `Seat ${params.seat.seatIndex + 1}`}`,
      });
    } else if (params.action === 'lock' || params.action === 'unlock') {
      await updateDoc(seatRef, {
        isLocked: params.action === 'lock',
        updatedAt: serverTimestamp(),
      });
      await logRoomActivity({
        roomType: 'party',
        roomId: params.roomId,
        actor: params.actor,
        action: `seat_${params.action}`,
        detail: `${params.actor.username} ${params.action}ed Seat ${params.seat.seatIndex + 1}`,
      });
    } else if (params.action === 'remove') {
      const prevName = params.seat.occupantName || 'Speaker';
      await updateDoc(seatRef, {
        occupantId: '',
        occupantName: '',
        occupantAvatar: '',
        isMuted: false,
        micGranted: false,
        updatedAt: serverTimestamp(),
      });
      await logRoomActivity({
        roomType: 'party',
        roomId: params.roomId,
        actor: params.actor,
        action: 'seat_remove',
        detail: `${params.actor.username} moved ${prevName} back to listeners`,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `partyRooms/${params.roomId}/seats/${params.seat.seatIndex}`);
  }
}

export async function setPartyCinemaState(params: {
  roomId: string;
  actor: UserProfile;
  state: Omit<CinemaState, 'roomId' | 'updatedBy' | 'updatedByName' | 'updatedAt'>;
  announceText?: string;
}): Promise<void> {
  try {
    await setDoc(doc(db, 'partyRooms', params.roomId, 'cinema', 'state'), {
      roomId: params.roomId,
      enabled: params.state.enabled,
      videoId: params.state.videoId.slice(0, 32),
      title: sanitizeText(params.state.title || 'YouTube Cinema', 160),
      status: params.state.status,
      positionSec: Math.max(0, Number(params.state.positionSec || 0)),
      playbackUpdatedAtMs: Math.max(0, Number(params.state.playbackUpdatedAtMs || Date.now())),
      allowModeratorControl: Boolean(params.state.allowModeratorControl),
      updatedBy: params.actor.uid,
      updatedByName: sanitizeText(params.actor.username, 64) || 'Host',
      updatedAt: serverTimestamp(),
    });
    if (params.announceText) {
      await postRoomSystemMessage({
        roomType: 'party',
        roomId: params.roomId,
        actor: params.actor,
        text: params.announceText,
      });
      await logRoomActivity({
        roomType: 'party',
        roomId: params.roomId,
        actor: params.actor,
        action: 'cinema_mode',
        detail: `${params.actor.username} ${params.announceText}`,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `partyRooms/${params.roomId}/cinema/state`);
  }
}

export async function validateYouTubeUrlViaApi(url: string): Promise<{
  valid: boolean;
  videoId: string;
  canonicalUrl: string;
  title: string;
  authorName: string;
  thumbnailUrl: string;
  embedRestricted: boolean;
}> {
  const token = await getAuthIdToken();
  const res = await fetch(getApiUrl('/api/youtube/validate'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ url }),
  });
  return parseApiJson(res, 'YouTube validation endpoint');
}

// ============================================================================
// Social Wall, Friends, Profile Visitors & Host Applications
// ============================================================================

export async function setFriendRelation(params: {
  currentUserId: string;
  target: Pick<UserProfile, 'uid' | 'username' | 'avatarUrl' | 'xeqiId'>;
  isBestFriend: boolean;
}): Promise<void> {
  if (params.currentUserId === params.target.uid) return;
  const friendRef = doc(db, 'profiles', params.currentUserId, 'friends', params.target.uid);
  try {
    const existing = await getDoc(friendRef);
    const createdAtValue = existing.exists() ? existing.data().createdAt : serverTimestamp();
    await setDoc(friendRef, {
      ownerId: params.currentUserId,
      friendId: params.target.uid,
      friendName: sanitizeText(params.target.username || 'Creator', 64) || 'Creator',
      friendAvatar: (params.target.avatarUrl || '').slice(0, 512),
      friendXeqiId: (params.target.xeqiId || '').slice(0, 16),
      isBestFriend: params.isBestFriend,
      createdAt: createdAtValue,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `profiles/${params.currentUserId}/friends/${params.target.uid}`);
  }
}

export async function removeFriendRelation(currentUserId: string, friendId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'profiles', currentUserId, 'friends', friendId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `profiles/${currentUserId}/friends/${friendId}`);
  }
}

export async function recordProfileVisitor(profileOwnerId: string, visitor: UserProfile): Promise<void> {
  if (!profileOwnerId || !visitor?.uid || profileOwnerId === visitor.uid) return;
  const visitorRef = doc(db, 'profiles', profileOwnerId, 'visitors', visitor.uid);
  const profileRef = doc(db, 'profiles', profileOwnerId);
  try {
    await runTransaction(db, async (tx) => {
      const [vSnap, pSnap] = await Promise.all([tx.get(visitorRef), tx.get(profileRef)]);
      if (!pSnap.exists()) return;
      const nextCount = vSnap.exists() ? Number(vSnap.data().visitCount || 1) + 1 : 1;
      tx.set(visitorRef, {
        visitorId: visitor.uid,
        profileId: profileOwnerId,
        visitorName: sanitizeText(visitor.username || 'User', 64) || 'User',
        visitorAvatar: (visitor.avatarUrl || '').slice(0, 512),
        visitorLevel: Math.max(1, Number(visitor.level || 1)),
        visitCount: nextCount,
        visitedAt: serverTimestamp(),
      });
      const prevVisitorsCount = Number(pSnap.data().visitorsCount || 0);
      tx.update(profileRef, {
        visitorsCount: prevVisitorsCount + 1,
        updatedAt: serverTimestamp(),
      });
    });
  } catch {
    // Non-fatal visitor tracking
  }
}

export async function uploadWallMedia(
  uid: string,
  mediaType: 'photo' | 'video',
  file: File
): Promise<WallMediaItem> {
  if (mediaType === 'photo') {
    if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) {
      throw new Error('Wall photos must be an image under 5MB.');
    }
  } else {
    if (!file.type.startsWith('video/') || file.size > 30 * 1024 * 1024) {
      throw new Error('Wall videos must be a video file under 30MB.');
    }
  }
  const safeExt = file.name.split('.').pop()?.toLowerCase() || (mediaType === 'photo' ? 'jpg' : 'mp4');
  const folder = mediaType === 'photo' ? 'wall_photo' : 'wall_video';
  const storageRef = ref(storage, `users/${uid}/${folder}/${Date.now()}.${safeExt}`);
  await uploadBytes(storageRef, file, { contentType: file.type });
  const url = (await getDownloadURL(storageRef)).slice(0, 512);
  const item: WallMediaItem = {
    id: generateId(mediaType),
    url,
    createdAtMs: Date.now(),
  };

  const profileRef = doc(db, 'profiles', uid);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(profileRef);
      if (!snap.exists()) throw new Error('Profile not found.');
      const field = mediaType === 'photo' ? 'photoWall' : 'videoWall';
      const maxLen = mediaType === 'photo' ? 24 : 12;
      const existing = Array.isArray(snap.data()[field]) ? (snap.data()[field] as WallMediaItem[]) : [];
      const next = [item, ...existing].slice(0, maxLen);
      tx.update(profileRef, {
        [field]: next,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `profiles/${uid}`);
  }
  return item;
}

export async function removeWallMedia(uid: string, mediaType: 'photo' | 'video', mediaId: string): Promise<void> {
  const profileRef = doc(db, 'profiles', uid);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(profileRef);
      if (!snap.exists()) return;
      const field = mediaType === 'photo' ? 'photoWall' : 'videoWall';
      const existing = Array.isArray(snap.data()[field]) ? (snap.data()[field] as WallMediaItem[]) : [];
      tx.update(profileRef, {
        [field]: existing.filter((i) => i.id !== mediaId),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `profiles/${uid}`);
  }
}

export async function submitHostApplication(params: {
  profile: UserProfile;
  category: string;
  bio: string;
  sampleSchedule?: string;
}): Promise<string> {
  const cleanBio = sanitizeText(params.bio, 400);
  if (cleanBio.length < 5) {
    throw new Error('Please describe your streaming style in at least 5 characters.');
  }
  const appId = generateId('hostapp');
  try {
    await setDoc(doc(db, 'hostApplications', appId), {
      id: appId,
      userId: params.profile.uid,
      xeqiId: params.profile.xeqiId,
      username: sanitizeText(params.profile.username, 64) || 'Creator',
      avatarUrl: (params.profile.avatarUrl || '').slice(0, 512),
      country: sanitizeText(params.profile.country || 'Global', 64),
      category: sanitizeText(params.category || 'Chatting', 48),
      bio: cleanBio,
      sampleSchedule: sanitizeText(params.sampleSchedule || '', 160),
      status: 'pending',
      verified: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `hostApplications/${appId}`);
  }
  return appId;
}

// ============================================================================
// Private 1-to-1 Audio & Video Calls (50 Points Deducted Only On Audio Accept)
// ============================================================================

export async function initiateCallSession(params: {
  caller: UserProfile;
  target: Pick<UserProfile, 'uid' | 'username' | 'avatarUrl'>;
  callType: CallType;
}): Promise<CallSession> {
  const token = await getAuthIdToken();
  const authRes = await fetch(getApiUrl('/api/calls/authorize'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      receiverId: params.target.uid,
      callType: params.callType,
    }),
  });
  const authData = await parseApiJson<{
    authorized: boolean;
    callId: string;
    channelName: string;
    callType: CallType;
    pointCost: number;
    idempotencyKey: string;
  }>(authRes, 'Call authorization endpoint');

  if (params.callType === 'audio') {
    const pwSnap = await getDoc(doc(db, 'pointWallets', params.caller.uid));
    const currentPoints = Number(pwSnap.data()?.points || 0);
    if (currentPoints < 50) {
      throw new Error('Insufficient points. Audio calls require at least 50 points.');
    }
  }

  const callId = authData.callId;
  const callPayload = {
    id: callId,
    callType: params.callType,
    callerId: params.caller.uid,
    callerName: sanitizeText(params.caller.username, 64) || 'Caller',
    callerAvatar: (params.caller.avatarUrl || '').slice(0, 512),
    receiverId: params.target.uid,
    receiverName: sanitizeText(params.target.username, 64) || 'Creator',
    receiverAvatar: (params.target.avatarUrl || '').slice(0, 512),
    participantIds: [params.caller.uid, params.target.uid],
    channelName: authData.channelName,
    status: 'ringing' as const,
    pointCost: params.callType === 'audio' ? 50 : 0,
    chargeProcessed: false,
    idempotencyKey: authData.idempotencyKey,
    durationSec: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'calls', callId), callPayload);
    const notifId = generateId('cntf');
    batch.set(doc(db, 'notifications', notifId), {
      id: notifId,
      userId: params.target.uid,
      actorId: params.caller.uid,
      actorName: callPayload.callerName,
      actorAvatar: callPayload.callerAvatar,
      type: params.callType === 'audio' ? 'audio_call' : 'video_call',
      title: params.callType === 'audio' ? 'Incoming Audio Call' : 'Incoming Video Call',
      body: `${callPayload.callerName} is calling you on XEQI LIVE.`,
      read: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `calls/${callId}`);
  }

  return callPayload as unknown as CallSession;
}

export async function acceptCallSessionAtomic(params: {
  callId: string;
  receiverUid: string;
}): Promise<void> {
  const callRef = doc(db, 'calls', params.callId);
  try {
    await runTransaction(db, async (tx) => {
      const callSnap = await tx.get(callRef);
      if (!callSnap.exists()) throw new Error('Call session no longer exists.');
      const callData = callSnap.data() as CallSession;
      if (callData.receiverId !== params.receiverUid) {
        throw new Error('Only the call recipient can accept this call.');
      }
      if (callData.status !== 'ringing') {
        throw new Error('Call is no longer ringing.');
      }

      const isAudio = callData.callType === 'audio';
      const shouldCharge = isAudio && !callData.chargeProcessed;

      if (shouldCharge) {
        const callerWalletRef = doc(db, 'pointWallets', callData.callerId);
        const callerWalletSnap = await tx.get(callerWalletRef);
        const currentPoints = Number(callerWalletSnap.data()?.points || 0);
        if (currentPoints < 50) {
          throw new Error('Caller no longer has 50 points to start this audio call.');
        }
        const nextPoints = currentPoints - 50;
        const txId = callData.idempotencyKey;

        tx.update(callRef, {
          status: 'accepted',
          chargeProcessed: true,
          acceptedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        tx.update(callerWalletRef, {
          points: nextPoints,
          totalSpent: Number(callerWalletSnap.data()?.totalSpent || 0) + 50,
          lastTxId: txId,
          updatedAt: serverTimestamp(),
        });

        tx.set(doc(db, 'pointTransactions', txId), {
          id: txId,
          userId: callData.callerId,
          type: 'audio_call_charge',
          amount: -50,
          balanceAfter: nextPoints,
          referenceId: callData.id,
          idempotencyKey: txId,
          description: `1-to-1 Audio Call with ${callData.receiverName}`,
          createdAt: serverTimestamp(),
        });
      } else {
        tx.update(callRef, {
          status: 'accepted',
          chargeProcessed: callData.chargeProcessed,
          acceptedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    if (err instanceof Error && (err.message.includes('points') || err.message.includes('ringing'))) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `calls/${params.callId}`);
  }
}

export async function rejectOrMissCallSession(params: {
  callId: string;
  outcome: 'rejected' | 'missed' | 'failed';
  reason?: string;
}): Promise<void> {
  try {
    const callRef = doc(db, 'calls', params.callId);
    const snap = await getDoc(callRef);
    if (!snap.exists()) return;
    const data = snap.data() as CallSession;
    if (data.status !== 'ringing' && data.status !== 'accepted') return;

    const batch = writeBatch(db);
    batch.update(callRef, {
      status: params.outcome,
      durationSec: 0,
      endReason: sanitizeText(params.reason || params.outcome, 160),
      endedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (params.outcome === 'missed') {
      const notifId = generateId('mcntf');
      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: data.receiverId,
        actorId: data.callerId,
        actorName: data.callerName,
        actorAvatar: data.callerAvatar || '',
        type: 'missed_call',
        title: 'Missed Call',
        body: `You missed a ${data.callType} call from ${data.callerName}.`,
        read: false,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch {
    // Non-fatal call close
  }
}

export async function endActiveCallSession(params: {
  callId: string;
  durationSec: number;
}): Promise<void> {
  try {
    const callRef = doc(db, 'calls', params.callId);
    const snap = await getDoc(callRef);
    if (!snap.exists()) return;
    const data = snap.data() as CallSession;
    if (data.status === 'ended' || data.status === 'rejected' || data.status === 'missed') return;

    await updateDoc(callRef, {
      status: 'ended',
      durationSec: Math.max(0, Math.floor(params.durationSec)),
      endReason: data.status === 'ringing' ? 'Cancelled by caller' : 'Completed',
      endedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal call close
  }
}

// ============================================================================
// Exclusive Super Admin Helpers (rayanyaqoob01@gmail.com only + Server Receipts)
// ============================================================================

export async function recordLoginHistory(user: User): Promise<void> {
  if (!user?.uid) return;
  const entryId = generateId('log');
  const provider = user.providerData?.[0]?.providerId || 'firebase';
  const ua = (typeof navigator !== 'undefined' ? navigator.userAgent : 'web').slice(0, 290) || 'web';
  const host = (typeof window !== 'undefined' ? window.location.hostname : 'xeqi.vercel.app').slice(0, 120) || 'xeqi';
  try {
    await setDoc(doc(db, 'loginHistory', entryId), {
      id: entryId,
      uid: user.uid,
      ...(user.email ? { email: user.email.slice(0, 200) } : {}),
      provider: provider.slice(0, 48),
      userAgent: ua,
      hostname: host,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal audit write
  }
}

export async function authorizeAdminActionViaApi(params: {
  action:
    | 'adjust_coins'
    | 'adjust_points'
    | 'adjust_score'
    | 'review_host'
    | 'publish_gift'
    | 'update_gift'
    | 'delete_gift'
    | 'bulk_gifts'
    | 'suspend_user'
    | 'suspend_room'
    | 'save_admob'
    | 'save_vip_catalog'
    | 'resolve_report'
    | 'broadcast_notification'
    | 'resolve_suspicious';
  targetType: string;
  targetId: string;
  amount?: number;
  metadata?: Record<string, unknown>;
}): Promise<AdminActionReceipt> {
  const token = await getAuthIdToken();
  const res = await fetch(getApiUrl('/api/admin/authorize-action'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  return parseApiJson<AdminActionReceipt>(res, 'Super Admin authorization endpoint');
}

export async function recordAdminAuditLog(params: {
  adminUid: string;
  adminEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  receipt?: AdminActionReceipt;
}): Promise<void> {
  const logId = params.receipt?.auditId || generateId('aud');
  try {
    await setDoc(doc(db, 'adminAuditLogs', logId), {
      id: logId,
      adminUid: params.adminUid,
      adminEmail: params.adminEmail.toLowerCase(),
      action: sanitizeText(params.action, 64),
      targetType: sanitizeText(params.targetType, 48),
      targetId: sanitizeText(params.targetId, 128),
      summary: sanitizeText(params.summary, 400),
      ...(params.receipt?.txId ? { serverReceiptId: params.receipt.txId.slice(0, 128) } : {}),
      ...(params.receipt?.signature ? { serverSignature: params.receipt.signature.slice(0, 128) } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `adminAuditLogs/${logId}`);
  }
}

export async function uploadGiftAssets(params: {
  giftId: string;
  pngFile?: File | null;
  webmFile?: File | null;
}): Promise<{
  thumbnailUrl?: string;
  thumbnailStoragePath?: string;
  animationUrl?: string;
  animationStoragePath?: string;
}> {
  const result: {
    thumbnailUrl?: string;
    thumbnailStoragePath?: string;
    animationUrl?: string;
    animationStoragePath?: string;
  } = {};

  if (params.pngFile) {
    const file = params.pngFile;
    if (file.type !== 'image/png' && !file.name.toLowerCase().endsWith('.png')) {
      throw new Error('Gift thumbnail must be a .png file.');
    }
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('Gift PNG thumbnail must be 5MB or smaller.');
    }
    const storagePath = `catalog/gifts/${params.giftId}/thumb_${Date.now()}.png`;
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, file, { contentType: 'image/png' });
    result.thumbnailUrl = await getDownloadURL(storageRef);
    result.thumbnailStoragePath = storagePath;
  }

  if (params.webmFile) {
    const file = params.webmFile;
    if (file.type !== 'video/webm' && !file.name.toLowerCase().endsWith('.webm')) {
      throw new Error('Gift animation must be a .webm video file.');
    }
    if (file.size > 15 * 1024 * 1024) {
      throw new Error('Gift WEBM animation must be 15MB or smaller.');
    }
    const storagePath = `catalog/gifts/${params.giftId}/anim_${Date.now()}.webm`;
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, file, { contentType: 'video/webm' });
    result.animationUrl = await getDownloadURL(storageRef);
    result.animationStoragePath = storagePath;
  }

  return result;
}

export async function saveGiftCatalogItem(params: {
  adminUid: string;
  adminEmail: string;
  gift: GiftItem;
  isNew: boolean;
}): Promise<void> {
  const receipt = await authorizeAdminActionViaApi({
    action: params.isNew ? 'publish_gift' : 'update_gift',
    targetType: 'gift',
    targetId: params.gift.id,
    amount: params.gift.price,
  });

  const giftRef = doc(db, 'gifts', params.gift.id);
  const existingSnap = await getDoc(giftRef);
  const cleanName = sanitizeText(params.gift.name, 40) || 'Gift';

  const payload: Record<string, unknown> = {
    id: params.gift.id,
    name: cleanName,
    category: params.gift.category,
    price: Math.max(1, Math.min(10_000_000, Math.round(params.gift.price))),
    animationType: params.gift.animationType,
    giftType: params.gift.giftType || params.gift.animationType,
    iconKey: (params.gift.iconKey || 'crown').slice(0, 40),
    isActive: Boolean(params.gift.isActive),
    sortOrder: Math.max(0, Number(params.gift.sortOrder || 0)),
    publishedBy: params.adminUid,
    createdAt: existingSnap.exists() ? existingSnap.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.gift.imageUrl) payload.imageUrl = params.gift.imageUrl.slice(0, 512);
  if (params.gift.thumbnailUrl) payload.thumbnailUrl = params.gift.thumbnailUrl.slice(0, 1024);
  if (params.gift.animationUrl) payload.animationUrl = params.gift.animationUrl.slice(0, 1024);
  if (params.gift.thumbnailStoragePath) payload.thumbnailStoragePath = params.gift.thumbnailStoragePath.slice(0, 256);
  if (params.gift.animationStoragePath) payload.animationStoragePath = params.gift.animationStoragePath.slice(0, 256);
  if (typeof params.gift.animationDurationSec === 'number') {
    payload.animationDurationSec = Math.max(0.5, Math.min(60, Number(params.gift.animationDurationSec)));
  }

  try {
    await setDoc(giftRef, payload);
    await recordAdminAuditLog({
      adminUid: params.adminUid,
      adminEmail: params.adminEmail,
      action: params.isNew ? 'publish_gift' : 'update_gift',
      targetType: 'gift',
      targetId: params.gift.id,
      summary: `${params.isNew ? 'Published' : 'Updated'} gift "${cleanName}" (${payload.price} coins)`,
      receipt,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `gifts/${params.gift.id}`);
  }
}

export async function deleteGiftCatalogItem(params: {
  adminUid: string;
  adminEmail: string;
  gift: GiftItem;
}): Promise<void> {
  const receipt = await authorizeAdminActionViaApi({
    action: 'delete_gift',
    targetType: 'gift',
    targetId: params.gift.id,
  });

  if (params.gift.thumbnailStoragePath) {
    await deleteObject(ref(storage, params.gift.thumbnailStoragePath)).catch(() => undefined);
  }
  if (params.gift.animationStoragePath) {
    await deleteObject(ref(storage, params.gift.animationStoragePath)).catch(() => undefined);
  }

  try {
    await deleteDoc(doc(db, 'gifts', params.gift.id));
    await recordAdminAuditLog({
      adminUid: params.adminUid,
      adminEmail: params.adminEmail,
      action: 'delete_gift',
      targetType: 'gift',
      targetId: params.gift.id,
      summary: `Deleted gift "${params.gift.name}"`,
      receipt,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `gifts/${params.gift.id}`);
  }
}

export async function bulkUpdateGifts(params: {
  adminUid: string;
  adminEmail: string;
  gifts: GiftItem[];
  operation: 'enable' | 'disable' | 'delete';
}): Promise<void> {
  if (params.gifts.length === 0) return;
  const receipt = await authorizeAdminActionViaApi({
    action: 'bulk_gifts',
    targetType: 'gifts',
    targetId: `bulk_${params.gifts.length}`,
  });

  const batch = writeBatch(db);
  for (const g of params.gifts) {
    const giftRef = doc(db, 'gifts', g.id);
    if (params.operation === 'delete') {
      batch.delete(giftRef);
      if (g.thumbnailStoragePath) {
        await deleteObject(ref(storage, g.thumbnailStoragePath)).catch(() => undefined);
      }
      if (g.animationStoragePath) {
        await deleteObject(ref(storage, g.animationStoragePath)).catch(() => undefined);
      }
    } else {
      batch.update(giftRef, {
        isActive: params.operation === 'enable',
        updatedAt: serverTimestamp(),
      });
    }
  }
  await batch.commit();

  await recordAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    action: 'bulk_gifts',
    targetType: 'gifts',
    targetId: `bulk_${params.gifts.length}`,
    summary: `Bulk ${params.operation} on ${params.gifts.length} gift(s)`,
    receipt,
  });
}

export async function adminAdjustUserCoinsAtomic(params: {
  adminUid: string;
  adminEmail: string;
  targetUserId: string;
  targetUsername: string;
  deltaCoins: number;
  reason: string;
}): Promise<number> {
  const delta = Math.round(params.deltaCoins);
  if (!Number.isFinite(delta) || delta === 0) {
    throw new Error('Coin adjustment must be a non-zero integer.');
  }

  const receipt = await authorizeAdminActionViaApi({
    action: 'adjust_coins',
    targetType: 'coinWallet',
    targetId: params.targetUserId,
    amount: delta,
  });

  const walletRef = doc(db, 'coinWallets', params.targetUserId);
  const nextCoins = await runTransaction(db, async (tx) => {
    const snap = await tx.get(walletRef);
    const current = Number(snap.data()?.coins || 0);
    const updated = Math.max(0, current + delta);
    if (snap.exists()) {
      tx.update(walletRef, {
        coins: updated,
        ...(delta > 0 ? { totalPurchased: Number(snap.data()?.totalPurchased || 0) + delta } : {}),
        lastTxId: receipt.txId,
        updatedAt: serverTimestamp(),
      });
    } else {
      tx.set(walletRef, {
        userId: params.targetUserId,
        coins: updated,
        earnedDiamonds: 0,
        totalSpent: 0,
        totalPurchased: delta > 0 ? delta : 0,
        lastTxId: receipt.txId,
        updatedAt: serverTimestamp(),
      });
    }
    tx.set(doc(db, 'coinTransactions', receipt.txId), {
      id: receipt.txId,
      userId: params.targetUserId,
      type: 'admin_adjustment',
      amount: delta,
      balanceAfter: updated,
      referenceId: receipt.auditId,
      description: sanitizeText(params.reason || 'Super Admin Coin Adjustment', 160),
      createdAt: serverTimestamp(),
    });
    return updated;
  });

  await recordAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    action: 'adjust_coins',
    targetType: 'user',
    targetId: params.targetUserId,
    summary: `Adjusted ${params.targetUsername} coins by ${delta > 0 ? `+${delta}` : delta} (Balance: ${nextCoins})`,
    receipt,
  });

  return nextCoins;
}

export async function adminAdjustUserPointsAtomic(params: {
  adminUid: string;
  adminEmail: string;
  targetUserId: string;
  targetUsername: string;
  deltaPoints: number;
  reason: string;
}): Promise<number> {
  const delta = Math.round(params.deltaPoints);
  if (!Number.isFinite(delta) || delta === 0) {
    throw new Error('Point adjustment must be a non-zero integer.');
  }

  const receipt = await authorizeAdminActionViaApi({
    action: 'adjust_points',
    targetType: 'pointWallet',
    targetId: params.targetUserId,
    amount: delta,
  });

  const walletRef = doc(db, 'pointWallets', params.targetUserId);
  const nextPoints = await runTransaction(db, async (tx) => {
    const snap = await tx.get(walletRef);
    const current = Number(snap.data()?.points || 0);
    const updated = Math.max(0, current + delta);
    if (snap.exists()) {
      tx.update(walletRef, {
        points: updated,
        totalEarned: Number(snap.data()?.totalEarned || 0) + (delta > 0 ? delta : 0),
        totalSpent: Number(snap.data()?.totalSpent || 0) + (delta < 0 ? Math.abs(delta) : 0),
        lastTxId: receipt.txId,
        updatedAt: serverTimestamp(),
      });
    } else {
      tx.set(walletRef, {
        userId: params.targetUserId,
        points: updated,
        totalEarned: delta > 0 ? delta : 0,
        totalSpent: delta < 0 ? Math.abs(delta) : 0,
        lastTxId: receipt.txId,
        updatedAt: serverTimestamp(),
      });
    }
    tx.set(doc(db, 'pointTransactions', receipt.txId), {
      id: receipt.txId,
      userId: params.targetUserId,
      type: 'admin_adjustment',
      amount: delta,
      balanceAfter: updated,
      referenceId: receipt.auditId,
      description: sanitizeText(params.reason || 'Super Admin Audio Point Adjustment', 160),
      createdAt: serverTimestamp(),
    });
    return updated;
  });

  await recordAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    action: 'adjust_points',
    targetType: 'user',
    targetId: params.targetUserId,
    summary: `Adjusted ${params.targetUsername} points by ${delta > 0 ? `+${delta}` : delta} (Balance: ${nextPoints})`,
    receipt,
  });

  return nextPoints;
}

export async function adminUpdateUserSocialMetrics(params: {
  adminUid: string;
  adminEmail: string;
  targetUserId: string;
  targetUsername: string;
  totalScore?: number;
  wealthLevel?: number;
  charmLevel?: number;
  isTopGifter?: boolean;
  isHost?: boolean;
  hostVerified?: boolean;
}): Promise<void> {
  const receipt = await authorizeAdminActionViaApi({
    action: 'adjust_score',
    targetType: 'profile',
    targetId: params.targetUserId,
  });

  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof params.totalScore === 'number') {
    clean.totalScore = Math.max(0, Math.min(100_000_000, Math.round(params.totalScore)));
  }
  if (typeof params.wealthLevel === 'number') {
    clean.wealthLevel = Math.max(1, Math.min(999, Math.round(params.wealthLevel)));
  }
  if (typeof params.charmLevel === 'number') {
    clean.charmLevel = Math.max(1, Math.min(999, Math.round(params.charmLevel)));
  }
  if (typeof params.isTopGifter === 'boolean') clean.isTopGifter = params.isTopGifter;
  if (typeof params.isHost === 'boolean') clean.isHost = params.isHost;
  if (typeof params.hostVerified === 'boolean') clean.hostVerified = params.hostVerified;

  await updateDoc(doc(db, 'profiles', params.targetUserId), clean);
  await recordAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    action: 'adjust_score',
    targetType: 'profile',
    targetId: params.targetUserId,
    summary: `Updated metrics/badges for ${params.targetUsername}`,
    receipt,
  });
}

export async function adminReviewHostApplication(params: {
  adminUid: string;
  adminEmail: string;
  application: HostApplication;
  status: 'approved' | 'rejected' | 'suspended';
  verified: boolean;
  reviewNote?: string;
}): Promise<void> {
  const receipt = await authorizeAdminActionViaApi({
    action: 'review_host',
    targetType: 'hostApplication',
    targetId: params.application.id,
  });

  const batch = writeBatch(db);
  batch.update(doc(db, 'hostApplications', params.application.id), {
    status: params.status,
    verified: params.verified,
    reviewNote: sanitizeText(params.reviewNote || '', 300),
    reviewedBy: params.adminUid,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'profiles', params.application.userId), {
    isHost: params.status === 'approved',
    hostVerified: params.status === 'approved' && params.verified,
    updatedAt: serverTimestamp(),
  });

  const notifId = generateId('hntf');
  batch.set(doc(db, 'notifications', notifId), {
    id: notifId,
    userId: params.application.userId,
    actorId: params.adminUid,
    actorName: 'XEQI Super Admin',
    type: 'host_review',
    title: `Host Application ${params.status.toUpperCase()}`,
    body:
      params.status === 'approved'
        ? 'Congratulations! Your XEQI LIVE Host status is approved.'
        : `Your Host status was updated to ${params.status}.${params.reviewNote ? ` Note: ${params.reviewNote}` : ''}`,
    read: false,
    createdAt: serverTimestamp(),
  });

  await batch.commit();
  await recordAdminAuditLog({
    adminUid: params.adminUid,
    adminEmail: params.adminEmail,
    action: 'review_host',
    targetType: 'hostApplication',
    targetId: params.application.id,
    summary: `Set Host ${params.application.username} -> ${params.status} (verified=${params.verified})`,
    receipt,
  });
}


