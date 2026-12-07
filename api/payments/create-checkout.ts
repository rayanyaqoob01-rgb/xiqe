import { z } from 'zod';
import {
  applySecurityHeaders,
  parseJsonBody,
  verifyBearerUser,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../_auth.js';

const checkoutSchema = z.object({
  packageId: z.string().min(1).max(64),
  coins: z.number().int().positive(),
  priceUsdCents: z.number().int().positive(),
  label: z.string().min(1).max(80),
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
        message:
          'Merchant payment credentials (STRIPE_SECRET_KEY) are not configured yet. Coin purchases require live Stripe merchant configuration.',
      });
      return;
    }

    const bodyResult = parseJsonBody(req.body);
    if (!bodyResult.ok) {
      res.status(400).json({ error: 'INVALID_JSON', message: bodyResult.error });
      return;
    }

    const parsed = checkoutSchema.safeParse(bodyResult.data);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid coin package payload.' });
      return;
    }

    const { packageId, coins, priceUsdCents, label } = parsed.data;
    const rawHost = req.headers.host;
    const hostHeader = Array.isArray(rawHost) ? rawHost[0] : rawHost;
    const appUrl = process.env.APP_URL || (hostHeader ? `https://${hostHeader}` : 'https://xeqi.vercel.app');

    const formBody = new URLSearchParams({
      mode: 'payment',
      'line_items[0][price_data][currency]': 'usd',
      'line_items[0][price_data][product_data][name]': `XEQI LIVE — ${label} (${coins.toLocaleString()} Coins)`,
      'line_items[0][price_data][unit_amount]': String(priceUsdCents),
      'line_items[0][quantity]': '1',
      success_url: `${appUrl}/?payment_session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/?payment_cancelled=true`,
      client_reference_id: user.uid,
      'metadata[userId]': user.uid,
      'metadata[packageId]': packageId,
      'metadata[coins]': String(coins),
    });

    const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeSecret}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formBody.toString(),
    });

    const data = (await response.json()) as { id?: string; url?: string; error?: { message?: string } };
    if (!response.ok || !data.url) {
      res.status(502).json({
        error: 'PAYMENT_GATEWAY_ERROR',
        message: data.error?.message || 'Unable to create checkout session with payment provider.',
      });
      return;
    }

    res.status(200).json({ sessionId: data.id, checkoutUrl: data.url });
  } catch (error) {
    res.status(500).json({
      error: 'CHECKOUT_FAILED',
      message: error instanceof Error ? error.message : 'Checkout initialization failed.',
    });
  }
}
