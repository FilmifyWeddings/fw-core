'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Download,
  Palette,
  Receipt,
  Calendar,
  Filter,
  CheckCircle2,
  Clock,
  Building2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { exportInvoiceToPDF } from '@/lib/invoice-pdf-export';
import {
  DEFAULT_INVOICE_THEME,
  InvoiceThemeConfig,
  fetchInvoiceThemeFromBackend,
  getInvoiceLogoClassName,
  loadInvoiceTheme,
  resolveInvoiceColors,
} from '@/lib/invoice-theme';
import InvoiceThemeSettingsPanel from '@/app/workspace/settings/components/InvoiceThemeSettingsPanel';

export interface UnifiedInvoiceLineItem {
  id: string;
  date: string;
  source: 'bookings' | 'post_production' | 'payroll';
  sourceLabel: string;
  title: string;
  subtitle?: string;
  agreed: number;
  incentive?: number;
  deduction?: number;
  paid: number;
  due: number;
  isPaid: boolean;
}

interface TeamInvoiceStatementModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId?: string | null;
  studioName?: string;
  studioLogo?: string;
  studioPhone?: string;
  studioEmail?: string;
  studioAddress?: string;
  studioUpi?: string;
  studioBank?: string;
  member: {
    id: string;
    name: string;
    primary_role?: string;
    primary_type?: string;
    phone?: string;
    email?: string;
  } | null;
  items: UnifiedInvoiceLineItem[];
  defaultSourceFilter?: 'all' | 'bookings' | 'post_production' | 'payroll';
}

function formatDisplayDate(dStr?: string): string {
  if (!dStr) return '—';
  const d = new Date(dStr);
  if (isNaN(d.getTime())) return dStr;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function TeamInvoiceStatementModal({
  isOpen,
  onClose,
  workspaceId,
  studioName = 'StudioCore Partner Studio',
  studioLogo,
  studioPhone,
  studioEmail,
  studioAddress,
  studioUpi,
  studioBank,
  member,
  items,
  defaultSourceFilter = 'all',
}: TeamInvoiceStatementModalProps) {
  const [sourceFilter, setSourceFilter] = useState<'all' | 'bookings' | 'post_production' | 'payroll'>(
    defaultSourceFilter
  );
  const [paymentFilter, setPaymentFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [periodFilter, setPeriodFilter] = useState<'all' | 'this_month' | 'last_month' | 'custom'>('all');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [showDesigner, setShowDesigner] = useState(false);
  const [theme, setTheme] = useState<InvoiceThemeConfig>(DEFAULT_INVOICE_THEME);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportProgress, setExportProgress] = useState('');
  const [brandInfo, setBrandInfo] = useState<{
    companyName: string;
    tagline: string;
    phone: string;
    email: string;
    address: string;
    logoUrl: string;
  }>({
    companyName: studioName,
    tagline: '',
    phone: studioPhone || '',
    email: studioEmail || '',
    address: studioAddress || '',
    logoUrl: studioLogo || '',
  });
  const [fallbackSignatureUrl, setFallbackSignatureUrl] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setTheme(loadInvoiceTheme(workspaceId, 'team'));
    setSourceFilter(defaultSourceFilter);

    const localLogo = (() => {
      try {
        return studioLogo || localStorage.getItem('sc_logo_url') || '';
      } catch {
        return studioLogo || '';
      }
    })();

    const localClientSig = (() => {
      try {
        return loadInvoiceTheme(workspaceId, 'client').signatureUrl || '';
      } catch {
        return '';
      }
    })();
    if (localClientSig) setFallbackSignatureUrl(localClientSig);

    setBrandInfo((prev) => ({
      ...prev,
      companyName: studioName || prev.companyName,
      phone: studioPhone || prev.phone,
      email: studioEmail || prev.email,
      address: studioAddress || prev.address,
      logoUrl: localLogo || prev.logoUrl,
    }));

    let cancelled = false;
    fetchInvoiceThemeFromBackend(workspaceId, 'team').then((remote) => {
      if (!cancelled && remote) setTheme(remote);
    });
    fetchInvoiceThemeFromBackend(workspaceId, 'client').then((remoteClient) => {
      if (!cancelled && remoteClient?.signatureUrl) {
        setFallbackSignatureUrl(remoteClient.signatureUrl);
      }
    });

    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) return;
        const targetWs = workspaceId || session.user.id;
        const [settingsRes, profileRes] = await Promise.allSettled([
          fetch(`/api/settings?workspace_id=${encodeURIComponent(targetWs)}`, {
            headers: { Authorization: `Bearer ${session.access_token}` },
          }),
          fetch(`/api/user/profile-setup?userId=${encodeURIComponent(targetWs)}`, {
            headers: { Authorization: `Bearer ${session.access_token}` },
          }),
        ]);

        let resolvedLogo = localLogo;
        let resolvedCompany = studioName;
        let resolvedTagline = '';
        let resolvedPhone = studioPhone || '';
        let resolvedEmail = studioEmail || '';
        let resolvedAddress = studioAddress || '';

        if (profileRes.status === 'fulfilled' && profileRes.value.ok) {
          const pData = await profileRes.value.json().catch(() => null);
          const p = pData?.profile || pData?.data || pData;
          if (p) {
            if (p.logoUrl || p.logo_url) resolvedLogo = p.logoUrl || p.logo_url;
            if (p.studioName || p.studio_name) resolvedCompany = p.studioName || p.studio_name;
            if (p.studioSubtitle || p.studio_subtitle) resolvedTagline = p.studioSubtitle || p.studio_subtitle;
            if (p.phone) resolvedPhone = p.phone;
            if (p.address) resolvedAddress = p.address;
          }
        }

        if (settingsRes.status === 'fulfilled' && settingsRes.value.ok) {
          const sData = await settingsRes.value.json().catch(() => null);
          const s = sData?.settings;
          if (s) {
            if (s.invoice_company_name) resolvedCompany = s.invoice_company_name;
            if (s.invoice_tagline) resolvedTagline = s.invoice_tagline;
            if (s.invoice_phone) resolvedPhone = s.invoice_phone;
            if (s.invoice_email) resolvedEmail = s.invoice_email;
            if (s.invoice_address) resolvedAddress = s.invoice_address;
            if (!resolvedLogo && s.invoice_logo_url) resolvedLogo = s.invoice_logo_url;
            if (!cancelled && s.invoice_theme_client?.signatureUrl) {
              setFallbackSignatureUrl(s.invoice_theme_client.signatureUrl);
            }
          }
        }

        if (!cancelled) {
          setBrandInfo({
            companyName: resolvedCompany || studioName,
            tagline: resolvedTagline,
            phone: resolvedPhone,
            email: resolvedEmail,
            address: resolvedAddress,
            logoUrl: resolvedLogo,
          });
        }
      } catch (_) {}
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, workspaceId, defaultSourceFilter, studioName, studioLogo, studioPhone, studioEmail, studioAddress]);

  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<any>;
      if (!custom.detail) return;
      if (custom.detail.scope && custom.detail.scope !== 'team') return;
      const nextTheme = custom.detail.theme || custom.detail;
      setTheme(nextTheme);
    };
    window.addEventListener('studiocore_invoice_theme_updated', handler);
    return () => window.removeEventListener('studiocore_invoice_theme_updated', handler);
  }, []);

  const colors = resolveInvoiceColors(theme);

  const filteredItems = useMemo(() => {
    const now = new Date();
    const thisMonthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const thisMonthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).getTime();
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
    const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59).getTime();

    return items
      .filter((it) => {
        if (sourceFilter !== 'all' && it.source !== sourceFilter) return false;
        if (paymentFilter === 'paid' && !it.isPaid) return false;
        if (paymentFilter === 'unpaid' && it.isPaid) return false;

        if (periodFilter !== 'all') {
          const ts = new Date(it.date).getTime();
          if (isNaN(ts)) return false;
          if (periodFilter === 'this_month' && (ts < thisMonthStart || ts > thisMonthEnd)) return false;
          if (periodFilter === 'last_month' && (ts < lastMonthStart || ts > lastMonthEnd)) return false;
          if (periodFilter === 'custom') {
            if (customStart && ts < new Date(`${customStart}T00:00:00`).getTime()) return false;
            if (customEnd && ts > new Date(`${customEnd}T23:59:59`).getTime()) return false;
          }
        }
        return true;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [items, sourceFilter, paymentFilter, periodFilter, customStart, customEnd]);

  const totals = useMemo(() => {
    let agreed = 0;
    let incentive = 0;
    let deduction = 0;
    let paid = 0;
    let due = 0;
    for (const it of filteredItems) {
      agreed += Number(it.agreed) || 0;
      incentive += Number(it.incentive) || 0;
      deduction += Number(it.deduction) || 0;
      paid += Number(it.paid) || 0;
      due += Math.max(0, Number(it.due) || 0);
    }
    return { agreed, incentive, deduction, paid, due };
  }, [filteredItems]);

  const showIncentiveCol = sourceFilter === 'payroll' || totals.incentive > 0;
  const showDeductionCol = totals.deduction > 0;
  const effectiveSignatureUrl = theme.signatureUrl || fallbackSignatureUrl;
  const formattedMemberType =
    member?.primary_type === 'IN_HOUSE'
      ? 'In-House Staff'
      : member?.primary_type === 'FREELANCER'
      ? 'Freelancer'
      : member?.primary_type === 'VENDOR'
      ? 'Vendor / Partner'
      : member?.primary_type || '';

  const invoiceNo = useMemo(() => {
    const shortId = (member?.id || '0000').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase();
    const d = new Date();
    return `INV-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}-${shortId}`;
  }, [member?.id]);

  if (!isOpen || !member) return null;

  const sourceLabelText =
    sourceFilter === 'all'
      ? 'All Sources'
      : sourceFilter === 'bookings'
      ? 'Bookings'
      : sourceFilter === 'post_production'
      ? 'Post-Production'
      : 'Payroll';

  const paymentLabelText =
    paymentFilter === 'all' ? 'Paid + Unpaid' : paymentFilter === 'paid' ? 'Paid Only' : 'Unpaid / Due Only';

  const periodLabelText =
    periodFilter === 'all'
      ? 'All Time'
      : periodFilter === 'this_month'
      ? 'This Month'
      : periodFilter === 'last_month'
      ? 'Last Month'
      : `${customStart || 'Start'} → ${customEnd || 'End'}`;

  const handleOpenSettingsDesigner = () => {
    if (typeof window === 'undefined') return;
    const returnTo = encodeURIComponent(window.location.pathname + window.location.search);
    const studioParam = new URLSearchParams(window.location.search).get('studio');
    const targetUrl = studioParam
      ? `/workspace/settings?studio=${encodeURIComponent(studioParam)}&tab=finance&openInvoiceDesigner=team&returnTo=${returnTo}`
      : `/workspace/settings?tab=finance&openInvoiceDesigner=team&returnTo=${returnTo}`;
    window.location.href = targetUrl;
  };

  const handleDownloadPdf = async () => {
    if (!member) return;
    setExportingPdf(true);
    setExportProgress('Preparing A4 PDF...');
    try {
      const safeName = (member.name || 'Partner').replace(/[^a-zA-Z0-9]/g, '_');
      await exportInvoiceToPDF({
        elementId: 'team-invoice-printable-document',
        filename: `Invoice-${safeName}-${invoiceNo}.pdf`,
        onProgress: (msg) => setExportProgress(msg),
      });
    } catch (err) {
      console.error('Team invoice PDF export error:', err);
      alert('Could not export PDF. Please try again.');
    } finally {
      setExportingPdf(false);
      setExportProgress('');
    }
  };

  return (
    <AnimatePresence>
      <div
        className={`fixed inset-0 z-[100030] bg-black/75 backdrop-blur-sm flex justify-center print:p-0 print:bg-white print:static ${
          showDesigner ? 'items-stretch p-0' : 'items-start p-3 sm:p-5 overflow-y-auto'
        }`}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.97, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 8 }}
          transition={{ duration: 0.16 }}
          className={`w-full bg-[#FAF9F5] shadow-2xl border border-[#EAE5DA] overflow-hidden flex flex-col print:shadow-none print:border-0 print:rounded-none print:bg-white print:max-w-none print:h-auto ${
            showDesigner ? 'max-w-none h-screen rounded-none border-0' : 'max-w-5xl rounded-3xl'
          }`}
        >
          {/* Top Action & Filter Toolbar (hidden when printing) */}
          <div className="p-4 bg-white border-b border-[#EAE5DA] space-y-3 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 border border-amber-200 flex items-center justify-center">
                  <Receipt className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    Invoice &amp; Statement — {member.name}
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium">
                    Filter by source, payment status &amp; date range, or customize the theme like Canva.
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenSettingsDesigner}
                  className="px-3 py-2 rounded-xl text-xs font-black border flex items-center gap-1.5 cursor-pointer transition bg-white text-slate-700 border-slate-200 hover:border-amber-300 hover:bg-amber-50"
                >
                  <Palette className="w-3.5 h-3.5 text-amber-600" />
                  <span>Customize Theme</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={exportingPdf}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs transition disabled:opacity-50"
                >
                  <Download className={`w-3.5 h-3.5 ${exportingPdf ? 'animate-bounce' : ''}`} />
                  <span>{exportingPdf ? exportProgress || 'Exporting...' : 'Download PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Filter Pills Row */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'bookings', label: 'Bookings' },
                    { id: 'post_production', label: 'Post-Production' },
                    { id: 'payroll', label: 'Payroll' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSourceFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      sourceFilter === tab.id ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                {(
                  [
                    { id: 'all', label: 'All (Paid + Unpaid)' },
                    { id: 'paid', label: 'Paid Only' },
                    { id: 'unpaid', label: 'Unpaid / Due' },
                  ] as const
                ).map((pf) => (
                  <button
                    key={pf.id}
                    type="button"
                    onClick={() => setPaymentFilter(pf.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                      paymentFilter === pf.id ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {pf.label}
                  </button>
                ))}
              </div>

              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value as any)}
                className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-[11px] font-bold text-slate-700 cursor-pointer"
              >
                <option value="all">All Time</option>
                <option value="this_month">This Month</option>
                <option value="last_month">Last Month</option>
                <option value="custom">Custom Range</option>
              </select>

              {periodFilter === 'custom' && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] bg-white"
                  />
                  <span className="text-[10px] font-bold text-slate-400">to</span>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] bg-white"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Body: Canva-Style Split Workspace (Left Tools | Right Live Preview) when Designer is Open */}
          <div
            className={
              showDesigner
                ? 'flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[380px_1fr] bg-[#F4F2EC] print:block print:bg-white'
                : 'flex-1 print:block'
            }
          >
            {showDesigner && (
              <aside className="bg-white border-r border-slate-200 p-5 overflow-y-auto print:hidden">
                <InvoiceThemeSettingsPanel
                  workspaceId={workspaceId}
                  value={theme}
                  onChange={setTheme}
                  showPreview={false}
                  compact
                  lockMode="team"
                  hideModeSwitcher
                  studioName={studioName}
                  studioLogo={studioLogo}
                />
              </aside>
            )}

            {/* Printable A4 Invoice / Statement Paper */}
            <div
              className={`p-4 sm:p-8 flex items-start justify-center print:p-0 ${
                showDesigner ? 'overflow-y-auto' : ''
              }`}
            >
              <div
              id="team-invoice-printable-document"
              className="w-full max-w-[794px] rounded-2xl shadow-lg border overflow-hidden relative print:shadow-none print:border-0 print:rounded-none print:max-w-none"
              style={{
                backgroundColor: colors.background,
                color: colors.text,
                borderColor: colors.border,
                fontFamily: theme.bodyFont,
              }}
            >
              {theme.showWatermark && theme.watermarkText && (
                <div
                  className="absolute inset-0 flex items-center justify-center pointer-events-none select-none opacity-[0.06] rotate-[-24deg] text-6xl font-black uppercase tracking-widest"
                  style={{ color: colors.primary }}
                >
                  {theme.watermarkText}
                </div>
              )}

              {/* Header */}
              <div
                className="p-6 sm:p-8"
                style={
                  theme.headerStyle === 'banner'
                    ? { backgroundColor: colors.primary, color: colors.background }
                    : { borderBottom: `2px solid ${colors.primary}` }
                }
              >
                <div
                  className={`flex flex-wrap items-center justify-between gap-4 ${
                    theme.headerStyle === 'classic' ? 'flex-col text-center' : ''
                  }`}
                >
                  <div className="flex items-center gap-3.5">
                    {theme.showLogo && brandInfo.logoUrl && (
                      <img
                        src={brandInfo.logoUrl}
                        alt={brandInfo.companyName || studioName}
                        className={getInvoiceLogoClassName(theme.logoShape, 'md')}
                      />
                    )}
                    <div>
                      <h1
                        className="text-xl sm:text-2xl font-black tracking-tight"
                        style={{ fontFamily: theme.headingFont }}
                      >
                        {brandInfo.companyName || studioName}
                      </h1>
                      <p className="text-[11px] opacity-80 font-medium">
                        {brandInfo.tagline || theme.studioTagline}
                      </p>
                      {theme.showStudioContact && (brandInfo.phone || brandInfo.email) && (
                        <p className="text-[10px] opacity-75 mt-0.5">
                          {[brandInfo.phone, brandInfo.email].filter(Boolean).join(' • ')}
                        </p>
                      )}
                      {theme.showStudioAddress && brandInfo.address && (
                        <p className="text-[10px] opacity-70">{brandInfo.address}</p>
                      )}
                    </div>
                  </div>

                  <div className={theme.headerStyle === 'classic' ? 'text-center' : 'text-right'}>
                    <div className="text-[10px] font-black uppercase tracking-widest opacity-80">
                      Payout Statement / Invoice
                    </div>
                    <div className="text-lg font-mono font-black mt-0.5">#{invoiceNo}</div>
                    <div className="text-[10px] opacity-80 mt-0.5">
                      Issued: {formatDisplayDate(new Date().toISOString())}
                    </div>
                  </div>
                </div>
              </div>

              {/* Body */}
              <div className="p-6 sm:p-8 space-y-6">
                {/* Member + Scope Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div
                    className="p-4 rounded-xl border space-y-1"
                    style={{ borderColor: colors.border, backgroundColor: colors.boxBg }}
                  >
                    <div className="text-[10px] font-black uppercase tracking-wider opacity-65">
                      Payable To
                    </div>
                    <div className="text-base font-black" style={{ fontFamily: theme.headingFont }}>
                      {member.name}
                    </div>
                    <div className="text-xs opacity-80 font-semibold">
                      {[member.primary_role, formattedMemberType].filter(Boolean).join(' • ') || 'Team Member'}
                    </div>
                    {(member.phone || member.email) && (
                      <div className="text-[11px] opacity-70">
                        {[member.phone, member.email].filter(Boolean).join(' • ')}
                      </div>
                    )}
                  </div>

                  <div
                    className="p-4 rounded-xl border space-y-1 sm:text-right"
                    style={{ borderColor: colors.border, backgroundColor: colors.boxBg }}
                  >
                    <div className="text-[10px] font-black uppercase tracking-wider opacity-65">
                      Statement Scope
                    </div>
                    <div className="text-xs font-black">{sourceLabelText}</div>
                    <div className="text-[11px] font-semibold opacity-80">{paymentLabelText}</div>
                    <div className="text-[11px] opacity-70 inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" /> {periodLabelText}
                    </div>
                  </div>
                </div>

                {/* Invoice Number Label + KPI Summary Cards */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider opacity-75">
                    <span>Statement Summary</span>
                    <span className="font-mono">Invoice No: #{invoiceNo}</span>
                  </div>
                  <div className={`grid grid-cols-2 ${showIncentiveCol && showDeductionCol ? 'sm:grid-cols-6' : showIncentiveCol || showDeductionCol ? 'sm:grid-cols-5' : 'sm:grid-cols-4'} gap-3`}>
                    {[
                      { label: 'Line Items', value: String(filteredItems.length), accent: false, green: false, red: false },
                      { label: 'Total Agreed', value: `₹${totals.agreed.toLocaleString('en-IN')}`, accent: false, green: false, red: false },
                      ...(showIncentiveCol
                        ? [{ label: 'Incentive', value: `+₹${totals.incentive.toLocaleString('en-IN')}`, accent: false, green: true, red: false }]
                        : []),
                      ...(showDeductionCol
                        ? [{ label: 'Deduction', value: `-₹${totals.deduction.toLocaleString('en-IN')}`, accent: false, green: false, red: true }]
                        : []),
                      { label: 'Total Paid', value: `₹${totals.paid.toLocaleString('en-IN')}`, accent: false, green: false, red: false },
                      { label: 'Balance Due', value: `₹${totals.due.toLocaleString('en-IN')}`, accent: true, green: false, red: false },
                    ].map((kpi) => (
                      <div
                        key={kpi.label}
                        className="p-3 rounded-xl border text-center"
                        style={{
                          borderColor: kpi.accent ? colors.accent : colors.border,
                          backgroundColor: colors.boxBg,
                        }}
                      >
                        <div className="text-[9px] font-black uppercase tracking-wider opacity-65">
                          {kpi.label}
                        </div>
                        <div
                          className={`text-sm sm:text-base font-mono font-black mt-0.5 ${kpi.green ? 'text-emerald-700' : kpi.red ? 'text-rose-700' : ''}`}
                          style={kpi.accent ? { color: colors.accent } : undefined}
                        >
                          {kpi.value}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Itemized Table */}
                <div className="rounded-xl border overflow-hidden" style={{ borderColor: colors.border }}>
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr
                        className="text-[10px] font-black uppercase tracking-wider"
                        style={{ backgroundColor: colors.boxBg }}
                      >
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Event / Deliverable / Description</th>
                        <th className="py-2.5 px-3">Source</th>
                        <th className="py-2.5 px-3 text-right">Agreed</th>
                        {showIncentiveCol && (
                          <th className="py-2.5 px-3 text-right">Incentive</th>
                        )}
                        <th className="py-2.5 px-3 text-right">Paid</th>
                        <th className="py-2.5 px-3 text-right">Due</th>
                        <th className="py-2.5 px-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredItems.length === 0 ? (
                        <tr>
                          <td colSpan={showIncentiveCol ? 8 : 7} className="py-10 text-center text-xs opacity-60 font-medium">
                            No entries match the selected filters.
                          </td>
                        </tr>
                      ) : (
                        filteredItems.map((it) => (
                          <tr
                            key={it.id}
                            className="border-t text-xs"
                            style={{ borderColor: colors.border }}
                          >
                            <td className="py-2.5 px-3 whitespace-nowrap opacity-80">
                              {formatDisplayDate(it.date)}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-bold">{it.title}</div>
                              {it.subtitle && (
                                <div className="text-[10px] opacity-65">{it.subtitle}</div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap text-[10px] font-bold uppercase opacity-75">
                              {it.sourceLabel}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-semibold whitespace-nowrap">
                              ₹{it.agreed.toLocaleString('en-IN')}
                            </td>
                            {showIncentiveCol && (
                              <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">
                                {(it.incentive || 0) > 0 ? `+₹${Number(it.incentive).toLocaleString('en-IN')}` : '—'}
                              </td>
                            )}
                            <td className="py-2.5 px-3 text-right font-mono font-semibold text-emerald-700 whitespace-nowrap">
                              ₹{it.paid.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap">
                              ₹{it.due.toLocaleString('en-IN')}
                            </td>
                            <td className="py-2.5 px-3 text-center whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                                  it.isPaid
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {it.isPaid ? (
                                  <CheckCircle2 className="w-2.5 h-2.5" />
                                ) : (
                                  <Clock className="w-2.5 h-2.5" />
                                )}
                                {it.isPaid ? 'Paid' : 'Due'}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Bank / UPI & Signature Footer */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="space-y-1.5 text-[11px]">
                    {theme.showBankDetails && studioBank && (
                      <div>
                        <span className="font-black uppercase text-[9px] tracking-wider opacity-65 block">
                          Bank Details
                        </span>
                        <span className="font-medium opacity-85">{studioBank}</span>
                      </div>
                    )}
                    {theme.showUpi && studioUpi && (
                      <div>
                        <span className="font-black uppercase text-[9px] tracking-wider opacity-65 block">
                          UPI ID
                        </span>
                        <span className="font-mono font-bold opacity-85">{studioUpi}</span>
                      </div>
                    )}
                  </div>

                  {theme.showSignature && (
                    <div className="flex flex-col items-end justify-end">
                      {effectiveSignatureUrl && (
                        <img
                          src={effectiveSignatureUrl}
                          alt="Authorized Signature"
                          className="h-12 w-auto max-w-[160px] object-contain mb-1"
                        />
                      )}
                      <div
                        className="w-44 border-t pt-1.5 text-center text-[10px] font-black uppercase tracking-wider opacity-75"
                        style={{ borderColor: colors.border }}
                      >
                        Authorized Signatory
                      </div>
                      <div className="text-[10px] opacity-60 mt-0.5">{studioName}</div>
                    </div>
                  )}
                </div>

                {/* Footer Note */}
                {theme.footerNote && (
                  <div
                    className="pt-4 border-t text-center text-[10px] opacity-65 leading-relaxed"
                    style={{ borderColor: colors.border }}
                  >
                    {theme.footerNote}
                  </div>
                )}
              </div>
            </div>
          </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
