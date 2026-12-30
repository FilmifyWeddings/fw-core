'use client';

import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Download, Receipt, ShieldCheck } from 'lucide-react';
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

export interface EventPayoutPdfTemplateProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId?: string | null;
  payout: {
    id?: string;
    event_name?: string;
    client_name?: string;
    event_date?: string;
    start_time?: string;
    end_time?: string;
    venue?: string;
    role?: string;
    agreed_amount?: number;
    paid_amount?: number;
    balance_amount?: number;
    status?: string;
    payment_method?: string;
    payment_date?: string;
    notes?: string;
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
  if (!dateStr || dateStr === 'TBD') return 'Date TBA';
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

export default function EventPayoutPdfTemplate({
  isOpen,
  onClose,
  workspaceId,
  payout,
  member,
  studioName = 'StudioCore Partner Studio',
  studioLogo,
}: EventPayoutPdfTemplateProps) {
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
    tagline: 'Official Shoot Commercial & Payout Voucher',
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
        let resolvedTagline = 'Official Shoot Commercial & Payout Voucher';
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

  if (!isOpen || !payout || !member) return null;

  const colors = resolveInvoiceColors(theme);
  const agreed = Number(payout.agreed_amount) || 0;
  const paid = Number(payout.paid_amount) || 0;
  const balance = Math.max(0, Number(payout.balance_amount ?? agreed - paid));
  const isPaid = (agreed > 0 && balance === 0) || payout.status === 'PAID' || payout.status === 'completed';

  const voucherRef = payout.id
    ? payout.id.length > 12
      ? `VCH-${payout.id.slice(0, 8).toUpperCase()}`
      : payout.id
    : `VCH-${Date.now().toString().slice(-6)}`;

  const issueDate = payout.payment_date
    ? formatDate(payout.payment_date)
    : formatDate(payout.created_at || new Date().toISOString());

  const handleDownloadPdf = async () => {
    setExportingPdf(true);
    setExportProgress('Generating PDF...');
    try {
      const safeMember = (member.name || 'Partner').replace(/[^a-zA-Z0-9]/g, '_');
      await exportInvoiceToPDF({
        elementId: 'event-voucher-printable',
        filename: `Voucher-${safeMember}-${voucherRef}.pdf`,
        onProgress: (msg) => setExportProgress(msg),
      });
    } catch (err) {
      console.error('Voucher PDF export error:', err);
      alert('Could not export voucher PDF. Please try again.');
    } finally {
      setExportingPdf(false);
      setExportProgress('');
    }
  };

  const displayName = brandInfo.companyName || studioName;
  const displayTagline = brandInfo.tagline || theme.studioTagline;
  const displayLogo = brandInfo.logoUrl;

  return (
    <AnimatePresence>
      <div
        key="event-payout-pdf-backdrop"
        className="fixed inset-0 z-[100020] flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm font-sans overflow-y-auto"
      >
        <motion.div
          key="event-payout-pdf-card"
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.18 }}
          className="bg-white rounded-3xl max-w-2xl w-full border border-stone-200 shadow-2xl overflow-hidden my-auto flex flex-col max-h-[94vh]"
        >
          {/* Modal Top Bar */}
          <div className="p-3.5 px-6 bg-stone-900 text-white flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-amber-400" />
              <span className="text-xs font-black tracking-wide uppercase">
                Official Event Commercial Voucher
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

          {/* Printable Voucher Chassis (100% synced with Studio Team Invoice Theme) */}
          <div className="overflow-y-auto flex-1 bg-stone-100 p-3 sm:p-5">
            <div
              id="event-voucher-printable"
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

              {/* Header & Studio Branding */}
              <div
                data-pdf-block="voucher-header"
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
                  <span
                    className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                      isPaid
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : paid > 0
                        ? 'bg-amber-100 text-amber-800 border-amber-300'
                        : 'bg-orange-100 text-orange-800 border-orange-300'
                    }`}
                  >
                    {isPaid ? '✓ Paid & Settled' : paid > 0 ? 'Partial Advance Paid' : 'Payment Due'}
                  </span>
                  <p className="text-[10px] font-mono opacity-80">Ref: {voucherRef}</p>
                </div>
              </div>

              {/* Member & Event Details Grid */}
              <div
                data-pdf-block="voucher-meta"
                className="grid grid-cols-1 sm:grid-cols-2 gap-5 p-5 rounded-2xl border break-inside-avoid"
                style={{ backgroundColor: colors.boxBg, borderColor: colors.border }}
              >
                <div className="space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-wider opacity-65 block">
                    Assigned Member
                  </span>
                  <p className="text-sm font-black" style={{ fontFamily: theme.headingFont }}>
                    {member.name}
                  </p>
                  <p className="text-xs font-semibold opacity-80">
                    {payout.role || member.primary_role || 'Crew Specialist'}
                  </p>
                  {member.phone && <p className="text-[11px] opacity-70 font-mono">{member.phone}</p>}
                  {member.email && <p className="text-[11px] opacity-70 font-mono">{member.email}</p>}
                </div>

                <div className="space-y-1 sm:text-right">
                  <span className="text-[10px] font-black uppercase tracking-wider opacity-65 block">
                    Event / Assignment
                  </span>
                  <p className="text-sm font-black" style={{ fontFamily: theme.headingFont }}>
                    {payout.event_name || 'Wedding Shoot'}
                  </p>
                  <p className="text-xs font-semibold opacity-80">
                    Client: {payout.client_name || 'Private Client'}
                  </p>
                  <p className="text-[11px] opacity-75">Date: {formatDate(payout.event_date)}</p>
                  {payout.venue && <p className="text-[11px] opacity-75 truncate">Venue: {payout.venue}</p>}
                </div>
              </div>

              {/* Financial Ledger Table */}
              <div data-pdf-block="voucher-table" className="space-y-2.5 break-inside-avoid">
                <span
                  className="text-[11px] font-black uppercase tracking-wider block opacity-75"
                  style={{ color: colors.primary, fontFamily: theme.headingFont }}
                >
                  Commercials &amp; Remuneration Breakdown
                </span>

                <div className="border rounded-2xl overflow-hidden" style={{ borderColor: colors.border }}>
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr
                        className="font-black uppercase text-[10px] border-b"
                        style={{ backgroundColor: colors.boxBg, borderColor: colors.border, color: colors.primary }}
                      >
                        <th className="p-3.5">Particulars</th>
                        <th className="p-3.5 text-center">Payment Mode</th>
                        <th className="p-3.5 text-center">Status</th>
                        <th className="p-3.5 text-right">Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-b" style={{ borderColor: colors.border }}>
                        <td className="p-3.5 font-bold">
                          {payout.event_name || 'Shoot Assignment'} ({payout.role || 'Crew'})
                        </td>
                        <td className="p-3.5 text-center opacity-75 font-mono text-[11px]">
                          {payout.payment_method || 'Studio Payout'}
                        </td>
                        <td className="p-3.5 text-center">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-black/5">
                            Agreed Commercial
                          </span>
                        </td>
                        <td className="p-3.5 text-right font-black font-mono">
                          ₹{agreed.toLocaleString('en-IN')}
                        </td>
                      </tr>

                      <tr className="border-b" style={{ borderColor: colors.border }}>
                        <td className="p-3.5 font-bold text-emerald-700">Advance / Paid to Crew</td>
                        <td className="p-3.5 text-center opacity-75 font-mono text-[11px]">
                          {payout.payment_method || 'UPI / Bank'}
                        </td>
                        <td className="p-3.5 text-center">
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            Paid
                          </span>
                        </td>
                        <td className="p-3.5 text-right font-black font-mono text-emerald-700">
                          ₹{paid.toLocaleString('en-IN')}
                        </td>
                      </tr>

                      <tr className="font-black" style={{ backgroundColor: colors.boxBg }}>
                        <td colSpan={3} className="p-3.5 uppercase tracking-wide text-xs">
                          Remaining Balance Payable
                        </td>
                        <td
                          className="p-3.5 text-right font-black font-mono text-sm"
                          style={{ color: colors.accent }}
                        >
                          ₹{balance.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Notes if any */}
              {payout.notes && (
                <div
                  data-pdf-block="voucher-notes"
                  className="p-3 rounded-xl border text-xs break-inside-avoid"
                  style={{ backgroundColor: colors.boxBg, borderColor: colors.border }}
                >
                  <span className="font-bold">Notes / Instructions:</span> {payout.notes}
                </div>
              )}

              {/* Footer Sign-off */}
              <div
                data-pdf-block="voucher-footer"
                className="pt-5 border-t flex flex-wrap items-end justify-between gap-4 text-xs break-inside-avoid"
                style={{ borderColor: colors.border }}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 text-emerald-700 font-bold">
                    <ShieldCheck className="w-4 h-4" />
                    <span>Verified Studio Production Record</span>
                  </div>
                  <p className="text-[10px] opacity-65">
                    Voucher generated on {issueDate}. Synchronized with studio operational ledger.
                  </p>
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
                  data-pdf-block="voucher-bottom-note"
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
