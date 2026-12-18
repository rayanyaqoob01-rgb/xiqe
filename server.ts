import 'dotenv/config';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import agoraTokenPkg from 'agora-token';
import { z } from 'zod';

const { RtcTokenBuilder, RtcRole } = agoraTokenPkg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HEX_32_RE = /^[0-9a-fA-F]{32}$/;
const SUPER_ADMIN_EMAIL = 'rayanyaqoob01@gmail.com';
const EPHEMERAL_ADMIN_SECRET = crypto.randomBytes(32).toString('hex');

// Load firebase-applet-config.json or env safely
function loadFirebaseProjectId(): string {
  const envId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
  if (envId && envId.trim()) return envId.trim();
  const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) {
    return '';
  }
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    return typeof raw.projectId === 'string' ? raw.projectId.trim() : '';
  } catch {
    return '';
  }
}

const projectId = loadFirebaseProjectId();
function initializeFirebaseAdminOnce() {
  if (getApps().length) {
    getApp();
    return;
  }
  const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (serviceAccountRaw) {
    try {
      const parsed = JSON.parse(serviceAccountRaw);
      initializeApp({
        credential: cert(parsed),
        ...(projectId ? { projectId } : {}),
      });
      return;
    } catch (err) {
      console.error('Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON:', err);
    }
  }
  if (projectId && projectId !== 'remixed-project-id') {
    initializeApp({ projectId });
  }
}

initializeFirebaseAdminOnce();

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

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return false;
  const configured = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const appUrl = process.env.APP_URL?.trim();
  const explicit = new Set<string>([
    'https://xeqi.vercel.app',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5173',
    ...(appUrl ? [appUrl] : []),
    ...configured,
  ]);
  if (explicit.has(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.run\.app$/i.test(origin)) return true;
  return false;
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

function isVerifiedSuperAdminUser(user?: AuthedRequest['authUser']): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!isVerifiedSuperAdminUser(req.authUser)) {
    res.status(403).json({
      error: 'SUPER_ADMIN_FORBIDDEN',
      message: 'Access restricted to the verified XEQI LIVE Super Admin account.',
    });
    return;
  }
  next();
}

function signAdminReceipt(payload: {
  txId: string;
  auditId: string;
  action: string;
  targetType: string;
  targetId: string;
  adminUid: string;
  issuedAt: number;
}): string {
  const secret = process.env.ADMIN_ACTION_SECRET?.trim() || EPHEMERAL_ADMIN_SECRET;
  const canonical = `${payload.txId}|${payload.auditId}|${payload.action}|${payload.targetType}|${payload.targetId}|${payload.adminUid}|${payload.issuedAt}`;
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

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

const callAuthSchema = z.object({
  receiverId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  callType: z.enum(['audio', 'video']),
});

const roomPinVerifySchema = z.object({
  pin: z.string().min(1).max(64),
  expectedHash: z.string().min(16).max(128).regex(/^[a-fA-F0-9]+$/),
});

const adminAuthorizeActionSchema = z.object({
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

const admobReportSchema = z.object({
  accountId: z.string().max(128).optional(),
  days: z.number().int().min(1).max(90).optional(),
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

  // Security headers + CORS for Vercel Serverless & local preview API calls
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const origin = req.headers.origin;
    if (origin && isAllowedOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Google-AdMob-Token');
      res.setHeader('Access-Control-Max-Age', '86400');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '64kb' }));

  // Handle malformed JSON request bodies cleanly as JSON (never HTML)
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({
        error: 'INVALID_JSON',
        message: 'Malformed JSON request body.',
      });
      return;
    }
    next(err);
  });

  // Public runtime capabilities status (never exposes secrets)
  app.get('/api/health', (_req, res) => {
    const agoraAppId = process.env.AGORA_APP_ID?.trim() || '';
    const agoraCert = process.env.AGORA_APP_CERTIFICATE?.trim() || '';
    const stripeKey = process.env.STRIPE_SECRET_KEY?.trim() || '';
    res.json({
      status: 'ok',
      agoraConfigured: Boolean(HEX_32_RE.test(agoraAppId) && HEX_32_RE.test(agoraCert)),
      agoraAppIdPresent: Boolean(agoraAppId),
      paymentConfigured: Boolean(stripeKey),
      firebaseProjectConfigured: Boolean(projectId && projectId !== 'remixed-project-id'),
      timestamp: new Date().toISOString(),
    });
  });

  // Secure server-side Agora RTC token generation
  app.post('/api/agora/token', requireFirebaseAuth, (req: AuthedRequest, res) => {
    try {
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
      const expiresAt = Math.floor(Date.now() / 1000) + expirationInSeconds;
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
          message: 'Failed to generate a valid Agora RTC token.',
        });
        return;
      }

      res.json({
        token,
        appId,
        channelName,
        uid: uidOrAccount > 0 ? uidOrAccount : user.uid,
        role,
        expiresAt,
      });
    } catch (error) {
      console.error('Agora token route error:', error);
      res.status(500).json({
        error: 'AGORA_TOKEN_ENDPOINT_ERROR',
        message: error instanceof Error ? error.message : 'Unexpected error while generating Agora token.',
      });
    }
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

  // Private 1-to-1 Call Authorization (Audio 50-point billing check metadata)
  app.post('/api/calls/authorize', requireFirebaseAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (!user.emailVerified && !user.phoneNumber) {
      res.status(403).json({
        error: 'VERIFICATION_REQUIRED',
        message: 'Please verify your email or phone number before placing private calls.',
      });
      return;
    }

    const parsed = callAuthSchema.safeParse(req.body);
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

    res.json({
      authorized: true,
      callId,
      channelName,
      callType: parsed.data.callType,
      pointCost,
      idempotencyKey: `call_charge_${callId}`,
    });
  });

  // Party Room PIN Verification (constant-time SHA-256 compare)
  app.post('/api/rooms/verify-password', requireFirebaseAuth, (req, res) => {
    const parsed = roomPinVerifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid PIN verification payload.' });
      return;
    }
    const computedHex = crypto.createHash('sha256').update(parsed.data.pin.trim()).digest('hex');
    const a = Buffer.from(computedHex, 'hex');
    const b = Buffer.from(parsed.data.expectedHash.toLowerCase(), 'hex');
    const valid = a.length === b.length && crypto.timingSafeEqual(a, b);
    res.json({ valid });
  });

  // Exclusive Super Admin Verification (requires verified rayanyaqoob01@gmail.com)
  app.post('/api/admin/verify', requireFirebaseAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (!isVerifiedSuperAdminUser(user)) {
      res.status(403).json({
        error: 'SUPER_ADMIN_FORBIDDEN',
        message: 'Access restricted to the verified XEQI LIVE Super Admin account.',
        verified: false,
        isSuperAdmin: false,
        isBootstrappedAdmin: false,
      });
      return;
    }
    res.json({
      verified: true,
      uid: user.uid,
      email: user.email || null,
      emailVerified: user.emailVerified,
      isSuperAdmin: true,
      isBootstrappedAdmin: true,
    });
  });

  // Server-Authorized Super Admin Privileged Action Receipt
  app.post('/api/admin/authorize-action', requireFirebaseAuth, requireSuperAdmin, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const parsed = adminAuthorizeActionSchema.safeParse(req.body);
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
    const signature = signAdminReceipt({
      txId,
      auditId,
      action: parsed.data.action,
      targetType: parsed.data.targetType,
      targetId: parsed.data.targetId,
      adminUid: user.uid,
      issuedAt,
    });

    res.json({
      authorized: true,
      txId,
      auditId,
      signature,
      issuedAt,
    });
  });

  // Live Google AdMob Reporting API Proxy (Super Admin OAuth token in header, zero fake metrics)
  app.post('/api/admin/admob/reports', requireFirebaseAuth, requireSuperAdmin, async (req: AuthedRequest, res) => {
    const rawHeader = req.headers['x-google-admob-token'];
    const admobToken = (Array.isArray(rawHeader) ? rawHeader[0] : rawHeader || '').trim();
    if (!admobToken) {
      res.json({
        connected: false,
        error: 'MISSING_ADMOB_OAUTH_TOKEN',
        message: 'Connect Google AdMob via OAuth to load live publisher reporting.',
      });
      return;
    }

    const parsed = admobReportSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid AdMob report request parameters.' });
      return;
    }

    try {
      const accountsRes = await fetch('https://admob.googleapis.com/v1/accounts', {
        headers: { Authorization: `Bearer ${admobToken}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!accountsRes.ok) {
        const errBody = (await accountsRes.json().catch(() => ({}))) as { error?: { message?: string; status?: string } };
        res.json({
          connected: false,
          error: errBody.error?.status || 'ADMOB_API_ERROR',
          message:
            errBody.error?.message ||
            `AdMob API returned HTTP ${accountsRes.status}. Ensure the AdMob API is enabled in Google Cloud and the signed-in Google account owns an AdMob publisher account.`,
        });
        return;
      }

      const accountsData = (await accountsRes.json()) as {
        account?: { name?: string; publisherId?: string; reportingTimeZone?: string; currencyCode?: string }[];
      };
      const accounts = (accountsData.account || []).map((a) => ({
        name: a.name || '',
        publisherId: a.publisherId || '',
        reportingTimeZone: a.reportingTimeZone || '',
        currencyCode: a.currencyCode || 'USD',
      }));
      if (accounts.length === 0) {
        res.json({
          connected: false,
          error: 'NO_ADMOB_PUBLISHER_ACCOUNT',
          message: 'No Google AdMob publisher account was found for this Google account.',
        });
        return;
      }

      const targetAccount =
        (parsed.data.accountId && accounts.find((a) => a.name === parsed.data.accountId || a.publisherId === parsed.data.accountId)) ||
        accounts[0];
      const days = parsed.data.days ?? 30;
      const endDate = new Date();
      const startDate = new Date(endDate.getTime() - days * 86_400_000);
      const toTuple = (d: Date) => ({
        year: d.getUTCFullYear(),
        month: d.getUTCMonth() + 1,
        day: d.getUTCDate(),
      });

      const reportRes = await fetch(`https://admob.googleapis.com/v1/${targetAccount.name}/networkReport:generate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${admobToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          reportSpec: {
            dateRange: { startDate: toTuple(startDate), endDate: toTuple(endDate) },
            dimensions: ['DATE', 'FORMAT'],
            metrics: ['ESTIMATED_EARNINGS', 'IMPRESSIONS', 'CLICKS', 'OBSERVED_ECPM'],
            sortConditions: [{ dimension: 'DATE', order: 'DESCENDING' }],
          },
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!reportRes.ok) {
        const errBody = (await reportRes.json().catch(() => ({}))) as { error?: { message?: string; status?: string } };
        res.json({
          connected: false,
          accounts,
          error: errBody.error?.status || 'ADMOB_REPORT_ERROR',
          message: errBody.error?.message || `AdMob networkReport API returned HTTP ${reportRes.status}.`,
        });
        return;
      }

      const chunks = (await reportRes.json()) as {
        row?: {
          dimensionValues?: Record<string, { value?: string }>;
          metricValues?: Record<string, { integerValue?: string; doubleValue?: number; microsValue?: string }>;
        };
      }[];
      const rows = chunks
        .filter((c) => Boolean(c.row))
        .map((c) => {
          const dims = c.row?.dimensionValues || {};
          const metrics = c.row?.metricValues || {};
          const earnings = Number(metrics.ESTIMATED_EARNINGS?.microsValue || 0) / 1_000_000;
          const impressions = Number(metrics.IMPRESSIONS?.integerValue || 0);
          const clicks = Number(metrics.CLICKS?.integerValue || 0);
          const ecpm =
            typeof metrics.OBSERVED_ECPM?.doubleValue === 'number'
              ? metrics.OBSERVED_ECPM.doubleValue
              : Number(metrics.OBSERVED_ECPM?.microsValue || 0) / 1_000_000;
          return {
            date: dims.DATE?.value || '',
            format: dims.FORMAT?.value || 'ALL',
            earnings,
            impressions,
            clicks,
            ecpm,
          };
        });

      const totals = rows.reduce(
        (acc, r) => ({
          earnings: acc.earnings + r.earnings,
          impressions: acc.impressions + r.impressions,
          clicks: acc.clicks + r.clicks,
        }),
        { earnings: 0, impressions: 0, clicks: 0 }
      );

      res.json({
        connected: true,
        account: targetAccount,
        accounts,
        rows,
        totals: {
          ...totals,
          ecpm: totals.impressions > 0 ? (totals.earnings / totals.impressions) * 1000 : 0,
        },
      });
    } catch (error) {
      res.json({
        connected: false,
        error: 'ADMOB_FETCH_FAILED',
        message: error instanceof Error ? error.message : 'Unable to reach Google AdMob Reporting API.',
      });
    }
  });

  // Official YouTube URL parser + oEmbed metadata lookup for Cinema Mode (strict allowlisted host)
  app.post('/api/youtube/validate', requireFirebaseAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (!checkRateLimit(`yt:${user.uid}`, 30, 60_000)) {
      res.status(429).json({ error: 'RATE_LIMITED', message: 'Too many YouTube validation requests.' });
      return;
    }

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 500) {
      res.status(400).json({
        valid: false,
        error: 'INVALID_YOUTUBE_URL',
        message: 'Please enter a valid YouTube link.',
      });
      return;
    }

    const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(normalized);
    } catch {
      res.status(400).json({ valid: false, error: 'INVALID_YOUTUBE_URL', message: 'Malformed YouTube URL.' });
      return;
    }

    const allowedHosts = new Set([
      'youtube.com',
      'www.youtube.com',
      'm.youtube.com',
      'music.youtube.com',
      'youtube-nocookie.com',
      'www.youtube-nocookie.com',
      'youtu.be',
    ]);
    const host = parsedUrl.hostname.toLowerCase();
    if (!allowedHosts.has(host)) {
      res.status(400).json({
        valid: false,
        error: 'UNSUPPORTED_HOST',
        message: 'Only official YouTube links (youtube.com or youtu.be) are supported.',
      });
      return;
    }

    const segments = parsedUrl.pathname.split('/').filter(Boolean);
    let videoId: string | null = null;
    if (host === 'youtu.be') videoId = segments[0] || null;
    else if (parsedUrl.pathname === '/watch' || parsedUrl.pathname === '/watch/') {
      videoId = parsedUrl.searchParams.get('v');
    } else if (segments.length >= 2 && ['live', 'shorts', 'embed', 'v'].includes(segments[0])) {
      videoId = segments[1];
    } else {
      videoId = parsedUrl.searchParams.get('v');
    }

    if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      res.status(400).json({
        valid: false,
        error: 'INVALID_VIDEO_ID',
        message: 'Could not find a valid YouTube video ID in that link.',
      });
      return;
    }

    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (!oembedRes.ok) {
        res.json({
          valid: true,
          videoId,
          canonicalUrl,
          title: `YouTube Video (${videoId})`,
          authorName: 'YouTube',
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          embedRestricted: oembedRes.status === 401 || oembedRes.status === 403,
        });
        return;
      }
      const meta = (await oembedRes.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      res.json({
        valid: true,
        videoId,
        canonicalUrl,
        title: (meta.title || `YouTube Video (${videoId})`).slice(0, 160),
        authorName: (meta.author_name || 'YouTube').slice(0, 64),
        thumbnailUrl: meta.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        embedRestricted: false,
      });
    } catch {
      res.json({
        valid: true,
        videoId,
        canonicalUrl,
        title: `YouTube Video (${videoId})`,
        authorName: 'YouTube',
        thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        embedRestricted: false,
      });
    }
  });

  // Ensure unknown /api/* paths always return structured JSON 404 (never HTML)
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'NOT_FOUND',
      message: 'API endpoint not found.',
    });
  });

  // Vite dev middleware or production static/API-only serving
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(indexHtmlPath);
      });
    } else {
      app.get('/', (_req, res) => {
        res.json({
          status: 'ok',
          service: 'xeqi-live-api',
          health: '/api/health',
        });
      });
      app.use((_req, res) => {
        res.status(404).json({ error: 'NOT_FOUND', message: 'Route not found.' });
      });
    }
  }

  // Global Express JSON error handler (prevents default Express HTML 500 responses)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled Express error:', err);
    if (res.headersSent) return;
    res.status(500).json({
      error: 'INTERNAL_SERVER_ERROR',
      message: err instanceof Error ? err.message : 'Unexpected server error.',
    });
  });

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`XEQI LIVE server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start XEQI LIVE server:', err);
  process.exit(1);
});
