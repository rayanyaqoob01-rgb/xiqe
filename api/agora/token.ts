import agoraTokenPkg from 'agora-token';
import { z } from 'zod';
import {
  applySecurityHeaders,
  verifyBearerUser,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../_auth.js';

const { RtcTokenBuilder, RtcRole } = agoraTokenPkg;

const agoraTokenSchema = z.object({
  channelName: z
    .string()
    .min(3)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid channel name format'),
  roomType: z.enum(['live', 'party']),
  role: z.enum(['publisher', 'subscriber']),
  agoraUid: z.number().int().min(1).max(2147483647).optional(),
});

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  applySecurityHeaders(res);
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  const user = await verifyBearerUser(req, res);
  if (!user) return;

  if (!user.emailVerified && !user.phoneNumber) {
    res.status(403).json({
      error: 'VERIFICATION_REQUIRED',
      message: 'Please verify your email or phone number before joining or hosting live channels.',
    });
    return;
  }

  const parsed = agoraTokenSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message || 'Invalid Agora token request.',
    });
    return;
  }

  const appId = process.env.AGORA_APP_ID?.trim();
  const appCertificate = process.env.AGORA_APP_CERTIFICATE?.trim();
  if (!appId || !appCertificate) {
    res.status(503).json({
      error: 'AGORA_NOT_CONFIGURED',
      message:
        'Agora server credentials (AGORA_APP_ID and AGORA_APP_CERTIFICATE) are not configured in environment secrets yet.',
    });
    return;
  }

  const { channelName, role, agoraUid } = parsed.data;
  const expirationInSeconds = 3600;
  const currentTimestamp = Math.floor(Date.now() / 1000);
  const privilegeExpiredTs = currentTimestamp + expirationInSeconds;
  const rtcRole = role === 'publisher' ? RtcRole.PUBLISHER : RtcRole.SUBSCRIBER;
  const uidOrAccount = agoraUid ?? 0;

  const token =
    uidOrAccount > 0
      ? RtcTokenBuilder.buildTokenWithUid(
          appId,
          appCertificate,
          channelName,
          uidOrAccount,
          rtcRole,
          expirationInSeconds,
          privilegeExpiredTs
        )
      : RtcTokenBuilder.buildTokenWithUserAccount(
          appId,
          appCertificate,
          channelName,
          user.uid,
          rtcRole,
          expirationInSeconds,
          privilegeExpiredTs
        );

  res.status(200).json({
    token,
    appId,
    channelName,
    uid: uidOrAccount > 0 ? uidOrAccount : user.uid,
    role,
    expiresAt: privilegeExpiredTs,
  });
}
