'use client';

import React, { useState, useMemo } from 'react';
import {
  Building2, Search, User, Phone, Mail, HardDrive,
  MessageSquare, Eye, ArrowUpDown, Sparkles, Download,
  LayoutGrid, Table2, Clock, CheckCircle2, AlertTriangle,
  ShieldAlert, Crown, Copy, Check, Users2, IndianRupee
} from 'lucide-react';

export interface StudioItem {
  id: string;
  user_id: string;
  studio_name: string;
  studio_slug: string;
  owner_name: string;
  email: string;
  phone: string;
  avatar_url: string;
  logo_url: string;
  address: string;
  instagram_handle: string;
  youtube_handle: string;
  facebook_handle: string;
  website_url: string;
  platform_role: string;
  subscription_plan: string;
  plan_name?: string;
  billing_cycle?: string;
  duration_months?: number;
  subscription_status?: string;
  last_payment_amount?: number | null;
  last_payment_date?: string | null;
  payment_method?: string | null;
  subscription_expires_at: string;
  days_remaining?: number;
  is_expiring_soon?: boolean;
  is_platform_blocked: boolean;
  custom_overrides?: any;
  created_at: string;
  last_active_at: string;
  is_active_today: boolean;
  is_active_week: boolean;

  crm: {
    leads_count: number;
    quotations_count: number;
    bookings_count: number;
    conversion_rate: number;
    gross_revenue: number;
    advance_received: number;
    balance_pending: number;
  };

  team: {
    total_crew: number;
    in_house: number;
    freelancers: number;
    post_production_projects: number;
  };

  media: {
    gallery_collections: number;
    gallery_photos: number;
    gallery_storage_mb: number;
    video_review_cards: number;
    video_storage_mb: number;
    total_storage_mb: number;
    total_storage_gb: number;
    allocated_quota_gb: number;
    storage_usage_percent: number;
  };

  integrations: {
    whatsapp: {
      status: 'CONNECTED' | 'PAIRING_REQUIRED' | 'DISCONNECTED';
      phone_number: string;
      last_connected: string | null;
      messages_dispatched: number;
      quota_allowance: number;
      usage_percent: number;
      templates_count: number;
      templates_quota: number;
    };
    google_drive: { connected: boolean };
    meta_ads: { connected: boolean };
  };

  telemetry: {
    ip_address: string;
    user_agent: string;
    first_onboarding: string;
    last_sign_in: string;
  };
}

interface StudiosMasterTableProps {
  studios: StudioItem[];
  isLoading?: boolean;
  onInspectStudio: (
    studio: StudioItem,
    initialTab?: 'overview' | 'crm' | 'team' | 'media' | 'integrations' | 'overrides'
  ) => void;
  onRefresh?: () => void;
}

type TabKey = 'all' | 'paid' | 'trial' | 'expiring_soon' | 'expired' | 'active_today' | 'blocked';
type SortKey = 'active' | 'newest' | 'expiring' | 'storage' | 'revenue' | 'name';

function formatRelativeTime(dateString: string | null | undefined): string {
  if (!dateString) return 'Never';
  const time = new Date(dateString).getTime();
  if (isNaN(time)) return 'Never';
  const diffSec = Math.floor((Date.now() - time) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 172800) return 'Yesterday';
  if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(dateString).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
}

function formatCurrency(amount: number): string {
  if (!amount || amount === 0) return '₹0';
  if (amount >= 10000000) return `₹${(amount / 10000000).toFixed(1)} Cr`;
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(1)}L`;
  return `₹${amount.toLocaleString('en-IN')}`;
}

function getDaysLeft(s: StudioItem): number {
  if (typeof s.days_remaining === 'number') return s.days_remaining;
  if (!s.subscription_expires_at) return 14;
  return Math.ceil((new Date(s.subscription_expires_at).getTime() - Date.now()) / 86400000);
}

function isStudioExpired(s: StudioItem): boolean {
  if (s.subscription_status === 'expired') return true;
  if (!s.subscription_expires_at) return false;
  return new Date(s.subscription_expires_at).getTime() < Date.now();
}

function getPlanBadgeStyle(plan: string, expired: boolean, blocked: boolean): string {
  if (blocked) return 'bg-rose-100 text-rose-800 border-rose-300';
  if (expired) return 'bg-rose-50 text-rose-700 border-rose-200';
  switch (plan) {
    case 'vip':
      return 'bg-emerald-100 text-emerald-900 border-emerald-300';
    case 'studio':
    case 'enterprise':
      return 'bg-purple-100 text-purple-900 border-purple-300';
    case 'pro':
      return 'bg-indigo-100 text-indigo-900 border-indigo-300';
    case 'solo':
      return 'bg-sky-100 text-sky-900 border-sky-300';
    case 'gallery_50':
    case 'gallery_100':
    case 'gallery_250':
      return 'bg-teal-100 text-teal-900 border-teal-300';
    default:
      return 'bg-amber-50 text-amber-800 border-amber-200';
  }
}

function getRoleBadge(role: string) {
  const r = (role || 'owner').toLowerCase();
  if (r.includes('freelanc') || r === 'crew' || r === 'partner') {
    return { label: 'Freelancer', cls: 'bg-violet-50 text-violet-700 border-violet-200' };
  }
  return { label: 'Studio Owner', cls: 'bg-slate-100 text-slate-700 border-slate-200' };
}

export default function StudiosMasterTable({
  studios,
  isLoading = false,
  onInspectStudio,
}: StudiosMasterTableProps) {
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<TabKey>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [planFilter, setPlanFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortKey>('active');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyEmail = (e: React.MouseEvent, email: string, id: string) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(email);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const tabCounts = useMemo(() => {
    let paid = 0, trial = 0, expiring = 0, expired = 0, activeToday = 0, blocked = 0;
    studios.forEach((s) => {
      const exp = isStudioExpired(s);
      const d = getDaysLeft(s);
      const isTrial = s.subscription_plan === 'trial' || s.subscription_plan === 'gallery_starter';
      if (!isTrial) paid++;
      if (s.subscription_plan === 'trial') trial++;
      if (!exp && d <= 7 && d >= 0) expiring++;
      if (exp) expired++;
      if (s.is_active_today) activeToday++;
      if (s.is_platform_blocked) blocked++;
    });
    return { all: studios.length, paid, trial, expiring, expired, activeToday, blocked };
  }, [studios]);

  const filteredStudios = useMemo(() => {
    return studios
      .filter((s) => {
        const exp = isStudioExpired(s);
        const d = getDaysLeft(s);
        if (activeTab === 'paid' && ['trial', 'gallery_starter'].includes(s.subscription_plan)) return false;
        if (activeTab === 'trial' && s.subscription_plan !== 'trial') return false;
        if (activeTab === 'expiring_soon' && (exp || d > 7 || d < 0)) return false;
        if (activeTab === 'expired' && !exp) return false;
        if (activeTab === 'active_today' && !s.is_active_today) return false;
        if (activeTab === 'blocked' && !s.is_platform_blocked) return false;

        if (roleFilter === 'owner' && (s.platform_role || 'owner').toLowerCase().includes('freelanc')) return false;
        if (roleFilter === 'freelancer' && !(s.platform_role || '').toLowerCase().includes('freelanc')) return false;

        if (planFilter !== 'all') {
          if (planFilter === 'gallery') {
            if (!s.subscription_plan.startsWith('gallery_')) return false;
          } else if (s.subscription_plan !== planFilter) {
            return false;
          }
        }

        if (!search.trim()) return true;
        const q = search.toLowerCase();
        return (
          s.studio_name.toLowerCase().includes(q) ||
          s.owner_name.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q) ||
          (s.phone || '').includes(q) ||
          s.studio_slug.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.studio_name.localeCompare(b.studio_name);
        if (sortBy === 'newest') return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        if (sortBy === 'expiring') return getDaysLeft(a) - getDaysLeft(b);
        if (sortBy === 'revenue') return b.crm.gross_revenue - a.crm.gross_revenue;
        if (sortBy === 'storage') return b.media.total_storage_mb - a.media.total_storage_mb;
        return new Date(b.last_active_at).getTime() - new Date(a.last_active_at).getTime();
      });
  }, [studios, activeTab, roleFilter, planFilter, search, sortBy]);

  const handleExportCsv = () => {
    const headers = [
      'Studio Name', 'Owner Name', 'Role', 'Email', 'Phone', 'Plan', 'Billing Cycle',
      'Status', 'Days Remaining', 'Expires At', 'Storage Used GB', 'Storage Quota GB',
      'Leads', 'Bookings', 'Gross Revenue INR', 'Last Active'
    ];
    const rows = filteredStudios.map((s) => [
      `"${(s.studio_name || '').replace(/"/g, '""')}"`,
      `"${(s.owner_name || '').replace(/"/g, '""')}"`,
      getRoleBadge(s.platform_role).label,
      s.email,
      s.phone || '',
      s.plan_name || s.subscription_plan,
      s.billing_cycle || '',
      s.is_platform_blocked ? 'Suspended' : isStudioExpired(s) ? 'Expired' : 'Active',
      getDaysLeft(s),
      s.subscription_expires_at ? new Date(s.subscription_expires_at).toISOString().slice(0, 10) : '',
      s.media.total_storage_gb,
      s.media.allocated_quota_gb,
      s.crm.leads_count,
      s.crm.bookings_count,
      s.crm.gross_revenue,
      s.last_active_at || '',
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `studiocore-directory-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderCardItem = (s: StudioItem) => {
    const expired = isStudioExpired(s);
    const daysLeft = getDaysLeft(s);
    const role = getRoleBadge(s.platform_role);
    const storagePct = Math.min(100, s.media?.storage_usage_percent || 0);

    return (
      <div
        key={s.id}
        onClick={() => onInspectStudio(s, 'overview')}
        className="p-4 rounded-2xl bg-[#FFFDF9] hover:bg-white border border-[#EAE5DA] hover:border-amber-300 shadow-[0_4px_16px_rgba(0,0,0,0.02)] hover:shadow-md transition-all cursor-pointer flex flex-col justify-between gap-3.5"
      >
        {/* Card Header: Avatar + Studio + Owner + Role */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-100 to-orange-100 border border-amber-300/80 overflow-hidden flex items-center justify-center font-black text-xs text-amber-900 shrink-0">
              {s.logo_url || s.avatar_url ? (
                <img src={s.logo_url || s.avatar_url} alt={s.studio_name} className="w-full h-full object-cover" />
              ) : (
                s.studio_name.slice(0, 2).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h4 className="font-black text-sm text-slate-900 truncate max-w-[180px]">{s.studio_name}</h4>
                <span className={`px-1.5 py-0.5 rounded-md text-[9px] font-bold border ${role.cls}`}>
                  {role.label}
                </span>
              </div>
              <p className="text-xs text-slate-600 font-semibold truncate">{s.owner_name}</p>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-mono truncate">
                <span className="truncate max-w-[165px]">{s.email}</span>
                <button
                  type="button"
                  onClick={(e) => handleCopyEmail(e, s.email, s.id)}
                  className="p-0.5 hover:text-amber-700"
                  title="Copy email"
                >
                  {copiedId === s.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                </button>
              </div>
            </div>
          </div>

          {s.is_active_today && (
            <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Live
            </span>
          )}
        </div>

        {/* Plan & Validity Pill */}
        <div className="p-2.5 rounded-xl bg-white border border-slate-100 flex items-center justify-between gap-2">
          <div>
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ${getPlanBadgeStyle(s.subscription_plan, expired, s.is_platform_blocked)}`}>
              {s.subscription_plan === 'vip' && <Crown className="w-3 h-3" />}
              {s.plan_name || s.subscription_plan.toUpperCase()}
              {s.duration_months ? ` (${s.duration_months} Mo)` : ''}
            </span>
            <p className="text-[10px] text-slate-500 font-semibold mt-1">
              {s.is_platform_blocked
                ? 'Suspended by Admin'
                : expired
                  ? `Expired ${s.subscription_expires_at ? new Date(s.subscription_expires_at).toLocaleDateString('en-IN') : ''}`
                  : `${daysLeft} days left • ${s.billing_cycle || 'trial'}`}
            </p>
          </div>
          <div className="text-right text-[10px] font-mono text-slate-500">
            {s.last_payment_amount ? <span className="font-bold text-emerald-700 block">₹{s.last_payment_amount}</span> : null}
            <span>{formatRelativeTime(s.last_active_at)}</span>
          </div>
        </div>

        {/* Cloud Storage Bar + Activity Stats */}
        <div className="space-y-2">
          <div>
            <div className="flex items-center justify-between text-[11px] font-bold mb-1">
              <span className="text-slate-500 flex items-center gap-1">
                <HardDrive className="w-3 h-3 text-sky-600" /> Cloud Media
              </span>
              <span className="font-mono text-slate-800">
                {s.media.total_storage_gb} / {s.media.allocated_quota_gb} GB
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full ${storagePct >= 85 ? 'bg-rose-500' : storagePct >= 60 ? 'bg-amber-500' : 'bg-sky-500'}`}
                style={{ width: `${Math.max(3, storagePct)}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-center pt-1">
            <div className="py-1 px-1.5 rounded-lg bg-[#FAF8F5] border border-slate-100">
              <span className="block text-[9px] font-bold text-slate-400 uppercase">Leads / Book</span>
              <span className="text-xs font-black text-slate-800">{s.crm.leads_count} / {s.crm.bookings_count}</span>
            </div>
            <div className="py-1 px-1.5 rounded-lg bg-[#FAF8F5] border border-slate-100">
              <span className="block text-[9px] font-bold text-slate-400 uppercase">Photos</span>
              <span className="text-xs font-black text-slate-800">{s.media.gallery_photos.toLocaleString('en-IN')}</span>
            </div>
            <div className="py-1 px-1.5 rounded-lg bg-[#FAF8F5] border border-slate-100">
              <span className="block text-[9px] font-bold text-slate-400 uppercase">Revenue</span>
              <span className="text-xs font-black text-emerald-700">{formatCurrency(s.crm.gross_revenue)}</span>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 pt-1 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => onInspectStudio(s, 'overview')}
            className="flex-1 py-1.5 px-3 rounded-xl bg-white hover:bg-slate-50 border border-[#EAE5DA] text-xs font-bold text-slate-800 transition cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Eye className="w-3.5 h-3.5 text-slate-500" />
            <span>View Details</span>
          </button>
          <button
            type="button"
            onClick={() => onInspectStudio(s, 'overrides')}
            className="flex-1 py-1.5 px-3 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-xs font-black text-amber-900 transition cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-700" />
            <span>Plan / Extend</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="bg-white border border-[#EAE5DA] rounded-3xl shadow-[0_8px_30px_rgba(0,0,0,0.03)] overflow-hidden space-y-4 p-4 sm:p-6">
      {/* ── TOP FILTER TABS & EXPORT ── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs font-bold">
          {[
            { id: 'all', label: 'All', count: tabCounts.all },
            { id: 'paid', label: 'Paid', count: tabCounts.paid },
            { id: 'trial', label: '14d Trial', count: tabCounts.trial },
            { id: 'expiring_soon', label: 'Expiring ≤7d', count: tabCounts.expiring },
            { id: 'expired', label: 'Expired', count: tabCounts.expired },
            { id: 'active_today', label: 'Live Today', count: tabCounts.activeToday },
            { id: 'blocked', label: 'Suspended', count: tabCounts.blocked },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as TabKey)}
              className={`px-3 py-1.5 rounded-xl transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
                activeTab === tab.id
                  ? 'bg-amber-100 text-amber-950 border border-amber-300 shadow-2xs font-black'
                  : 'bg-[#FAF8F5] text-slate-600 hover:bg-slate-100 border border-transparent'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                  activeTab === tab.id ? 'bg-amber-200/80 text-amber-900' : 'bg-slate-200/70 text-slate-600'
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* View Toggle & CSV Export */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden md:flex items-center bg-[#FAF8F5] p-1 rounded-xl border border-[#EAE5DA] text-xs font-bold">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition ${
                viewMode === 'table' ? 'bg-white text-slate-900 shadow-2xs font-black' : 'text-slate-500'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`px-2.5 py-1 rounded-lg flex items-center gap-1 cursor-pointer transition ${
                viewMode === 'cards' ? 'bg-white text-slate-900 shadow-2xs font-black' : 'text-slate-500'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Cards
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-1.5 rounded-xl bg-[#FAF8F5] hover:bg-amber-50 border border-[#EAE5DA] hover:border-amber-300 text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5 text-amber-700" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* ── SEARCH, ROLE, PLAN & SORT CONTROLS ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
        <div className="lg:col-span-5 relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search studio name, owner, email, phone..."
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#EAE5DA] text-xs font-semibold text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
          />
        </div>

        <div className="lg:col-span-2">
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="w-full py-2 px-3 rounded-xl bg-[#FAF8F5] border border-[#EAE5DA] text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
          >
            <option value="all">Role: All</option>
            <option value="owner">Studio Owners</option>
            <option value="freelancer">Freelancers</option>
          </select>
        </div>

        <div className="lg:col-span-2">
          <select
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value)}
            className="w-full py-2 px-3 rounded-xl bg-[#FAF8F5] border border-[#EAE5DA] text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
          >
            <option value="all">Plan: All</option>
            <option value="trial">14-Day Trial</option>
            <option value="solo">Solo</option>
            <option value="pro">Studio Pro</option>
            <option value="studio">Studio Agency</option>
            <option value="gallery">Gallery Plans</option>
            <option value="vip">Lifetime VIP</option>
          </select>
        </div>

        <div className="lg:col-span-3 flex items-center gap-1.5 bg-[#FAF8F5] px-3 py-2 rounded-xl border border-[#EAE5DA]">
          <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="w-full bg-transparent text-xs font-bold text-slate-700 focus:outline-none cursor-pointer"
          >
            <option value="active">Sort: Last Active</option>
            <option value="newest">Sort: Newest Joined</option>
            <option value="expiring">Sort: Expiring Soonest</option>
            <option value="storage">Sort: Cloud Storage</option>
            <option value="revenue">Sort: Highest Revenue</option>
            <option value="name">Sort: Name (A-Z)</option>
          </select>
        </div>
      </div>

      {/* ── MOBILE/TABLET CARDS (Always visible < md) OR DESKTOP CARDS MODE ── */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 animate-pulse">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-48 rounded-2xl bg-[#FAF8F5] border border-[#EAE5DA]" />
          ))}
        </div>
      ) : filteredStudios.length === 0 ? (
        <div className="py-12 text-center text-slate-400">
          <Building2 className="w-8 h-8 mx-auto text-slate-300 mb-2" />
          <p className="font-semibold text-xs">No studios match your current filters.</p>
        </div>
      ) : (
        <>
          <div className={viewMode === 'cards' ? 'grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4' : 'grid grid-cols-1 md:hidden gap-3.5'}>
            {filteredStudios.map(renderCardItem)}
          </div>

          {/* ── DESKTOP CLEAN TABLE VIEW (Hidden < md) ── */}
          {viewMode === 'table' && (
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-400 font-extrabold uppercase tracking-wider text-[10px]">
                    <th className="py-2.5 px-3">Studio, Owner & Role</th>
                    <th className="py-2.5 px-3">Plan & Validity</th>
                    <th className="py-2.5 px-3">Cloud Media Storage</th>
                    <th className="py-2.5 px-3">Activity & CRM</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudios.map((s) => {
                    const expired = isStudioExpired(s);
                    const daysLeft = getDaysLeft(s);
                    const role = getRoleBadge(s.platform_role);
                    const storagePct = Math.min(100, s.media?.storage_usage_percent || 0);

                    return (
                      <tr
                        key={s.id}
                        onClick={() => onInspectStudio(s, 'overview')}
                        className="hover:bg-amber-50/40 transition-colors cursor-pointer group"
                      >
                        {/* 1. Studio, Owner, Role, Contact */}
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-100 to-orange-100 border border-amber-300/80 overflow-hidden flex items-center justify-center font-black text-xs text-amber-900 shrink-0">
                              {s.logo_url || s.avatar_url ? (
                                <img src={s.logo_url || s.avatar_url} alt={s.studio_name} className="w-full h-full object-cover" />
                              ) : (
                                s.studio_name.slice(0, 2).toUpperCase()
                              )}
                            </div>
                            <div className="min-w-0 max-w-[240px]">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-black text-slate-900 group-hover:text-amber-800 transition truncate text-xs">
                                  {s.studio_name}
                                </span>
                                <span className={`px-1.5 py-0.2 rounded-md text-[9px] font-bold border ${role.cls}`}>
                                  {role.label}
                                </span>
                                {s.is_platform_blocked && (
                                  <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-rose-100 text-rose-800">
                                    LOCKED
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-600 font-semibold truncate">
                                {s.owner_name} • <span className="font-mono text-slate-500">{s.email}</span>
                              </div>
                              {s.phone && (
                                <div className="text-[10px] text-slate-400 font-mono">{s.phone}</div>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* 2. Plan & Validity */}
                        <td className="py-3 px-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ${getPlanBadgeStyle(s.subscription_plan, expired, s.is_platform_blocked)}`}>
                                {s.subscription_plan === 'vip' && <Crown className="w-3 h-3" />}
                                {s.plan_name || s.subscription_plan.toUpperCase()}
                              </span>
                              {s.duration_months ? (
                                <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[9px] font-black">
                                  {s.duration_months} Mo
                                </span>
                              ) : null}
                            </div>
                            <div className="text-[10px] font-semibold text-slate-500">
                              {expired ? (
                                <span className="text-rose-600 font-black">
                                  EXPIRED ({s.subscription_expires_at ? new Date(s.subscription_expires_at).toLocaleDateString('en-IN') : 'Trial'})
                                </span>
                              ) : (
                                <span>
                                  {daysLeft}d left • Exp {s.subscription_expires_at ? new Date(s.subscription_expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' }) : '—'}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* 3. Cloud Media Storage */}
                        <td className="py-3 px-3 min-w-[170px]">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-bold">
                              <span className="font-mono text-slate-800">{s.media.total_storage_gb} GB</span>
                              <span className="text-slate-400 font-mono">/ {s.media.allocated_quota_gb} GB</span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${storagePct >= 85 ? 'bg-rose-500' : storagePct >= 60 ? 'bg-amber-500' : 'bg-sky-500'}`}
                                style={{ width: `${Math.max(3, storagePct)}%` }}
                              />
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {s.media.gallery_collections} Galleries • {s.media.gallery_photos.toLocaleString('en-IN')} Photos
                            </div>
                          </div>
                        </td>

                        {/* 4. Activity & CRM */}
                        <td className="py-3 px-3">
                          <div className="space-y-0.5">
                            <div className="text-[11px] font-bold text-slate-800">
                              {s.crm.leads_count} Leads • {s.crm.bookings_count} Bookings
                            </div>
                            <div className="text-[11px] font-bold text-emerald-700">
                              {formatCurrency(s.crm.gross_revenue)} <span className="text-slate-400 font-normal">({s.team.total_crew} crew)</span>
                            </div>
                            <div className="text-[10px] text-slate-500 flex items-center gap-1">
                              {s.is_active_today ? (
                                <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              ) : null}
                              <span>Active: {formatRelativeTime(s.last_active_at)}</span>
                            </div>
                          </div>
                        </td>

                        {/* 5. Quick Actions */}
                        <td className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onInspectStudio(s, 'overview')}
                              className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-[#EAE5DA] text-[11px] font-bold text-slate-700 transition cursor-pointer inline-flex items-center gap-1"
                            >
                              <Eye className="w-3 h-3" /> Details
                            </button>
                            <button
                              type="button"
                              onClick={() => onInspectStudio(s, 'overrides')}
                              className="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-300 text-[11px] font-black text-amber-900 transition cursor-pointer inline-flex items-center gap-1"
                            >
                              <Sparkles className="w-3 h-3" /> Plan / Extend
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
