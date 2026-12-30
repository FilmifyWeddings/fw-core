'use client';

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Palette,
  Type,
  LayoutTemplate,
  Check,
  RotateCcw,
  Sparkles,
  X,
  Maximize2,
  User,
  Users,
  CheckCircle2,
  Clock,
  Upload,
  Trash2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  DEFAULT_INVOICE_THEME,
  INVOICE_BODY_FONTS,
  INVOICE_HEADING_FONTS,
  INVOICE_THEME_PRESETS,
  InvoiceHeaderStyle,
  InvoiceLogoShape,
  InvoiceThemeConfig,
  InvoiceThemeScope,
  fetchInvoiceThemeFromBackend,
  getInvoiceLogoClassName,
  loadInvoiceTheme,
  resolveInvoiceColors,
  saveInvoiceTheme,
} from '@/lib/invoice-theme';

interface InvoiceThemeSettingsPanelProps {
  workspaceId?: string | null;
  value?: InvoiceThemeConfig;
  onChange?: (next: InvoiceThemeConfig) => void;
  showPreview?: boolean;
  compact?: boolean;
  studioName?: string;
  studioLogo?: string;
  lockMode?: InvoiceThemeScope;
  hideModeSwitcher?: boolean;
  hideTaglineField?: boolean;
  studioTaglineOverride?: string;
  studioPhone?: string;
  studioEmail?: string;
  studioAddress?: string;
  studioGstin?: string;
  autoOpenDesigner?: boolean;
  onDesignerClose?: () => void;
}

/**
 * Compress an uploaded signature image into a tiny KB-sized transparent PNG
 * so it looks crisp on white/cream/dark invoice backgrounds and uploads fast.
 */
async function compressSignatureToKbPng(file: File): Promise<File> {
  return new Promise((resolve) => {
    const img = new window.Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxW = 600;
      const maxH = 220;
      let w = img.width;
      let h = img.height;
      const ratio = Math.min(1, maxW / w, maxH / h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(file);
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        (blob) => {
          if (!blob) return resolve(file);
          const out = new File([blob], `signature_${Date.now()}.png`, { type: 'image/png' });
          resolve(out.size < file.size ? out : file);
        },
        'image/png'
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

type InvoicePreviewMode = 'client' | 'team';

const HEADER_STYLES: Array<{ id: InvoiceHeaderStyle; label: string }> = [
  { id: 'banner', label: 'Banner' },
  { id: 'classic', label: 'Classic' },
  { id: 'split', label: 'Split' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'accent_bar', label: 'Accent Bar' },
  { id: 'monogram', label: 'Monogram' },
];

function LiveInvoicePreview({
  theme,
  mode,
  studioName,
  studioLogo,
  fullSize = false,
  studioTaglineOverride,
  studioPhone,
  studioEmail,
  studioAddress,
  studioGstin,
}: {
  theme: InvoiceThemeConfig;
  mode: InvoicePreviewMode;
  studioName: string;
  studioLogo?: string;
  fullSize?: boolean;
  studioTaglineOverride?: string;
  studioPhone?: string;
  studioEmail?: string;
  studioAddress?: string;
  studioGstin?: string;
  autoOpenDesigner?: boolean;
  onDesignerClose?: () => void;
}) {
  const colors = resolveInvoiceColors(theme);
  const pad = fullSize ? 'p-6 sm:p-8' : 'p-4';
  const displayTagline = studioTaglineOverride !== undefined ? studioTaglineOverride : theme.studioTagline;
  const displayContact = [studioPhone || '+91 98765 43210', studioEmail || 'studio@domain.in'].filter(Boolean).join(' • ');
  const displayAddress = studioAddress || 'Mumbai, Maharashtra';

  return (
    <div
      className={`w-full rounded-2xl shadow-xl overflow-hidden border relative transition-all ${
        fullSize ? 'max-w-[780px]' : 'max-w-md'
      }`}
      style={{
        backgroundColor: colors.background,
        color: colors.text,
        borderColor: colors.border,
        fontFamily: theme.bodyFont,
      }}
    >
      {theme.showWatermark && theme.watermarkText && (
        <div
          className={`absolute inset-0 flex items-center justify-center pointer-events-none select-none opacity-[0.06] rotate-[-24deg] font-black uppercase tracking-widest ${
            fullSize ? 'text-6xl' : 'text-4xl'
          }`}
          style={{ color: colors.primary }}
        >
          {theme.watermarkText}
        </div>
      )}

      {/* Header (6 unique minimal template layouts) */}
      <div
        className={pad}
        style={
          theme.headerStyle === 'banner'
            ? { backgroundColor: colors.primary, color: colors.background }
            : theme.headerStyle === 'accent_bar'
            ? { borderLeft: `6px solid ${colors.primary}`, borderBottom: `1px solid ${colors.border}` }
            : theme.headerStyle === 'monogram'
            ? { backgroundColor: colors.boxBg, borderBottom: `2px solid ${colors.primary}` }
            : { borderBottom: theme.headerStyle === 'classic' ? `3px double ${colors.primary}` : `1.5px solid ${colors.primary}` }
        }
      >
        <div
          className={`flex items-center justify-between gap-3 ${
            theme.headerStyle === 'classic' ? 'flex-col text-center' : ''
          }`}
        >
          <div className={`flex items-center gap-3 ${theme.headerStyle === 'classic' ? 'flex-col text-center' : ''}`}>
            {theme.showLogo && studioLogo ? (
              <img
                src={studioLogo}
                alt={studioName}
                className={getInvoiceLogoClassName(theme.logoShape, fullSize ? 'md' : 'sm')}
              />
            ) : theme.headerStyle === 'monogram' ? (
              <div
                className="w-11 h-11 rounded-full flex items-center justify-center font-black text-base shrink-0 border-2"
                style={{ backgroundColor: colors.primary, color: colors.background, borderColor: colors.accent }}
              >
                {(studioName || 'S').slice(0, 1).toUpperCase()}
              </div>
            ) : null}
            <div className={theme.headerStyle === 'classic' ? 'text-center' : ''}>
              <div
                className={`${fullSize ? 'text-2xl' : 'text-base'} font-black tracking-tight`}
                style={{ fontFamily: theme.headingFont }}
              >
                {studioName}
              </div>
              <div className={`${fullSize ? 'text-xs' : 'text-[10px]'} opacity-80`}>
                {displayTagline}
              </div>
              {theme.showStudioContact && (
                <div className={`${fullSize ? 'text-[11px]' : 'text-[9px]'} opacity-75 mt-0.5`}>
                  {displayContact}
                </div>
              )}
              {theme.showStudioAddress && (
                <div className={`${fullSize ? 'text-[10px]' : 'text-[8px]'} opacity-65`}>
                  {displayAddress}
                </div>
              )}
            </div>
          </div>
          <div
            className={`${theme.headerStyle === 'classic' ? 'text-center' : 'text-right'} ${
              theme.headerStyle === 'split' ? 'px-3 py-2 rounded-xl border' : ''
            }`}
            style={theme.headerStyle === 'split' ? { borderColor: colors.border, backgroundColor: colors.boxBg } : undefined}
          >
            <div className={`${fullSize ? 'text-[10px]' : 'text-[8px]'} font-black uppercase tracking-widest opacity-80`}>
              {mode === 'client' ? 'Invoice' : 'Payout Statement'}
            </div>
            <div className={`${fullSize ? 'text-lg' : 'text-xs'} font-mono font-black`}>
              {mode === 'client' ? '#INV-2026-108' : '#PAY-2026-042'}
            </div>
            <div className={`${fullSize ? 'text-[10px]' : 'text-[8px]'} opacity-75`}>
              Date: 26 Dec 2026
            </div>
          </div>
        </div>
      </div>

      {/* Body */}
      <div className={`${pad} ${fullSize ? 'space-y-5 text-xs' : 'space-y-3 text-[10px]'}`}>
        {/* Bill To / Payable To */}
        <div className="grid grid-cols-2 gap-3">
          <div
            className={`${fullSize ? 'p-3.5' : 'p-2.5'} rounded-xl border`}
            style={{ borderColor: colors.border, backgroundColor: colors.boxBg }}
          >
            <div className="uppercase opacity-60 text-[9px] font-black tracking-wider">
              {mode === 'client' ? 'Billed To' : 'Payable To'}
            </div>
            <div
              className={`${fullSize ? 'text-base' : 'text-xs'} font-black mt-0.5`}
              style={{ fontFamily: theme.headingFont }}
            >
              {mode === 'client' ? 'Priya & Rohan Sharma' : 'Rohan Deshmukh'}
            </div>
            <div className="opacity-75 text-[10px]">
              {mode === 'client' ? 'Wedding & Reception • Satara' : 'Lead Cinematographer • Freelancer'}
            </div>
          </div>

          <div
            className={`${fullSize ? 'p-3.5' : 'p-2.5'} rounded-xl border text-right`}
            style={{ borderColor: colors.border, backgroundColor: colors.boxBg }}
          >
            <div className="uppercase opacity-60 text-[9px] font-black tracking-wider">
              {mode === 'client' ? 'Event Date' : 'Statement Scope'}
            </div>
            <div className="font-black mt-0.5">
              {mode === 'client' ? '15 Jan 2027' : 'All Sources • All Time'}
            </div>
            <div className="opacity-75 text-[10px]">
              {mode === 'client'
                ? studioGstin?.trim()
                  ? `GSTIN: ${studioGstin.trim()}`
                  : ''
                : 'Paid + Unpaid'}
            </div>
          </div>
        </div>

        {/* Client Invoice Table vs Team Payout Table */}
        {mode === 'client' ? (
          <div className="space-y-3">
            {/* Hero Total Investment Card (exact Client Invoice look) */}
            <div
              className="rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-2"
              style={{ borderColor: colors.border, backgroundColor: colors.boxBg }}
            >
              <div>
                <div className="text-[8px] font-black uppercase tracking-wider opacity-65">
                  Total Net Project Investment
                </div>
                <div
                  className={`${fullSize ? 'text-2xl' : 'text-lg'} font-black font-mono leading-tight`}
                  style={{ color: colors.text }}
                >
                  ₹2,00,000
                </div>
                <div className="text-[8px] opacity-60">All Taxes &amp; Services Included</div>
              </div>
              <div className="space-y-1 min-w-[140px]">
                <div className="flex items-center justify-end gap-1.5 text-[8px] font-black">
                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Paid: ₹70,000</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800">Pending: ₹1,30,000</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-black/10 overflow-hidden">
                  <div className="h-full bg-emerald-600 w-[35%]" />
                </div>
              </div>
            </div>

            {/* Package Pricing Breakdown */}
            <div className="rounded-xl border overflow-hidden" style={{ borderColor: colors.border }}>
              <div
                className="grid grid-cols-[1.8fr_0.8fr] px-3 py-1.5 font-black text-[9px] uppercase tracking-wider"
                style={{ backgroundColor: colors.boxBg }}
              >
                <span>Package Pricing Breakdown</span>
                <span className="text-right">Amount</span>
              </div>
              {[
                { name: 'Base Wedding Coverage Package', amt: '₹2,40,000' },
                { name: 'Discount / Promotional Benefit', amt: '-₹40,000' },
                { name: 'GST (0%)', amt: '₹0' },
              ].map((row) => (
                <div
                  key={row.name}
                  className="grid grid-cols-[1.8fr_0.8fr] px-3 py-1.5 border-t items-center"
                  style={{ borderColor: colors.border }}
                >
                  <span className="font-semibold">{row.name}</span>
                  <span className="text-right font-mono font-bold">{row.amt}</span>
                </div>
              ))}
            </div>

            {/* Milestone Payment Schedule */}
            <div className="rounded-xl border overflow-hidden" style={{ borderColor: colors.border }}>
              <div
                className="grid grid-cols-[1.6fr_0.7fr_0.7fr_0.6fr] px-3 py-1.5 font-black text-[9px] uppercase tracking-wider"
                style={{ backgroundColor: colors.boxBg }}
              >
                <span>Milestone Schedule</span>
                <span>Due Date</span>
                <span className="text-right">Amount</span>
                <span className="text-center">Status</span>
              </div>
              {[
                { name: '1. Advance Amount', date: '24 Dec 2026', amt: '₹70,000', paid: true },
                { name: '2. On Wedding Day', date: '27 Jan 2027', amt: '₹1,10,000', paid: false },
                { name: '3. Final Delivery', date: '01 Mar 2027', amt: '₹20,000', paid: false },
              ].map((row) => (
                <div
                  key={row.name}
                  className="grid grid-cols-[1.6fr_0.7fr_0.7fr_0.6fr] px-3 py-1.5 border-t items-center"
                  style={{ borderColor: colors.border }}
                >
                  <span className="font-semibold truncate">{row.name}</span>
                  <span className="text-[9px] opacity-70">{row.date}</span>
                  <span className="text-right font-mono font-bold">{row.amt}</span>
                  <span className="flex justify-center">
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase ${
                        row.paid ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {row.paid ? 'Paid' : 'Pending'}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border overflow-hidden" style={{ borderColor: colors.border }}>
            <div
              className="grid grid-cols-[1.4fr_0.7fr_0.7fr_0.6fr] px-3 py-2 font-black text-[9px] uppercase tracking-wider"
              style={{ backgroundColor: colors.boxBg }}
            >
              <span>Event / Deliverable</span>
              <span className="text-right">Agreed</span>
              <span className="text-right">Paid</span>
              <span className="text-center">Status</span>
            </div>
            {[
              { name: 'Sangeet Shoot (Booking)', agreed: '₹15,000', paid: '₹15,000', done: true },
              { name: 'Wedding Day (Booking)', agreed: '₹20,000', paid: '₹10,000', done: false },
              { name: 'Teaser Edit (Post-Prod)', agreed: '₹6,000', paid: '₹6,000', done: true },
            ].map((row) => (
              <div
                key={row.name}
                className="grid grid-cols-[1.4fr_0.7fr_0.7fr_0.6fr] px-3 py-2 border-t items-center"
                style={{ borderColor: colors.border }}
              >
                <span className="font-semibold">{row.name}</span>
                <span className="text-right font-mono">{row.agreed}</span>
                <span className="text-right font-mono font-bold text-emerald-700">{row.paid}</span>
                <span className="flex justify-center">
                  <span
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[8px] font-black uppercase ${
                      row.done ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {row.done ? <CheckCircle2 className="w-2.5 h-2.5" /> : <Clock className="w-2.5 h-2.5" />}
                    {row.done ? 'Paid' : 'Due'}
                  </span>
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Totals */}
        <div
          className="flex items-center justify-between pt-3 border-t font-black"
          style={{ borderColor: colors.border }}
        >
          <span className={fullSize ? 'text-sm' : 'text-xs'}>
            {mode === 'client' ? 'Balance Payable' : 'Total Balance Due'}
          </span>
          <span
            className={`${fullSize ? 'text-xl' : 'text-sm'} font-mono`}
            style={{ color: colors.accent }}
          >
            {mode === 'client' ? '₹55,000' : '₹10,000'}
          </span>
        </div>

        {/* Bank / UPI & Signature */}
        <div className="grid grid-cols-2 gap-3 pt-1 items-end">
          <div className="space-y-1 text-[10px]">
            {theme.showBankDetails && (
              <div className="opacity-80">
                <span className="font-black uppercase text-[8px] tracking-wider block opacity-65">Bank</span>
                HDFC Bank • A/C 50100987654321
              </div>
            )}
            {theme.showUpi && (
              <div className="font-mono font-bold opacity-85">
                UPI: studio@upi
              </div>
            )}
          </div>
          {theme.showSignature && (
            <div className="flex flex-col items-end justify-end">
              {theme.signatureUrl && (
                <img
                  src={theme.signatureUrl}
                  alt="Signature"
                  className={`${fullSize ? 'h-11' : 'h-7'} w-auto max-w-[140px] object-contain mb-1`}
                />
              )}
              <div
                className="text-center border-t pt-1 w-32 opacity-75 text-[9px] font-black uppercase tracking-wider"
                style={{ borderColor: colors.border }}
              >
                Authorized Sign
              </div>
            </div>
          )}
        </div>

        {theme.footerNote && (
          <div
            className="pt-2.5 border-t text-center text-[9px] opacity-60 leading-snug"
            style={{ borderColor: colors.border }}
          >
            {theme.footerNote}
          </div>
        )}
      </div>
    </div>
  );
}

function ControlsColumn({
  theme,
  updateTheme,
  handleReset,
  handleSaveExplicit,
  savedToast,
  previewMode,
  setPreviewMode,
  hideModeSwitcher = false,
  hideTaglineField = false,
  studioLogo,
  onUploadSignature,
  uploadingSignature = false,
}: {
  theme: InvoiceThemeConfig;
  updateTheme: (patch: Partial<InvoiceThemeConfig>, immediateSync?: boolean) => void;
  handleReset: () => void;
  handleSaveExplicit: () => void;
  savedToast: boolean;
  previewMode: InvoicePreviewMode;
  setPreviewMode: (m: InvoicePreviewMode) => void;
  hideModeSwitcher?: boolean;
  hideTaglineField?: boolean;
  studioLogo?: string;
  onUploadSignature: (file: File) => void;
  uploadingSignature?: boolean;
}) {
  const sigInputRef = useRef<HTMLInputElement | null>(null);
  return (
    <div className="space-y-4">
      {/* Mode Switcher: Client Invoice vs Team & Partners Invoice (hidden when locked inside Client/Team modal) */}
      {!hideModeSwitcher && (
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setPreviewMode('client')}
            className={`py-2 px-2.5 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
              previewMode === 'client'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <User className="w-3.5 h-3.5 text-amber-600" />
            <span>Client Invoice</span>
          </button>
          <button
            type="button"
            onClick={() => setPreviewMode('team')}
            className={`py-2 px-2.5 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
              previewMode === 'team'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-emerald-600" />
            <span>Team &amp; Partners</span>
          </button>
        </div>
      )}

      {/* Name-Free Color Palette Swatches */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-amber-600" />
            <span>Color Palette</span>
          </label>
          <button
            type="button"
            onClick={handleReset}
            className="text-[10px] font-bold text-slate-400 hover:text-slate-700 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> Reset
          </button>
        </div>

        <div className="grid grid-cols-6 gap-2">
          {INVOICE_THEME_PRESETS.slice(0, 12).map((preset) => {
            const isSelected = !theme.useCustomColors && theme.themeId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-label="Select color palette"
                onClick={() => updateTheme({ themeId: preset.id, useCustomColors: false })}
                className={`relative h-10 rounded-xl border-2 overflow-hidden grid grid-cols-2 transition-all cursor-pointer ${
                  isSelected
                    ? 'border-amber-500 ring-2 ring-amber-500/25 scale-105'
                    : 'border-black/10 hover:border-amber-300'
                }`}
              >
                <span style={{ backgroundColor: preset.primary }} />
                <span style={{ backgroundColor: preset.background }} />
                {isSelected && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                    <Check className="w-4 h-4 text-white stroke-[3]" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Brand Colors */}
      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-black uppercase tracking-wider text-slate-700">
            Custom Colors
          </span>
          <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={theme.useCustomColors}
              onChange={(e) => updateTheme({ useCustomColors: e.target.checked })}
              className="accent-amber-600 rounded"
            />
            Custom
          </label>
        </div>
        {theme.useCustomColors && (
          <div className="grid grid-cols-2 gap-2">
            {[
              { key: 'primaryColor' as const, label: 'Primary' },
              { key: 'backgroundColor' as const, label: 'Paper BG' },
              { key: 'textColor' as const, label: 'Text' },
              { key: 'accentColor' as const, label: 'Accent' },
            ].map((c) => (
              <label key={c.key} className="space-y-1">
                <span className="text-[10px] font-bold text-slate-500 block">{c.label}</span>
                <div className="flex items-center gap-1.5 bg-white p-1 rounded-lg border border-slate-200">
                  <input
                    type="color"
                    value={theme[c.key]}
                    onChange={(e) => updateTheme({ [c.key]: e.target.value })}
                    className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span className="text-[10px] font-mono text-slate-600 uppercase truncate">
                    {theme[c.key]}
                  </span>
                </div>
              </label>
            ))}
          </div>
        )}
      </div>

      {/* Fonts */}
      <div className="grid grid-cols-2 gap-2.5">
        <label className="space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1">
            <Type className="w-3 h-3 text-amber-600" /> Heading Font
          </span>
          <select
            value={theme.headingFont}
            onChange={(e) => updateTheme({ headingFont: e.target.value })}
            className="w-full px-2.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-amber-500"
          >
            {INVOICE_HEADING_FONTS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1">
            <Type className="w-3 h-3 text-amber-600" /> Body Font
          </span>
          <select
            value={theme.bodyFont}
            onChange={(e) => updateTheme({ bodyFont: e.target.value })}
            className="w-full px-2.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-amber-500"
          >
            {INVOICE_BODY_FONTS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Header Layout */}
      <div className="space-y-1.5">
        <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1">
          <LayoutTemplate className="w-3 h-3 text-amber-600" /> Minimal Unique Templates
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {HEADER_STYLES.map((hs) => (
            <button
              key={hs.id}
              type="button"
              onClick={() => updateTheme({ headerStyle: hs.id })}
              className={`py-2 px-2 rounded-xl border text-[11px] font-black transition cursor-pointer ${
                theme.headerStyle === hs.id
                  ? 'border-amber-500 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-amber-300'
              }`}
            >
              {hs.label}
            </button>
          ))}
        </div>
      </div>

      {/* Visibility Toggles */}
      <div className="grid grid-cols-2 gap-1.5">
        {[
          { key: 'showLogo' as const, label: 'Show Logo' },
          { key: 'showStudioContact' as const, label: 'Phone & Email' },
          { key: 'showStudioAddress' as const, label: 'Studio Address' },
          { key: 'showBankDetails' as const, label: 'Bank Details' },
          { key: 'showUpi' as const, label: 'UPI ID' },
          { key: 'showSignature' as const, label: 'Signature Box' },
          { key: 'showWatermark' as const, label: 'Watermark' },
        ].map((item) => (
          <label
            key={item.key}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-bold text-slate-700 cursor-pointer hover:border-amber-300"
          >
            <input
              type="checkbox"
              checked={theme[item.key]}
              onChange={(e) => updateTheme({ [item.key]: e.target.checked })}
              className="accent-amber-600 rounded"
            />
            {item.label}
          </label>
        ))}
      </div>

      {/* Logo Shape Selector (shown when Show Logo is ON) */}
      {theme.showLogo && (
        <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
              Logo Shape
            </span>
            {studioLogo ? (
              <img
                src={studioLogo}
                alt="Studio logo"
                className={getInvoiceLogoClassName(theme.logoShape, 'sm')}
              />
            ) : (
              <span className="text-[9px] font-semibold text-slate-400">Set logo in Studio Profile</span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'png' as InvoiceLogoShape, label: 'PNG' },
                { id: 'round' as InvoiceLogoShape, label: 'Round' },
                { id: 'square' as InvoiceLogoShape, label: 'Square' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => updateTheme({ logoShape: opt.id })}
                className={`py-1.5 rounded-lg border text-[10px] font-black transition cursor-pointer ${
                  (theme.logoShape || 'png') === opt.id
                    ? 'border-amber-500 bg-amber-50 text-amber-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-amber-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Digital Signature PNG Upload (shown when Signature Box is ON) */}
      {theme.showSignature && (
        <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
              Digital Signature (PNG)
            </span>
            {theme.signatureUrl && (
              <button
                type="button"
                onClick={() => updateTheme({ signatureUrl: '' }, true)}
                className="text-[10px] font-bold text-rose-600 hover:text-rose-700 inline-flex items-center gap-0.5 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" /> Remove
              </button>
            )}
          </div>
          <input
            ref={sigInputRef}
            type="file"
            accept="image/png,image/webp,image/jpeg"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadSignature(f);
              e.target.value = '';
            }}
          />
          <div className="flex items-center gap-2.5">
            {theme.signatureUrl ? (
              <div className="h-10 px-2.5 rounded-lg border border-slate-200 bg-white flex items-center justify-center shrink-0">
                <img
                  src={theme.signatureUrl}
                  alt="Signature"
                  className="h-8 w-auto max-w-[110px] object-contain"
                />
              </div>
            ) : null}
            <button
              type="button"
              disabled={uploadingSignature}
              onClick={() => sigInputRef.current?.click()}
              className="flex-1 py-1.5 px-3 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-black inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {uploadingSignature
                  ? 'Uploading...'
                  : theme.signatureUrl
                  ? 'Change Signature'
                  : 'Upload Signature PNG'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Text Customizations */}
      <div className="space-y-2">
        {!hideTaglineField && (
          <label className="space-y-1 block">
            <span className="text-[10px] font-bold uppercase text-slate-500">Studio Tagline</span>
            <input
              type="text"
              value={theme.studioTagline}
              onChange={(e) => updateTheme({ studioTagline: e.target.value })}
              className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-amber-500"
            />
          </label>
        )}
        {theme.showWatermark && (
          <label className="space-y-1 block">
            <span className="text-[10px] font-bold uppercase text-slate-500">Watermark Text</span>
            <input
              type="text"
              value={theme.watermarkText}
              onChange={(e) => updateTheme({ watermarkText: e.target.value })}
              placeholder="PAID"
              className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-amber-500"
            />
          </label>
        )}
        <label className="space-y-1 block">
          <span className="text-[10px] font-bold uppercase text-slate-500">Footer Note</span>
          <input
            type="text"
            value={theme.footerNote}
            onChange={(e) => updateTheme({ footerNote: e.target.value })}
            className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-amber-500"
          />
        </label>
      </div>

      <button
        type="button"
        onClick={handleSaveExplicit}
        className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition"
      >
        {savedToast ? <Check className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
        <span>{savedToast ? 'Saved as Studio Default!' : 'Save Invoice Theme'}</span>
      </button>
    </div>
  );
}

export default function InvoiceThemeSettingsPanel({
  workspaceId,
  value,
  onChange,
  showPreview = true,
  compact = false,
  studioName = 'Your Studio Name',
  studioLogo,
  lockMode,
  hideModeSwitcher = false,
  hideTaglineField = false,
  studioTaglineOverride,
  studioPhone,
  studioEmail,
  studioAddress,
  studioGstin,
  autoOpenDesigner = false,
  onDesignerClose,
}: InvoiceThemeSettingsPanelProps) {
  const effectiveHideSwitcher = hideModeSwitcher || Boolean(lockMode);
  const [previewMode, setPreviewMode] = useState<InvoicePreviewMode>(lockMode || 'client');
  const [clientTheme, setClientTheme] = useState<InvoiceThemeConfig>(DEFAULT_INVOICE_THEME);
  const [teamTheme, setTeamTheme] = useState<InvoiceThemeConfig>(DEFAULT_INVOICE_THEME);
  const [savedToast, setSavedToast] = useState(false);
  const [isFullDesignerOpen, setIsFullDesignerOpen] = useState(Boolean(autoOpenDesigner));
  const [uploadingSignature, setUploadingSignature] = useState(false);
  const [fallbackStudioLogo, setFallbackStudioLogo] = useState('');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (autoOpenDesigner) {
      setIsFullDesignerOpen(true);
    }
  }, [autoOpenDesigner]);

  useEffect(() => {
    setMounted(true);
    try {
      const saved = localStorage.getItem('sc_logo_url') || '';
      if (saved) setFallbackStudioLogo(saved);
    } catch (_) {}
  }, []);

  const effectiveStudioLogo = studioLogo || fallbackStudioLogo || '';

  const activeScope: InvoiceThemeScope = lockMode || previewMode;

  useEffect(() => {
    if (lockMode) setPreviewMode(lockMode);
  }, [lockMode]);

  useEffect(() => {
    setClientTheme(loadInvoiceTheme(workspaceId, 'client'));
    setTeamTheme(loadInvoiceTheme(workspaceId, 'team'));

    let cancelled = false;
    fetchInvoiceThemeFromBackend(workspaceId, 'client').then((remote) => {
      if (!cancelled && remote) {
        setClientTheme(remote);
        if (lockMode === 'client' && onChange) onChange(remote);
      }
    });
    if (!lockMode || lockMode === 'team') {
      fetchInvoiceThemeFromBackend(workspaceId, 'team').then((remote) => {
        if (!cancelled && remote) {
          setTeamTheme(remote);
          if (lockMode === 'team' && onChange) onChange(remote);
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [workspaceId, lockMode]);

  const theme = value && lockMode ? value : activeScope === 'team' ? teamTheme : clientTheme;

  const updateTheme = (patch: Partial<InvoiceThemeConfig>, immediateSync = false) => {
    const next = { ...theme, ...patch };
    if (activeScope === 'team') setTeamTheme(next);
    else setClientTheme(next);
    if (onChange && (!lockMode || lockMode === activeScope)) onChange(next);
    saveInvoiceTheme(workspaceId, next, activeScope, immediateSync);
  };

  const handleUploadSignature = async (rawFile: File) => {
    if (rawFile.size > 5 * 1024 * 1024) {
      alert('Signature image is too large (max 5MB)');
      return;
    }
    setUploadingSignature(true);
    try {
      const file = await compressSignatureToKbPng(rawFile);
      const previewUrl = URL.createObjectURL(file);
      updateTheme({ signatureUrl: previewUrl }, false);

      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      const userId = session?.user?.id || 'default_user';

      const formData = new FormData();
      formData.append('file', file);
      formData.append('folder', 'invoice-signature');
      const b2Res = await fetch('/api/upload/moodboard', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: formData,
      });
      if (b2Res.ok) {
        const b2Json = await b2Res.json();
        if (b2Json?.url) {
          updateTheme({ signatureUrl: b2Json.url }, true);
          return;
        }
      }

      const filePath = `signatures/${userId}/invoice_sig_${Date.now()}.png`;
      const { error: uploadError } = await supabase.storage
        .from('workspace-assets')
        .upload(filePath, file, { upsert: true });
      if (!uploadError) {
        const { data: { publicUrl } } = supabase.storage
          .from('workspace-assets')
          .getPublicUrl(filePath);
        updateTheme({ signatureUrl: publicUrl }, true);
      }
    } catch (err) {
      console.warn('[Signature Upload Notice]:', err);
    } finally {
      setUploadingSignature(false);
    }
  };

  const handleSaveExplicit = () => {
    saveInvoiceTheme(workspaceId, theme, activeScope, true);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  const handleReset = () => {
    if (activeScope === 'team') setTeamTheme(DEFAULT_INVOICE_THEME);
    else setClientTheme(DEFAULT_INVOICE_THEME);
    if (onChange && (!lockMode || lockMode === activeScope)) onChange(DEFAULT_INVOICE_THEME);
    saveInvoiceTheme(workspaceId, DEFAULT_INVOICE_THEME, activeScope, true);
  };

  // Compact mode (used inside PDF statement modal quick drawer)
  if (compact) {
    return (
      <ControlsColumn
        theme={theme}
        updateTheme={updateTheme}
        handleReset={handleReset}
        handleSaveExplicit={handleSaveExplicit}
        savedToast={savedToast}
        previewMode={activeScope}
        setPreviewMode={setPreviewMode}
        hideModeSwitcher={effectiveHideSwitcher}
        hideTaglineField={hideTaglineField}
        studioLogo={effectiveStudioLogo}
        onUploadSignature={handleUploadSignature}
        uploadingSignature={uploadingSignature}
      />
    );
  }

  return (
    <>
      {/* Settings Page Summary Card + "Custom Designs" Full-Window Launcher */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {!effectiveHideSwitcher ? (
            <div className="inline-flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setPreviewMode('client')}
                className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
                  previewMode === 'client' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                <User className="w-3.5 h-3.5 text-amber-600" />
                <span>Client Invoice</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('team')}
                className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer transition ${
                  previewMode === 'team' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                <Users className="w-3.5 h-3.5 text-emerald-600" />
                <span>Team &amp; Partners Invoice</span>
              </button>
            </div>
          ) : (
            <div className="text-[11px] font-bold text-slate-600">
              {activeScope === 'client' ? 'Client Invoice Theme' : 'Team & Partners Invoice Theme'}
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsFullDesignerOpen(true)}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center gap-2 cursor-pointer shadow-sm transition"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Custom Designs</span>
          </button>
        </div>

        {/* Name-Free Color Palette Quick Bar */}
        <div className="grid grid-cols-6 sm:grid-cols-12 gap-2">
          {INVOICE_THEME_PRESETS.slice(0, 12).map((preset) => {
            const isSelected = !theme.useCustomColors && theme.themeId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-label="Select color palette"
                onClick={() => updateTheme({ themeId: preset.id, useCustomColors: false })}
                className={`relative h-9 rounded-xl border-2 overflow-hidden grid grid-cols-2 transition-all cursor-pointer ${
                  isSelected
                    ? 'border-amber-500 ring-2 ring-amber-500/25 scale-105'
                    : 'border-black/10 hover:border-amber-300'
                }`}
              >
                <span style={{ backgroundColor: preset.primary }} />
                <span style={{ backgroundColor: preset.background }} />
                {isSelected && (
                  <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                    <Check className="w-3.5 h-3.5 text-white stroke-[3]" />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {showPreview && (
          <div className="rounded-2xl border border-slate-200 bg-slate-100/80 p-4 sm:p-6 flex justify-center">
            <LiveInvoicePreview
              theme={theme}
              mode={activeScope}
              studioName={studioName}
              studioLogo={effectiveStudioLogo}
              studioTaglineOverride={studioTaglineOverride}
              studioPhone={studioPhone}
              studioEmail={studioEmail}
              studioAddress={studioAddress}
              studioGstin={studioGstin}
            />
          </div>
        )}
      </div>

      {/* FULL-WINDOW CANVA-STYLE DESIGNER POPUP MODAL (rendered in document.body Portal above sidebar!) */}
      {mounted &&
        createPortal(
          <AnimatePresence>
            {isFullDesignerOpen && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[999999] bg-black/70 backdrop-blur-sm flex flex-col"
              >
                {/* Top Bar */}
                <div className="h-14 px-5 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
                      <Palette className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">
                        {activeScope === 'client'
                          ? 'Client Invoice Custom Designs'
                          : 'Team & Partners Invoice Custom Designs'}
                      </h3>
                      <p className="text-[10px] text-slate-500 font-medium">
                        {effectiveHideSwitcher
                          ? 'Saved automatically to your studio account.'
                          : 'Client & Team invoice designs are saved separately to your studio account.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsFullDesignerOpen(false);
                      onDesignerClose?.();
                    }}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-black text-slate-700 flex items-center gap-1.5 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                    <span>Done</span>
                  </button>
                </div>

                {/* Split Workspace: Left Controls + Right Full-Size Live Preview */}
                <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[380px_1fr] bg-[#F4F2EC]">
                  <aside className="bg-white border-r border-slate-200 p-5 overflow-y-auto">
                    <ControlsColumn
                      theme={theme}
                      updateTheme={updateTheme}
                      handleReset={handleReset}
                      handleSaveExplicit={handleSaveExplicit}
                      savedToast={savedToast}
                      previewMode={activeScope}
                      setPreviewMode={setPreviewMode}
                      hideModeSwitcher={effectiveHideSwitcher}
                      hideTaglineField={hideTaglineField}
                      studioLogo={effectiveStudioLogo}
                      onUploadSignature={handleUploadSignature}
                      uploadingSignature={uploadingSignature}
                    />
                  </aside>

                  <main className="p-6 sm:p-10 overflow-y-auto flex items-start justify-center">
                    <LiveInvoicePreview
                      theme={theme}
                      mode={activeScope}
                      studioName={studioName}
                      studioLogo={effectiveStudioLogo}
                      studioTaglineOverride={studioTaglineOverride}
                      studioPhone={studioPhone}
                      studioEmail={studioEmail}
                      studioAddress={studioAddress}
                      studioGstin={studioGstin}
                      fullSize
                    />
                  </main>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
