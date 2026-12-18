import { z } from 'zod';
import {
  applySecurityHeaders,
  isVerifiedSuperAdmin,
  parseJsonBody,
  verifyBearerUser,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../../_auth.js';

const reportRequestSchema = z.object({
  accountId: z.string().max(128).optional(),
  days: z.number().int().min(1).max(90).optional(),
});

interface AdMobPublisherAccount {
  name?: string;
  publisherId?: string;
  reportingTimeZone?: string;
  currencyCode?: string;
}

interface AdMobReportChunk {
  row?: {
    dimensionValues?: Record<string, { value?: string }>;
    metricValues?: Record<string, { integerValue?: string; doubleValue?: number; microsValue?: string }>;
  };
}

function buildDateTuple(d: Date) {
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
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
    res.status(405).json({ error: 'METHOD_NOT_ALLOWED', message: 'Use POST for AdMob reports.' });
    return;
  }

  const user = await verifyBearerUser(req, res);
  if (!user) return;

  if (!isVerifiedSuperAdmin(user)) {
    res.status(403).json({
      error: 'SUPER_ADMIN_FORBIDDEN',
      message: 'Only the verified XEQI LIVE Super Admin can query AdMob reporting.',
    });
    return;
  }

  const rawTokenHeader = req.headers['x-google-admob-token'];
  const admobToken = (Array.isArray(rawTokenHeader) ? rawTokenHeader[0] : rawTokenHeader || '').trim();
  if (!admobToken) {
    res.status(200).json({
      connected: false,
      error: 'MISSING_ADMOB_OAUTH_TOKEN',
      message: 'Connect Google AdMob via OAuth to load live publisher reporting.',
    });
    return;
  }

  const bodyResult = parseJsonBody(req.body);
  if (!bodyResult.ok) {
    res.status(400).json({ error: 'INVALID_JSON', message: bodyResult.error });
    return;
  }

  const parsed = reportRequestSchema.safeParse(bodyResult.data);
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
      res.status(200).json({
        connected: false,
        error: errBody.error?.status || 'ADMOB_API_ERROR',
        message:
          errBody.error?.message ||
          `AdMob API returned HTTP ${accountsRes.status}. Ensure the AdMob API is enabled in Google Cloud and the signed-in Google account owns an AdMob publisher account.`,
      });
      return;
    }

    const accountsData = (await accountsRes.json()) as { account?: AdMobPublisherAccount[] };
    const accounts = (accountsData.account || []).map((a) => ({
      name: a.name || '',
      publisherId: a.publisherId || '',
      reportingTimeZone: a.reportingTimeZone || '',
      currencyCode: a.currencyCode || 'USD',
    }));

    if (accounts.length === 0) {
      res.status(200).json({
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

    const reportRes = await fetch(`https://admob.googleapis.com/v1/${targetAccount.name}/networkReport:generate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${admobToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        reportSpec: {
          dateRange: {
            startDate: buildDateTuple(startDate),
            endDate: buildDateTuple(endDate),
          },
          dimensions: ['DATE', 'FORMAT'],
          metrics: ['ESTIMATED_EARNINGS', 'IMPRESSIONS', 'CLICKS', 'OBSERVED_ECPM'],
          sortConditions: [{ dimension: 'DATE', order: 'DESCENDING' }],
        },
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!reportRes.ok) {
      const errBody = (await reportRes.json().catch(() => ({}))) as { error?: { message?: string; status?: string } };
      res.status(200).json({
        connected: false,
        accounts,
        error: errBody.error?.status || 'ADMOB_REPORT_ERROR',
        message: errBody.error?.message || `AdMob networkReport API returned HTTP ${reportRes.status}.`,
      });
      return;
    }

    const chunks = (await reportRes.json()) as AdMobReportChunk[];
    const rows = chunks
      .filter((c) => Boolean(c.row))
      .map((c) => {
        const dims = c.row?.dimensionValues || {};
        const metrics = c.row?.metricValues || {};
        const micros = Number(metrics.ESTIMATED_EARNINGS?.microsValue || 0);
        const earnings = micros / 1_000_000;
        const impressions = Number(metrics.IMPRESSIONS?.integerValue || 0);
        const clicks = Number(metrics.CLICKS?.integerValue || 0);
        const ecpmMicros = Number(metrics.OBSERVED_ECPM?.microsValue || 0);
        const ecpm =
          typeof metrics.OBSERVED_ECPM?.doubleValue === 'number'
            ? metrics.OBSERVED_ECPM.doubleValue
            : ecpmMicros / 1_000_000;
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

    res.status(200).json({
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
    res.status(200).json({
      connected: false,
      error: 'ADMOB_FETCH_FAILED',
      message: error instanceof Error ? error.message : 'Unable to reach Google AdMob Reporting API.',
    });
  }
}
