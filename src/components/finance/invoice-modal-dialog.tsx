'use client';

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Receipt, Download, X, Settings2, Check, Sparkles, Building2, 
  CreditCard, QrCode, FileText, RefreshCw, Eye, ShieldCheck, Phone, Mail, 
  MapPin, Upload, Image as ImageIcon, Calendar, CheckCircle2, Clock, Trash2
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { exportInvoiceToPDF } from '@/lib/invoice-pdf-export';
import { COLOR_THEMES } from '@/lib/quotation-theme';
import {
  DEFAULT_INVOICE_THEME,
  InvoiceThemeConfig,
  fetchInvoiceThemeFromBackend,
  getInvoiceLogoClassName,
  loadInvoiceTheme,
  resolveInvoiceColors,
} from '@/lib/invoice-theme';
import InvoiceThemeSettingsPanel from '@/app/workspace/settings/components/InvoiceThemeSettingsPanel';
import type { WorkspaceClient, ClientFinanceRecord } from '@/types';

export interface InvoiceTemplateConfig {
  companyName: string;
  tagline: string;
  gstin: string;
  address: string;
  phone: string;
  email: string;
  invoiceTitle: string;
  prefix: string;
  bankName: string;
  accountNo: string;
  ifsc: string;
  accountHolder: string;
  upiId: string;
  showUpiQr: boolean;
  qrCodeImageUrl: string;
  terms: string;
  footerNote: string;
  logoUrl: string;
  fontFamily: string;
  themePreset: string;
  themeColor: string;
}

const DEFAULT_INVOICE_CONFIG: InvoiceTemplateConfig = {
  companyName: 'FILMIFY WEDDINGS',
  tagline: 'Luxury Wedding Photography & Cinematography',
  gstin: '27AABCF1234F1ZP',
  address: 'Mumbai, Maharashtra, India',
  phone: '+91 98765 43210',
  email: 'info@filmifyweddings.com',
  invoiceTitle: 'INVOICE',
  prefix: 'INV-',
  bankName: 'HDFC Bank',
  accountNo: '50200012345678',
  ifsc: 'HDFC0001234',
  accountHolder: 'Filmify Weddings LLP',
  upiId: 'filmifyweddings@hdfcbank',
  showUpiQr: true,
  qrCodeImageUrl: '',
  terms: '1. Advance payment is non-refundable upon client cancellation.\n2. Final deliverables delivered post clearance of balance.\n3. Raw footage retained for 60 days post event.',
  footerNote: 'Thank you for choosing Filmify Weddings! This is a computer-generated invoice.',
  logoUrl: '',
  fontFamily: 'Cormorant Garamond',
  themePreset: 'auto',
  themeColor: '#D4AF37',
};

export interface InvoiceModalDialogProps {
  isOpen: boolean;
  onClose: () => void;
  client: WorkspaceClient | null;
  financeRecord: ClientFinanceRecord | null;
  defaultQuotationTemplate?: any;
  totalPackage?: number;
  paidAmount?: number;
  studioSettings?: any;
  workspaceId?: string;
  isReadOnly?: boolean;
}

export function InvoiceModalDialog({
  isOpen,
  onClose,
  client,
  financeRecord,
  defaultQuotationTemplate,
  workspaceId,
  isReadOnly = false,
}: InvoiceModalDialogProps) {
  const [activeTab, setActiveTab] = useState<'preview' | 'settings'>('preview');
  const [config, setConfig] = useState<InvoiceTemplateConfig>(DEFAULT_INVOICE_CONFIG);
  const [savingSettings, setSavingSettings] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportProgress, setExportProgress] = useState('');
  const [studioInvoiceTheme, setStudioInvoiceTheme] = useState<InvoiceThemeConfig>(DEFAULT_INVOICE_THEME);

  useEffect(() => {
    setStudioInvoiceTheme(loadInvoiceTheme(workspaceId, 'client'));
    let cancelled = false;
    if (isOpen) {
      fetchInvoiceThemeFromBackend(workspaceId, 'client').then((remote) => {
        if (!cancelled && remote) setStudioInvoiceTheme(remote);
      });
    }
    const handler = (e: Event) => {
      const custom = e as CustomEvent<any>;
      if (!custom.detail) return;
      if (custom.detail.scope && custom.detail.scope !== 'client') return;
      const nextTheme = custom.detail.theme || custom.detail;
      setStudioInvoiceTheme(nextTheme);
    };
    window.addEventListener('studiocore_invoice_theme_updated', handler);
    return () => {
      cancelled = true;
      window.removeEventListener('studiocore_invoice_theme_updated', handler);
    };
  }, [workspaceId, isOpen]);

  const syncedColors = resolveInvoiceColors(studioInvoiceTheme);
  const qrFileInputRef = useRef<HTMLInputElement | null>(null);
  const logoFileInputRef = useRef<HTMLInputElement | null>(null);

  // 1. Resolve Theme & Typography from Default Quotation Template
  const resolvedQuotationTheme = React.useMemo(() => {
    if (!defaultQuotationTemplate) return null;
    const themeId = defaultQuotationTemplate.theme || defaultQuotationTemplate.look || 'cyprus-sand-dune';
    const themeObj = COLOR_THEMES[themeId] || COLOR_THEMES['cyprus-sand-dune'];
    const pFont = defaultQuotationTemplate.primaryFont || defaultQuotationTemplate.cover?.primaryFont || 'Cormorant Garamond';
    const sFont = defaultQuotationTemplate.secondaryFont || defaultQuotationTemplate.cover?.secondaryFont || 'Plus Jakarta Sans';
    const brandName = defaultQuotationTemplate.cover?.brandName || defaultQuotationTemplate.brandName;
    const brandLogo = defaultQuotationTemplate.cover?.brandLogoUrl || defaultQuotationTemplate.brandLogoUrl;

    return {
      themeId,
      themeObj,
      primaryFont: pFont,
      secondaryFont: sFont,
      brandName,
      brandLogo,
    };
  }, [defaultQuotationTemplate]);

  // 1b. Active theme object memoized before ANY early return
  const activeThemeObj = React.useMemo(() => {
    if (config.themePreset && config.themePreset !== 'auto' && COLOR_THEMES[config.themePreset]) {
      return COLOR_THEMES[config.themePreset];
    }
    return resolvedQuotationTheme?.themeObj || COLOR_THEMES['cyprus-sand-dune'] || {
      primary: '#004643',
      background: '#F0EDE5',
      text: '#004643',
      kicker: '#004643',
      borderColor: 'rgba(0, 70, 67, 0.2)',
      boxBgColor: 'rgba(0, 70, 67, 0.06)',
    };
  }, [config.themePreset, resolvedQuotationTheme]);

  // 2. Load settings on open
  useEffect(() => {
    if (!isOpen) return;

    const savedConfigStr = localStorage.getItem('studio_invoice_template_config');
    let loadedConfig = { ...DEFAULT_INVOICE_CONFIG };
    if (savedConfigStr) {
      try {
        const parsed = JSON.parse(savedConfigStr);
        if (parsed && typeof parsed === 'object') {
          loadedConfig = { ...DEFAULT_INVOICE_CONFIG, ...parsed };
        }
      } catch (_) {}
    }

    // If quotation template is resolved and user has auto theme preset
    if (resolvedQuotationTheme) {
      if (!savedConfigStr) {
        if (resolvedQuotationTheme.primaryFont) loadedConfig.fontFamily = resolvedQuotationTheme.primaryFont;
        if (resolvedQuotationTheme.brandLogo) loadedConfig.logoUrl = resolvedQuotationTheme.brandLogo;
        if (resolvedQuotationTheme.brandName) loadedConfig.companyName = resolvedQuotationTheme.brandName;
        if (resolvedQuotationTheme.themeObj?.primary) loadedConfig.themeColor = resolvedQuotationTheme.themeObj.primary;
      }
    }

    fetchSettingsFromAPI().then(apiSettings => {
      if (apiSettings) {
        setConfig(prev => ({ ...prev, ...apiSettings }));
      } else {
        setConfig(loadedConfig);
      }
    });
  }, [isOpen, resolvedQuotationTheme]);

  const fetchSettingsFromAPI = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return null;
      const targetWs = workspaceId || session.user.id;
      const res = await fetch(`/api/settings?workspace_id=${targetWs}`, {
        headers: {
          'Authorization': `Bearer ${session.access_token}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.settings) {
          const s = data.settings;
          const patch: Partial<InvoiceTemplateConfig> = {};
          if (s.invoice_company_name) patch.companyName = s.invoice_company_name;
          if (s.invoice_tagline) patch.tagline = s.invoice_tagline;
          if (s.invoice_gstin !== undefined) patch.gstin = s.invoice_gstin;
          if (s.invoice_address !== undefined) patch.address = s.invoice_address;
          if (s.invoice_phone !== undefined) patch.phone = s.invoice_phone;
          if (s.invoice_email !== undefined) patch.email = s.invoice_email;
          if (s.invoice_bank_name !== undefined) patch.bankName = s.invoice_bank_name;
          if (s.invoice_account_no !== undefined) patch.accountNo = s.invoice_account_no;
          if (s.invoice_ifsc !== undefined) patch.ifsc = s.invoice_ifsc;
          if (s.invoice_account_holder !== undefined) patch.accountHolder = s.invoice_account_holder;
          if (s.invoice_upi_id !== undefined) patch.upiId = s.invoice_upi_id;
          if (s.sequence_invoices_prefix) patch.prefix = s.sequence_invoices_prefix;
          if (s.invoice_terms !== undefined) patch.terms = s.invoice_terms;
          if (s.invoice_footer_note !== undefined) patch.footerNote = s.invoice_footer_note;
          if (s.invoice_logo_url !== undefined) patch.logoUrl = s.invoice_logo_url;
          if (s.invoice_qr_image_url !== undefined) patch.qrCodeImageUrl = s.invoice_qr_image_url;
          if (s.invoice_show_upi_qr !== undefined) patch.showUpiQr = Boolean(s.invoice_show_upi_qr);
          if (s.invoice_font) patch.fontFamily = s.invoice_font;
          if (s.invoice_theme_color) patch.themeColor = s.invoice_theme_color;
          return patch;
        }
      }
    } catch (_) {}
    return null;
  };

  const handleSaveTemplateSettings = async () => {
    setSavingSettings(true);
    setSaveSuccess(false);
    try {
      localStorage.setItem('studio_invoice_template_config', JSON.stringify(config));

      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        await fetch('/api/settings', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${session.access_token}`
          },
          body: JSON.stringify({
            workspace_id: workspaceId || session.user.id,
            settings: {
              invoice_company_name: config.companyName,
              invoice_tagline: config.tagline,
              invoice_gstin: config.gstin,
              invoice_address: config.address,
              invoice_phone: config.phone,
              invoice_email: config.email,
              invoice_bank_name: config.bankName,
              invoice_account_no: config.accountNo,
              invoice_ifsc: config.ifsc,
              invoice_account_holder: config.accountHolder,
              invoice_upi_id: config.upiId,
              sequence_invoices_prefix: config.prefix,
              invoice_terms: config.terms,
              invoice_footer_note: config.footerNote,
              invoice_logo_url: config.logoUrl,
              invoice_qr_image_url: config.qrCodeImageUrl,
              invoice_show_upi_qr: config.showUpiQr,
              invoice_font: config.fontFamily,
              invoice_theme_color: config.themeColor,
            }
          })
        });
      }

      setSaveSuccess(true);
      setTimeout(() => {
        setSaveSuccess(false);
        setActiveTab('preview');
      }, 1000);
    } catch (err) {
      console.error('Failed to save invoice settings:', err);
    } finally {
      setSavingSettings(false);
    }
  };

  // Compress QR image to crisp KB-sized WebP/PNG before uploading to Backblaze B2
  const compressQrToKb = async (file: File): Promise<File> => {
    return new Promise((resolve) => {
      const img = new window.Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(url);
        const maxDim = 800;
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(file);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(
          (blob) => {
            if (!blob) return resolve(file);
            const compressed = new File([blob], `invoice_qr_${Date.now()}.webp`, { type: 'image/webp' });
            resolve(compressed.size < file.size ? compressed : file);
          },
          'image/webp',
          0.86
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      img.src = url;
    });
  };

  const persistQrUrlToBackend = async (nextUrl: string) => {
    try {
      const nextCfg = { ...config, qrCodeImageUrl: nextUrl };
      localStorage.setItem('studio_invoice_template_config', JSON.stringify(nextCfg));
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const targetWs = workspaceId || session.user.id;
      await fetch('/api/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          workspace_id: targetWs,
          settings: {
            invoice_qr_image_url: nextUrl,
          }
        })
      });
    } catch (_) {}
  };

  // Handle QR image file upload compressed to KB on Backblaze B2 (with Supabase fallback)
  const handleQrFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;

    if (rawFile.size > 10 * 1024 * 1024) {
      alert('QR Image file is too large (max 10MB)');
      return;
    }

    const file = await compressQrToKb(rawFile);

    // Set immediate preview
    const previewUrl = URL.createObjectURL(file);
    setConfig(prev => ({ ...prev, qrCodeImageUrl: previewUrl }));

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      const userId = session?.user?.id || 'default_user';

      // 1. Upload compressed KB file to Backblaze B2 via /api/upload/moodboard
      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'invoice-qr');
      const b2Res = await fetch('/api/upload/moodboard', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: formData,
      });
      if (b2Res.ok) {
        const b2Json = await b2Res.json();
        if (b2Json?.url) {
          setConfig(prev => ({ ...prev, qrCodeImageUrl: b2Json.url }));
          await persistQrUrlToBackend(b2Json.url);
          return;
        }
      }

      // 2. Fallback to Supabase Storage if Backblaze is unconfigured
      const ext = file.name.split('.').pop() || 'webp';
      const filePath = `qr_codes/${userId}/invoice_qr_${Date.now()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from('workspace-assets')
        .upload(filePath, file, { upsert: true });

      if (!uploadError) {
        const { data: { publicUrl } } = supabase.storage
          .from('workspace-assets')
          .getPublicUrl(filePath);
        setConfig(prev => ({ ...prev, qrCodeImageUrl: publicUrl }));
        await persistQrUrlToBackend(publicUrl);
      }
    } catch (uploadErr) {
      console.warn('[QR Upload Notice]:', uploadErr);
    }
  };

  // Handle Logo file upload to Supabase Storage under User ID
  const handleLogoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      alert('Logo Image file is too large (max 5MB)');
      return;
    }

    // Set immediate preview
    const previewUrl = URL.createObjectURL(file);
    setConfig(prev => ({ ...prev, logoUrl: previewUrl }));

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id || 'default_user';
      const ext = file.name.split('.').pop() || 'png';
      const filePath = `logos/${userId}/invoice_logo_${Date.now()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from('workspace-assets')
        .upload(filePath, file, { upsert: true });

      if (!uploadError) {
        const { data: { publicUrl } } = supabase.storage
          .from('workspace-assets')
          .getPublicUrl(filePath);
        setConfig(prev => ({ ...prev, logoUrl: publicUrl }));
      }
    } catch (uploadErr) {
      console.warn('[Supabase Logo Upload Notice]:', uploadErr);
    }
  };

  const ensurePreviewMounted = async (): Promise<boolean> => {
    if (document.getElementById('invoice-printable-document')) return true;
    setActiveTab('preview');
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 50));
      if (document.getElementById('invoice-printable-document')) {
        await new Promise((r) => setTimeout(r, 150));
        return true;
      }
    }
    return false;
  };

  const handleDownloadPdf = async () => {
    if (!financeRecord || !client) return;
    setExportingPdf(true);
    setExportProgress('Preparing A4 PDF document...');
    try {
      const ready = await ensurePreviewMounted();
      if (!ready) {
        throw new Error('Invoice preview failed to render.');
      }
      const invNo = `${config.prefix}${financeRecord.id.slice(0, 8).toUpperCase()}`;
      const clientNameSafe = (client.name || 'Client').replace(/[^a-zA-Z0-9]/g, '_');
      await exportInvoiceToPDF({
        elementId: 'invoice-printable-document',
        filename: `Invoice-${clientNameSafe}-${invNo}.pdf`,
        onProgress: (msg) => setExportProgress(msg)
      });
    } catch (err) {
      console.error('PDF export error:', err);
      alert('Could not export PDF automatically. Please try again.');
    } finally {
      setExportingPdf(false);
      setExportProgress('');
    }
  };

  if (!isOpen || !client || !financeRecord) return null;

  const invoiceNumber = `${config.prefix}${financeRecord.id.slice(0, 8).toUpperCase()}`;
  const formattedToday = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  const eventDateFormatted = client.event_date 
    ? new Date(client.event_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : 'Date TBD';

  const milestones = financeRecord.milestones || [];
  const progressPct = financeRecord.final_total_amount > 0 
    ? Math.min(100, Math.round((financeRecord.received_amount / financeRecord.final_total_amount) * 100)) 
    : 0;

  // Active theme tokens

  const activeFont = (config.fontFamily && config.fontFamily !== 'auto') 
    ? config.fontFamily 
    : (resolvedQuotationTheme?.primaryFont || 'Cormorant Garamond');

  const activeAccentColor = activeThemeObj?.primary || config.themeColor || '#D4AF37';
  const activeBoxBg = activeThemeObj?.boxBgColor || '#FAF7F2';
  const activeBorder = activeThemeObj?.borderColor || '#EDE4D5';

  const handleShareWhatsApp = async () => {
    if (!client || !financeRecord) return;
    setExportingPdf(true);
    setExportProgress('Preparing PDF for WhatsApp...');
    try {
      const ready = await ensurePreviewMounted();
      if (!ready) throw new Error('Invoice preview failed to render.');
      const invNo = `${config.prefix}${financeRecord.id.slice(0, 8).toUpperCase()}`;
      const clientNameSafe = (client.name || 'Client').replace(/[^a-zA-Z0-9]/g, '_');
      const pdfRes = await exportInvoiceToPDF({
        elementId: 'invoice-printable-document',
        filename: `Invoice-${clientNameSafe}-${invNo}.pdf`,
        onProgress: (msg) => setExportProgress(msg),
        returnBlob: true,
      });

      const msg = `✨ Hello *${client.name}*,\n\nWarm greetings from *${config.companyName}*! 📸\n\nPlease find your Invoice (*${invoiceNumber}*) for your upcoming event (*${client.event_type || 'Wedding & Events'}*).\n\n💰 *Total Package:* ₹${financeRecord.final_total_amount.toLocaleString('en-IN')}\n✅ *Amount Paid:* ₹${financeRecord.received_amount.toLocaleString('en-IN')}\n⏳ *Balance Due:* ₹${financeRecord.pending_amount.toLocaleString('en-IN')}\n\nThank you for choosing *${config.companyName}*! 💛`;

      if (pdfRes && typeof navigator !== 'undefined' && 'share' in navigator) {
        const pdfFile = new File([pdfRes.blob], pdfRes.filename, { type: 'application/pdf' });
        if ((navigator as any).canShare?.({ files: [pdfFile] })) {
          try {
            await navigator.share({
              title: `Invoice ${invoiceNumber} - ${client.name}`,
              text: msg,
              files: [pdfFile],
            });
            return;
          } catch (shareErr: any) {
            if (shareErr?.name === 'AbortError') return;
          }
        }
      }

      if (pdfRes) {
        const blobUrl = URL.createObjectURL(pdfRes.blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = pdfRes.filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
      }

      const cleanPhone = String(client.phone || '').replace(/\D/g, '');
      const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
      const url = waPhone
        ? `https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`
        : `https://wa.me/?text=${encodeURIComponent(msg)}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    } finally {
      setExportingPdf(false);
      setExportProgress('');
    }
  };

  const handleShareMail = async () => {
    if (!client || !financeRecord) return;
    setExportingPdf(true);
    setExportProgress('Preparing PDF for Email...');
    try {
      const ready = await ensurePreviewMounted();
      if (!ready) throw new Error('Invoice preview failed to render.');
      const invNo = `${config.prefix}${financeRecord.id.slice(0, 8).toUpperCase()}`;
      const clientNameSafe = (client.name || 'Client').replace(/[^a-zA-Z0-9]/g, '_');
      const pdfRes = await exportInvoiceToPDF({
        elementId: 'invoice-printable-document',
        filename: `Invoice-${clientNameSafe}-${invNo}.pdf`,
        onProgress: (msg) => setExportProgress(msg),
        returnBlob: true,
      });

      const subject = `Invoice ${invoiceNumber} — ${client.name} | ${config.companyName}`;
      const body = `Dear ${client.name},\n\nWarm greetings from ${config.companyName}!\n\nPlease find attached your Invoice (${invoiceNumber}) for ${client.event_type || 'your upcoming event'}.\n\nInvoice Summary:\n• Total Package: ₹${financeRecord.final_total_amount.toLocaleString('en-IN')}\n• Amount Received: ₹${financeRecord.received_amount.toLocaleString('en-IN')}\n• Balance Due: ₹${financeRecord.pending_amount.toLocaleString('en-IN')}\n\nWarm regards,\n${config.companyName}\n${config.phone || ''}`;

      if (pdfRes && typeof navigator !== 'undefined' && 'share' in navigator) {
        const pdfFile = new File([pdfRes.blob], pdfRes.filename, { type: 'application/pdf' });
        if ((navigator as any).canShare?.({ files: [pdfFile] })) {
          try {
            await navigator.share({
              title: subject,
              text: body,
              files: [pdfFile],
            });
            return;
          } catch (shareErr: any) {
            if (shareErr?.name === 'AbortError') return;
          }
        }
      }

      if (pdfRes) {
        const blobUrl = URL.createObjectURL(pdfRes.blob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = pdfRes.filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
      }

      const to = client.email ? encodeURIComponent(client.email) : '';
      window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    } finally {
      setExportingPdf(false);
      setExportProgress('');
    }
  };

  // Only display the studio owner's uploaded permanent QR code (never a temporary auto-generated QR)
  const displayQrCodeUrl = config.qrCodeImageUrl?.trim() || '';
  const displayInvoiceTitle =
    !config.invoiceTitle || config.invoiceTitle.toUpperCase().trim() === 'TAX INVOICE'
      ? 'INVOICE'
      : config.invoiceTitle;
  const hasGstin = Boolean(config.gstin && config.gstin.trim());
  const shouldShowGstRow = hasGstin || (financeRecord.gst_amount || 0) > 0;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm overflow-y-auto font-sans">
        <motion.div
          initial={{ scale: 0.96, opacity: 0, y: 10 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.96, opacity: 0, y: 10 }}
          className="bg-[#FFFDF9] rounded-3xl max-w-4xl w-full border border-[#EBE3D5] shadow-2xl overflow-hidden my-auto flex flex-col max-h-[94vh]"
        >
          {/* ── TOP CONTROL BAR ── */}
          <div className="relative p-4 sm:p-5 pr-12 bg-gradient-to-r from-[#FFFDF9] via-[#FAF6ED] to-[#FFFDF9] border-b border-[#EFE8DA] flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
            {/* Close Button Pinned Top-Right Corner */}
            <button
              type="button"
              onClick={onClose}
              title="Close"
              aria-label="Close Invoice Preview"
              className="absolute top-3.5 right-3.5 p-2 text-[#7A6950] hover:text-rose-600 hover:bg-rose-50 rounded-xl transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-3">
              <div 
                className="w-10 h-10 rounded-2xl flex items-center justify-center text-white shadow-sm"
                style={{ backgroundColor: activeAccentColor }}
              >
                <Receipt className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-black text-[#1E170E] tracking-tight">Invoice & Payment Schedule</h3>
                <p className="text-[11px] text-[#7A6950] font-medium">{client.name} • {invoiceNumber}</p>
              </div>
            </div>

            {/* View & Action Buttons */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Tab Toggle: Preview / Settings */}
              {!isReadOnly && (
                <div className="p-1 bg-[#F5EEDC] border border-[#E5DAC4] rounded-xl flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('preview')}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
                      activeTab === 'preview'
                        ? 'bg-white text-[#221B10] shadow-xs'
                        : 'text-[#7A6950] hover:text-[#221B10]'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Invoice Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('settings')}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg transition flex items-center gap-1.5 cursor-pointer ${
                      activeTab === 'settings'
                        ? 'bg-white text-[#221B10] shadow-xs'
                        : 'text-[#7A6950] hover:text-[#221B10]'
                    }`}
                  >
                    <Settings2 className="w-3.5 h-3.5 text-[#D4AF37]" />
                    Customize Template
                  </button>
                </div>
              )}

              {/* Download PDF Button */}
              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={exportingPdf}
                className="px-3.5 py-2 text-xs font-bold text-white bg-[#1E7E45] hover:bg-[#166536] active:scale-95 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                title="Download High-Resolution A4 PDF"
              >
                <Download className={`w-3.5 h-3.5 ${exportingPdf ? 'animate-bounce' : ''}`} />
                <span>{exportingPdf ? (exportProgress || 'Exporting...') : 'Download PDF'}</span>
              </button>

              {/* Share to WhatsApp Button (Icon Only) */}
              <button
                type="button"
                onClick={handleShareWhatsApp}
                disabled={exportingPdf}
                title="Share Invoice PDF on WhatsApp"
                aria-label="Share Invoice PDF on WhatsApp"
                className="w-9 h-9 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 active:scale-95 rounded-xl shadow-2xs transition flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 32 32" fill="none">
                  <path d="M16 3C8.82 3 3 8.82 3 16C3 18.49 3.71 20.89 5.04 22.97L3.15 28.85L9.22 27.01C11.23 28.21 13.56 28.9 16 28.9C23.18 28.9 29 23.08 29 15.9C29 8.72 23.18 3 16 3Z" fill="#25D366"/>
                  <path d="M22.27 19.33C21.93 19.16 20.25 18.34 19.93 18.22C19.62 18.11 19.39 18.05 19.16 18.39C18.93 18.74 18.27 19.5 18.07 19.73C17.87 19.96 17.67 19.99 17.33 19.82C16.99 19.65 15.89 19.29 14.59 18.13C13.58 17.23 12.9 16.12 12.7 15.77C12.5 15.43 12.68 15.24 12.85 15.07C13 14.92 13.19 14.67 13.36 14.47C13.53 14.27 13.59 14.13 13.7 13.9C13.82 13.67 13.76 13.47 13.67 13.3C13.59 13.13 12.9 11.45 12.62 10.77C12.34 10.11 12.06 10.2 11.85 10.19L11.19 10.18C10.96 10.18 10.59 10.27 10.28 10.61C9.97 10.95 9.08 11.78 9.08 13.46C9.08 15.14 10.31 16.77 10.48 16.99C10.65 17.22 12.89 20.67 16.32 22.15C17.13 22.5 17.77 22.71 18.27 22.87C19.09 23.13 19.83 23.09 20.42 23C21.08 22.9 22.44 22.17 22.73 21.37C23.01 20.57 23.01 19.89 22.93 19.75C22.84 19.61 22.61 19.5 22.27 19.33Z" fill="white"/>
                </svg>
              </button>

              {/* Share to Mail Button (Icon Only) */}
              <button
                type="button"
                onClick={handleShareMail}
                disabled={exportingPdf}
                title="Share Invoice PDF via Email"
                aria-label="Share Invoice PDF via Email"
                className="w-9 h-9 bg-blue-50 hover:bg-blue-100 border border-blue-200 active:scale-95 rounded-xl shadow-2xs transition flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <Mail className="w-4 h-4 text-blue-600 shrink-0" />
              </button>
            </div>
          </div>

          {/* ── MODAL SCROLLABLE BODY ── */}
          <div className="overflow-y-auto p-3 sm:p-8 flex-1">

            {/* ── TAB 1: INVOICE PREVIEW & PRINTABLE A4 DOCUMENT ── */}
            {activeTab === 'preview' && (
              <div 
                id="invoice-printable-document" 
                className="rounded-2xl border p-6 sm:p-10 space-y-6 shadow-md max-w-[794px] mx-auto relative overflow-hidden"
                style={{
                  backgroundColor: syncedColors.background,
                  color: syncedColors.text,
                  borderColor: syncedColors.border,
                  fontFamily: studioInvoiceTheme.bodyFont || `${activeFont}, sans-serif`,
                }}
              >
                {studioInvoiceTheme.showWatermark && studioInvoiceTheme.watermarkText && (
                  <div
                    className="absolute inset-0 flex items-center justify-center pointer-events-none select-none opacity-[0.06] rotate-[-24deg] text-6xl font-black uppercase tracking-widest"
                    style={{ color: syncedColors.primary }}
                  >
                    {studioInvoiceTheme.watermarkText}
                  </div>
                )}
                {/* 1. Brand Header Banner (100% synced with Custom Designs Studio templates!) */}
                <div
                  data-pdf-block="header"
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-5 ${
                    studioInvoiceTheme.headerStyle === 'banner'
                      ? '-mx-6 -mt-6 sm:-mx-10 sm:-mt-10 px-6 sm:px-10 py-6 sm:py-7'
                      : studioInvoiceTheme.headerStyle === 'classic'
                      ? 'flex-col! items-center! text-center pb-6 border-b-[3px] border-double'
                      : studioInvoiceTheme.headerStyle === 'accent_bar'
                      ? 'pl-5 border-l-[6px] pb-5 border-b'
                      : studioInvoiceTheme.headerStyle === 'monogram'
                      ? '-mx-6 -mt-6 sm:-mx-10 sm:-mt-10 px-6 sm:px-10 py-6 border-b-2'
                      : 'pb-5 border-b'
                  }`}
                  style={
                    studioInvoiceTheme.headerStyle === 'banner'
                      ? { backgroundColor: syncedColors.primary, color: syncedColors.background }
                      : studioInvoiceTheme.headerStyle === 'monogram'
                      ? { backgroundColor: syncedColors.boxBg, borderColor: syncedColors.primary }
                      : { borderColor: syncedColors.primary }
                  }
                >
                  <div className={`flex items-center gap-3.5 ${studioInvoiceTheme.headerStyle === 'classic' ? 'flex-col text-center' : ''}`}>
                    {studioInvoiceTheme.headerStyle === 'monogram' && (
                      <div
                        className="w-12 h-12 rounded-full flex items-center justify-center font-black text-lg shrink-0 border-2"
                        style={{ backgroundColor: syncedColors.primary, color: syncedColors.background, borderColor: syncedColors.accent }}
                      >
                        {(config.companyName || 'S').slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="space-y-1">
                      {studioInvoiceTheme.showLogo && (config.logoUrl || (typeof window !== 'undefined' ? localStorage.getItem('sc_logo_url') : '')) && (
                        <img
                          src={config.logoUrl || (typeof window !== 'undefined' ? localStorage.getItem('sc_logo_url') || '' : '')}
                          alt={config.companyName}
                          className={`${getInvoiceLogoClassName(studioInvoiceTheme.logoShape, 'md')} mb-1.5`}
                        />
                      )}
                      <h2 
                        className="text-2xl sm:text-3xl font-black tracking-tight"
                        style={{
                          color: studioInvoiceTheme.headerStyle === 'banner' ? syncedColors.background : syncedColors.primary,
                          fontFamily: studioInvoiceTheme.headingFont,
                        }}
                      >
                        {config.companyName}
                      </h2>
                      <p className="text-xs opacity-85 font-medium tracking-wide">
                        {config.tagline}
                      </p>
                      <div className="text-[11px] opacity-75 font-normal space-y-0.5 pt-0.5 font-sans">
                        {hasGstin && <p className="font-semibold">GSTIN: <span className="font-mono">{config.gstin.trim()}</span></p>}
                        {studioInvoiceTheme.showStudioAddress && config.address && <p>{config.address}</p>}
                        {studioInvoiceTheme.showStudioContact && (config.phone || config.email) && (
                          <p>{[config.phone, config.email].filter(Boolean).join(' • ')}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div
                    className={`space-y-1 shrink-0 ${
                      studioInvoiceTheme.headerStyle === 'classic' ? 'text-center' : 'text-left sm:text-right'
                    } ${studioInvoiceTheme.headerStyle === 'split' ? 'px-4 py-2.5 rounded-xl border' : ''}`}
                    style={
                      studioInvoiceTheme.headerStyle === 'split'
                        ? { borderColor: syncedColors.border, backgroundColor: syncedColors.boxBg }
                        : undefined
                    }
                  >
                    <span 
                      className="inline-block px-3 py-1 text-[10px] font-black uppercase tracking-widest rounded-lg"
                      style={
                        studioInvoiceTheme.headerStyle === 'banner'
                          ? { backgroundColor: 'rgba(255,255,255,0.16)', color: syncedColors.background }
                          : { backgroundColor: syncedColors.boxBg, color: syncedColors.primary, border: `1px solid ${syncedColors.border}` }
                      }
                    >
                      {displayInvoiceTitle}
                    </span>
                    <p className="text-sm font-black font-mono tabular-nums mt-1.5">{invoiceNumber}</p>
                    <p className="text-[11px] opacity-80 font-sans">Issue Date: {formattedToday}</p>
                  </div>
                </div>

                {/* 2. Client & Status Banner */}
                <div
                  data-pdf-block="client-info"
                  className="p-4 sm:p-5 rounded-2xl border flex flex-col sm:flex-row justify-between items-start gap-4 text-xs"
                  style={{ backgroundColor: syncedColors.boxBg, borderColor: syncedColors.border, fontFamily: studioInvoiceTheme.bodyFont }}
                >
                  <div className="space-y-1">
                    <p className="text-[10px] font-black uppercase tracking-wider opacity-65" style={{ color: syncedColors.primary }}>BILLED TO</p>
                    <h4 className="text-base font-black" style={{ color: syncedColors.text, fontFamily: studioInvoiceTheme.headingFont }}>{client.name}</h4>
                    <p className="opacity-80 font-medium">{client.phone} • {client.email || 'client@studio.com'}</p>
                    <p className="opacity-85 font-semibold pt-0.5">
                      {client.event_type} • Event Date: {eventDateFormatted}
                    </p>
                  </div>

                  <div className="text-left sm:text-right space-y-1 self-start sm:self-auto">
                    <p className="text-[10px] font-black uppercase tracking-wider opacity-65" style={{ color: syncedColors.primary }}>PAYMENT STATUS</p>
                    <span className={`inline-block px-3 py-1 rounded-full text-xs font-extrabold border shadow-2xs ${
                      financeRecord.payment_status === 'paid'
                        ? 'bg-[#EAF7EE] text-[#1E7E45] border-[#BCE7CB]'
                        : financeRecord.payment_status === 'partially_paid'
                        ? 'bg-[#FDF4DC] text-[#8C6D28] border-[#E8D6A7]'
                        : 'bg-[#FFF1E3] text-[#C4611A] border-[#FCD2B3]'
                    }`}>
                      {financeRecord.payment_status === 'paid' ? '✓ Fully Paid' : financeRecord.payment_status === 'partially_paid' ? 'Partially Paid' : 'Pending'}
                    </span>
                  </div>
                </div>

                {/* 3. HERO INVESTMENT REALIZATION HIGHLIGHT BOX (BIG AMOUNT DISPLAY) */}
                <div
                  data-pdf-block="hero-total"
                  className="p-5 sm:p-6 rounded-2xl border flex flex-col sm:flex-row items-center justify-between gap-5 shadow-xs"
                  style={{ backgroundColor: syncedColors.boxBg, borderColor: syncedColors.border, fontFamily: studioInvoiceTheme.bodyFont }}
                >
                  <div className="space-y-1 text-center sm:text-left">
                    <p className="text-[10px] font-black uppercase tracking-wider opacity-70" style={{ color: syncedColors.primary }}>Total Net Project Investment</p>
                    <h3 className="text-2xl sm:text-3xl font-black tabular-nums" style={{ color: syncedColors.text, fontFamily: studioInvoiceTheme.headingFont }}>
                      ₹{financeRecord.final_total_amount.toLocaleString('en-IN')}
                    </h3>
                    <p className="text-[11px] font-semibold opacity-65">All Taxes &amp; Services Included</p>
                  </div>

                  {/* Realized vs Pending Badges & Progress Bar */}
                  <div className="flex flex-col items-center sm:items-end space-y-2 min-w-[220px]">
                    <div className="flex items-center gap-4 text-xs font-black tabular-nums">
                      <span className="text-[#1E7E45] bg-[#EAF7EE] px-3 py-1 rounded-xl border border-[#BCE7CB]">
                        Paid: ₹{financeRecord.received_amount.toLocaleString('en-IN')}
                      </span>
                      <span className="text-[#C4611A] bg-[#FFF1E3] px-3 py-1 rounded-xl border border-[#FCD2B3]">
                        Pending: ₹{financeRecord.pending_amount.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full overflow-hidden border" style={{ backgroundColor: 'rgba(0,0,0,0.08)', borderColor: syncedColors.border }}>
                      <div 
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${progressPct}%`, backgroundColor: syncedColors.primary }}
                      />
                    </div>
                    <span className="text-[10px] font-bold opacity-70">{progressPct}% Realized</span>
                  </div>
                </div>

                {/* 4. Itemized Pricing Table */}
                <div data-pdf-block="pricing-table" className="space-y-2" style={{ fontFamily: studioInvoiceTheme.bodyFont }}>
                  <h5 className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5" style={{ color: syncedColors.primary, fontFamily: studioInvoiceTheme.headingFont }}>
                    <FileText className="w-3.5 h-3.5" style={{ color: syncedColors.primary }} /> Package Pricing Breakdown
                  </h5>
                  <div className="overflow-x-auto rounded-xl border" style={{ borderColor: syncedColors.border }}>
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b text-[10px] font-black uppercase tracking-wider" style={{ backgroundColor: syncedColors.boxBg, borderColor: syncedColors.border, color: syncedColors.primary }}>
                          <th className="py-2.5 px-4 font-black">Description / Service Item</th>
                          <th className="py-2.5 px-4 text-right font-black">Amount</th>
                        </tr>
                      </thead>
                      <tbody style={{ color: syncedColors.text }}>
                        <tr className="border-b" style={{ borderColor: syncedColors.border }}>
                          <td className="py-2.5 px-4 font-bold">
                            Base Wedding Coverage Package ({client.event_type})
                          </td>
                          <td className="py-2.5 px-4 text-right font-bold tabular-nums">
                            ₹{financeRecord.base_package_price.toLocaleString('en-IN')}
                          </td>
                        </tr>
                        {financeRecord.discount_amount > 0 && (
                          <tr className="border-b" style={{ borderColor: syncedColors.border }}>
                            <td className="py-2 px-4 font-bold text-rose-700">
                              Discount / Special Promotional Benefit
                            </td>
                            <td className="py-2 px-4 text-right font-bold text-rose-700 tabular-nums">
                              -₹{financeRecord.discount_amount.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        )}
                        {financeRecord.accommodation_charges > 0 && (
                          <tr className="border-b" style={{ borderColor: syncedColors.border }}>
                            <td className="py-2 px-4 font-medium opacity-85">Accommodation Charges</td>
                            <td className="py-2 px-4 text-right font-bold tabular-nums">
                              ₹{financeRecord.accommodation_charges.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        )}
                        {financeRecord.travel_charges > 0 && (
                          <tr className="border-b" style={{ borderColor: syncedColors.border }}>
                            <td className="py-2 px-4 font-medium opacity-85">Travel &amp; Conveyance Charges</td>
                            <td className="py-2 px-4 text-right font-bold tabular-nums">
                              ₹{financeRecord.travel_charges.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        )}
                        {financeRecord.additional_charges > 0 && (
                          <tr className="border-b" style={{ borderColor: syncedColors.border }}>
                            <td className="py-2 px-4 font-medium opacity-85">Additional Shoots &amp; Equipment Add-Ons</td>
                            <td className="py-2 px-4 text-right font-bold tabular-nums">
                              ₹{financeRecord.additional_charges.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        )}

                        <tr className="border-t font-black" style={{ borderColor: syncedColors.border, backgroundColor: syncedColors.boxBg }}>
                          <td className="py-2.5 px-4">SUBTOTAL (GROSS TOTAL)</td>
                          <td className="py-2.5 px-4 text-right tabular-nums font-black">
                            ₹{financeRecord.subtotal_amount.toLocaleString('en-IN')}
                          </td>
                        </tr>

                        {shouldShowGstRow && (
                          <tr className="opacity-80 font-semibold border-t" style={{ borderColor: syncedColors.border }}>
                            <td className="py-2 px-4">GST ({financeRecord.gst_rate}%)</td>
                            <td className="py-2 px-4 text-right tabular-nums">
                              ₹{financeRecord.gst_amount.toLocaleString('en-IN')}
                            </td>
                          </tr>
                        )}

                        <tr className="border-t-2 font-black text-sm" style={{ borderColor: syncedColors.primary, backgroundColor: syncedColors.boxBg, color: syncedColors.primary }}>
                          <td className="py-3 px-4 font-black" style={{ fontFamily: studioInvoiceTheme.headingFont }}>NET GRAND TOTAL</td>
                          <td className="py-3 px-4 text-right tabular-nums text-base font-black">
                            ₹{financeRecord.final_total_amount.toLocaleString('en-IN')}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 5. PAYMENT INSTALLMENTS & MILESTONES SCHEDULE TABLE */}
                <div data-pdf-block="milestones-table" className="space-y-2" style={{ fontFamily: studioInvoiceTheme.bodyFont }}>
                  <h5 className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5" style={{ color: syncedColors.primary, fontFamily: studioInvoiceTheme.headingFont }}>
                    <Calendar className="w-3.5 h-3.5" style={{ color: syncedColors.primary }} /> Milestone Payment Schedule &amp; Terms
                  </h5>
                  <div className="overflow-x-auto rounded-xl border" style={{ borderColor: syncedColors.border }}>
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b text-[10px] font-black uppercase tracking-wider" style={{ backgroundColor: syncedColors.boxBg, borderColor: syncedColors.border, color: syncedColors.primary }}>
                          <th className="py-2.5 px-4 font-black">Step Name</th>
                          <th className="py-2.5 px-3 font-black">Due Date</th>
                          <th className="py-2.5 px-3 text-right font-black">Amount</th>
                          <th className="py-2.5 px-4 text-center font-black">Status</th>
                        </tr>
                      </thead>
                      <tbody style={{ color: syncedColors.text }}>
                        {milestones.map((m, idx) => (
                          <tr key={m.id || idx} className="border-t" style={{ borderColor: syncedColors.border }}>
                            <td className="py-2.5 px-4 font-bold">
                              {idx + 1}. {m.step_name}
                            </td>
                            <td className="py-2.5 px-3 opacity-75 font-medium whitespace-nowrap">
                              {m.due_date ? new Date(m.due_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-black tabular-nums whitespace-nowrap" style={{ color: syncedColors.text }}>
                              ₹{Math.round(m.amount).toLocaleString('en-IN')}
                            </td>
                            <td className="py-2.5 px-4 text-center whitespace-nowrap">
                              {m.status === 'completed' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#EAF7EE] text-[#1E7E45] border border-[#BCE7CB]">
                                  <CheckCircle2 className="w-3 h-3" /> Paid ({m.payment_mode || 'UPI'})
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#FDF4DC] text-[#8C6D28] border border-[#E8D6A7]">
                                  <Clock className="w-3 h-3" /> Pending
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 6. Direct Bank Details & Custom Uploaded QR Code */}
                {(() => {
                  const hasValidQr = Boolean(studioInvoiceTheme.showUpi && config.showUpiQr && displayQrCodeUrl && financeRecord.pending_amount > 0);
                  const needsQrUploadPrompt = Boolean(!isReadOnly && studioInvoiceTheme.showUpi && config.showUpiQr && !displayQrCodeUrl && financeRecord.pending_amount > 0);
                  const showBank = studioInvoiceTheme.showBankDetails;
                  const showUpi = studioInvoiceTheme.showUpi && Boolean(config.upiId);
                  if (!showBank && !showUpi && !hasValidQr && !needsQrUploadPrompt) return null;
                  return (
                    <div
                      data-pdf-block="bank-qr"
                      className={`grid grid-cols-1 ${(hasValidQr || needsQrUploadPrompt) ? 'sm:grid-cols-12' : 'sm:grid-cols-1'} gap-5 pt-4 border-t text-xs items-center break-inside-avoid`}
                      style={{ borderColor: syncedColors.border, fontFamily: studioInvoiceTheme.bodyFont, color: syncedColors.text }}
                    >
                      <div className={`${(hasValidQr || needsQrUploadPrompt) ? 'sm:col-span-8' : 'sm:col-span-12'} space-y-1.5`}>
                        {showBank && (
                          <>
                            <p className="font-black uppercase tracking-wider text-[10px]" style={{ color: syncedColors.primary, fontFamily: studioInvoiceTheme.headingFont }}>
                              BANK PAYMENT DETAILS
                            </p>
                            <p className="font-semibold opacity-90">
                              Bank: {config.bankName} • Acc: <span className="font-mono font-bold">{config.accountNo}</span>
                            </p>
                            <p className="opacity-80">
                              IFSC: <span className="font-mono font-bold">{config.ifsc}</span> • A/C Name: {config.accountHolder}
                            </p>
                          </>
                        )}
                        {showUpi && (
                          <p className="font-bold" style={{ color: syncedColors.accent || syncedColors.primary }}>
                            UPI ID: <span className="font-mono">{config.upiId}</span>
                          </p>
                        )}
                      </div>

                      {/* Permanent Uploaded QR Code */}
                      {hasValidQr && (
                        <div
                          className="sm:col-span-4 flex flex-col items-center justify-center p-3 rounded-2xl border text-center space-y-1.5"
                          style={{ backgroundColor: syncedColors.boxBg, borderColor: syncedColors.border }}
                        >
                          <img 
                            src={displayQrCodeUrl} 
                            alt="Payment QR Code" 
                            className="w-24 h-24 object-contain rounded-lg border border-black/10 bg-white p-1 shadow-2xs" 
                          />
                          <span className="text-[9px] font-extrabold uppercase tracking-wider" style={{ color: syncedColors.primary }}>
                            Scan to Pay via Any UPI App
                          </span>
                        </div>
                      )}

                      {/* Prompt to upload QR when toggle is ON but no QR uploaded (hidden from PDF!) */}
                      {needsQrUploadPrompt && (
                        <div
                          data-html2canvas-ignore="true"
                          className="sm:col-span-4 print:hidden flex flex-col items-center justify-center p-3 rounded-2xl border border-dashed border-amber-400 bg-amber-50/70 text-center space-y-1.5"
                        >
                          <QrCode className="w-7 h-7 text-amber-600" />
                          <span className="text-[10px] font-bold text-amber-900">QR Code Not Uploaded</span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('settings')}
                            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-black cursor-pointer"
                          >
                            Upload QR Code
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* 7. Signature, Terms & Footer Disclaimer */}
                <div
                  data-pdf-block="terms-footer"
                  className="pt-4 border-t text-[10px] space-y-3 break-inside-avoid"
                  style={{ borderColor: syncedColors.border, fontFamily: studioInvoiceTheme.bodyFont, color: syncedColors.text }}
                >
                  {studioInvoiceTheme.showSignature && (
                    <div className="flex flex-col items-end pt-2">
                      {studioInvoiceTheme.signatureUrl && (
                        <img
                          src={studioInvoiceTheme.signatureUrl}
                          alt="Authorized Signature"
                          className="h-12 w-auto max-w-[160px] object-contain mb-1"
                        />
                      )}
                      <div
                        className="w-40 border-t pt-1 text-center text-[9px] font-black uppercase tracking-wider opacity-75"
                        style={{ borderColor: syncedColors.border, fontFamily: studioInvoiceTheme.headingFont }}
                      >
                        Authorized Signatory
                      </div>
                    </div>
                  )}
                  {config.terms && (
                    <div className="opacity-75">
                      <p className="font-bold uppercase tracking-wider text-[9px] mb-0.5" style={{ color: syncedColors.primary, fontFamily: studioInvoiceTheme.headingFont }}>
                        Terms &amp; Conditions:
                      </p>
                      <p className="whitespace-pre-line leading-relaxed">{config.terms}</p>
                    </div>
                  )}
                  <p className="italic opacity-60 pt-1 text-center">
                    {config.footerNote || studioInvoiceTheme.footerNote}
                  </p>
                </div>
              </div>
            )}

            {/* ── TAB 2: INVOICE TEMPLATE CUSTOMIZER & QR UPLOAD ── */}
            {!isReadOnly && activeTab === 'settings' && (
              <div className="space-y-6 max-w-3xl mx-auto">
                {/* Canva-Style Theme Studio (Synced with Settings -> Finance & Invoices -> Custom Designs) */}
                <div className="bg-white rounded-3xl border border-[#EBE3D5] p-5 shadow-xs space-y-3">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#D4AF37]" />
                      <div>
                        <h4 className="text-xs font-black text-[#221B10]">Custom Designs &amp; Color Themes</h4>
                        <p className="text-[10px] text-[#7A6950]">Synced with Settings → Finance &amp; Invoices. Click Custom Designs for full-screen editor.</p>
                      </div>
                    </div>
                  </div>
                  <InvoiceThemeSettingsPanel
                    workspaceId={workspaceId}
                    value={studioInvoiceTheme}
                    onChange={setStudioInvoiceTheme}
                    showPreview={false}
                    lockMode="client"
                    hideModeSwitcher
                    hideTaglineField
                    studioName={config.companyName || 'Your Studio Name'}
                    studioLogo={config.logoUrl}
                    studioTaglineOverride={config.tagline}
                    studioPhone={config.phone}
                    studioEmail={config.email}
                    studioAddress={config.address}
                    studioGstin={config.gstin}
                  />
                </div>

                <div className="p-4 bg-[#F5EEDC] rounded-2xl border border-[#E3D3AC] flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Sparkles className="w-5 h-5 text-[#D4AF37]" />
                    <div>
                      <h4 className="text-xs font-black text-[#221B10]">Enterprise Invoice Template Customizer</h4>
                      <p className="text-[11px] text-[#7A6950]">Changes saved here will automatically apply to all client invoices.</p>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-3xl border border-[#EBE3D5] p-6 shadow-xs space-y-5 text-xs">
                  {/* Brand & Identity */}
                  <div className="space-y-3">
                    <h5 className="font-black text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-[#D4AF37]" /> Studio & Brand Information
                    </h5>
                    
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="font-bold text-slate-700 block mb-1">Company / Studio Name</label>
                        <input
                          type="text"
                          value={config.companyName}
                          onChange={(e) => setConfig(prev => ({ ...prev, companyName: e.target.value }))}
                          className="w-full px-3.5 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/30 text-slate-900 font-bold"
                        />
                      </div>

                      <div>
                        <label className="font-bold text-slate-700 block mb-1">Tagline / Subtitle</label>
                        <input
                          type="text"
                          value={config.tagline}
                          onChange={(e) => setConfig(prev => ({ ...prev, tagline: e.target.value }))}
                          className="w-full px-3.5 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#D4AF37]/30 text-slate-900"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="font-bold text-slate-700 block mb-1">GSTIN Number</label>
                        <input
                          type="text"
                          value={config.gstin}
                          onChange={(e) => setConfig(prev => ({ ...prev, gstin: e.target.value }))}
                          className="w-full px-3 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none text-slate-900 font-mono"
                        />
                      </div>

                      <div>
                        <label className="font-bold text-slate-700 block mb-1">Phone Number</label>
                        <input
                          type="text"
                          value={config.phone}
                          onChange={(e) => setConfig(prev => ({ ...prev, phone: e.target.value }))}
                          className="w-full px-3 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none text-slate-900 font-mono"
                        />
                      </div>

                      <div>
                        <label className="font-bold text-slate-700 block mb-1">Email</label>
                        <input
                          type="email"
                          value={config.email}
                          onChange={(e) => setConfig(prev => ({ ...prev, email: e.target.value }))}
                          className="w-full px-3 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none text-slate-900"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Studio Address</label>
                      <input
                        type="text"
                        value={config.address}
                        onChange={(e) => setConfig(prev => ({ ...prev, address: e.target.value }))}
                        className="w-full px-3.5 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none text-slate-900"
                      />
                    </div>
                  </div>

                  {/* QR Code Upload Section */}
                  <div className="space-y-3 pt-4 border-t border-slate-100">
                    <h5 className="font-black text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                      <QrCode className="w-3.5 h-3.5 text-[#D4AF37]" /> UPI Payment QR Code (Custom Upload)
                    </h5>

                    <div className="p-4 bg-[#FAF7F2] rounded-2xl border border-[#EDE4D5] flex flex-col sm:flex-row items-center gap-4">
                      {config.qrCodeImageUrl ? (
                        <div className="relative w-20 h-20 bg-white rounded-xl border border-slate-200 p-1 shrink-0">
                          <img src={config.qrCodeImageUrl} alt="Uploaded QR" className="w-full h-full object-contain" />
                          <button
                            type="button"
                            onClick={() => {
                              setConfig(prev => ({ ...prev, qrCodeImageUrl: '' }));
                              void persistQrUrlToBackend('');
                            }}
                            className="absolute -top-2 -right-2 p-1 bg-rose-600 text-white rounded-full shadow-md hover:bg-rose-700 cursor-pointer"
                            title="Remove QR Image"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="w-20 h-20 rounded-xl bg-amber-50 border-2 border-dashed border-amber-400 flex flex-col items-center justify-center text-amber-600 shrink-0 text-center px-1">
                          <QrCode className="w-7 h-7" />
                          <span className="text-[8px] font-bold leading-tight mt-0.5">Upload QR</span>
                        </div>
                      )}

                      <div className="space-y-1.5 text-center sm:text-left flex-1">
                        <p className="font-bold text-slate-800">Upload Official Studio Payment QR Code</p>
                        <p className="text-[11px] text-slate-500">
                          {config.showUpiQr && !config.qrCodeImageUrl
                            ? '⚠️ "Show QR Code" is ON. Please upload your permanent QR image below (saved to your studio account — no temporary QR is shown).'
                            : 'Upload your Google Pay, PhonePe, Paytm or Bank QR code image. It stays saved permanently until you change it.'}
                        </p>
                        
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="file"
                            ref={qrFileInputRef}
                            accept="image/*"
                            onChange={handleQrFileUpload}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => qrFileInputRef.current?.click()}
                            className="px-3 py-1.5 text-xs font-bold text-[#4E3B15] bg-[#F7EFCF] hover:bg-[#F2E5B8] border border-[#DFCFA0] rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                          >
                            <Upload className="w-3.5 h-3.5 text-[#8C6D28]" />
                            {config.qrCodeImageUrl ? 'Change QR Image' : 'Upload QR Image'}
                          </button>

                          {config.qrCodeImageUrl && (
                            <span className="text-[11px] text-[#1E7E45] font-bold">✓ Custom QR Code Loaded</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Bank & Payment Credentials */}
                  <div className="space-y-3 pt-4 border-t border-slate-100">
                    <h5 className="font-black text-slate-900 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-[#D4AF37]" /> Bank Transfer & UPI Credentials
                    </h5>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="font-bold text-slate-700 block mb-1">Bank Name</label>
                        <input
                          type="text"
                          value={config.bankName}
                          onChange={(e) => setConfig(prev => ({ ...prev, bankName: e.target.value }))}
                          className="w-full px-3.5 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none text-slate-900"
                        />
                      </div>

                      <div>
                        <label className="font-bold text-slate-700 block mb-1">Account Holder Name</label>
                        <input
                          type="text"
                          value={config.accountHolder}
                          onChange={(e) => setConfig(prev => ({ ...prev, accountHolder: e.target.value }))}
                          className="w-full px-3.5 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none text-slate-900"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="font-bold text-slate-700 block mb-1">Account Number</label>
                        <input
                          type="text"
                          value={config.accountNo}
                          onChange={(e) => setConfig(prev => ({ ...prev, accountNo: e.target.value }))}
                          className="w-full px-3.5 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none text-slate-900 font-mono"
                        />
                      </div>

                      <div>
                        <label className="font-bold text-slate-700 block mb-1">IFSC Code</label>
                        <input
                          type="text"
                          value={config.ifsc}
                          onChange={(e) => setConfig(prev => ({ ...prev, ifsc: e.target.value }))}
                          className="w-full px-3.5 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none text-slate-900 font-mono"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                      <div>
                        <label className="font-bold text-slate-700 block mb-1">UPI ID (e.g. name@bank)</label>
                        <input
                          type="text"
                          value={config.upiId}
                          onChange={(e) => setConfig(prev => ({ ...prev, upiId: e.target.value }))}
                          className="w-full px-3 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none text-slate-900 font-mono font-bold"
                        />
                      </div>

                      <div className="pt-4">
                        <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={config.showUpiQr}
                            onChange={(e) => setConfig(prev => ({ ...prev, showUpiQr: e.target.checked }))}
                            className="w-4 h-4 text-[#D4AF37] rounded focus:ring-0"
                          />
                          <span>Show QR Code on Invoices</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  {/* Invoice ID Prefix */}
                  <div className="pt-4 border-t border-slate-100 max-w-xs">
                    <label className="font-bold text-slate-700 block mb-1">Invoice ID Prefix</label>
                    <input
                      type="text"
                      value={config.prefix}
                      onChange={(e) => setConfig(prev => ({ ...prev, prefix: e.target.value }))}
                      className="w-full px-3 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none text-slate-900 font-mono font-bold text-xs"
                    />
                  </div>

                  {/* Terms & Footer Note */}
                  <div className="space-y-3 pt-4 border-t border-slate-100">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Terms & Conditions</label>
                      <textarea
                        rows={3}
                        value={config.terms}
                        onChange={(e) => setConfig(prev => ({ ...prev, terms: e.target.value }))}
                        className="w-full px-3.5 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Footer Note / Disclaimer</label>
                      <input
                        type="text"
                        value={config.footerNote}
                        onChange={(e) => setConfig(prev => ({ ...prev, footerNote: e.target.value }))}
                        className="w-full px-3.5 py-2 bg-[#FAF7F2] border border-[#EDE4D5] rounded-xl focus:outline-none text-slate-900"
                      />
                    </div>
                  </div>

                  {/* Save Button */}
                  <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                    {saveSuccess && (
                      <span className="text-xs font-bold text-[#1E7E45] flex items-center gap-1">
                        <Check className="w-4 h-4" /> Template Saved Successfully!
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={handleSaveTemplateSettings}
                      disabled={savingSettings}
                      className="px-6 py-2.5 text-xs font-bold text-white bg-gradient-to-r from-[#D4AF37] to-[#B38728] hover:brightness-105 active:scale-95 rounded-xl shadow-md transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {savingSettings ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Save Template
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
