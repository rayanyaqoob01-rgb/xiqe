import { z } from 'zod';
import {
  applySecurityHeaders,
  parseJsonBody,
  verifyBearerUser,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../_auth.js';

const verifyReceiptSchema = z.object({
  sessionId: z.string().min(8).max(200),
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
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const user = await verifyBearerUser(req, res);
    if (!user) return;

    const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim();
    if (!stripeSecret) {
      res.status(503).json({
        error: 'PAYMENT_NOT_CONFIGURED',
        message: 'Merchant payment credentials (STRIPE_SECRET_KEY) are not configured yet.',
      });
      return;
    }

    const bodyResult = parseJsonBody(req.body);
    if (!bodyResult.ok) {
      res.status(400).json({ error: 'INVALID_JSON', message: bodyResult.error });
      return;
    }

    const parsed = verifyReceiptSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid payment session ID.' });
      return;
    }

    const response = await fetch(
      `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(parsed.data.sessionId)}`,
      {
        headers: { Authorization: `Bearer ${stripeSecret}` },
      }
    );
    const session = (await response.json()) as {
      id?: string;
      payment_status?: string;
      client_reference_id?: string;
      metadata?: { userId?: string; packageId?: string; coins?: string };
    };

    if (!response.ok || session.payment_status !== 'paid') {
      res.status(402).json({
        error: 'PAYMENT_NOT_PAID',
        message: 'Payment receipt could not be verified as paid.',
      });
      return;
    }

    if (session.client_reference_id !== user.uid && session.metadata?.userId !== user.uid) {
      res.status(403).json({ error: 'FORBIDDEN', message: 'Session does not belong to authenticated user.' });
      return;
    }

    res.status(200).json({
      verified: true,
      sessionId: session.id,
      packageId: session.metadata?.packageId || '',
      coins: Number(session.metadata?.coins || 0),
    });
  } catch (error) {
    res.status(500).json({
      error: 'VERIFICATION_FAILED',
      message: error instanceof Error ? error.message : 'Receipt verification failed.',
    });
  }
}
