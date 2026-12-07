import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { RtcRole, RtcTokenBuilder } from 'agora-token';
import { z } from 'zod';

initializeApp();
const db = getFirestore();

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

    const appId = process.env.AGORA_APP_ID;
    const appCert = process.env.AGORA_APP_CERTIFICATE;
    if (!appId || !appCert) {
      throw new HttpsError('failed-precondition', 'Agora credentials are not configured.');
    }

    const expireSeconds = 3600;
    const privilegeExpiredTs = Math.floor(Date.now() / 1000) + expireSeconds;
    const rtcRole = parsed.data.role === 'publisher' ? RtcRole.PUBLISHER : RtcRole.SUBSCRIBER;
    const token = RtcTokenBuilder.buildTokenWithUserAccount(
      appId,
      appCert,
      parsed.data.channelName,
      auth.uid,
      rtcRole,
      expireSeconds,
      privilegeExpiredTs
    );

    return { token, appId, channelName: parsed.data.channelName, expiresAt: privilegeExpiredTs };
  }
);

export const startLiveSession = onCall(async (request) => {
  const auth = assertVerifiedAuth(request.auth);
  const schema = z.object({
    title: z.string().min(2).max(80),
    category: z.string().min(1).max(32),
    country: z.string().min(1).max(64),
    countryCode: z.string().min(1).max(8),
    themeId: z.string().min(1).max(64),
  });
  const parsed = schema.safeParse(request.data);
  if (!parsed.success) {
    throw new HttpsError('invalid-argument', parsed.error.message);
  }

  const profileSnap = await db.collection('profiles').doc(auth.uid).get();
  if (!profileSnap.exists) {
    throw new HttpsError('not-found', 'User profile not found.');
  }
  const profile = profileSnap.data()!;
  const roomRef = db.collection('liveRooms').doc();
  const channelName = `live_${roomRef.id}`;

  await roomRef.set({
    id: roomRef.id,
    hostId: auth.uid,
    hostName: profile.username,
    hostAvatar: profile.avatarUrl || '',
    hostLevel: profile.level || 1,
    hostVipTier: profile.vipTier || 'none',
    title: parsed.data.title,
    category: parsed.data.category,
    country: parsed.data.country,
    countryCode: parsed.data.countryCode,
    channelName,
    themeId: parsed.data.themeId,
    status: 'live',
    viewerCount: 1,
    likesCount: 0,
    giftTotalCoins: 0,
    startedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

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
