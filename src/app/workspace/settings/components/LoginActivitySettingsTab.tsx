'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Laptop,
  Smartphone,
  Tablet,
  RefreshCw,
  LogOut,
  MapPin,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Globe,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getOrCreateDeviceId } from '@/components/settings/LoginSessionTracker';

export interface LoginSessionRow {
  id: string;
  user_id: string;
  workspace_id?: string | null;
  device_id: string;
  device_name: string;
  device_type: 'desktop' | 'mobile' | 'tablet' | string;
  browser?: string | null;
  os?: string | null;
  ip_address?: string | null;
  location?: string | null;
  is_revoked: boolean;
  revoked_at?: string | null;
  created_at: string;
  last_active_at: string;
  is_current?: boolean;
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return 'Unknown';
  const ts = new Date(iso).getTime();
  if (isNaN(ts)) return 'Unknown';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Active now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hr${diffHr === 1 ? '' : 's'} ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay} day${diffDay === 1 ? '' : 's'} ago`;
  return new Date(ts).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function DeviceIcon({ type }: { type?: string | null }) {
  const t = String(type || '').toLowerCase();
  if (t === 'mobile') return <Smartphone className="w-5 h-5" />;
  if (t === 'tablet') return <Tablet className="w-5 h-5" />;
  return <Laptop className="w-5 h-5" />;
}

export default function LoginActivitySettingsTab({
  onShowToast,
}: {
  onShowToast: (msg: string) => void;
}) {
  const [sessions, setSessions] = useState<LoginSessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationRequired, setMigrationRequired] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingAll, setRevokingAll] = useState(false);
  const [showRevoked, setShowRevoked] = useState(false);

  const loadSessions = useCallback(async (registerFirst = false) => {
    setLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        setLoading(false);
        return;
      }
      const deviceId = getOrCreateDeviceId();
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      };

      if (registerFirst && deviceId) {
        await fetch('/api/workspace/login-sessions', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            device_id: deviceId,
            workspace_id: localStorage.getItem('active_workspace_id') || null,
          }),
        }).catch(() => {});
      }

      const res = await fetch(
        `/api/workspace/login-sessions?device_id=${encodeURIComponent(deviceId)}`,
        { headers, cache: 'no-store' }
      );
      const json = await res.json().catch(() => ({}));
      if (json?.success) {
        setMigrationRequired(Boolean(json.migrationRequired));
        setSessions(Array.isArray(json.sessions) ? json.sessions : []);
      }
    } catch {
      onShowToast('Could not load login activity');
    } finally {
      setLoading(false);
    }
  }, [onShowToast]);

  useEffect(() => {
    loadSessions(true);
  }, [loadSessions]);

  const handleRevokeOne = async (row: LoginSessionRow) => {
    const confirmMsg = row.is_current
      ? 'Log out of THIS device? You will be redirected to login.'
      : `Log out "${row.device_name}"? That device will be signed out immediately.`;
    if (!confirm(confirmMsg)) return;

    setRevokingId(row.id);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) return;

      const res = await fetch(
        `/api/workspace/login-sessions?session_id=${encodeURIComponent(row.id)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${session.access_token}` },
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        onShowToast(json.error || 'Failed to log out device');
        return;
      }

      if (row.is_current) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        window.location.href = '/login?reason=session_revoked';
        return;
      }

      setSessions((prev) =>
        prev.map((s) =>
          s.id === row.id
            ? { ...s, is_revoked: true, revoked_at: new Date().toISOString() }
            : s
        )
      );
      onShowToast(`Logged out "${row.device_name}"!`);
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeAllOthers = async () => {
    const otherCount = sessions.filter((s) => !s.is_revoked && !s.is_current).length;
    if (otherCount === 0) return;
    if (!confirm(`Log out all ${otherCount} other device(s)? Only this device will stay signed in.`)) {
      return;
    }

    setRevokingAll(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) return;
      const deviceId = getOrCreateDeviceId();

      const res = await fetch(
        `/api/workspace/login-sessions?revoke_others=1&current_device_id=${encodeURIComponent(deviceId)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${session.access_token}` },
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        onShowToast(json.error || 'Failed to log out other devices');
        return;
      }

      // Also revoke Supabase refresh tokens for all other sessions (best effort)
      await supabase.auth.signOut({ scope: 'others' }).catch(() => {});

      const nowIso = new Date().toISOString();
      setSessions((prev) =>
        prev.map((s) =>
          !s.is_current && !s.is_revoked
            ? { ...s, is_revoked: true, revoked_at: nowIso }
            : s
        )
      );
      onShowToast(`Logged out ${otherCount} other device(s)!`);
    } finally {
      setRevokingAll(false);
    }
  };

  const activeSessions = sessions.filter((s) => !s.is_revoked);
  const currentSession = activeSessions.find((s) => s.is_current) || null;
  const otherActiveSessions = activeSessions.filter((s) => !s.is_current);
  const revokedSessions = sessions.filter((s) => s.is_revoked);

  return (
    <div className="bg-white border border-amber-200/90 rounded-2xl p-6 shadow-xs space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-amber-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-black text-amber-950">Login Activity &amp; Active Devices</h2>
            <p className="text-xs font-medium text-zinc-500">
              See every device &amp; browser where your StudioCore account is logged in and remotely log out anytime.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => loadSessions(true)}
            disabled={loading}
            className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {otherActiveSessions.length > 0 && (
            <button
              type="button"
              onClick={handleRevokeAllOthers}
              disabled={revokingAll}
              className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{revokingAll ? 'Logging out...' : `Log Out All Others (${otherActiveSessions.length})`}</span>
            </button>
          )}
        </div>
      </div>

      {migrationRequired ? (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 space-y-2">
          <div className="flex items-center gap-2 text-xs font-black">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <span>One-time Supabase Table Setup Required</span>
          </div>
          <p className="text-xs text-amber-900/90">
            Run the SQL migration file <code className="bg-white px-1.5 py-0.5 rounded border border-amber-200">src/lib/migrations/20261222_create_user_login_sessions.sql</code> in your Supabase SQL Editor once to enable live multi-device Login Activity tracking and remote logout.
          </p>
        </div>
      ) : loading ? (
        <div className="py-12 text-center text-zinc-500 space-y-2">
          <RefreshCw className="w-6 h-6 animate-spin mx-auto text-amber-600" />
          <p className="text-xs font-bold">Loading active devices...</p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* This Device */}
          {currentSession && (
            <div className="space-y-2">
              <div className="text-[11px] font-black uppercase tracking-wider text-zinc-500">
                This Device
              </div>
              <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                    <DeviceIcon type={currentSession.device_type} />
                  </div>
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-black text-slate-900 truncate">
                        {currentSession.device_name}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-800 text-[10px] font-black">
                        <CheckCircle2 className="w-3 h-3" /> Active Now
                      </span>
                    </div>
                    <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-600 font-medium">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-emerald-600" />
                        {currentSession.location || 'Location unavailable'}
                      </span>
                      {currentSession.ip_address && (
                        <span className="inline-flex items-center gap-1">
                          <Globe className="w-3 h-3 text-slate-400" />
                          {currentSession.ip_address}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        Logged in {formatRelativeTime(currentSession.created_at)}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRevokeOne(currentSession)}
                  disabled={revokingId === currentSession.id}
                  className="px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 border border-rose-200 text-rose-600 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Log Out</span>
                </button>
              </div>
            </div>
          )}

          {/* Other Active Devices */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-black uppercase tracking-wider text-zinc-500">
                Where You&apos;re Logged In ({otherActiveSessions.length} Other {otherActiveSessions.length === 1 ? 'Device' : 'Devices'})
              </span>
            </div>

            {otherActiveSessions.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#FAF8F5] border border-dashed border-amber-200 text-center space-y-1">
                <p className="text-xs font-bold text-slate-700">No other devices are logged in</p>
                <p className="text-[11px] text-slate-500">
                  Whenever your account is opened on another Chrome, Android, iPhone, or PC, it will appear here automatically.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {otherActiveSessions.map((row) => {
                  const activeNow =
                    Date.now() - new Date(row.last_active_at).getTime() < 5 * 60 * 1000;
                  return (
                    <div
                      key={row.id}
                      className="p-4 rounded-2xl bg-[#FAF8F5] hover:bg-white border border-amber-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-white border border-amber-200 text-amber-800 flex items-center justify-center shrink-0">
                          <DeviceIcon type={row.device_type} />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-black text-slate-900 truncate">
                              {row.device_name}
                            </span>
                            {activeNow && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-black">
                                Active Now
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-600 font-medium">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-amber-600" />
                              {row.location || 'Location unavailable'}
                            </span>
                            {row.ip_address && (
                              <span className="inline-flex items-center gap-1">
                                <Globe className="w-3 h-3 text-slate-400" />
                                {row.ip_address}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-400" />
                              Last active {formatRelativeTime(row.last_active_at)}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400">
                            First login: {new Date(row.created_at).toLocaleString('en-IN')}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRevokeOne(row)}
                        disabled={revokingId === row.id}
                        className="px-3.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-600 hover:text-white border border-rose-200 text-rose-700 text-xs font-black flex items-center gap-1.5 cursor-pointer shrink-0 transition disabled:opacity-50"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>{revokingId === row.id ? 'Logging out...' : 'Log Out'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recently Logged Out Devices */}
          {revokedSessions.length > 0 && (
            <div className="pt-3 border-t border-amber-100 space-y-2">
              <button
                type="button"
                onClick={() => setShowRevoked((v) => !v)}
                className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-zinc-500 hover:text-amber-950 cursor-pointer"
              >
                {showRevoked ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                <span>Recently Logged Out ({revokedSessions.length})</span>
              </button>

              {showRevoked && (
                <div className="space-y-1.5">
                  {revokedSessions.map((row) => (
                    <div
                      key={row.id}
                      className="p-3 rounded-xl bg-zinc-50 border border-zinc-200 flex items-center justify-between gap-3 opacity-80"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-white border border-zinc-200 text-zinc-400 flex items-center justify-center shrink-0">
                          <DeviceIcon type={row.device_type} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-zinc-700 truncate">{row.device_name}</div>
                          <div className="text-[10px] text-zinc-500">
                            {row.location || 'Unknown location'}
                            {row.ip_address ? ` • ${row.ip_address}` : ''}
                            {row.revoked_at ? ` • Logged out ${formatRelativeTime(row.revoked_at)}` : ''}
                          </div>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-zinc-200 text-zinc-600 text-[10px] font-bold shrink-0">
                        Logged Out
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
