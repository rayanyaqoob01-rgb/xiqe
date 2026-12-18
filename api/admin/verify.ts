import {
  applySecurityHeaders,
  isVerifiedSuperAdmin,
  verifyBearerUser,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../_auth.js';

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  applySecurityHeaders(res, req);
  if (req.method === 'OPTIONS') {
    res.status(204);
    if (typeof res.end === 'function') res.end();
    else res.json({});
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED', message: 'Use POST for Super Admin verification.' });
    return;
  }

  try {
    const user = await verifyBearerUser(req, res);
    if (!user) return;

    const isSuperAdmin = isVerifiedSuperAdmin(user);
    if (!isSuperAdmin) {
      res.status(403).json({
        error: 'SUPER_ADMIN_FORBIDDEN',
        message: 'Access restricted to the verified XEQI LIVE Super Admin account.',
        verified: false,
        isSuperAdmin: false,
        isBootstrappedAdmin: false,
      });
      return;
    }

    res.status(200).json({
      verified: true,
      uid: user.uid,
      email: user.email || null,
      emailVerified: user.emailVerified,
      isSuperAdmin: true,
      isBootstrappedAdmin: true,
    });
  } catch (error) {
    res.status(500).json({
      error: 'ADMIN_VERIFY_FAILED',
      message: error instanceof Error ? error.message : 'Admin verification failed.',
    });
  }
}
