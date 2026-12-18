import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export const SUPER_ADMIN_EMAIL = 'rayanyaqoob01@gmail.com';
const EPHEMERAL_ACTION_SECRET = crypto.randomBytes(32).toString('hex');

export interface VercelLikeRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface VercelLikeResponse {
  status: (code: number) => VercelLikeResponse;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end?: () => void;
}

export interface VerifiedAuthUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
  phoneNumber?: string;
}

export function isVerifiedSuperAdmin(user: VerifiedAuthUser | null | undefined): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

export function signAdminActionReceipt(payload: {
  txId: string;
  auditId: string;
  action: string;
  targetType: string;
  targetId: string;
  adminUid: string;
  issuedAt: number;
}): string {
  const secret = process.env.ADMIN_ACTION_SECRET?.trim() || EPHEMERAL_ACTION_SECRET;
  const canonical = `${payload.txId}|${payload.auditId}|${payload.action}|${payload.targetType}|${payload.targetId}|${payload.adminUid}|${payload.issuedAt}`;
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

export function getFirebaseProjectId(): string {
  const envId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
  if (envId) return envId.trim();
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      if (typeof parsed.projectId === 'string') return parsed.projectId.trim();
    } catch {
      // Ignore parse failure
    }
  }
  return '';
}

export function ensureAdminApp(): boolean {
  const projectId = getFirebaseProjectId();
  if (getApps().length) {
    getApp();
    return true;
  }

  const serviceAccountRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (serviceAccountRaw) {
    try {
      const parsed = JSON.parse(serviceAccountRaw);
      initializeApp({
        credential: cert(parsed),
        ...(projectId ? { projectId } : {}),
      });
      return true;
    } catch (err) {
      console.error('Failed to initialize Firebase Admin from FIREBASE_SERVICE_ACCOUNT_JSON:', err);
    }
  }

  if (!projectId || projectId === 'remixed-project-id') return false;
  initializeApp({ projectId });
  return true;
}

export function parseJsonBody(body: unknown): { ok: true; data: unknown } | { ok: false; error: string } {
  if (body === undefined || body === null) {
    return { ok: true, data: {} };
  }
  if (typeof body === 'string') {
    if (!body.trim()) return { ok: true, data: {} };
    try {
      return { ok: true, data: JSON.parse(body) };
    } catch {
      return { ok: false, error: 'Malformed JSON request body.' };
    }
  }
  if (Buffer.isBuffer(body)) {
    const raw = body.toString('utf-8').trim();
    if (!raw) return { ok: true, data: {} };
    try {
      return { ok: true, data: JSON.parse(raw) };
    } catch {
      return { ok: false, error: 'Malformed JSON request body.' };
    }
  }
  return { ok: true, data: body };
}

export async function verifyBearerUser(
  req: VercelLikeRequest,
  res: VercelLikeResponse
): Promise<VerifiedAuthUser | null> {
  const rawAuth = req.headers.authorization;
  const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing Firebase ID token.' });
    return null;
  }

  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Empty Firebase ID token.' });
    return null;
  }

  if (!ensureAdminApp()) {
    res.status(503).json({ error: 'FIREBASE_NOT_CONFIGURED', message: 'Firebase project is not configured.' });
    return null;
  }

  try {
    const decoded = await getAuth().verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: Boolean(decoded.email_verified),
      phoneNumber: decoded.phone_number,
    };
  } catch (error) {
    res.status(401).json({
      error: 'INVALID_TOKEN',
      message: error instanceof Error ? error.message : 'Invalid or expired authentication token.',
    });
    return null;
  }
}

export function applySecurityHeaders(res: VercelLikeResponse, req?: VercelLikeRequest) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const rawOrigin = req?.headers?.origin;
  const origin = Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin;
  if (origin && (origin === 'https://xeqi.vercel.app' || origin.endsWith('.vercel.app') || origin.startsWith('http://localhost:'))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Google-AdMob-Token');
}
