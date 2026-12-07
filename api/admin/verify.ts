import {
  applySecurityHeaders,
  verifyBearerUser,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../_auth.js';

export default async function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  applySecurityHeaders(res);
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }

  const user = await verifyBearerUser(req, res);
  if (!user) return;

  const isAdminEmail = user.emailVerified && user.email === 'rayanyaqoob01@gmail.com';
  res.status(200).json({
    uid: user.uid,
    email: user.email || null,
    emailVerified: user.emailVerified,
    isBootstrappedAdmin: isAdminEmail,
  });
}
