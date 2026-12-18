import crypto from 'crypto';
import { z } from 'zod';
import {
  applySecurityHeaders,
  parseJsonBody,
  verifyBearerUser,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../_auth.js';

const verifySchema = z.object({
  pin: z.string().min(1).max(64),
  expectedHash: z.string().min(16).max(128).regex(/^[a-fA-F0-9]+$/),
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
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED', message: 'Use POST to verify room password.' });
    return;
  }

  const user = await verifyBearerUser(req, res);
  if (!user) return;

  const bodyResult = parseJsonBody(req.body);
  if (!bodyResult.ok) {
    res.status(400).json({ error: 'INVALID_JSON', message: bodyResult.error });
    return;
  }

  const parsed = verifySchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid PIN verification payload.' });
    return;
  }

  const computedHex = crypto.createHash('sha256').update(parsed.data.pin.trim()).digest('hex');
  const a = Buffer.from(computedHex, 'hex');
  const b = Buffer.from(parsed.data.expectedHash.toLowerCase(), 'hex');
  const valid = a.length === b.length && crypto.timingSafeEqual(a, b);

  res.status(200).json({ valid });
}
