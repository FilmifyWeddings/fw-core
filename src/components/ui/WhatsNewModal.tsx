'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  X,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  Palette,
  MessageCircle,
  ShieldCheck,
  Wallet,
  Trash2,
  CalendarDays,
  ImagePlus,
  Users,
  Zap,
  CheckCircle2,
  ArrowRight,
  Layers,
  ArrowUpRight,
} from 'lucide-react';

export const WHATS_NEW_VERSION = '2.6.0';
const STORAGE_KEY = `sc_whats_new_seen_${WHATS_NEW_VERSION}`;

const NEW_PRESETS = [
  {
    id: 'envelope_keepsake',
    name: 'Envelope Keepsake',
    subtitle: '3D Euro-flap envelope with gold wax seal & scroll-close animation',
    tag: 'Featured • 3D Motion',
    featured: true,
    render: () => (
      <div className="w-full h-full bg-zinc-950 relative flex items-center justify-center overflow-hidden">
        <img
          src="/images/demo-couple-cover.jpg"
          alt=""
          className="absolute inset-0 w-full h-full object-cover grayscale blur-[2px] opacity-65 scale-110"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/30" />
        <div className="relative z-10 w-[132px] h-[90px] mt-8 drop-shadow-[0_18px_30px_rgba(0,0,0,0.55)] group-hover:scale-105 transition-transform duration-500">
          <div
            className="absolute left-0 right-0 -top-[58px] h-[58px] overflow-hidden"
            style={{
              backgroundColor: '#969B86',
              clipPath: 'polygon(0% 100%, 4% 88%, 45% 28%, 50% 24%, 55% 28%, 96% 88%, 100% 100%)',
            }}
          >
            <img src="/images/envelope-lily-liner.jpg" alt="" className="w-full h-full object-cover opacity-90" />
          </div>
          <div className="absolute inset-0 rounded-[2px]" style={{ backgroundColor: '#969B86', filter: 'brightness(0.84)' }} />
          <div className="absolute left-[7%] right-[7%] -top-[42px] bottom-[8%] bg-[#FCFBF9] p-1 shadow-md overflow-hidden z-10">
            <img src="/images/demo-couple-cover.jpg" alt="" className="w-full h-full object-cover object-top" />
          </div>
          <div
            className="absolute inset-0 z-20 flex flex-col items-center justify-end pb-2.5"
            style={{
              backgroundColor: '#969B86',
              clipPath: 'polygon(0% 100%, 0% 85%, 33% 44%, 67% 44%, 100% 85%, 100% 100%)',
            }}
          >
            <span className="text-[8px] font-serif text-[#F7F3EC] tracking-wide">Prem &amp; Pranita</span>
            <span className="text-[4.5px] font-mono uppercase tracking-[0.2em] text-[#F7F3EC]/75">Dec 31, 2026</span>
          </div>
          <img
            src="/images/gold-wax-seal-v2.png"
            alt=""
            className="absolute -bottom-2 -right-3 z-30 w-8 h-8 object-contain drop-shadow-md"
          />
        </div>
      </div>
    ),
  },
  {
    id: 'editorial_poster',
    name: 'Editorial Poster',
    subtitle: 'Magazine print frame + monogram',
    tag: 'Print Luxe',
    render: () => (
      <div className="w-full h-full bg-[#F2EFE9] text-zinc-900 p-2 flex flex-col justify-between items-center group-hover:scale-103 transition-transform duration-500">
        <div className="w-full flex justify-between text-[4px] font-mono uppercase tracking-widest opacity-55">
          <span>Wedding</span>
          <span className="italic font-serif text-[6.5px]">PP</span>
          <span>Archive</span>
        </div>
        <div className="text-center leading-none">
          <div className="text-[7.5px] font-serif uppercase tracking-wider">Prem &amp; Pranita</div>
          <div className="text-[3.5px] font-mono tracking-[0.35em] opacity-55 mt-0.5">GALLERY</div>
        </div>
        <div className="w-10 h-12 overflow-hidden bg-stone-200 shadow-2xs">
          <img src="/images/demo-couple-cover.jpg" alt="" className="w-full h-full object-cover object-top" />
        </div>
        <div className="text-[4px] font-serif italic opacity-75">relive the way it felt.</div>
      </div>
    ),
  },
  {
    id: 'postage_stamp',
    name: 'Postage Stamp',
    subtitle: 'Perforated border + paper noise',
    tag: 'Artisan',
    render: () => (
      <div className="w-full h-full bg-[#42593F] p-2 flex flex-col items-center justify-center gap-1 group-hover:scale-103 transition-transform duration-500">
        <div className="bg-[#EFE7D6] p-1 shadow-lg">
          <div className="relative w-10 h-13 overflow-hidden">
            <img src="/images/demo-couple-cover.jpg" alt="" className="w-full h-full object-cover object-top" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 to-transparent" />
            <span className="absolute bottom-0.5 left-0.5 text-[4px] font-serif text-white">Prem &amp; Pranita</span>
          </div>
        </div>
        <span className="text-[3.5px] font-serif italic text-[#F5EFE2]/80">gallery poet collection</span>
      </div>
    ),
  },
  {
    id: 'heirloom_stamp',
    name: 'Heirloom Stamp',
    subtitle: 'Tilted B&W + botanical seal & dove',
    tag: 'French Vintage',
    render: () => (
      <div className="w-full h-full bg-[#5A2D29] text-[#F2EAE0] p-2 flex flex-col justify-between items-center overflow-hidden group-hover:scale-103 transition-transform duration-500">
        <span className="text-[9px] font-serif italic leading-none">&amp;</span>
        <div className="flex items-center justify-center gap-1">
          <span className="text-[5.5px] font-serif">Prem</span>
          <div className="relative flex items-center">
            <div className="bg-[#F2EAE0] p-0.5 -rotate-12 shadow-md">
              <div className="w-7 h-9 overflow-hidden">
                <img src="/images/demo-couple-cover.jpg" alt="" className="w-full h-full object-cover object-top grayscale" />
              </div>
            </div>
            <div
              className="w-6 h-6 -ml-2 pointer-events-none"
              style={{
                backgroundColor: '#F2EAE0',
                WebkitMaskImage: "url('/images/heirloom-floral-seal.png')",
                maskImage: "url('/images/heirloom-floral-seal.png')",
                WebkitMaskSize: 'contain',
                maskSize: 'contain',
                WebkitMaskRepeat: 'no-repeat',
                maskRepeat: 'no-repeat',
              }}
            />
          </div>
          <span className="text-[5.5px] font-serif">Pranita</span>
        </div>
        <div
          className="w-5 h-3.5 opacity-90 self-start"
          style={{
            backgroundColor: '#F2EAE0',
            WebkitMaskImage: "url('/images/heirloom-dove.png')",
            maskImage: "url('/images/heirloom-dove.png')",
            WebkitMaskSize: 'contain',
            maskSize: 'contain',
            WebkitMaskRepeat: 'no-repeat',
            maskRepeat: 'no-repeat',
          }}
        />
      </div>
    ),
  },
  {
    id: 'royal_cameo',
    name: 'Royal Cameo',
    subtitle: 'Baroque oval + interlocking monogram',
    tag: 'Heritage',
    render: () => (
      <div className="w-full h-full bg-[#DEDBD2] flex flex-col items-center justify-center gap-0.5 p-1.5 group-hover:scale-103 transition-transform duration-500">
        <div className="relative w-13 h-15 flex items-center justify-center">
          <div
            className="absolute rounded-[50%] overflow-hidden bg-zinc-900"
            style={{ top: '18%', bottom: '18%', left: '17%', right: '17%' }}
          >
            <img src="/images/demo-couple-cover.jpg" alt="" className="w-full h-full object-cover object-top grayscale" />
          </div>
          <img src="/images/royal-cameo-frame.png" alt="" className="absolute inset-0 w-full h-full object-contain" />
          <span className="relative z-10 text-white text-[9px] font-serif drop-shadow-xs">P<span className="italic">P</span></span>
        </div>
        <span className="text-[4px] font-serif uppercase tracking-wider text-zinc-700">Prem &amp; Pranita</span>
      </div>
    ),
  },
  {
    id: 'lucky_card',
    name: 'Lucky in Love',
    subtitle: 'Alternating B&W/Color card shuffle',
    tag: 'Playful',
    render: () => (
      <div className="w-full h-full bg-[#1A2823] flex items-center justify-center relative overflow-hidden group-hover:scale-103 transition-transform duration-500">
        <div className="absolute w-10 h-14 rounded-[3px] bg-[#E6DDD0] -rotate-12 -translate-x-2 opacity-80" />
        <div className="absolute w-10 h-14 rounded-[3px] bg-[#E6DDD0] rotate-12 translate-x-2 opacity-85" />
        <div className="relative z-10 w-10 h-14 rounded-[3px] bg-[#E6DDD0] shadow-md overflow-hidden">
          <span className="absolute top-0.5 left-0.5 text-[4.5px] font-bold text-[#7C1A1F] leading-none">P<br />♥</span>
          <div className="absolute top-[18%] bottom-[24%] left-[18%] right-[18%] overflow-hidden">
            <img src="/images/demo-couple-cover.jpg" alt="" className="w-full h-full object-cover object-top grayscale" />
          </div>
          <span className="absolute bottom-0.5 inset-x-0 text-center text-[3.5px] font-serif text-[#7C1A1F]">Prem &amp; Pranita</span>
        </div>
      </div>
    ),
  },
  {
    id: 'cinema_reveal',
    name: 'Cinema Reveal',
    subtitle: 'Zoom B&W → scalloped color stamp',
    tag: 'Cinematic',
    render: () => (
      <div className="w-full h-full bg-zinc-900 relative flex flex-col items-center justify-between p-1.5 overflow-hidden group-hover:scale-103 transition-transform duration-500">
        <img src="/images/demo-couple-cover.jpg" alt="" className="absolute inset-0 w-full h-full object-cover grayscale opacity-75" />
        <span className="relative z-10 text-[5px] font-serif uppercase tracking-wider text-white">Prem &amp; Pranita</span>
        <div className="relative z-10 bg-white p-0.5 shadow-md">
          <div className="w-7 h-9 overflow-hidden">
            <img src="/images/demo-couple-cover.jpg" alt="" className="w-full h-full object-cover object-top" />
          </div>
        </div>
        <span className="relative z-10 text-[3.5px] font-mono text-white/80">DEC 31, 2026</span>
      </div>
    ),
  },
];

export default function WhatsNewModal() {
  const [open, setOpen] = useState(false);
  const [slide, setSlide] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('whatsnew') === '1') {
      setOpen(true);
      return;
    }
    try {
      const seen = window.localStorage.getItem(STORAGE_KEY);
      if (!seen) {
        const timer = window.setTimeout(() => setOpen(true), 600);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
      if (e.key === 'ArrowRight') setSlide((s) => Math.min(3, s + 1));
      if (e.key === 'ArrowLeft') setSlide((s) => Math.max(0, s - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const handleClose = () => {
    setOpen(false);
    try {
      window.localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      // ignore
    }
  };

  if (!open) return null;

  const slides = [
    { key: 'presets', label: 'Gallery Covers', count: '7' },
    { key: 'gallery', label: 'Gallery Tools', count: '4' },
    { key: 'finance', label: 'Finance & Team', count: '4' },
    { key: 'crm', label: 'Leads & CRM', count: '4' },
  ];

  return (
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center p-2.5 sm:p-5 bg-black/72 backdrop-blur-lg animate-in fade-in duration-300"
      role="dialog"
      aria-modal="true"
      aria-label="What's New in StudioCore"
    >
      <div className="relative w-full max-w-4xl max-h-[92vh] bg-[#FAF9F5] rounded-[28px] border border-white/15 shadow-[0_40px_100px_rgba(0,0,0,0.65)] overflow-hidden flex flex-col">
        {/* ── CINEMATIC OBSIDIAN & GOLD HERO BANNER ── */}
        <div className="relative px-5 sm:px-8 pt-6 pb-5 bg-[#12110F] text-white overflow-hidden shrink-0">
          {/* Warm ambient gold spotlight glow */}
          <div
            className="absolute -top-24 -right-24 w-72 h-72 rounded-full pointer-events-none opacity-35 blur-3xl"
            style={{ background: 'radial-gradient(circle, #F59E0B 0%, #D97706 40%, transparent 70%)' }}
          />
          <div
            className="absolute -bottom-24 -left-16 w-60 h-60 rounded-full pointer-events-none opacity-20 blur-3xl"
            style={{ background: 'radial-gradient(circle, #D4AF37 0%, transparent 70%)' }}
          />
          {/* Subtle luxury grain */}
          <div
            className="absolute inset-0 opacity-[0.06] pointer-events-none"
            style={{
              backgroundImage:
                'radial-gradient(rgba(255,255,255,0.8) 0.7px, transparent 0.7px)',
              backgroundSize: '18px 18px',
            }}
          />

          <div className="relative z-10 flex items-start justify-between gap-4">
            <div className="space-y-2.5 max-w-2xl">
              <div className="flex items-center gap-2 flex-wrap">
                <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center text-[#12110F] text-[11px] font-black shadow-lg shadow-amber-500/25">
                  SC
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[10px] font-black uppercase tracking-[0.18em]">
                  <Sparkles className="w-3 h-3" />
                  Release v{WHATS_NEW_VERSION}
                </span>
                <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-white/45">
                  What&apos;s New
                </span>
              </div>

              <div className="space-y-1">
                <h2
                  className="text-2xl sm:text-3xl font-normal tracking-tight text-white leading-[1.12]"
                  style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
                >
                  A new era for your studio galleries &amp; CRM.
                </h2>
                <p className="text-xs sm:text-[13px] text-white/60 font-medium leading-relaxed">
                  7 animated luxury gallery covers, WhatsApp share templates, payment proof uploads &amp; faster CRM.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleClose}
              aria-label="Close"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white/75 hover:text-white border border-white/15 flex items-center justify-center transition cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Sleek Dark Segmented Tab Bar */}
          <div className="relative z-10 mt-5 flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {slides.map((s, idx) => {
              const active = slide === idx;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setSlide(idx)}
                  className={`px-3.5 py-1.5 rounded-full text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer flex items-center gap-1.5 border ${
                    active
                      ? 'bg-gradient-to-r from-amber-400 to-amber-500 text-[#12110F] border-amber-300 shadow-md shadow-amber-500/20'
                      : 'bg-white/6 text-white/65 border-white/10 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  <span>{s.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono ${
                      active ? 'bg-black/15 text-[#12110F]' : 'bg-white/10 text-white/60'
                    }`}
                  >
                    {s.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ── VISUAL BENTO BODY ── */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#FAF9F5]">
          {/* SLIDE 0: BENTO SHOWCASE OF 7 NEW PRESETS (Symmetrical, Zero Orphan Slot!) */}
          {slide === 0 && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {NEW_PRESETS.map((p) => (
                <div
                  key={p.id}
                  className={`group bg-white rounded-2xl border border-[#E7E2D8] overflow-hidden shadow-2xs hover:shadow-lg hover:border-amber-300/80 transition-all duration-300 flex flex-col ${
                    p.featured ? 'col-span-2 row-span-1' : 'col-span-1'
                  }`}
                >
                  <div className={`w-full overflow-hidden bg-zinc-900 ${p.featured ? 'h-36 sm:h-40' : 'h-28 sm:h-32'}`}>
                    {p.render()}
                  </div>
                  <div className="p-2.5 sm:p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-zinc-900 truncate flex items-center gap-1.5">
                        <span>{p.name}</span>
                      </div>
                      <div className="text-[10px] text-zinc-500 truncate">{p.subtitle}</div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9px] font-bold shrink-0 whitespace-nowrap ${
                        p.featured
                          ? 'bg-amber-100 text-amber-900 border border-amber-200'
                          : 'bg-[#F4F1EA] text-zinc-600'
                      }`}
                    >
                      {p.featured ? 'New 3D' : p.tag}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* SLIDE 1: GALLERY TOOLS WITH MINI VISUAL PREVIEWS */}
          {slide === 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <BentoFeatureCard
                icon={Palette}
                title="Separate Cover & Gallery BG"
                badge="Design Studio"
                desc="Control Cover BG, Gallery BG (header, tabs & grid), Text, Accent & Stamp Border separately. Palettes stay isolated per preset with auto dark/light text contrast."
                visual={
                  <div className="flex items-center gap-1.5">
                    {['#42593F', '#FFFFFF', '#18181B', '#D97706', '#EFE7D6'].map((c) => (
                      <span
                        key={c}
                        className="w-6 h-6 rounded-full border border-black/15 shadow-2xs"
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                }
              />
              <BentoFeatureCard
                icon={ShieldCheck}
                title="Event Image Watermark"
                badge="Downloads"
                desc="Add a text or KB-compressed PNG watermark with 9-point placement, size & opacity per event — applied automatically on downloaded photos."
                visual={
                  <div className="grid grid-cols-3 gap-1 w-14">
                    {Array.from({ length: 9 }).map((_, i) => (
                      <span
                        key={i}
                        className={`w-3.5 h-2 rounded-xs ${i === 8 ? 'bg-amber-500' : 'bg-zinc-200'}`}
                      />
                    ))}
                  </div>
                }
              />
              <BentoFeatureCard
                icon={MessageCircle}
                title="Custom WhatsApp Share Templates"
                badge="2-Way Sync"
                desc="Editable templates for Guest, Full & Selection links with emoji support, dynamic placeholders & Copy Link / Copy + Message options."
                visual={
                  <div className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                    ✨ Hi {'{couple}'} • View Gallery →
                  </div>
                }
              />
              <BentoFeatureCard
                icon={ImagePlus}
                title="Zero-Storage Demo Cover & Mobile UI"
                badge="Smart UX"
                desc="Test any photo locally without using server storage (auto-clears on refresh). Sticky tabs, compact cards & mobile Customize / Live Preview switcher."
                visual={
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-bold">For Demo</span>
                    <span className="px-2 py-0.5 rounded-full bg-zinc-900 text-white text-[10px] font-bold">Mobile Ready</span>
                  </div>
                }
              />
            </div>
          )}

          {/* SLIDE 2: FINANCE & TEAM PARTNERS */}
          {slide === 2 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <BentoFeatureCard
                icon={ImagePlus}
                title="Upload Photo Payment Proofs"
                badge="≤35 KB WebP"
                desc="Attach up to 5 payment receipt photos in Finance & Team modals. Removing a photo deletes it from Backblaze B2 storage automatically."
                visual={
                  <div className="flex items-center -space-x-2">
                    {[1, 2, 3].map((n) => (
                      <div key={n} className="w-7 h-7 rounded-lg bg-[#F4F1EA] border-2 border-white flex items-center justify-center text-[9px] font-black text-zinc-500 shadow-2xs">
                        {n}
                      </div>
                    ))}
                    <span className="pl-3.5 text-[10px] font-bold text-zinc-500">up to 5 photos</span>
                  </div>
                }
              />
              <BentoFeatureCard
                icon={Trash2}
                title="Unified Team & Partners Trash"
                badge="Safe Delete"
                desc="Soft-delete Booking, Post-Production, Album Lab or Payroll cards into Trash. Excluded from all totals until restored or deleted forever."
                visual={
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-bold">Trash Tab</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">Restore</span>
                  </div>
                }
              />
              <BentoFeatureCard
                icon={Wallet}
                title="Post-Production Sync & Delta Expenses"
                badge="Accurate"
                desc="Reassigning editors/printers cleans stale partner cards automatically, stops double-counting & syncs exact payment deltas to Expenses."
                visual={
                  <div className="text-[10px] font-mono font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                    Auto-Synced • 0 Duplicates
                  </div>
                }
              />
              <BentoFeatureCard
                icon={CalendarDays}
                title="Actual Paid Date & DD-MM-YYYY"
                badge="India Locale"
                desc="Monthly & custom filters now track actual payment dates instead of booking dates. All modals & cards display clean DD-MM-YYYY format."
                visual={
                  <div className="text-[10px] font-mono font-bold text-zinc-800 bg-[#F4F1EA] border border-[#E7E2D8] px-2.5 py-1 rounded-full">
                    31-12-2026
                  </div>
                }
              />
            </div>
          )}

          {/* SLIDE 3: LEADS & CRM */}
          {slide === 3 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <BentoFeatureCard
                icon={Zap}
                title="Instant Settings & 3D Dropdowns"
                badge="0ms Open"
                desc="Removed blocking Supabase Settings loader. Add New Lead now includes 3D colored dropdowns synced with Settings for Source, Status & Event Type."
                visual={
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">Referral</span>
                    <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 text-[10px] font-bold">New</span>
                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[10px] font-bold">Wedding</span>
                  </div>
                }
              />
              <BentoFeatureCard
                icon={Users}
                title="Strict In-House Owner Filtering"
                badge="Clean Data"
                desc="In-House team dropdown lists tagged in-house staff only (no freelancers mixed in). Fixed false duplicate tags & race-condition double bookings."
                visual={
                  <div className="text-[10px] font-bold text-zinc-800 bg-[#F4F1EA] border border-[#E7E2D8] px-2.5 py-1 rounded-full">
                    In-House Only • Verified
                  </div>
                }
              />
              <BentoFeatureCard
                icon={CheckCircle2}
                title="Detailed Comment Audit Logs"
                badge="Full History"
                desc="Lead Audit Log tracks exact comment text for Add, Edit (old → new) & Delete actions along with the author's name and role."
                visual={
                  <div className="text-[10px] font-mono text-zinc-600 bg-[#F4F1EA] border border-[#E7E2D8] px-2.5 py-1 rounded-full">
                    old text <span className="text-amber-600 font-bold">→</span> new text
                  </div>
                }
              />
              <BentoFeatureCard
                icon={MessageCircle}
                title="Direct WhatsApp, Tooltips & Quotations"
                badge="Fixed"
                desc="Real WhatsApp redirect icon, unclipped portal tooltips above sticky headers, and faster, exact-version shared/downloaded quotations."
                visual={
                  <div className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full">
                    Direct wa.me • Fast PDF
                  </div>
                }
              />
            </div>
          )}
        </div>

        {/* ── FOOTER CONTROLS ── */}
        <div className="px-5 sm:px-7 py-3.5 bg-white border-t border-[#E7E2D8] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={slide === 0}
              onClick={() => setSlide((s) => Math.max(0, s - 1))}
              className="px-3 py-1.5 rounded-full bg-[#F4F1EA] hover:bg-zinc-200 disabled:opacity-40 text-zinc-700 text-xs font-bold flex items-center gap-1 transition cursor-pointer disabled:cursor-not-allowed"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              <span>Prev</span>
            </button>
            <span className="text-[11px] font-mono text-zinc-400 px-1.5">
              {slide + 1} / {slides.length}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/workspace/gallery/settings"
              onClick={handleClose}
              className="px-4 py-2 rounded-full bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Explore Gallery Studio</span>
              <ArrowUpRight className="w-3.5 h-3.5 opacity-70" />
            </Link>

            {slide < slides.length - 1 ? (
              <button
                type="button"
                onClick={() => setSlide((s) => Math.min(slides.length - 1, s + 1))}
                className="px-5 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-black flex items-center gap-1.5 transition cursor-pointer"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleClose}
                className="px-5 py-2 rounded-full bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs font-black flex items-center gap-1.5 shadow-md shadow-amber-500/25 transition cursor-pointer"
              >
                <span>Got it, Start Exploring</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function BentoFeatureCard({
  icon: Icon,
  title,
  badge,
  desc,
  visual,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  badge: string;
  desc: string;
  visual: React.ReactNode;
}) {
  return (
    <div className="p-4 rounded-2xl bg-white border border-[#E7E2D8] shadow-2xs hover:shadow-md hover:border-amber-300/80 transition flex flex-col justify-between gap-3">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="w-9 h-9 rounded-xl bg-[#12110F] text-amber-400 flex items-center justify-center shrink-0 shadow-xs">
            <Icon className="w-4 h-4" />
          </div>
          <span className="px-2.5 py-0.5 rounded-full bg-[#F4F1EA] text-zinc-600 text-[10px] font-bold">
            {badge}
          </span>
        </div>
        <h4 className="text-sm font-black text-zinc-900 leading-snug">{title}</h4>
        <p className="text-xs text-zinc-500 leading-relaxed">{desc}</p>
      </div>
      <div className="pt-2 border-t border-[#F4F1EA]">{visual}</div>
    </div>
  );
}
