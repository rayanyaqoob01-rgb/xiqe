import React, { useEffect, useState } from 'react';
import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { BarChart3, CheckCircle2, KeyRound, Link2, Save, ShieldAlert } from 'lucide-react';
import { getApiUrl, parseApiJson } from '../../lib/api';
import { auth, db, getAuthIdToken } from '../../lib/firebase';
import { authorizeAdminActionViaApi, recordAdminAuditLog } from '../../lib/firestoreService';
import type { AdMobConfig } from '../../types/xeqi';

interface AdMobReportRow {
  date: string;
  earningsMicros: number;
  impressions: number;
  clicks: number;
  observedEcpmMicros: number;
}

interface AdMobReportResponse {
  connected: boolean;
  accountName?: string;
  currencyCode?: string;
  totals?: {
    earningsUsd: number;
    impressions: number;
    clicks: number;
    observedEcpm: number;
  };
  rows?: AdMobReportRow[];
  message?: string;
}

interface AdminAdMobManagerProps {
  adminUid: string;
  adminEmail: string;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

const DEFAULT_ADMOB: Omit<AdMobConfig, 'updatedBy' | 'updatedAt'> = {
  id: 'admob',
  appId: '',
  bannerAdUnitId: '',
  interstitialAdUnitId: '',
  rewardedAdUnitId: '',
  placements: {
    homeBanner: false,
    partyBanner: false,
    roomExitInterstitial: false,
    rewardedCoins: false,
  },
  notes: '',
};

export const AdminAdMobManager: React.FC<AdminAdMobManagerProps> = ({
  adminUid,
  adminEmail,
  onFeedback,
  onError,
}) => {
  const [config, setConfig] = useState(DEFAULT_ADMOB);
  const [saving, setSaving] = useState(false);

  // Kept in memory only (never stored in localStorage or Firestore)
  const [adMobAccessToken, setAdMobAccessToken] = useState('');
  const [reportLoading, setReportLoading] = useState(false);
  const [reportData, setReportData] = useState<AdMobReportResponse | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'adminSettings', 'admob'), (snap) => {
      if (snap.exists()) {
        const d = snap.data() as AdMobConfig;
        setConfig({
          id: 'admob',
          appId: d.appId || '',
          bannerAdUnitId: d.bannerAdUnitId || '',
          interstitialAdUnitId: d.interstitialAdUnitId || '',
          rewardedAdUnitId: d.rewardedAdUnitId || '',
          placements: {
            homeBanner: Boolean(d.placements?.homeBanner),
            partyBanner: Boolean(d.placements?.partyBanner),
            roomExitInterstitial: Boolean(d.placements?.roomExitInterstitial),
            rewardedCoins: Boolean(d.placements?.rewardedCoins),
          },
          notes: d.notes || '',
        });
      }
    });
    return unsub;
  }, []);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    onError('');
    try {
      const receipt = await authorizeAdminActionViaApi({
        action: 'save_admob',
        targetType: 'adminSettings',
        targetId: 'admob',
      });
      await setDoc(doc(db, 'adminSettings', 'admob'), {
        ...config,
        id: 'admob',
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
      await recordAdminAuditLog({
        adminUid,
        adminEmail,
        action: 'save_admob',
        targetType: 'adminSettings',
        targetId: 'admob',
        summary: `Updated AdMob App/Unit configuration (${config.appId || 'no App ID set'})`,
        receipt,
      });
      onFeedback('AdMob App ID, Ad Unit IDs, and placement controls saved to Firestore.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save AdMob configuration.');
    } finally {
      setSaving(false);
    }
  };

  const fetchRealAdMobReports = async (oauthToken: string) => {
    setReportLoading(true);
    onError('');
    try {
      const idToken = await getAuthIdToken();
      const res = await fetch(getApiUrl('/api/admin/admob/reports'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
          'X-Google-AdMob-Token': oauthToken,
        },
        body: JSON.stringify({ days: 30 }),
      });
      const data = await parseApiJson<AdMobReportResponse>(res, 'AdMob Reporting endpoint');
      setReportData(data);
    } catch (err) {
      setReportData({
        connected: false,
        message: err instanceof Error ? err.message : 'AdMob API request failed.',
      });
    } finally {
      setReportLoading(false);
    }
  };

  const handleConnectAdMob = async () => {
    onError('');
    try {
      const provider = new GoogleAuthProvider();
      provider.addScope('https://www.googleapis.com/auth/admob.readonly');
      provider.setCustomParameters({
        login_hint: adminEmail,
        prompt: 'consent',
      });
      const cred = await signInWithPopup(auth, provider);
      const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
      const token = oauthCred?.accessToken || '';
      if (!token) {
        onError('Google sign-in completed, but no AdMob OAuth access token was returned.');
        return;
      }
      setAdMobAccessToken(token);
      await fetchRealAdMobReports(token);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Google AdMob OAuth authorization failed.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Live AdMob Reporting Card (Official API Only - Zero Mock Data) */}
      <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-display font-bold text-white">
                Google AdMob Live Revenue &amp; Mediation Reporting (30 Days)
              </h2>
            </div>
            <p className="text-[11px] text-purple-200/75 mt-1">
              Connects strictly via the official Google AdMob Reporting API using your Super Admin Google OAuth scope. No fabricated figures are ever displayed.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {adMobAccessToken && (
              <button
                type="button"
                disabled={reportLoading}
                onClick={() => void fetchRealAdMobReports(adMobAccessToken)}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white disabled:opacity-50"
              >
                {reportLoading ? 'Refreshing...' : 'Refresh Report'}
              </button>
            )}
            <button
              type="button"
              disabled={reportLoading}
              onClick={() => void handleConnectAdMob()}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-600 text-xs font-bold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Link2 className="w-3.5 h-3.5" />
              {adMobAccessToken ? 'Reconnect Google AdMob' : 'Connect Google AdMob'}
            </button>
          </div>
        </div>

        {!reportData ? (
          <div className="rounded-xl bg-black/30 border border-white/10 p-4 flex items-start gap-3 text-xs text-purple-200/80">
            <KeyRound className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-white">AdMob API Disconnected</p>
              <p className="mt-0.5">
                Click <strong>Connect Google AdMob</strong> to authorize{' '}
                <code className="text-sky-300">admob.readonly</code> in your Google Cloud project and pull live Earnings, Impressions, Clicks, and Observed eCPM.
              </p>
            </div>
          </div>
        ) : !reportData.connected ? (
          <div className="rounded-xl bg-rose-500/10 border border-rose-400/30 p-4 flex items-start gap-3 text-xs text-rose-200">
            <ShieldAlert className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Unable to retrieve live AdMob report</p>
              <p className="mt-1">{reportData.message || 'Ensure AdMob API is enabled in Google Cloud Console for this account.'}</p>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-xs text-emerald-300">
              <CheckCircle2 className="w-4 h-4" />
              <span>
                Connected to AdMob Account: <strong>{reportData.accountName}</strong> ({reportData.currencyCode || 'USD'})
              </span>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-xl bg-black/35 border border-white/10 p-3.5">
                <p className="text-[11px] text-purple-200/70">Estimated Earnings</p>
                <p className="mt-1 text-lg font-mono font-bold tabular-nums text-emerald-300">
                  ${Number(reportData.totals?.earningsUsd ?? 0).toFixed(2)}
                </p>
              </div>
              <div className="rounded-xl bg-black/35 border border-white/10 p-3.5">
                <p className="text-[11px] text-purple-200/70">Impressions</p>
                <p className="mt-1 text-lg font-mono font-bold tabular-nums text-white">
                  {Number(reportData.totals?.impressions ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="rounded-xl bg-black/35 border border-white/10 p-3.5">
                <p className="text-[11px] text-purple-200/70">Clicks</p>
                <p className="mt-1 text-lg font-mono font-bold tabular-nums text-white">
                  {Number(reportData.totals?.clicks ?? 0).toLocaleString()}
                </p>
              </div>
              <div className="rounded-xl bg-black/35 border border-white/10 p-3.5">
                <p className="text-[11px] text-purple-200/70">Observed eCPM</p>
                <p className="mt-1 text-lg font-mono font-bold tabular-nums text-amber-300">
                  ${Number(reportData.totals?.observedEcpm ?? 0).toFixed(2)}
                </p>
              </div>
            </div>

            {Array.isArray(reportData.rows) && reportData.rows.length > 0 && (
              <div className="rounded-xl border border-white/10 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-white/[0.04] text-purple-200/80 border-b border-white/10">
                    <tr>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3 text-right">Impressions</th>
                      <th className="py-2.5 px-3 text-right">Clicks</th>
                      <th className="py-2.5 px-3 text-right">eCPM</th>
                      <th className="py-2.5 px-3 text-right">Earnings</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] font-mono tabular-nums">
                    {reportData.rows.slice(0, 15).map((r) => (
                      <tr key={r.date}>
                        <td className="py-2 px-3 text-purple-100">{r.date}</td>
                        <td className="py-2 px-3 text-right text-white">{r.impressions.toLocaleString()}</td>
                        <td className="py-2 px-3 text-right text-white">{r.clicks.toLocaleString()}</td>
                        <td className="py-2 px-3 text-right text-amber-300">
                          ${(r.observedEcpmMicros / 1_000_000).toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right text-emerald-300">
                          ${(r.earningsMicros / 1_000_000).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* AdMob Unit Configuration Form */}
      <form
        onSubmit={(e) => void handleSaveConfig(e)}
        className="rounded-2xl bg-[#110C1E] border border-white/10 p-5 space-y-4 text-xs"
      >
        <h3 className="text-sm font-display font-bold text-white">AdMob App &amp; Unit IDs</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-purple-200/75 mb-1">AdMob App ID</label>
            <input
              type="text"
              value={config.appId}
              onChange={(e) => setConfig((c) => ({ ...c, appId: e.target.value }))}
              placeholder="ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY"
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-purple-200/75 mb-1">Banner Ad Unit ID</label>
            <input
              type="text"
              value={config.bannerAdUnitId}
              onChange={(e) => setConfig((c) => ({ ...c, bannerAdUnitId: e.target.value }))}
              placeholder="ca-app-pub-XXXXXXXXXXXXXXXX/BBBBBBBBBB"
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-purple-200/75 mb-1">Interstitial Ad Unit ID</label>
            <input
              type="text"
              value={config.interstitialAdUnitId}
              onChange={(e) => setConfig((c) => ({ ...c, interstitialAdUnitId: e.target.value }))}
              placeholder="ca-app-pub-XXXXXXXXXXXXXXXX/IIIIIIIIII"
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] text-purple-200/75 mb-1">Rewarded Video Ad Unit ID</label>
            <input
              type="text"
              value={config.rewardedAdUnitId}
              onChange={(e) => setConfig((c) => ({ ...c, rewardedAdUnitId: e.target.value }))}
              placeholder="ca-app-pub-XXXXXXXXXXXXXXXX/RRRRRRRRRR"
              className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          {(
            [
              ['homeBanner', 'Enable Home Feed Banner Ad'],
              ['partyBanner', 'Enable Party Rooms Banner Ad'],
              ['roomExitInterstitial', 'Enable Interstitial on Room Exit'],
              ['rewardedCoins', 'Enable Rewarded Ad for Bonus Points/Coins'],
            ] as const
          ).map(([key, label]) => (
            <label
              key={key}
              className="flex items-center justify-between p-3 rounded-xl bg-black/30 border border-white/10 cursor-pointer"
            >
              <span className="text-purple-100">{label}</span>
              <input
                type="checkbox"
                checked={config.placements[key]}
                onChange={(e) =>
                  setConfig((c) => ({
                    ...c,
                    placements: { ...c.placements, [key]: e.target.checked },
                  }))
                }
                className="w-4 h-4 accent-sky-500"
              />
            </label>
          ))}
        </div>

        <div>
          <label className="block text-[11px] text-purple-200/75 mb-1">Admin Notes</label>
          <input
            type="text"
            maxLength={240}
            value={config.notes}
            onChange={(e) => setConfig((c) => ({ ...c, notes: e.target.value }))}
            placeholder="Android release build notes or AdMob mediation configuration..."
            className="w-full min-h-[40px] px-3 rounded-xl bg-black/40 border border-white/15 text-white"
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6D28D9] text-xs font-bold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving...' : 'Save AdMob Configuration'}
        </button>
      </form>
    </div>
  );
};
