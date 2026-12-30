'use client';

import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Download, Receipt, CheckCircle2 } from 'lucide-react';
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

export interface SalarySlipPdfTemplateProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId?: string | null;
  slip: {
    id?: string;
    month_year: string;
    payout_date?: string;
    paid_date?: string;
    base_salary: number;
    incentive_amount?: number;
    deduction_amount?: number;
    deductions?: number;
    net_paid?: number;
    net_payable?: number;
    paid_amount?: number;
    payment_mode?: string;
    reference_no?: string;
    notes?: string;
    status?: string;
    created_at?: string;
    [key: string]: any;
  } | null;
  member: {
    id: string;
    name: string;
    primary_role?: string;
    primary_type?: string;
    phone?: string;
    email?: string;
    [key: string]: any;
  } | null;
  studioName?: string;
  studioLogo?: string;
}

function formatDate(dateStr?: string): string {
  if (!dateStr) return 'N/A';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch (_) {
    return dateStr;
  }
}

export default function SalarySlipPdfTemplate({
  isOpen,
  onClose,
  workspaceId,
  slip,
  member,
  studioName = 'Filmify Weddings',
  studioLogo,
}: SalarySlipPdfTemplateProps) {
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
    tagline: 'Official Salary Voucher & Remuneration Slip',
    phone: '',
    email: '',
    address: '',
    logoUrl: studioLogo || '',
  });

  const [fallbackSignatureUrl, setFallbackSignatureUrl] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setTheme(loadInvoiceTheme(workspaceId, 'team'));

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
        let resolvedTagline = 'Official Salary Voucher & Remuneration Slip';
        let resolvedPhone = '';
        let resolvedEmail = '';
        let resolvedAddress = '';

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
  }, [isOpen, workspaceId, studioName, studioLogo]);

  if (!isOpen || !slip || !member) return null;

  const colors = resolveInvoiceColors(theme);
  const base = Number(slip.base_salary) || 0;
  const incentive = Number(slip.incentive_amount) || 0;
  const deduction = Number(slip.deduction_amount ?? slip.deductions) || 0;
  const netPaid = Number(slip.net_paid ?? slip.paid_amount ?? slip.net_payable ?? base + incentive - deduction);

  const payoutDate = slip.payout_date || slip.paid_date || new Date().toISOString().split('T')[0];
  const issueDate = slip.created_at ? formatDate(slip.created_at) : formatDate(payoutDate);
  const slipRefId = slip.id
    ? slip.id.length > 12
      ? `SLIP-${slip.id.slice(0, 8).toUpperCase()}`
      : slip.id
    : `SLIP-${Date.now().toString().slice(-6)}`;

  const roleText = member.primary_role || 'Senior Crew Member';
  const typeText =
    member.primary_type?.toUpperCase() === 'IN_HOUSE' || member.primary_type?.toUpperCase() === 'STAFF'
      ? 'In-House Staff'
      : 'Retainer Specialist';

  const displayName = brandInfo.companyName || studioName;
  const displayTagline = brandInfo.tagline || theme.studioTagline;
  const displayLogo = brandInfo.logoUrl;

  const handleDownloadPdf = async () => {
    setExportingPdf(true);
    setExportProgress('Generating PDF...');
    try {
      const safeName = (member.name || 'Staff').replace(/[^a-zA-Z0-9]/g, '_');
      const safeMonth = (slip.month_year || 'Month').replace(/[^a-zA-Z0-9]/g, '_');
      await exportInvoiceToPDF({
        elementId: 'salary-slip-printable',
        filename: `SalarySlip-${safeName}-${safeMonth}-${slipRefId}.pdf`,
        onProgress: (msg) => setExportProgress(msg),
      });
    } catch (err) {
      console.error('Salary slip PDF export error:', err);
      alert('Could not export salary slip PDF. Please try again.');
    } finally {
      setExportingPdf(false);
      setExportProgress('');
    }
  };

  return (
    <AnimatePresence>
      <div
        key="salary-slip-pdf-backdrop"
        className="fixed inset-0 z-[100020] flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm font-sans overflow-y-auto"
      >
        <motion.div
          key="salary-slip-pdf-card"
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.18 }}
          className="bg-white rounded-3xl max-w-2xl w-full border border-stone-200 shadow-2xl overflow-hidden my-auto flex flex-col max-h-[94vh]"
        >
          {/* Modal Action Bar */}
          <div className="p-3.5 px-6 bg-stone-900 text-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-amber-400" />
              <span className="text-xs font-black tracking-wide uppercase">
                Official Salary Voucher Preview
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={exportingPdf}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-xs flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
              >
                <Download className={`w-3.5 h-3.5 ${exportingPdf ? 'animate-bounce' : ''}`} />
                <span>{exportingPdf ? exportProgress || 'Exporting...' : 'Download PDF'}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-stone-400 hover:text-white rounded-lg hover:bg-stone-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Printable Voucher Body (100% synced with Studio Team Invoice Theme) */}
          <div className="overflow-y-auto flex-1 bg-stone-100 p-3 sm:p-5">
            <div
              id="salary-slip-printable"
              className="p-7 sm:p-9 space-y-6 rounded-2xl border shadow-sm relative overflow-hidden max-w-[794px] mx-auto"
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

              {/* 1. Header & Studio Branding */}
              <div
                data-pdf-block="slip-header"
                className={`flex flex-wrap items-start justify-between gap-4 ${
                  theme.headerStyle === 'banner'
                    ? '-mx-7 -mt-7 sm:-mx-9 sm:-mt-9 px-7 sm:px-9 py-6'
                    : 'pb-5 border-b-2'
                }`}
                style={
                  theme.headerStyle === 'banner'
                    ? { backgroundColor: colors.primary, color: colors.background }
                    : { borderColor: colors.primary }
                }
              >
                <div className="flex items-center gap-3.5">
                  {theme.showLogo && displayLogo ? (
                    <img
                      src={displayLogo}
                      alt={displayName}
                      className={getInvoiceLogoClassName(theme.logoShape, 'md')}
                    />
                  ) : (
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center font-black shadow-xs text-sm shrink-0"
                      style={{
                        backgroundColor: theme.headerStyle === 'banner' ? 'rgba(255,255,255,0.2)' : colors.primary,
                        color: colors.background,
                      }}
                    >
                      {displayName.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="space-y-0.5">
                    <h1
                      className="text-xl sm:text-2xl font-black tracking-tight uppercase"
                      style={{ fontFamily: theme.headingFont }}
                    >
                      {displayName}
                    </h1>
                    <p className="text-[11px] font-semibold tracking-wide opacity-85">
                      {displayTagline}
                    </p>
                    {theme.showStudioContact && (brandInfo.phone || brandInfo.email) && (
                      <p className="text-[10px] opacity-75">
                        {[brandInfo.phone, brandInfo.email].filter(Boolean).join(' • ')}
                      </p>
                    )}
                    {theme.showStudioAddress && brandInfo.address && (
                      <p className="text-[10px] opacity-70">{brandInfo.address}</p>
                    )}
                  </div>
                </div>

                <div className="text-right space-y-1">
                  <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300 uppercase tracking-wider">
                    ✓ Paid &amp; Settled
                  </span>
                  <p className="text-[10px] font-mono opacity-80">
                    Ref ID: <strong>{slipRefId}</strong>
                  </p>
                  <p className="text-[10px] font-mono opacity-75">
                    Issue Date: {issueDate}
                  </p>
                </div>
              </div>

              {/* 2. Employee & Payout Details */}
              <div
                data-pdf-block="slip-meta"
                className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-2xl border text-xs break-inside-avoid"
                style={{ backgroundColor: colors.boxBg, borderColor: colors.border }}
              >
                <div className="space-y-1">
                  <span className="text-[9px] font-black uppercase opacity-65 tracking-wider block">
                    Employee / Payee Details
                  </span>
                  <div className="text-sm font-black" style={{ fontFamily: theme.headingFont }}>
                    {member.name}
                  </div>
                  <div className="opacity-80 font-medium text-[11px]">
                    {roleText} ({typeText})
                  </div>
                  {member.phone && (
                    <div className="text-[10px] opacity-70 font-mono">
                      Phone: {member.phone}
                    </div>
                  )}
                </div>

                <div className="space-y-1 sm:text-right">
                  <span className="text-[9px] font-black uppercase opacity-65 tracking-wider block">
                    Payroll Cycle &amp; Transaction
                  </span>
                  <div className="text-sm font-black" style={{ fontFamily: theme.headingFont }}>
                    {slip.month_year}
                  </div>
                  <div className="opacity-80 font-medium text-[11px]">
                    Paid on {formatDate(payoutDate)} via <strong>{slip.payment_mode || 'UPI'}</strong>
                  </div>
                  {slip.reference_no && (
                    <div className="text-[10px] opacity-70 font-mono">
                      UTR / Ref: <strong>{slip.reference_no}</strong>
                    </div>
                  )}
                </div>
              </div>

              {/* 3. Itemized Remuneration Breakdown Table */}
              <div data-pdf-block="slip-table" className="space-y-2 break-inside-avoid">
                <span
                  className="text-[10px] font-black uppercase tracking-wider block opacity-75"
                  style={{ color: colors.primary, fontFamily: theme.headingFont }}
                >
                  Remuneration &amp; Earnings Breakdown
                </span>

                <div className="rounded-2xl border overflow-hidden" style={{ borderColor: colors.border }}>
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr
                        className="border-b text-[10px] font-black uppercase tracking-wider"
                        style={{ backgroundColor: colors.boxBg, borderColor: colors.border, color: colors.primary }}
                      >
                        <th className="p-3 pl-4">Description</th>
                        <th className="p-3 text-center">Category</th>
                        <th className="p-3 pr-4 text-right">Amount (INR)</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono">
                      <tr className="border-b" style={{ borderColor: colors.border }}>
                        <td className="p-3 pl-4 font-bold font-sans">Base Salary / Retainer</td>
                        <td className="p-3 text-center opacity-70 font-sans text-[11px]">Fixed Compensation</td>
                        <td className="p-3 pr-4 text-right font-black">
                          ₹{base.toLocaleString('en-IN')}
                        </td>
                      </tr>
                      <tr className="border-b" style={{ borderColor: colors.border }}>
                        <td className="p-3 pl-4 font-bold font-sans text-emerald-700">Performance Incentives &amp; Bonus</td>
                        <td className="p-3 text-center text-emerald-700 font-sans text-[11px]">Addition (+)</td>
                        <td className="p-3 pr-4 text-right font-black text-emerald-700">
                          +₹{incentive.toLocaleString('en-IN')}
                        </td>
                      </tr>
                      <tr className="border-b" style={{ borderColor: colors.border }}>
                        <td className="p-3 pl-4 font-bold font-sans text-rose-700">Deductions / Advance Cut</td>
                        <td className="p-3 text-center text-rose-700 font-sans text-[11px]">Deduction (-)</td>
                        <td className="p-3 pr-4 text-right font-black text-rose-700">
                          -₹{deduction.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    </tbody>
                    <tfoot>
                      <tr style={{ backgroundColor: colors.primary, color: colors.background }}>
                        <td colSpan={2} className="p-3.5 pl-4 font-black uppercase tracking-wider text-xs font-sans">
                          Net Amount Remitted
                        </td>
                        <td className="p-3.5 pr-4 text-right text-base font-black font-mono">
                          ₹{netPaid.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* 4. Remarks & Notes */}
              {slip.notes && (
                <div
                  data-pdf-block="slip-notes"
                  className="p-3 rounded-xl border text-xs break-inside-avoid"
                  style={{ backgroundColor: colors.boxBg, borderColor: colors.border }}
                >
                  <span className="text-[9px] font-black uppercase opacity-70 tracking-wider block mb-0.5">
                    Studio Owner Remarks
                  </span>
                  <p className="font-medium italic opacity-90">&quot;{slip.notes}&quot;</p>
                </div>
              )}

              {/* 5. Footer & Signatory Audit */}
              <div
                data-pdf-block="slip-footer"
                className="pt-5 border-t flex flex-wrap items-end justify-between gap-4 text-xs break-inside-avoid"
                style={{ borderColor: colors.border }}
              >
                <div className="space-y-1 max-w-xs">
                  <p className="text-[10px] opacity-70 leading-tight">
                    This is an official, computer-generated salary slip generated via{' '}
                    <strong>studiocore.in</strong>.
                  </p>
                  <div className="flex items-center gap-1 text-[10px] text-emerald-700 font-bold">
                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                    <span>Digitally verified &amp; recorded in studio accounts</span>
                  </div>
                </div>

                {theme.showSignature && (
                  <div className="flex flex-col items-end">
                    {(theme.signatureUrl || fallbackSignatureUrl) && (
                      <img
                        src={theme.signatureUrl || fallbackSignatureUrl}
                        alt="Authorized Signature"
                        className="h-12 w-auto max-w-[160px] object-contain mb-1"
                      />
                    )}
                    <div
                      className="text-center border-t pt-1 min-w-[140px]"
                      style={{ borderColor: colors.border }}
                    >
                      <span className="text-[9px] font-black uppercase tracking-wider block opacity-70">
                        Authorized Signatory
                      </span>
                      <span className="font-bold text-[11px]" style={{ fontFamily: theme.headingFont }}>
                        {displayName}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {theme.footerNote && (
                <div
                  data-pdf-block="slip-bottom-note"
                  className="pt-3 border-t text-center text-[10px] opacity-60 leading-relaxed"
                  style={{ borderColor: colors.border }}
                >
                  {theme.footerNote}
                </div>
              )}
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
