import {
  applySecurityHeaders,
  parseJsonBody,
  verifyBearerUser,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../_auth.js';

const VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const ALLOWED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
  'youtu.be',
]);

function parseYouTubeId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_HOSTS.has(host)) return null;
  const segments = parsed.pathname.split('/').filter(Boolean);
  let id: string | null = null;
  if (host === 'youtu.be') id = segments[0] || null;
  else if (parsed.pathname === '/watch' || parsed.pathname === '/watch/') id = parsed.searchParams.get('v');
  else if (segments.length >= 2 && ['live', 'shorts', 'embed', 'v'].includes(segments[0])) id = segments[1];
  else id = parsed.searchParams.get('v');
  return id && VIDEO_ID_RE.test(id) ? id : null;
}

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

  const user = await verifyBearerUser(req, res);
  if (!user) return;

  const parsedBody = parseJsonBody(req.body);
  if (!parsedBody.ok) {
    res.status(400).json({ valid: false, error: 'INVALID_BODY', message: parsedBody.error });
    return;
  }

  const body = (parsedBody.data || {}) as { url?: unknown };
  const rawUrl = typeof body.url === 'string' ? body.url : '';
  const videoId = parseYouTubeId(rawUrl);
  if (!videoId) {
    res.status(400).json({
      valid: false,
      error: 'INVALID_YOUTUBE_URL',
      message: 'Please provide a valid YouTube watch, live, shorts, embed, or youtu.be link.',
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
      res.status(200).json({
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
    res.status(200).json({
      valid: true,
      videoId,
      canonicalUrl,
      title: (meta.title || `YouTube Video (${videoId})`).slice(0, 160),
      authorName: (meta.author_name || 'YouTube').slice(0, 64),
      thumbnailUrl: meta.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      embedRestricted: false,
    });
  } catch {
    res.status(200).json({
      valid: true,
      videoId,
      canonicalUrl,
      title: `YouTube Video (${videoId})`,
      authorName: 'YouTube',
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      embedRestricted: false,
    });
  }
}
