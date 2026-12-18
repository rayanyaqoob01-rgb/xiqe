import agoraTokenPkg from 'agora-token';
import { z } from 'zod';
import {
  applySecurityHeaders,
  parseJsonBody,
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
  roomType: z.enum(['live', 'party', 'call']),
  role: z.enum(['publisher', 'subscriber']),
  agoraUid: z.number().int().min(1).max(2147483647).optional(),
});

const HEX_32_RE = /^[0-9a-fA-F]{32}$/;

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  applySecurityHeaders(res, req);

  if (req.method === 'OPTIONS') {
    res.status(204);
    if (typeof res.end === 'function') res.end();
    else res.json({});
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED', message: 'Use POST for token requests.' });
    return;
  }

  try {
    const user = await verifyBearerUser(req, res);
    if (!user) return;

    if (!user.emailVerified && !user.phoneNumber) {
      res.status(403).json({
        error: 'VERIFICATION_REQUIRED',
        message: 'Please verify your email or phone number before joining or hosting live channels.',
      });
      return;
    }

    const bodyResult = parseJsonBody(req.body);
    if (!bodyResult.ok) {
      res.status(400).json({ error: 'INVALID_JSON', message: bodyResult.error });
      return;
    }

    const parsed = agoraTokenSchema.safeParse(bodyResult.data);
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

    if (!HEX_32_RE.test(appId) || !HEX_32_RE.test(appCertificate)) {
      res.status(503).json({
        error: 'AGORA_INVALID_CONFIG',
        message:
          'Agora server credentials (AGORA_APP_ID or AGORA_APP_CERTIFICATE) are malformed. Expected 32-character hex strings.',
      });
      return;
    }

    const { channelName, role, agoraUid } = parsed.data;
    const expirationInSeconds = 3600;
    const currentTimestamp = Math.floor(Date.now() / 1000);
    const expiresAt = currentTimestamp + expirationInSeconds;
    const rtcRole = role === 'publisher' ? RtcRole.PUBLISHER : RtcRole.SUBSCRIBER;
    const uidOrAccount = agoraUid ?? 0;

    // RtcTokenBuilder2 expects tokenExpire and privilegeExpire as relative seconds from now
    const token =
      uidOrAccount > 0
        ? RtcTokenBuilder.buildTokenWithUid(
            appId,
            appCertificate,
            channelName,
            uidOrAccount,
            rtcRole,
            expirationInSeconds,
            expirationInSeconds
          )
        : RtcTokenBuilder.buildTokenWithUserAccount(
            appId,
            appCertificate,
            channelName,
            user.uid,
            rtcRole,
            expirationInSeconds,
            expirationInSeconds
          );

    if (!token || !token.startsWith('007')) {
      res.status(500).json({
        error: 'AGORA_TOKEN_GENERATION_FAILED',
        message: 'Failed to build a valid Agora RTC token.',
      });
      return;
    }

    res.status(200).json({
      token,
      appId,
      channelName,
      uid: uidOrAccount > 0 ? uidOrAccount : user.uid,
      role,
      expiresAt,
    });
  } catch (error) {
    console.error('Agora token endpoint error:', error);
    res.status(500).json({
      error: 'AGORA_TOKEN_ENDPOINT_ERROR',
      message: error instanceof Error ? error.message : 'Unexpected server error while generating Agora token.',
    });
  }
}
