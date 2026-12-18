import crypto from 'crypto';
import { z } from 'zod';
import {
  applySecurityHeaders,
  isVerifiedSuperAdmin,
  parseJsonBody,
  signAdminActionReceipt,
  verifyBearerUser,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../_auth.js';

const authorizeActionSchema = z.object({
  action: z.enum([
    'adjust_coins',
    'adjust_points',
    'adjust_score',
    'review_host',
    'publish_gift',
    'update_gift',
    'delete_gift',
    'bulk_gifts',
    'suspend_user',
    'suspend_room',
    'save_admob',
    'save_vip_catalog',
    'resolve_report',
    'broadcast_notification',
    'resolve_suspicious',
  ]),
  targetType: z.string().min(1).max(48),
  targetId: z.string().min(1).max(160),
  amount: z.number().finite().optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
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
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED', message: 'Use POST for admin action authorization.' });
    return;
  }

  const user = await verifyBearerUser(req, res);
  if (!user) return;

  if (!isVerifiedSuperAdmin(user)) {
    res.status(403).json({
      error: 'SUPER_ADMIN_FORBIDDEN',
      message: 'Only the verified XEQI LIVE Super Admin may authorize privileged operations.',
    });
    return;
  }

  const bodyResult = parseJsonBody(req.body);
  if (!bodyResult.ok) {
    res.status(400).json({ error: 'INVALID_JSON', message: bodyResult.error });
    return;
  }

  const parsed = authorizeActionSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: parsed.error.issues[0]?.message || 'Invalid admin authorization payload.',
    });
    return;
  }

  const issuedAt = Date.now();
  const suffix = crypto.randomBytes(4).toString('hex');
  const txId = `adtx_${issuedAt}_${suffix}`;
  const auditId = `aud_${issuedAt}_${suffix}`;
  const signature = signAdminActionReceipt({
    txId,
    auditId,
    action: parsed.data.action,
    targetType: parsed.data.targetType,
    targetId: parsed.data.targetId,
    adminUid: user.uid,
    issuedAt,
  });

  res.status(200).json({
    authorized: true,
    txId,
    auditId,
    signature,
    issuedAt,
  });
}
