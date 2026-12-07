import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { RtcRole, RtcTokenBuilder } from 'agora-token';
import { z } from 'zod';

initializeApp();
const FIRESTORE_DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID || 'ai-studio-25edb3a3-2118-4c07-a147-f89ec5c4dd41';
const db = getFirestore(FIRESTORE_DATABASE_ID);

function assertVerifiedAuth(auth: { uid: string; token: Record<string, unknown> } | undefined) {
  if (!auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }
  const emailVerified = auth.token.email_verified === true;
  const hasPhone = typeof auth.token.phone_number === 'string';
  if (!emailVerified && !hasPhone) {
    throw new HttpsError('permission-denied', 'Verified account required.');
  }
  return auth;
}

async function assertAdmin(uid: string, token: Record<string, unknown>) {
  if (token.admin === true) return;
  const adminDoc = await db.collection('admins').doc(uid).get();
  if (!adminDoc.exists && !(token.email_verified === true && token.email === 'rayanyaqoob01@gmail.com')) {
    throw new HttpsError('permission-denied', 'Administrator privileges required.');
  }
}

export const generateAgoraToken = onCall(
  { secrets: ['AGORA_APP_ID', 'AGORA_APP_CERTIFICATE'] },
  async (request) => {
    const auth = assertVerifiedAuth(request.auth);
    const schema = z.object({
      channelName: z.string().min(3).max(64).regex(/^[a-zA-Z0-9_-]+$/),
      roomType: z.enum(['live', 'party']),
      role: z.enum(['publisher', 'subscriber']),
    });
    const parsed = schema.safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', parsed.error.message);
    }

    const appId = process.env.AGORA_APP_ID?.trim();
    const appCert = process.env.AGORA_APP_CERTIFICATE?.trim();
    if (!appId || !appCert) {
      throw new HttpsError('failed-precondition', 'Agora credentials are not configured.');
    }

    const expireSeconds = 3600;
    const expiresAt = Math.floor(Date.now() / 1000) + expireSeconds;
    const rtcRole = parsed.data.role === 'publisher' ? RtcRole.PUBLISHER : RtcRole.SUBSCRIBER;
    const token = RtcTokenBuilder.buildTokenWithUserAccount(
      appId,
      appCert,
      parsed.data.channelName,
      auth.uid,
      rtcRole,
      expireSeconds,
      expireSeconds
    );

    if (!token || !token.startsWith('007')) {
      throw new HttpsError('internal', 'Failed to generate valid Agora token.');
    }

    return { token, appId, channelName: parsed.data.channelName, expiresAt };
  }
);

export const startLiveSession = onCall(async (request) => {
  const auth = assertVerifiedAuth(request.auth);
  const schema = z.object({
    title: z.string().trim().min(2).max(80),
    category: z.string().trim().min(1).max(32),
    country: z.string().trim().min(1).max(64),
    countryCode: z.string().trim().min(1).max(8),
    themeId: z.string().trim().min(1).max(64),
  });
  const parsed = schema.safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', parsed.error.message);
  }

  const [userSnap, profileSnap] = await Promise.all([
    db.collection('users').doc(auth.uid).get(),
    db.collection('profiles').doc(auth.uid).get(),
  ]);
  if (userSnap.exists && userSnap.data()?.status !== 'active') {
    throw new HttpsError('permission-denied', 'Account is restricted from broadcasting.');
  }
  if (!profileSnap.exists) {
    throw new HttpsError('not-found', 'User profile not found.');
  }

  const profile = profileSnap.data()!;
  const roomRef = db.collection('liveRooms').doc();
  const channelName = `live_${roomRef.id}`.slice(0, 64);

  const batch = db.batch();
  batch.set(roomRef, {
    id: roomRef.id,
    hostId: auth.uid,
    hostName: String(profile.username || 'Creator').slice(0, 64),
    hostAvatar: String(profile.avatarUrl || '').slice(0, 512),
    hostLevel: Number(profile.level || 1),
    hostVipTier: profile.vipTier || 'none',
    title: parsed.data.title,
    category: parsed.data.category,
    country: parsed.data.country,
    countryCode: parsed.data.countryCode,
    channelName,
    themeId: parsed.data.themeId,
    coverUrl: String(profile.coverUrl || profile.avatarUrl || '').slice(0, 512),
    status: 'live',
    viewerCount: 1,
    likesCount: 0,
    giftTotalCoins: 0,
    startedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  batch.set(roomRef.collection('participants').doc(auth.uid), {
    userId: auth.uid,
    roomId: roomRef.id,
    username: String(profile.username || 'Creator').slice(0, 64),
    avatarUrl: String(profile.avatarUrl || '').slice(0, 512),
    role: 'host',
    joinedAt: FieldValue.serverTimestamp(),
    lastSeenAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();

  return { roomId: roomRef.id, channelName };
});

export const endLiveSession = onCall(async (request) => {
  const auth = assertVerifiedAuth(request.auth);
  const roomId = z.string().min(1).max(128).parse(request.data?.roomId);
  const roomRef = db.collection('liveRooms').doc(roomId);
  const roomSnap = await roomRef.get();
  if (!roomSnap.exists) throw new HttpsError('not-found', 'Room not found.');

  const room = roomSnap.data()!;
  if (room.hostId !== auth.uid) {
    await assertAdmin(auth.uid, auth.token);
  }

  await roomRef.update({
    status: 'ended',
    endedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { success: true };
});

export const startPartySession = onCall(async (request) => {
  const auth = assertVerifiedAuth(request.auth);
  const schema = z.object({
    name: z.string().trim().min(2).max(80),
    category: z.string().trim().min(1).max(32),
    country: z.string().trim().min(1).max(64),
    countryCode: z.string().trim().min(1).max(8),
    themeId: z.string().trim().min(1).max(64),
    maxSeats: z.number().int().min(4).max(8).default(8),
    micMode: z.enum(['open', 'request', 'host_only']).default('open'),
  });
  const parsed = schema.safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', parsed.error.message);
  }

  const [userSnap, profileSnap] = await Promise.all([
    db.collection('users').doc(auth.uid).get(),
    db.collection('profiles').doc(auth.uid).get(),
  ]);
  if (userSnap.exists && userSnap.data()?.status !== 'active') {
    throw new HttpsError('permission-denied', 'Account is restricted from hosting party rooms.');
  }
  if (!profileSnap.exists) {
    throw new HttpsError('not-found', 'User profile not found.');
  }

  const profile = profileSnap.data()!;
  const roomRef = db.collection('partyRooms').doc();
  const channelName = `party_${roomRef.id}`.slice(0, 64);
  const ownerName = String(profile.username || 'Host').slice(0, 64);
  const ownerAvatar = String(profile.avatarUrl || '').slice(0, 512);

  const batch = db.batch();
  batch.set(roomRef, {
    id: roomRef.id,
    ownerId: auth.uid,
    ownerName,
    ownerAvatar,
    name: parsed.data.name,
    category: parsed.data.category,
    country: parsed.data.country,
    countryCode: parsed.data.countryCode,
    channelName,
    themeId: parsed.data.themeId,
    status: 'active',
    memberCount: 1,
    maxSeats: parsed.data.maxSeats,
    micMode: parsed.data.micMode,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  for (let i = 0; i < parsed.data.maxSeats; i++) {
    const isHostSeat = i === 0;
    batch.set(roomRef.collection('seats').doc(String(i)), {
      seatIndex: i,
      roomId: roomRef.id,
      occupantId: isHostSeat ? auth.uid : '',
      occupantName: isHostSeat ? ownerName : '',
      occupantAvatar: isHostSeat ? ownerAvatar : '',
      isMuted: false,
      isLocked: false,
      micGranted: isHostSeat,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  batch.set(roomRef.collection('participants').doc(auth.uid), {
    userId: auth.uid,
    roomId: roomRef.id,
    username: ownerName,
    avatarUrl: ownerAvatar,
    role: 'owner',
    joinedAt: FieldValue.serverTimestamp(),
    lastSeenAt: FieldValue.serverTimestamp(),
  });

  await batch.commit();
  return { roomId: roomRef.id, channelName };
});

export const endPartySession = onCall(async (request) => {
  const auth = assertVerifiedAuth(request.auth);
  const roomId = z.string().min(1).max(128).parse(request.data?.roomId);
  const roomRef = db.collection('partyRooms').doc(roomId);
  const roomSnap = await roomRef.get();
  if (!roomSnap.exists) throw new HttpsError('not-found', 'Party room not found.');

  const room = roomSnap.data()!;
  if (room.ownerId !== auth.uid) {
    await assertAdmin(auth.uid, auth.token);
  }

  await roomRef.update({
    status: 'ended',
    endedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { success: true };
});

export const sendGiftTransaction = onCall(async (request) => {
  const auth = assertVerifiedAuth(request.auth);
  const schema = z.object({
    giftId: z.string().min(1).max(128),
    receiverId: z.string().min(1).max(128),
    roomId: z.string().min(1).max(128),
    roomType: z.enum(['live', 'party', 'profile']),
    quantity: z.number().int().min(1).max(999),
  });
  const parsed = schema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError('invalid-argument', parsed.error.message);
  if (parsed.data.receiverId === auth.uid) {
    throw new HttpsError('invalid-argument', 'Cannot send gift to yourself.');
  }

  const result = await db.runTransaction(async (tx) => {
    const giftSnap = await tx.get(db.collection('gifts').doc(parsed.data.giftId));
    if (!giftSnap.exists || !giftSnap.data()?.isActive) {
      throw new HttpsError('not-found', 'Gift not available.');
    }
    const gift = giftSnap.data()!;
    const totalCoins = Number(gift.price) * parsed.data.quantity;
    const receiverEarnedCoins = Math.floor(totalCoins * 0.7);

    const senderWalletRef = db.collection('coinWallets').doc(auth.uid);
    const receiverWalletRef = db.collection('coinWallets').doc(parsed.data.receiverId);
    const senderWalletSnap = await tx.get(senderWalletRef);
    const receiverWalletSnap = await tx.get(receiverWalletRef);

    const currentCoins = Number(senderWalletSnap.data()?.coins || 0);
    if (currentCoins < totalCoins) {
      throw new HttpsError('failed-precondition', 'Insufficient coin balance.');
    }

    const giftTxRef = db.collection('giftTransactions').doc();
    tx.set(giftTxRef, {
      id: giftTxRef.id,
      senderId: auth.uid,
      receiverId: parsed.data.receiverId,
      roomId: parsed.data.roomId,
      roomType: parsed.data.roomType,
      giftId: gift.id,
      giftName: gift.name,
      unitPrice: gift.price,
      quantity: parsed.data.quantity,
      totalCoins,
      receiverEarnedCoins,
      createdAt: FieldValue.serverTimestamp(),
    });

    tx.update(senderWalletRef, {
      coins: currentCoins - totalCoins,
      totalSpent: FieldValue.increment(totalCoins),
      lastTxId: giftTxRef.id,
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (receiverWalletSnap.exists) {
      tx.update(receiverWalletRef, {
        earnedDiamonds: FieldValue.increment(receiverEarnedCoins),
        lastTxId: giftTxRef.id,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return { txId: giftTxRef.id, totalCoins, receiverEarnedCoins };
  });

  return result;
});

export const adminManageUser = onCall(async (request) => {
  const auth = assertVerifiedAuth(request.auth);
  await assertAdmin(auth.uid, auth.token);

  const schema = z.object({
    targetUid: z.string().min(1).max(128),
    action: z.enum(['suspend', 'ban', 'activate', 'grant_admin', 'revoke_admin', 'adjust_coins']),
    coinDelta: z.number().int().optional(),
  });
  const parsed = schema.safeParse(request.data);
  if (!parsed.success) throw new HttpsError('invalid-argument', parsed.error.message);

  const { targetUid, action, coinDelta } = parsed.data;
  if (action === 'grant_admin') {
    await getAuth().setCustomUserClaims(targetUid, { admin: true });
    const targetUser = await getAuth().getUser(targetUid);
    await db.collection('admins').doc(targetUid).set({
      uid: targetUid,
      email: targetUser.email || '',
      grantedBy: auth.uid,
      createdAt: FieldValue.serverTimestamp(),
    });
    await db.collection('users').doc(targetUid).update({ role: 'admin', updatedAt: FieldValue.serverTimestamp() });
  } else if (action === 'revoke_admin') {
    await getAuth().setCustomUserClaims(targetUid, { admin: false });
    await db.collection('admins').doc(targetUid).delete();
    await db.collection('users').doc(targetUid).update({ role: 'user', updatedAt: FieldValue.serverTimestamp() });
  } else if (action === 'suspend' || action === 'ban' || action === 'activate') {
    const status = action === 'activate' ? 'active' : action === 'suspend' ? 'suspended' : 'banned';
    await db.collection('users').doc(targetUid).update({ status, updatedAt: FieldValue.serverTimestamp() });
  } else if (action === 'adjust_coins' && typeof coinDelta === 'number') {
    await db.collection('coinWallets').doc(targetUid).update({
      coins: FieldValue.increment(coinDelta),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  return { success: true };
});
