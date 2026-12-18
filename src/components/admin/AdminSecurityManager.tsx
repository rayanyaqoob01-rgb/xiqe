import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  FileCheck2,
  Flag,
  History,
  Plus,
  ShieldCheck,
  UserX,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  authorizeAdminActionViaApi,
  generateId,
  recordAdminAuditLog,
} from '../../lib/firestoreService';
import type {
  AdminAuditLog,
  LoginHistoryRecord,
  ModerationReport,
  SuspiciousActivityRecord,
  UserPrivate,
  UserProfile,
} from '../../types/xeqi';

interface AdminSecurityManagerProps {
  adminUid: string;
  adminEmail: string;
  reports: ModerationReport[];
  auditLogs: AdminAuditLog[];
  loginHistory: LoginHistoryRecord[];
  suspiciousEvents: SuspiciousActivityRecord[];
  profiles: UserProfile[];
  privates: Record<string, UserPrivate>;
  onFeedback: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminSecurityManager: React.FC<AdminSecurityManagerProps> = ({
  adminUid,
  adminEmail,
  reports,
  auditLogs,
  loginHistory,
  suspiciousEvents,
  profiles,
  privates,
  onFeedback,
  onError,
}) => {
  const [subTab, setSubTab] = useState<'reports' | 'suspicious' | 'logins' | 'audit'>('reports');
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});
  const [flagUserId, setFlagUserId] = useState('');
  const [flagSeverity, setFlagSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [flagCategory, setFlagCategory] = useState('unusual_activity');
  const [flagDetail, setFlagDetail] = useState('');
  const [busy, setBusy] = useState(false);

  const restrictedAccounts = useMemo(
    () =>
      profiles.filter((p) => {
        const st = privates[p.uid]?.status;
        return st === 'suspended' || st === 'banned';
      }),
    [profiles, privates]
  );

  const handleResolveReport = async (
    report: ModerationReport,
    status: 'resolved' | 'dismissed'
  ) => {
    setBusy(true);
    onError('');
    try {
      const receipt = await authorizeAdminActionViaApi({
        action: 'resolve_report',
        targetType: 'report',
        targetId: report.id,
      });
      await updateDoc(doc(db, 'reports', report.id), {
        status,
        resolutionNote: (resolutionNotes[report.id] || '').slice(0, 300),
        reviewedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
      await recordAdminAuditLog({
        adminUid,
        adminEmail,
        action: 'resolve_report',
        targetType: 'report',
        targetId: report.id,
        summary: `Marked report (${report.reason}) as ${status}`,
        receipt,
      });
      onFeedback(`Report marked as ${status}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to resolve report.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSuspiciousEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!flagUserId.trim() || !flagDetail.trim()) return;
    setBusy(true);
    onError('');
    try {
      const eventId = generateId('susp');
      const matched = profiles.find((p) => p.uid === flagUserId.trim() || p.xeqiId === flagUserId.trim());
      const targetUid = matched?.uid || flagUserId.trim();

      const receipt = await authorizeAdminActionViaApi({
        action: 'resolve_suspicious',
        targetType: 'suspiciousActivity',
        targetId: eventId,
      });

      await setDoc(doc(db, 'suspiciousActivity', eventId), {
        id: eventId,
        userId: targetUid,
        username: (matched?.username || '').slice(0, 64),
        severity: flagSeverity,
        category: flagCategory.trim().slice(0, 64),
        detail: flagDetail.trim().slice(0, 400),
        status: 'open',
        reviewedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordAdminAuditLog({
        adminUid,
        adminEmail,
        action: 'resolve_suspicious',
        targetType: 'suspiciousActivity',
        targetId: eventId,
        summary: `Flagged suspicious activity (${flagSeverity}) for ${matched?.username || targetUid}`,
        receipt,
      });

      setFlagUserId('');
      setFlagDetail('');
      onFeedback('Security flag recorded.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to create security flag.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateSuspiciousStatus = async (
    ev: SuspiciousActivityRecord,
    nextStatus: 'investigating' | 'resolved' | 'dismissed'
  ) => {
    setBusy(true);
    onError('');
    try {
      const receipt = await authorizeAdminActionViaApi({
        action: 'resolve_suspicious',
        targetType: 'suspiciousActivity',
        targetId: ev.id,
      });
      await updateDoc(doc(db, 'suspiciousActivity', ev.id), {
        status: nextStatus,
        reviewedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
      await recordAdminAuditLog({
        adminUid,
        adminEmail,
        action: 'resolve_suspicious',
        targetType: 'suspiciousActivity',
        targetId: ev.id,
        summary: `Updated suspicious event ${ev.id} -> ${nextStatus}`,
        receipt,
      });
      onFeedback(`Security event updated to ${nextStatus}.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update security event.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['reports', `Moderation Reports (${reports.length})`, <Flag className="w-3.5 h-3.5" key="f" />],
              ['suspicious', `Suspicious Monitor (${suspiciousEvents.length})`, <AlertTriangle className="w-3.5 h-3.5" key="s" />],
              ['logins', `Login History (${loginHistory.length})`, <History className="w-3.5 h-3.5" key="l" />],
              ['audit', `Admin Audit Logs (${auditLogs.length})`, <FileCheck2 className="w-3.5 h-3.5" key="a" />],
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`px-3.5 py-2 rounded-xl font-semibold inline-flex items-center gap-1.5 ${
                subTab === id
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-white'
                  : 'bg-[#110C1E] border border-white/10 text-purple-200/80 hover:text-white'
              }`}
            >
              {icon}
              {label}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-400/25 text-rose-200">
          <UserX className="w-3.5 h-3.5" />
          Restricted Accounts: <strong className="font-mono">{restrictedAccounts.length}</strong>
        </div>
      </div>

      {subTab === 'reports' && (
        <div className="space-y-3">
          {reports.length === 0 ? (
            <div className="rounded-2xl bg-[#110C1E] border border-white/10 p-8 text-center text-purple-200/70">
              No moderation reports submitted.
            </div>
          ) : (
            reports.map((r) => (
              <div
                key={r.id}
                className="rounded-2xl bg-[#110C1E] border border-white/10 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-white text-sm">{r.reason}</p>
                    <p className="text-purple-200/75">
                      Target: {r.targetType} ({r.targetUserId || r.targetRoomId || 'N/A'}) · Status:{' '}
                      <strong className="uppercase text-amber-300">{r.status}</strong>
                    </p>
                  </div>
                </div>
                {r.details && <p className="text-purple-100/85 bg-black/30 rounded-xl p-2.5">{r.details}</p>}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    maxLength={300}
                    value={resolutionNotes[r.id] ?? r.resolutionNote ?? ''}
                    onChange={(e) =>
                      setResolutionNotes((prev) => ({ ...prev, [r.id]: e.target.value }))
                    }
                    placeholder="Resolution note..."
                    className="flex-1 min-w-[180px] min-h-[36px] px-3 rounded-xl bg-black/40 border border-white/15 text-white"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResolveReport(r, 'resolved')}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-semibold disabled:opacity-50"
                  >
                    Resolve
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleResolveReport(r, 'dismissed')}
                    className="px-3 py-1.5 rounded-xl bg-white/10 text-purple-100 disabled:opacity-50"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'suspicious' && (
        <div className="space-y-4">
          <form
            onSubmit={(e) => void handleCreateSuspiciousEvent(e)}
            className="rounded-2xl bg-[#110C1E] border border-white/10 p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div>
              <label className="block text-[11px] text-purple-200/75 mb-1">User UID or XEQI ID</label>
              <input
                type="text"
                required
                value={flagUserId}
                onChange={(e) => setFlagUserId(e.target.value)}
                placeholder="UID or XEQI ID"
                className="w-full min-h-[38px] px-3 rounded-xl bg-black/40 border border-white/15 text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-purple-200/75 mb-1">Severity</label>
              <select
                value={flagSeverity}
                onChange={(e) => setFlagSeverity(e.target.value as typeof flagSeverity)}
                className="w-full min-h-[38px] px-3 rounded-xl bg-black/40 border border-white/15 text-white"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-purple-200/75 mb-1">Category</label>
              <input
                type="text"
                required
                value={flagCategory}
                onChange={(e) => setFlagCategory(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-xl bg-black/40 border border-white/15 text-white"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="block text-[11px] text-purple-200/75 mb-1">Detail</label>
              <input
                type="text"
                required
                maxLength={400}
                value={flagDetail}
                onChange={(e) => setFlagDetail(e.target.value)}
                placeholder="Describe suspicious pattern or chargeback risk..."
                className="w-full min-h-[38px] px-3 rounded-xl bg-black/40 border border-white/15 text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[38px] px-4 rounded-xl bg-amber-500 text-slate-950 font-bold inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Flag Activity
            </button>
          </form>

          <div className="space-y-2.5">
            {suspiciousEvents.map((ev) => (
              <div
                key={ev.id}
                className="rounded-2xl bg-[#110C1E] border border-white/10 p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        ev.severity === 'critical' || ev.severity === 'high'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {ev.severity}
                    </span>
                    <span className="font-bold text-white">{ev.username || ev.userId}</span>
                    <span className="text-purple-300/70">· {ev.category}</span>
                  </div>
                  <p className="text-purple-100/85 mt-1">{ev.detail}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono uppercase text-purple-300">{ev.status}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleUpdateSuspiciousStatus(ev, 'investigating')}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-200"
                  >
                    Investigate
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleUpdateSuspiciousStatus(ev, 'resolved')}
                    className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-200"
                  >
                    Resolve
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'logins' && (
        <div className="rounded-2xl bg-[#110C1E] border border-white/10 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-white/[0.04] text-purple-200/80 border-b border-white/10">
              <tr>
                <th className="py-3 px-4">UID</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Provider</th>
                <th className="py-3 px-4">Host</th>
                <th className="py-3 px-4">Client</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {loginHistory.map((row) => (
                <tr key={row.id}>
                  <td className="py-2.5 px-4 font-mono text-purple-200">{row.uid.slice(0, 12)}…</td>
                  <td className="py-2.5 px-4 text-white">{row.email || '—'}</td>
                  <td className="py-2.5 px-4 text-sky-300">{row.provider}</td>
                  <td className="py-2.5 px-4 font-mono text-purple-200/80">{row.hostname}</td>
                  <td className="py-2.5 px-4 text-purple-300/70 truncate max-w-xs">{row.userAgent}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'audit' && (
        <div className="rounded-2xl bg-[#110C1E] border border-white/10 divide-y divide-white/[0.06]">
          {auditLogs.length === 0 ? (
            <div className="p-8 text-center text-purple-200/70">
              <ShieldCheck className="w-6 h-6 mx-auto text-purple-300/60 mb-2" />
              No Super Admin actions logged yet.
            </div>
          ) : (
            auditLogs.map((log) => (
              <div key={log.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-purple-600/30 text-purple-200 font-mono text-[10px]">
                      {log.action}
                    </span>
                    <span className="font-semibold text-white">{log.summary}</span>
                  </div>
                  <p className="text-[11px] text-purple-300/70 mt-0.5">
                    By {log.adminEmail} · Target: {log.targetType}/{log.targetId}
                  </p>
                </div>
                {log.serverReceiptId && (
                  <span className="font-mono text-[10px] text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 px-2.5 py-1 rounded-lg">
                    Receipt: {log.serverReceiptId} · HMAC {log.serverSignature?.slice(0, 12)}…
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
