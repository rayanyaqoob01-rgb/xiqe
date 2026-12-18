import React, { useMemo, useState } from 'react';
import { Award, CheckCircle2, Clock, Crown, Search, ShieldOff, XCircle } from 'lucide-react';
import { adminReviewHostApplication } from '../../lib/firestoreService';
import type { CoinWallet, HostApplication, UserProfile } from '../../types/xeqi';

interface AdminHostManagerProps {
  adminUid: string;
  adminEmail: string;
  applications: HostApplication[];
  profiles: UserProfile[];
  wallets: Record<string, CoinWallet>;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminHostManager: React.FC<AdminHostManagerProps> = ({
  adminUid,
  adminEmail,
  applications,
  profiles,
  wallets,
  onFeedback,
  onError,
}) => {
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [search, setSearch] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const profileMap = useMemo(() => {
    const m: Record<string, UserProfile> = {};
    profiles.forEach((p) => {
      m[p.uid] = p;
    });
    return m;
  }, [profiles]);

  const filteredApps = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return applications.filter((a) => {
      if (filter === 'rejected' && a.status !== 'rejected' && a.status !== 'suspended') return false;
      if (filter !== 'all' && filter !== 'rejected' && a.status !== filter) return false;
      if (!needle) return true;
      return (
        a.username.toLowerCase().includes(needle) ||
        a.xeqiId.toLowerCase().includes(needle) ||
        a.category.toLowerCase().includes(needle)
      );
    });
  }, [applications, filter, search]);

  const handleReview = async (
    app: HostApplication,
    status: 'approved' | 'rejected' | 'suspended',
    verified: boolean
  ) => {
    setBusyId(app.id);
    onError('');
    try {
      await adminReviewHostApplication({
        adminUid,
        adminEmail,
        application: app,
        status,
        verified,
        reviewNote: reviewNotes[app.id] || '',
      });
      onFeedback(`Host application for ${app.username} updated to ${status.toUpperCase()}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to review host application.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          {(
            [
              ['pending', 'Pending'],
              ['approved', 'Approved Hosts'],
              ['rejected', 'Rejected / Suspended'],
              ['all', 'All'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                filter === id
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                  : 'bg-[#110C1E] border border-white/10 text-purple-200/80 hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px]">
          <Search className="w-4 h-4 text-purple-300/60 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search host name or XEQI ID..."
            className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-[#110C1E] border border-white/10 text-xs text-white"
          />
        </div>
      </div>

      {filteredApps.length === 0 ? (
        <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-10 text-center space-y-2 text-xs text-purple-200/70">
          <Crown className="w-7 h-7 text-amber-300/60 mx-auto" />
          <p>No host applications in the "{filter}" queue.</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {filteredApps.map((app) => {
            const prof = profileMap[app.userId];
            const wallet = wallets[app.userId];
            const isBusy = busyId === app.id;
            return (
              <div
                key={app.id}
                className="rounded-2xl bg-[#110C1E] border border-white/10 p-4 space-y-3 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-full bg-purple-700/40 overflow-hidden flex items-center justify-center font-bold text-white shrink-0">
                      {app.avatarUrl ? (
                        <img src={app.avatarUrl} alt={app.username} className="w-full h-full object-cover" />
                      ) : (
                        app.username.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-white">{app.username}</span>
                        <span className="font-mono text-purple-300/80">ID: {app.xeqiId}</span>
                        {app.verified && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                            <Award className="w-3 h-3" />
                            Verified Host
                          </span>
                        )}
                      </div>
                      <p className="text-purple-200/75 mt-0.5">
                        Category: <strong>{app.category}</strong> · Country: {app.country || 'Global'}
                        {app.sampleSchedule ? ` · Schedule: ${app.sampleSchedule}` : ''}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-lg uppercase font-bold text-[10px] ${
                      app.status === 'approved'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : app.status === 'pending'
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {app.status}
                  </span>
                </div>

                <p className="rounded-xl bg-black/30 border border-white/[0.06] p-3 text-purple-100/90">
                  {app.bio}
                </p>

                <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono tabular-nums text-purple-200/80">
                  <span>Lv.{prof?.level ?? 1}</span>
                  <span>Followers: {(prof?.followersCount ?? 0).toLocaleString()}</span>
                  <span>Earned Diamonds: {(wallet?.earnedDiamonds ?? 0).toLocaleString()}</span>
                  <span>Total Score: {(prof?.totalScore ?? 0).toLocaleString()}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
                  <input
                    type="text"
                    maxLength={300}
                    value={reviewNotes[app.id] ?? app.reviewNote ?? ''}
                    onChange={(e) =>
                      setReviewNotes((prev) => ({ ...prev, [app.id]: e.target.value }))
                    }
                    placeholder="Optional review / feedback note..."
                    className="flex-1 min-w-[180px] min-h-[36px] px-3 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
                  />

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleReview(app, 'approved', true)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Approve &amp; Verify
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleReview(app, 'rejected', false)}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-purple-100 font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleReview(app, 'suspended', false)}
                    className="px-3 py-1.5 rounded-xl bg-rose-600/25 hover:bg-rose-600/40 text-rose-200 font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    <ShieldOff className="w-3.5 h-3.5" />
                    Suspend
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Existing Verified/Active Hosts Summary */}
      <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-4 space-y-2.5 text-xs">
        <div className="flex items-center gap-2 text-purple-200 font-semibold">
          <Clock className="w-4 h-4 text-purple-400" />
          Current Verified Hosts ({profiles.filter((p) => p.isHost).length})
        </div>
        <div className="flex flex-wrap gap-2">
          {profiles
            .filter((p) => p.isHost)
            .map((h) => (
              <span
                key={h.uid}
                className="px-3 py-1.5 rounded-xl bg-black/35 border border-white/10 text-purple-100 inline-flex items-center gap-1.5"
              >
                <Crown className="w-3.5 h-3.5 text-amber-300" />
                {h.username} <span className="font-mono text-purple-300/70">#{h.xeqiId}</span>
              </span>
            ))}
        </div>
      </div>
    </div>
  );
};
