import {
  applySecurityHeaders,
  getFirebaseProjectId,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from './_auth.js';

export default function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  applySecurityHeaders(res);
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }
  const agoraAppId = process.env.AGORA_APP_ID || '';
  const agoraCert = process.env.AGORA_APP_CERTIFICATE || '';
  const stripeKey = process.env.STRIPE_SECRET_KEY || '';
  const projectId = getFirebaseProjectId();

  res.status(200).json({
    status: 'ok',
    agoraConfigured: Boolean(agoraAppId && agoraCert),
    agoraAppIdPresent: Boolean(agoraAppId),
    paymentConfigured: Boolean(stripeKey),
    firebaseProjectConfigured: Boolean(projectId && projectId !== 'remixed-project-id'),
    timestamp: new Date().toISOString(),
  });
}
