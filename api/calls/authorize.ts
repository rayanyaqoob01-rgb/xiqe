import crypto from 'crypto';
import { z } from 'zod';
import {
  applySecurityHeaders,
  parseJsonBody,
  verifyBearerUser,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../_auth.js';

const callAuthSchema = z.object({
  receiverId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  callType: z.enum(['audio', 'video']),
});

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  applySecurityHeaders(res, req);

  if (req.method === 'OPTIONS') {
    res.status(204);
    if (typeof res.end === 'function') res.end();
    else res.json({});
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED', message: 'Use POST for call authorization.' });
    return;
  }

  const user = await verifyBearerUser(req, res);
  if (!user) return;

  if (!user.emailVerified && !user.phoneNumber) {
    res.status(403).json({
      error: 'VERIFICATION_REQUIRED',
      message: 'Please verify your email or phone number before placing private calls.',
    });
    return;
  }

  const bodyResult = parseJsonBody(req.body);
  if (!bodyResult.ok) {
    res.status(400).json({ error: 'INVALID_JSON', message: bodyResult.error });
    return;
  }

  const parsed = callAuthSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid call authorization request.' });
    return;
  }

  if (parsed.data.receiverId === user.uid) {
    res.status(400).json({ error: 'SELF_CALL_FORBIDDEN', message: 'You cannot place a call to yourself.' });
    return;
  }

  const callId = `call_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const channelName = `c_${callId}`.slice(0, 64);
  const pointCost = parsed.data.callType === 'audio' ? 50 : 0;

  res.status(200).json({
    authorized: true,
    callId,
    channelName,
    callType: parsed.data.callType,
    pointCost,
    idempotencyKey: `call_charge_${callId}`,
  });
}
