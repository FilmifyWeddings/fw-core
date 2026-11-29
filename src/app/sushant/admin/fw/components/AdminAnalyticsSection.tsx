'use client';

import React, { useMemo, useState } from 'react';
import {
  TrendingUp, PieChart, HardDrive, AlertTriangle,
  Calendar, ArrowUpRight, Sparkles, Clock, Users
} from 'lucide-react';
import type { StudioItem } from './StudiosMasterTable';

interface AdminAnalyticsSectionProps {
  studios: StudioItem[];
  onInspectStudio: (
    studio: StudioItem,
    initialTab?: 'overview' | 'crm' | 'team' | 'media' | 'integrations' | 'overrides'
  ) => void;
  isLoading?: boolean;
}

const PLAN_LABELS: Record<string, { label: string; color: string; bar: string }> = {
  trial: { label: '14-Day Trial', color: 'text-amber-700 bg-amber-50 border-amber-200', bar: 'bg-amber-400' },
  solo: { label: 'Solo', color: 'text-sky-700 bg-sky-50 border-sky-200', bar: 'bg-sky-500' },
  pro: { label: 'Studio Pro', color: 'text-indigo-700 bg-indigo-50 border-indigo-200', bar: 'bg-indigo-500' },
  studio: { label: 'Studio Agency', color: 'text-purple-700 bg-purple-50 border-purple-200', bar: 'bg-purple-500' },
  vip: { label: 'Lifetime VIP', color: 'text-emerald-700 bg-emerald-50 border-emerald-200', bar: 'bg-emerald-500' },
  gallery_50: { label: 'Gallery 50GB', color: 'text-teal-700 bg-teal-50 border-teal-200', bar: 'bg-teal-500' },
  gallery_100: { label: 'Gallery 100GB', color: 'text-teal-700 bg-teal-50 border-teal-200', bar: 'bg-teal-600' },
  gallery_250: { label: 'Gallery 250GB', color: 'text-cyan-700 bg-cyan-50 border-cyan-200', bar: 'bg-cyan-600' },
};

export default function AdminAnalyticsSection({
  studios,
  onInspectStudio,
  isLoading = false,
}: AdminAnalyticsSectionProps) {
  const [rangeDays, setRangeDays] = useState<14 | 30>(14);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  // 1. Daily Signups Series (Last N Days)
  const signupSeries = useMemo(() => {
    const days: { key: string; label: string; total: number; paid: number; trial: number }[] = [];
    const now = new Date();
    const map: Record<string, { total: number; paid: number; trial: number }> = {};

    for (let i = rangeDays - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
      map[key] = { total: 0, paid: 0, trial: 0 };
      days.push({ key, label, total: 0, paid: 0, trial: 0 });
    }

    studios.forEach((s) => {
      if (!s.created_at) return;
      const key = new Date(s.created_at).toISOString().slice(0, 10);
      if (!map[key]) return;
      map[key].total += 1;
      if (s.subscription_plan === 'trial' || s.subscription_plan === 'gallery_starter') {
        map[key].trial += 1;
      } else {
        map[key].paid += 1;
      }
    });

    return days.map((d) => ({ ...d, ...map[d.key] }));
  }, [studios, rangeDays]);

  const maxDailySignups = useMemo(
    () => Math.max(1, ...signupSeries.map((d) => d.total)),
    [signupSeries]
  );

  const totalRangeSignups = useMemo(
    () => signupSeries.reduce((sum, d) => sum + d.total, 0),
    [signupSeries]
  );

  // 2. Plan Distribution
  const planBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    studios.forEach((s) => {
      const p = (s.subscription_plan || 'trial').toLowerCase();
      counts[p] = (counts[p] || 0) + 1;
    });
    const total = Math.max(1, studios.length);
    return Object.entries(counts)
      .map(([plan, count]) => ({
        plan,
        count,
        pct: Math.round((count / total) * 100),
        meta: PLAN_LABELS[plan] || {
          label: plan.toUpperCase(),
          color: 'text-slate-700 bg-slate-50 border-slate-200',
          bar: 'bg-slate-500',
        },
      }))
      .sort((a, b) => b.count - a.count);
  }, [studios]);

  // 3. Top Storage Consumers
  const topStorage = useMemo(() => {
    return [...studios]
      .sort((a, b) => (b.media?.total_storage_mb || 0) - (a.media?.total_storage_mb || 0))
      .slice(0, 5);
  }, [studios]);

  // 4. Expiring Soon & Expired Radar
  const renewalRadar = useMemo(() => {
    const now = Date.now();
    return studios
      .map((s) => {
        const expMs = s.subscription_expires_at ? new Date(s.subscription_expires_at).getTime() : 0;
        const daysLeft =
          typeof s.days_remaining === 'number'
            ? s.days_remaining
            : expMs
              ? Math.ceil((expMs - now) / 86400000)
              : 14;
        const isExpired = s.subscription_status === 'expired' || (expMs > 0 && expMs < now);
        return { studio: s, daysLeft, isExpired };
      })
      .filter((item) => item.isExpired || item.daysLeft <= 7)
      .sort((a, b) => a.daysLeft - b.daysLeft)
      .slice(0, 5);
  }, [studios]);

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 animate-pulse">
        <div className="lg:col-span-7 h-64 rounded-3xl bg-white border border-[#EAE5DA]" />
        <div className="lg:col-span-5 h-64 rounded-3xl bg-white border border-[#EAE5DA]" />
      </div>
    );
  }

  return (
    <section className="space-y-4">
      {/* Row 1: Signups Trend Chart + Plan Mix */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Daily New Signups Bar Chart */}
        <div className="lg:col-span-7 bg-white border border-[#EAE5DA] rounded-3xl p-4 sm:p-5 shadow-[0_6px_24px_rgba(0,0,0,0.025)] flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-amber-50 border border-amber-200/70 text-amber-700 flex items-center justify-center">
                  <TrendingUp className="w-4 h-4" />
                </div>
                <h3 className="text-sm font-black text-slate-900">New Studio Signups Trend</h3>
              </div>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                {totalRangeSignups} new studio{totalRangeSignups === 1 ? '' : 's'} joined in the last {rangeDays} days
              </p>
            </div>

            <div className="flex items-center bg-[#FAF8F5] border border-[#EAE5DA] rounded-xl p-0.5 text-[11px] font-bold">
              {([14, 30] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setRangeDays(d)}
                  className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                    rangeDays === d ? 'bg-white text-slate-900 shadow-2xs font-black' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {d}D
                </button>
              ))}
            </div>
          </div>

          {/* Clean Responsive Interactive Bar Chart */}
          <div className="relative pt-6 pb-2">
            <div className="h-36 flex items-end gap-1 sm:gap-1.5 border-b border-slate-100 pb-1">
              {signupSeries.map((day, idx) => {
                const heightPct = day.total === 0 ? 4 : Math.max(12, Math.round((day.total / maxDailySignups) * 100));
                const isHovered = hoveredIdx === idx;
                return (
                  <div
                    key={day.key}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="flex-1 h-full flex flex-col justify-end items-center group relative cursor-pointer"
                  >
                    {isHovered && (
                      <div className="absolute -top-8 z-20 px-2 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold whitespace-nowrap shadow-md pointer-events-none">
                        {day.label}: {day.total} ({day.paid} paid, {day.trial} trial)
                      </div>
                    )}
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full max-w-[22px] rounded-t-md transition-all duration-200 ${
                        day.total === 0
                          ? 'bg-slate-100'
                          : isHovered
                            ? 'bg-amber-500 shadow-sm'
                            : 'bg-gradient-to-t from-amber-500 to-amber-300'
                      }`}
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold mt-1.5">
              <span>{signupSeries[0]?.label}</span>
              <span className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-xs bg-amber-400" /> Signups
                </span>
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3 h-3" /> Hover bars for details
                </span>
              </span>
              <span>{signupSeries[signupSeries.length - 1]?.label}</span>
            </div>
          </div>
        </div>

        {/* Plan Distribution Card */}
        <div className="lg:col-span-5 bg-white border border-[#EAE5DA] rounded-3xl p-4 sm:p-5 shadow-[0_6px_24px_rgba(0,0,0,0.025)] flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-200/70 text-indigo-700 flex items-center justify-center">
                <PieChart className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900">Plan & Trial Distribution</h3>
                <p className="text-[11px] text-slate-500 font-medium">{studios.length} total studios</p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 flex-1 justify-center flex flex-col">
            {planBreakdown.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">No studio plan data yet.</p>
            ) : (
              planBreakdown.slice(0, 6).map((item) => (
                <div key={item.plan} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${item.meta.color}`}>
                      {item.meta.label}
                    </span>
                    <span className="font-mono font-bold text-slate-700">
                      {item.count} <span className="text-slate-400 font-normal">({item.pct}%)</span>
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${item.meta.bar}`}
                      style={{ width: `${Math.max(4, item.pct)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Cloud Media Storage Leaderboard + Renewal / Expiry Action Radar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Cloud Media Storage Usage */}
        <div className="lg:col-span-6 bg-white border border-[#EAE5DA] rounded-3xl p-4 sm:p-5 shadow-[0_6px_24px_rgba(0,0,0,0.025)]">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-sky-50 border border-sky-200/70 text-sky-700 flex items-center justify-center">
                <HardDrive className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900">Top Cloud Media Storage</h3>
                <p className="text-[11px] text-slate-500 font-medium">Backend B2/R2 usage per studio</p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {topStorage.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">No media storage recorded yet.</p>
            ) : (
              topStorage.map((s) => {
                const pct = Math.min(100, s.media?.storage_usage_percent || 0);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onInspectStudio(s, 'media')}
                    className="w-full text-left p-2.5 rounded-2xl hover:bg-[#FAF8F5] border border-transparent hover:border-[#EAE5DA] transition flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-bold text-slate-900 truncate">{s.studio_name}</span>
                        <span className="font-mono font-bold text-slate-700 shrink-0 ml-2">
                          {s.media.total_storage_gb} / {s.media.allocated_quota_gb} GB
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${pct >= 85 ? 'bg-rose-500' : pct >= 60 ? 'bg-amber-500' : 'bg-sky-500'}`}
                          style={{ width: `${Math.max(3, pct)}%` }}
                        />
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-500 font-medium">
                        <span>{s.media.gallery_collections} Galleries</span>
                        <span>•</span>
                        <span>{s.media.gallery_photos.toLocaleString('en-IN')} Photos</span>
                        <span>•</span>
                        <span>{s.media.video_review_cards} Video Reviews</span>
                      </div>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Expiring / Expired Action Radar */}
        <div className="lg:col-span-6 bg-white border border-[#EAE5DA] rounded-3xl p-4 sm:p-5 shadow-[0_6px_24px_rgba(0,0,0,0.025)]">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-rose-50 border border-rose-200/70 text-rose-600 flex items-center justify-center">
                <AlertTriangle className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900">Expiring & Expired Radar</h3>
                <p className="text-[11px] text-slate-500 font-medium">One-click plan change or extension</p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-50 text-amber-800 border border-amber-200">
              {renewalRadar.length} Attention
            </span>
          </div>

          <div className="space-y-2">
            {renewalRadar.length === 0 ? (
              <div className="py-8 text-center text-xs text-emerald-700 font-bold bg-emerald-50/60 rounded-2xl border border-emerald-100">
                All active studio plans & trials have &gt; 7 days remaining.
              </div>
            ) : (
              renewalRadar.map(({ studio: s, daysLeft, isExpired }) => (
                <div
                  key={s.id}
                  className="p-2.5 rounded-2xl bg-[#FAF8F5] border border-[#EAE5DA] flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => onInspectStudio(s, 'overview')}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-slate-900 truncate">{s.studio_name}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[9px] font-black uppercase ${
                          isExpired ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {isExpired ? 'Expired' : `${daysLeft}d left`}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      {s.owner_name} • {s.plan_name || s.subscription_plan.toUpperCase()}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onInspectStudio(s, 'overrides')}
                    className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-amber-50 border border-[#EAE5DA] hover:border-amber-300 text-[11px] font-black text-amber-800 shrink-0 transition cursor-pointer flex items-center gap-1"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Extend / Plan</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
