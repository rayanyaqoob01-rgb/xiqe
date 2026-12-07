import {
  applySecurityHeaders,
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
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const user = await verifyBearerUser(req, res);
    if (!user) return;

    const isAdminEmail = user.emailVerified && user.email === 'rayanyaqoob01@gmail.com';
    res.status(200).json({
      uid: user.uid,
      email: user.email || null,
      emailVerified: user.emailVerified,
      isBootstrappedAdmin: isAdminEmail,
    });
  } catch (error) {
    res.status(500).json({
      error: 'ADMIN_VERIFY_FAILED',
      message: error instanceof Error ? error.message : 'Admin verification failed.',
    });
  }
}
