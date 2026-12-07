import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import agoraTokenPkg from 'agora-token';
import { z } from 'zod';

const { RtcTokenBuilder, RtcRole } = agoraTokenPkg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load firebase-applet-config.json safely
function loadFirebaseProjectId(): string {
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    return process.env.FIREBASE_PROJECT_ID || '';
  }
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  return typeof raw.projectId === 'string' ? raw.projectId : '';
}

const projectId = loadFirebaseProjectId();
if (projectId && projectId !== 'remixed-project-id') {
  if (!getApps().length) {
    initializeApp({ projectId });
  } else {
    getApp();
  }
}

interface AuthedRequest extends Request {
  authUser?: {
    uid: string;
    email?: string;
    emailVerified: boolean;
    phoneNumber?: string;
  };
}

// Sliding-window in-memory rate limiter
const rateBuckets = new Map<string, number[]>();
function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const timestamps = (rateBuckets.get(key) || []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxRequests) {
    rateBuckets.set(key, timestamps);
    return false;
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  return true;
}

async function requireFirebaseAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing Firebase ID token.' });
    return;
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Empty Firebase ID token.' });
    return;
  }

  try {
    if (!getApps().length) {
      res.status(503).json({ error: 'FIREBASE_NOT_CONFIGURED', message: 'Firebase project is not configured.' });
      return;
    }
    const decoded = await getAuth().verifyIdToken(idToken);
    req.authUser = {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: Boolean(decoded.email_verified),
      phoneNumber: decoded.phone_number,
    };
    next();
  } catch (error) {
    res.status(401).json({
      error: 'INVALID_TOKEN',
      message: error instanceof Error ? error.message : 'Invalid or expired authentication token.',
    });
  }
}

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

const checkoutSchema = z.object({
  packageId: z.string().min(1).max(64),
  coins: z.number().int().positive(),
  priceUsdCents: z.number().int().positive(),
  label: z.string().min(1).max(80),
});

const verifyReceiptSchema = z.object({
  sessionId: z.string().min(8).max(200),
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Public runtime capabilities status (never exposes secrets)
  app.get('/api/health', (_req, res) => {
    const agoraAppId = process.env.AGORA_APP_ID || '';
    const agoraCert = process.env.AGORA_APP_CERTIFICATE || '';
    const stripeKey = process.env.STRIPE_SECRET_KEY || '';
    res.json({
      status: 'ok',
      agoraConfigured: Boolean(agoraAppId && agoraCert),
      agoraAppIdPresent: Boolean(agoraAppId),
      paymentConfigured: Boolean(stripeKey),
      firebaseProjectConfigured: Boolean(projectId && projectId !== 'remixed-project-id'),
      timestamp: new Date().toISOString(),
    });
  });

  // Secure server-side Agora RTC token generation
  app.post('/api/agora/token', requireFirebaseAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (!user.emailVerified && !user.phoneNumber) {
      res.status(403).json({
        error: 'VERIFICATION_REQUIRED',
        message: 'Please verify your email or phone number before joining or hosting live channels.',
      });
      return;
    }

    if (!checkRateLimit(`agora:${user.uid}`, 30, 60_000)) {
      res.status(429).json({
        error: 'RATE_LIMITED',
        message: 'Too many token requests. Please wait a moment and try again.',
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

    res.json({
      token,
      appId,
      channelName,
      uid: uidOrAccount > 0 ? uidOrAccount : user.uid,
      role,
      expiresAt: privilegeExpiredTs,
    });
  });

  // Payment Checkout Creation (Stripe REST API — never simulates fake purchases)
  app.post('/api/payments/create-checkout', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (!checkRateLimit(`pay:${user.uid}`, 10, 60_000)) {
      res.status(429).json({ error: 'RATE_LIMITED', message: 'Too many checkout requests.' });
      return;
    }

    const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim();
    if (!stripeSecret) {
      res.status(503).json({
        error: 'PAYMENT_NOT_CONFIGURED',
        message:
          'Merchant payment credentials (STRIPE_SECRET_KEY) are not configured yet. Coin purchases require live Stripe merchant configuration.',
      });
      return;
    }

    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid coin package payload.' });
      return;
    }

    const { packageId, coins, priceUsdCents, label } = parsed.data;
    const appUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;

    try {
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

      res.json({ sessionId: data.id, checkoutUrl: data.url });
    } catch (error) {
      res.status(500).json({
        error: 'CHECKOUT_FAILED',
        message: error instanceof Error ? error.message : 'Checkout initialization failed.',
      });
    }
  });

  // Payment Receipt Verification (strictly validates paid session on server)
  app.post('/api/payments/verify', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const stripeSecret = process.env.STRIPE_SECRET_KEY?.trim();
    if (!stripeSecret) {
      res.status(503).json({
        error: 'PAYMENT_NOT_CONFIGURED',
        message: 'Merchant payment credentials (STRIPE_SECRET_KEY) are not configured yet.',
      });
      return;
    }

    const parsed = verifyReceiptSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid payment session ID.' });
      return;
    }

    try {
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

      res.json({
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
  });

  // Admin verification probe (requires verified email matching admin email or registry)
  app.post('/api/admin/verify', requireFirebaseAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const isAdminEmail = user.emailVerified && user.email === 'rayanyaqoob01@gmail.com';
    res.json({
      uid: user.uid,
      email: user.email || null,
      emailVerified: user.emailVerified,
      isBootstrappedAdmin: isAdminEmail,
    });
  });

  // Vite dev middleware or production static serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`XEQI LIVE server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start XEQI LIVE server:', err);
  process.exit(1);
});
