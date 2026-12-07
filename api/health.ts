import {
  applySecurityHeaders,
  getFirebaseProjectId,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from './_auth.js';

export default function handler(req: VercelLikeRequest, res: VercelLikeResponse) {
  applySecurityHeaders(res, req);
  if (req.method === 'OPTIONS') {
    res.status(204);
    if (typeof res.end === 'function') res.end();
    else res.json({});
    return;
  }
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
    return;
  }
  const agoraAppId = process.env.AGORA_APP_ID?.trim() || '';
  const agoraCert = process.env.AGORA_APP_CERTIFICATE?.trim() || '';
  const stripeKey = process.env.STRIPE_SECRET_KEY?.trim() || '';
  const projectId = getFirebaseProjectId();

  res.status(200).json({
    status: 'ok',
    agoraConfigured: Boolean(/^[0-9a-fA-F]{32}$/.test(agoraAppId) && /^[0-9a-fA-F]{32}$/.test(agoraCert)),
    agoraAppIdPresent: Boolean(agoraAppId),
    paymentConfigured: Boolean(stripeKey),
    firebaseProjectConfigured: Boolean(projectId && projectId !== 'remixed-project-id'),
    timestamp: new Date().toISOString(),
  });
}
