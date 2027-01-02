'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Sparkles,
  Check,
  Smartphone,
  Monitor,
  ExternalLink,
  Save,
  Palette,
  Layout,
  Type,
  Sun,
  Moon,
  Upload,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  ArrowDown,
  Loader2,
  RefreshCw,
  X,
  Crosshair,
  Sliders,
  Laptop,
  Camera,
  Download,
  Grid,
} from 'lucide-react';
import { parseCoverUrl, buildCoverUrl, compressCoverImageToKB, CoverPositioning } from '@/lib/gallery-cover-utils';
import { SparkleStar, WashiTape, HandDrawnOval, FaceAiFocusIcon } from '@/components/gallery/CoverPresetEffects';
import EnvelopeHero from '@/components/gallery/EnvelopeHero';
import RoyalCameoHero from '@/components/gallery/RoyalCameoHero';
import PlayingCardHero from '@/components/gallery/PlayingCardHero';
import CinemaRevealHero from '@/components/gallery/CinemaRevealHero';

export type PresetId =
  | 'cinematic_hero'
  | 'editorial_canvas'
  | 'faded_luxe'
  | 'split_atelier'
  | 'monochrome_portal'
  | 'vintage_scrapbook'
  | 'grand_maison'
  | 'editorial_poster'
  | 'postage_stamp'
  | 'heirloom_stamp'
  | 'envelope_keepsake'
  | 'royal_cameo'
  | 'lucky_card'
  | 'cinema_reveal';

export interface GalleryLayoutConfig {
  style: 'masonry' | 'justified';
  gap: number; // 0, 4, 8, 12, 16, 24 px
  cornerRadius: number; // 0, 8, 16, 24, 32 px
}

export interface GalleryDesignConfig {
  preset: PresetId;
  palette: {
    canvasBg: string;
    galleryBg?: string;
    textColor: string;
    accentColor: string;
    subtextColor?: string;
    cardBg?: string;
  };
  typography: {
    headingFont: string;
    bodyFont: string;
    scale?: 'compact' | 'balanced' | 'grand';
  };
  cover?: {
    url?: string;
    overlayOpacity: number;
    focalPoint: { x: number; y: number };
  };
  layout?: GalleryLayoutConfig;
}

export const DEFAULT_DESIGN_CONFIG: GalleryDesignConfig = {
  preset: 'cinematic_hero',
  palette: {
    canvasBg: '#FAF9F5',
    textColor: '#18181B',
    accentColor: '#D97706',
    subtextColor: '#71717A',
    cardBg: '#FFFFFF',
  },
  typography: {
    headingFont: "'Italiana', 'Playfair Display', Georgia, serif",
    bodyFont: "'Plus Jakarta Sans', sans-serif",
    scale: 'balanced',
  },
  cover: {
    url: '',
    overlayOpacity: 45,
    focalPoint: { x: 50, y: 50 },
  },
  layout: {
    style: 'masonry',
    gap: 12,
    cornerRadius: 12,
  },
};

// ── LUXURY COVER HERO PRESETS ──
interface PresetItem {
  id: PresetId;
  name: string;
  subtitle: string;
  tag: string;
  description: string;
}

const PRESETS: PresetItem[] = [
  {
    id: 'cinematic_hero',
    name: 'Cinematic Hero',
    subtitle: 'Classic Full Bleed',
    tag: 'Celebrity Choice',
    description: 'Edge-to-edge full-bleed hero with bottom romantic typography and golden vignette.',
  },
  {
    id: 'monochrome_portal',
    name: 'Monochrome Portal',
    subtitle: 'Cathedral Arch Style',
    tag: 'Fine Art Arch Duo',
    description: 'Dreamy black & white panorama background with a vibrant centerpiece cathedral arch portrait.',
  },
  {
    id: 'editorial_canvas',
    name: 'Editorial Canvas',
    subtitle: 'Vogue Terre Verde Style',
    tag: 'Haute Fashion',
    description: 'Oversized spaced headline at top with vertical portrait artwork below on warm canvas.',
  },
  {
    id: 'faded_luxe',
    name: 'Faded Luxe',
    subtitle: 'Misty High-Key Style',
    tag: 'Misty Romance',
    description: 'Misty soft-focus backdrop with centered ring emblem, stacked title, and gallery badge.',
  },
  {
    id: 'split_atelier',
    name: 'Split Atelier',
    subtitle: 'Modern Diptych Pair',
    tag: 'Modern Asymmetric',
    description: 'Split canvas with bold left editorial copy and right large framed portrait artwork.',
  },
  {
    id: 'vintage_scrapbook',
    name: 'Vintage Scrapbook',
    subtitle: 'Polaroid & Romance Notes',
    tag: 'Scrapbook Keepsake',
    description: 'Rotated polaroid photo card with frosted tape, crimson script calligraphy, and hand-drawn circled date.',
  },
  {
    id: 'grand_maison',
    name: 'Grand Maison',
    subtitle: 'High-Fashion Editorial Cover',
    tag: 'Vogue Haute Couture',
    description: 'Statuesque vertical portrait flanked by fine art quotes and a massive bottom luxury serif headline.',
  },
  {
    id: 'editorial_poster',
    name: 'Editorial Poster',
    subtitle: 'Magazine Print Frame',
    tag: 'Minimalist Luxe',
    description: 'Framed editorial poster with corner labels, couple monogram, bold serif title, sharp vertical portrait, italic tagline, and minimal footer bar.',
  },
  {
    id: 'postage_stamp',
    name: 'Postage Stamp',
    subtitle: 'Keepsake Heirloom Stamp',
    tag: 'Vintage Artisan',
    description: 'Centered cream perforated postage stamp over textured paper with corner stamp marks, stacked couple title, and minimal studio signature below.',
  },
  {
    id: 'heirloom_stamp',
    name: 'Heirloom Stamp',
    subtitle: 'Tilted Burgundy Botanical',
    tag: 'French Editorial',
    description: 'Deep textured burgundy canvas with a tilted black & white perforated stamp, botanical circle emblem, tilted caption, and minimal pill arrow.',
  },
  {
    id: 'envelope_keepsake',
    name: 'Envelope Keepsake',
    subtitle: 'Scroll-Close Animated Envelope',
    tag: 'Interactive Motion',
    description: '3D cream envelope with couple photo rising inside over a B&W moving backdrop. Scrolling down smoothly tucks the photo in and closes the envelope.',
  },
  {
    id: 'royal_cameo',
    name: 'Royal Cameo',
    subtitle: 'Baroque Oval Monogram Frame',
    tag: 'Heritage Luxury',
    description: 'Ornate vintage baroque oval cameo framing a B&W animated couple portrait with interlocking initials monogram, couple name & date below.',
  },
  {
    id: 'lucky_card',
    name: 'Lucky in Love',
    subtitle: 'Vintage Playing Card Deck',
    tag: 'Interactive Shuffle',
    description: 'Stacked vintage playing cards with couple initials, crimson heart, B&W portrait, and scroll/tap card-dealing shuffle animation.',
  },
  {
    id: 'cinema_reveal',
    name: 'Cinema Reveal',
    subtitle: '3-Stage Scroll Zoom & Stamp',
    tag: 'Editorial Motion',
    description: 'Starts as a small centered portrait sliding through Color/B&W, zooms full-bleed B&W, then reveals a color scalloped stamp with giant couple title.',
  },
];

// ── 20+ LUXURY WEDDING COLOR PALETTES ──
interface PaletteItem {
  id: string;
  name: string;
  category: 'Light Luxury' | 'Dark Regal';
  canvasBg: string;
  textColor: string;
  accentColor: string;
  subtextColor: string;
  cardBg: string;
}

const COLOR_PALETTES: PaletteItem[] = [
  // ── LUXURY LIGHT EDITORIAL PALETTES ──
  {
    id: 'sahara_dune',
    name: 'Sahara Dune',
    category: 'Light Luxury',
    canvasBg: '#F5EFEB',
    textColor: '#3A2B1D',
    accentColor: '#9B5F19',
    subtextColor: '#73614F',
    cardBg: '#FCFAF6',
  },
  {
    id: 'eucalyptus_sage',
    name: 'Eucalyptus Sage',
    category: 'Light Luxury',
    canvasBg: '#EEF3EE',
    textColor: '#1E3125',
    accentColor: '#4A6D56',
    subtextColor: '#577060',
    cardBg: '#F7FAF7',
  },
  {
    id: 'tuscan_sienna',
    name: 'Tuscan Sienna',
    category: 'Light Luxury',
    canvasBg: '#FAF5F0',
    textColor: '#361F17',
    accentColor: '#933B2B',
    subtextColor: '#70534C',
    cardBg: '#FFFBF7',
  },
  {
    id: 'bordeaux_velvet',
    name: 'Bordeaux Velvet',
    category: 'Light Luxury',
    canvasBg: '#FAF2F4',
    textColor: '#3B1621',
    accentColor: '#781F34',
    subtextColor: '#784652',
    cardBg: '#FFF8F9',
  },
  {
    id: 'alabaster_white',
    name: 'Alabaster White',
    category: 'Light Luxury',
    canvasBg: '#FFFFFF',
    textColor: '#1C1D1F',
    accentColor: '#4B515D',
    subtextColor: '#71717A',
    cardBg: '#FAFAFA',
  },
  {
    id: 'nordic_pebble',
    name: 'Nordic Pebble',
    category: 'Light Luxury',
    canvasBg: '#F1F3EE',
    textColor: '#2A2F22',
    accentColor: '#59654C',
    subtextColor: '#5F6856',
    cardBg: '#F8FAF6',
  },
  {
    id: 'sedona_terra',
    name: 'Sedona Terra',
    category: 'Light Luxury',
    canvasBg: '#F8F2EC',
    textColor: '#3C1F17',
    accentColor: '#A14830',
    subtextColor: '#7A5248',
    cardBg: '#FCFAF7',
  },
  {
    id: 'celestial_navy',
    name: 'Celestial Navy',
    category: 'Light Luxury',
    canvasBg: '#EFF4FA',
    textColor: '#142339',
    accentColor: '#183466',
    subtextColor: '#4C6182',
    cardBg: '#F7FAFD',
  },
  {
    id: 'mocha_roast',
    name: 'Mocha Roast',
    category: 'Light Luxury',
    canvasBg: '#F6F1EA',
    textColor: '#2F1E16',
    accentColor: '#5C3729',
    subtextColor: '#69554B',
    cardBg: '#FAF6F0',
  },
  {
    id: 'highland_pine',
    name: 'Highland Pine',
    category: 'Light Luxury',
    canvasBg: '#EFF5F1',
    textColor: '#112C1E',
    accentColor: '#0C4C2B',
    subtextColor: '#496654',
    cardBg: '#F6FAF7',
  },
  {
    id: 'pacific_slate',
    name: 'Pacific Slate',
    category: 'Light Luxury',
    canvasBg: '#EFF4F8',
    textColor: '#1A2837',
    accentColor: '#3B5E78',
    subtextColor: '#51677D',
    cardBg: '#F7FAFC',
  },
  {
    id: 'umbrian_olive',
    name: 'Umbrian Olive',
    category: 'Light Luxury',
    canvasBg: '#F4F5EB',
    textColor: '#2A2E16',
    accentColor: '#555C23',
    subtextColor: '#616744',
    cardBg: '#FAFBF2',
  },
  {
    id: 'french_linen',
    name: 'French Linen',
    category: 'Light Luxury',
    canvasBg: '#F7F4ED',
    textColor: '#31271D',
    accentColor: '#745840',
    subtextColor: '#6D5D50',
    cardBg: '#FCFAF6',
  },
  {
    id: 'amethyst_plum',
    name: 'Amethyst Plum',
    category: 'Light Luxury',
    canvasBg: '#F7F1F8',
    textColor: '#2D162B',
    accentColor: '#63275A',
    subtextColor: '#6A4B68',
    cardBg: '#FCF8FC',
  },
  {
    id: 'onyx_graphite',
    name: 'Onyx Graphite',
    category: 'Light Luxury',
    canvasBg: '#F3F4F6',
    textColor: '#1C1D1F',
    accentColor: '#3F4347',
    subtextColor: '#6B7280',
    cardBg: '#FFFFFF',
  },

  // ── LUXURY DARK REGAL PALETTES ──
  {
    id: 'velvet_obsidian',
    name: 'Velvet Obsidian',
    category: 'Dark Regal',
    canvasBg: '#0D0E11',
    textColor: '#F5F5F7',
    accentColor: '#D4AF37',
    subtextColor: '#9CA3AF',
    cardBg: '#18191E',
  },
  {
    id: 'sahara_night',
    name: 'Sahara Night',
    category: 'Dark Regal',
    canvasBg: '#17130F',
    textColor: '#F8F4EE',
    accentColor: '#D97706',
    subtextColor: '#A8998C',
    cardBg: '#241D17',
  },
  {
    id: 'imperial_bordeaux',
    name: 'Imperial Bordeaux',
    category: 'Dark Regal',
    canvasBg: '#190A10',
    textColor: '#FDF2F4',
    accentColor: '#E11D48',
    subtextColor: '#B87A89',
    cardBg: '#261019',
  },
  {
    id: 'highland_forest',
    name: 'Highland Forest',
    category: 'Dark Regal',
    canvasBg: '#0A1811',
    textColor: '#F0FDF4',
    accentColor: '#10B981',
    subtextColor: '#6EE7B7',
    cardBg: '#12261B',
  },
  {
    id: 'royal_midnight',
    name: 'Royal Midnight',
    category: 'Dark Regal',
    canvasBg: '#0B1321',
    textColor: '#F0F4FA',
    accentColor: '#38BDF8',
    subtextColor: '#819BBF',
    cardBg: '#131E33',
  },
  {
    id: 'nordic_shadow',
    name: 'Nordic Shadow',
    category: 'Dark Regal',
    canvasBg: '#0F172A',
    textColor: '#F8FAFC',
    accentColor: '#94A3B8',
    subtextColor: '#64748B',
    cardBg: '#1E293B',
  },
  {
    id: 'deep_amethyst',
    name: 'Deep Amethyst',
    category: 'Dark Regal',
    canvasBg: '#170A18',
    textColor: '#FDF4FF',
    accentColor: '#C084FC',
    subtextColor: '#A880A8',
    cardBg: '#241026',
  },
  {
    id: 'dark_espresso',
    name: 'Dark Espresso',
    category: 'Dark Regal',
    canvasBg: '#16100D',
    textColor: '#F7EFEA',
    accentColor: '#B45309',
    subtextColor: '#9E857B',
    cardBg: '#241914',
  },
];

// ── 14 TOP-TIER AESTHETIC WEDDING FONTS ──
interface AestheticFontItem {
  name: string;
  family: string;
  tag: string;
  category: 'Luxury Serif' | 'Modern Sans' | 'Calligraphy';
  subFont: string;
}

const AESTHETIC_FONTS: AestheticFontItem[] = [
  {
    name: 'Italiana',
    family: "'Italiana', Georgia, serif",
    tag: 'Haute Couture Vogue',
    category: 'Luxury Serif',
    subFont: "'Montserrat', sans-serif",
  },
  {
    name: 'Playfair Display',
    family: "'Playfair Display', Georgia, serif",
    tag: 'Classic Editorial',
    category: 'Luxury Serif',
    subFont: "'Plus Jakarta Sans', sans-serif",
  },
  {
    name: 'Cormorant Garamond',
    family: "'Cormorant Garamond', Georgia, serif",
    tag: 'Old-Money Royal Serif',
    category: 'Luxury Serif',
    subFont: "'Inter', sans-serif",
  },
  {
    name: 'Cinzel',
    family: "'Cinzel', Georgia, serif",
    tag: 'Roman Classical Monumental',
    category: 'Luxury Serif',
    subFont: "'Cormorant Garamond', serif",
  },
  {
    name: 'Bodoni Moda',
    family: "'Bodoni Moda', Georgia, serif",
    tag: 'High Fashion Drama',
    category: 'Luxury Serif',
    subFont: "'Outfit', sans-serif",
  },
  {
    name: 'Prata',
    family: "'Prata', Georgia, serif",
    tag: 'Romantic Teardrop Serif',
    category: 'Luxury Serif',
    subFont: "'Plus Jakarta Sans', sans-serif",
  },
  {
    name: 'Instrument Serif',
    family: "'Instrument Serif', Georgia, serif",
    tag: 'Modern Literary Magazine',
    category: 'Luxury Serif',
    subFont: "'Inter', sans-serif",
  },
  {
    name: 'DM Serif Display',
    family: "'DM Serif Display', Georgia, serif",
    tag: 'Bold Editorial Headline',
    category: 'Luxury Serif',
    subFont: "'Plus Jakarta Sans', sans-serif",
  },
  {
    name: 'Great Vibes',
    family: "'Great Vibes', cursive",
    tag: 'Romantic Fluid Calligraphy',
    category: 'Calligraphy',
    subFont: "'Playfair Display', serif",
  },
  {
    name: 'Marcellus',
    family: "'Marcellus', Georgia, serif",
    tag: 'Artisan Heritage Flared',
    category: 'Luxury Serif',
    subFont: "'Inter', sans-serif",
  },
  {
    name: 'Tenor Sans',
    family: "'Tenor Sans', sans-serif",
    tag: 'Warm Flared Minimalist',
    category: 'Modern Sans',
    subFont: "'Plus Jakarta Sans', sans-serif",
  },
  {
    name: 'Outfit',
    family: "'Outfit', sans-serif",
    tag: 'Contemporary Geometric',
    category: 'Modern Sans',
    subFont: "'Plus Jakarta Sans', sans-serif",
  },
  {
    name: 'Montserrat',
    family: "'Montserrat', sans-serif",
    tag: 'Architectural Clean Sans',
    category: 'Modern Sans',
    subFont: "'Plus Jakarta Sans', sans-serif",
  },
  {
    name: 'Plus Jakarta Sans',
    family: "'Plus Jakarta Sans', sans-serif",
    tag: 'Refined Modern Editorial',
    category: 'Modern Sans',
    subFont: "'Inter', sans-serif",
  },
  {
    name: 'Syne',
    family: "'Syne', sans-serif",
    tag: 'Avant-Garde High-Fashion Sans',
    category: 'Modern Sans',
    subFont: "'Plus Jakarta Sans', sans-serif",
  },
  {
    name: 'Alex Brush',
    family: "'Alex Brush', cursive",
    tag: 'Signature Bridal Calligraphy',
    category: 'Calligraphy',
    subFont: "'Playfair Display', serif",
  },
  {
    name: 'Cormorant Upright',
    family: "'Cormorant Upright', Georgia, serif",
    tag: 'Slender Poetic Italic',
    category: 'Luxury Serif',
    subFont: "'Plus Jakarta Sans', sans-serif",
  },
  {
    name: 'Cinzel Decorative',
    family: "'Cinzel Decorative', Georgia, serif",
    tag: 'Imperial Regal Swash',
    category: 'Luxury Serif',
    subFont: "'Cormorant Garamond', serif",
  },
  {
    name: 'Ephesis',
    family: "'Ephesis', cursive",
    tag: 'Flowing Ink Handlettering',
    category: 'Calligraphy',
    subFont: "'Playfair Display', serif",
  },
  {
    name: 'Castoro Titling',
    family: "'Castoro Titling', Georgia, serif",
    tag: 'Roman Heritage Stonecut',
    category: 'Luxury Serif',
    subFont: "'Inter', sans-serif",
  },
  {
    name: 'Baskervville',
    family: "'Baskervville', Georgia, serif",
    tag: 'English Country Estate Serif',
    category: 'Luxury Serif',
    subFont: "'Plus Jakarta Sans', sans-serif",
  },
  {
    name: 'Bellefair',
    family: "'Bellefair', Georgia, serif",
    tag: 'Graceful Minimalist Editorial',
    category: 'Luxury Serif',
    subFont: "'Inter', sans-serif",
  },
  {
    name: 'Urbanist',
    family: "'Urbanist', sans-serif",
    tag: 'Neo-Grotesque Ultra-Clean',
    category: 'Modern Sans',
    subFont: "'Plus Jakarta Sans', sans-serif",
  },
  {
    name: 'Fraunces',
    family: "'Fraunces', Georgia, serif",
    tag: 'Vintage Organic Warm Serif',
    category: 'Luxury Serif',
    subFont: "'Plus Jakarta Sans', sans-serif",
  },
];

const DEMO_COUPLE_COVER = '/images/demo-couple-cover.jpg';

const PRESET_DEFAULT_PALETTES: Record<PresetId, GalleryDesignConfig['palette']> = {
  cinematic_hero: { canvasBg: '#FAF9F5', galleryBg: '#FFFFFF', textColor: '#18181B', accentColor: '#D97706', subtextColor: '#71717A', cardBg: '#FFFFFF' },
  monochrome_portal: { canvasBg: '#0D0E11', galleryBg: '#121317', textColor: '#F5F5F7', accentColor: '#D4AF37', subtextColor: '#9CA3AF', cardBg: '#18191E' },
  editorial_canvas: { canvasBg: '#F4EFEA', galleryBg: '#FFFFFF', textColor: '#1C1917', accentColor: '#9B5F19', subtextColor: '#73614F', cardBg: '#FCFAF6' },
  faded_luxe: { canvasBg: '#FAF9F5', galleryBg: '#FFFFFF', textColor: '#18181B', accentColor: '#745840', subtextColor: '#71717A', cardBg: '#FFFFFF' },
  split_atelier: { canvasBg: '#F4EFEA', galleryBg: '#FFFFFF', textColor: '#1C1917', accentColor: '#9B5F19', subtextColor: '#73614F', cardBg: '#FCFAF6' },
  vintage_scrapbook: { canvasBg: '#FAF7F2', galleryBg: '#FFFFFF', textColor: '#18181B', accentColor: '#8B1E1E', subtextColor: '#71717A', cardBg: '#FFFFFF' },
  grand_maison: { canvasBg: '#540B13', galleryBg: '#FAF7F2', textColor: '#FAF7F2', accentColor: '#D4AF37', subtextColor: '#D6C7C7', cardBg: '#6B131D' },
  editorial_poster: { canvasBg: '#F2EFE9', galleryBg: '#FFFFFF', textColor: '#18181B', accentColor: '#745840', subtextColor: '#71717A', cardBg: '#FFFFFF' },
  postage_stamp: { canvasBg: '#42593F', galleryBg: '#FFFFFF', textColor: '#F5EFE2', accentColor: '#42593F', subtextColor: '#D8DFD4', cardBg: '#EFE7D6' },
  heirloom_stamp: { canvasBg: '#5A2D29', galleryBg: '#FFFFFF', textColor: '#F2EAE0', accentColor: '#5A2D29', subtextColor: '#D6C4BE', cardBg: '#F2EAE0' },
  envelope_keepsake: { canvasBg: '#1C1C1F', galleryBg: '#FFFFFF', textColor: '#272320', accentColor: '#52634F', subtextColor: '#71717A', cardBg: '#969B86' },
  royal_cameo: { canvasBg: '#DEDBD2', galleryBg: '#FFFFFF', textColor: '#2F2C27', accentColor: '#8C7A63', subtextColor: '#6B655B', cardBg: '#F4F2EC' },
  lucky_card: { canvasBg: '#1A2823', galleryBg: '#FFFFFF', textColor: '#F5EFE2', accentColor: '#7C1A1F', subtextColor: '#C9C2B6', cardBg: '#E6DDD0' },
  cinema_reveal: { canvasBg: '#FFFFFF', galleryBg: '#FFFFFF', textColor: '#FFFFFF', accentColor: '#FFFFFF', subtextColor: '#71717A', cardBg: '#FFFFFF' },
};

function isHexLight(hex?: string): boolean {
  if (!hex || !/^#[0-9A-Fa-f]{6}$/.test(hex)) return false;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 155;
}

const PAPER_NOISE_SVG =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 240 240' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.88' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='1'/%3E%3C/svg%3E\")";

const HEAVY_PAPER_NOISE_SVG =
  "url(\"data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.78' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3CfeComponentTransfer%3E%3CfeFuncR type='linear' slope='1.7' intercept='-0.35'/%3E%3CfeFuncG type='linear' slope='1.7' intercept='-0.35'/%3E%3CfeFuncB type='linear' slope='1.7' intercept='-0.35'/%3E%3C/feComponentTransfer%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)' opacity='1'/%3E%3C/svg%3E\")";

function HeirloomFloralSeal({ color, className }: { color: string; className?: string }) {
  return (
    <div
      className={className}
      aria-hidden="true"
      style={{
        backgroundColor: color,
        WebkitMaskImage: "url('/images/heirloom-floral-seal.png')",
        maskImage: "url('/images/heirloom-floral-seal.png')",
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
      }}
    />
  );
}

function HeirloomDove({ color, className }: { color: string; className?: string }) {
  return (
    <div
      className={className}
      aria-hidden="true"
      style={{
        backgroundColor: color,
        WebkitMaskImage: "url('/images/heirloom-dove.png')",
        maskImage: "url('/images/heirloom-dove.png')",
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
      }}
    />
  );
}

function StampFrame({
  stampColor,
  padding = 12,
  holeRadius = 4,
  step = 13,
  children,
}: {
  stampColor: string;
  padding?: number;
  holeRadius?: number;
  step?: number;
  children: React.ReactNode;
}) {
  const maskId = React.useId().replace(/:/g, '');
  const innerRef = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const totalPad = padding + holeRadius;

  React.useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      // Measure un-scaled offsetWidth/offsetHeight so CSS transforms (Desktop zoom / tilt) never distort perforations
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w > 0 && h > 0) setSize({ w, h });
      else if (r.width > 0 && r.height > 0) setSize({ w: Math.round(r.width), h: Math.round(r.height) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = size.w;
  const H = size.h;

  // Compute exact symmetric perforation positions so all 4 corners are solid crisp square teeth
  const holesX: number[] = [];
  if (W > step * 1.5) {
    const innerSpan = W - step * 1.2;
    const count = Math.max(2, Math.round(innerSpan / step));
    const actualStep = innerSpan / (count - 1);
    const startX = (W - innerSpan) / 2;
    for (let i = 0; i < count; i++) holesX.push(startX + i * actualStep);
  }

  const holesY: number[] = [];
  if (H > step * 1.5) {
    const innerSpan = H - step * 1.2;
    const count = Math.max(2, Math.round(innerSpan / step));
    const actualStep = innerSpan / (count - 1);
    const startY = (H - innerSpan) / 2;
    for (let i = 0; i < count; i++) holesY.push(startY + i * actualStep);
  }

  return (
    <div
      ref={innerRef}
      className="relative inline-block"
      style={{ padding: `${totalPad}px` }}
    >
      {W > 0 && H > 0 ? (
        <svg
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <defs>
            <mask id={`stamp-mask-${maskId}`}>
              <rect x="0" y="0" width={W} height={H} fill="white" />
              {holesX.map((cx, i) => (
                <React.Fragment key={`hx-${i}`}>
                  <circle cx={cx} cy={0} r={holeRadius} fill="black" />
                  <circle cx={cx} cy={H} r={holeRadius} fill="black" />
                </React.Fragment>
              ))}
              {holesY.map((cy, i) => (
                <React.Fragment key={`hy-${i}`}>
                  <circle cx={0} cy={cy} r={holeRadius} fill="black" />
                  <circle cx={W} cy={cy} r={holeRadius} fill="black" />
                </React.Fragment>
              ))}
            </mask>
          </defs>
          <rect
            x="0"
            y="0"
            width={W}
            height={H}
            fill={stampColor}
            mask={`url(#stamp-mask-${maskId})`}
          />
        </svg>
      ) : (
        <div className="absolute inset-0 pointer-events-none" style={{ backgroundColor: stampColor }} />
      )}
      <div className="relative z-10">{children}</div>
    </div>
  );
}

function DesktopScaledViewport({ children }: { children: React.ReactNode }) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.55);
  const DESKTOP_W = 1024;
  const DESKTOP_H = 620;

  useEffect(() => {
    const outer = outerRef.current;
    if (!outer) return;
    const update = () => {
      const w = outer.clientWidth;
      const nextScale = w > 0 ? Math.min(1, w / DESKTOP_W) : 0.55;
      setScale(nextScale);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(outer);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={outerRef} className="w-full overflow-hidden">
      <div
        className="relative overflow-hidden mx-auto"
        style={{ width: `${DESKTOP_W * scale}px`, height: `${Math.round(DESKTOP_H * scale)}px` }}
      >
        <div
          ref={innerRef}
          className="origin-top-left"
          style={{
            width: `${DESKTOP_W}px`,
            height: `${DESKTOP_H}px`,
            transform: `scale(${scale})`,
            overflowY: 'auto',
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

interface GalleryDesignStudioProps {
  gallery?: any;
  photos?: any[];
  isGlobalDefault?: boolean;
  isStandalonePage?: boolean;
  onSaveSuccess?: (savedDesign?: any) => void;
  onUpdateGallery?: (updated: any) => void;
}

export default function GalleryDesignStudio({
  gallery,
  photos = [],
  isGlobalDefault = false,
  isStandalonePage = false,
  onSaveSuccess,
  onUpdateGallery,
}: GalleryDesignStudioProps) {
  // Top 4 Tabs: Presets, Palette, Fonts, Layout
  const [activeTab, setActiveTab] = useState<'presets' | 'palette' | 'fonts' | 'layout'>('presets');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [mobileStudioPane, setMobileStudioPane] = useState<'controls' | 'preview'>('controls');
  const [paletteMode, setPaletteMode] = useState<'light' | 'dark'>('light');
  const [saving, setSaving] = useState(false);
  const [isCoverModalOpen, setIsCoverModalOpen] = useState(false);
  const [coverModalMode, setCoverModalMode] = useState<'desktop' | 'mobile'>('desktop');
  const [isUploadingCover, setIsUploadingCover] = useState(false);

  // Floating in-component toast state
  const [toastNotification, setToastNotification] = useState<{
    text: string;
    type: 'success' | 'error' | 'info' | 'loading';
  } | null>(null);

  const showToast = (text: string, type: 'success' | 'error' | 'info' | 'loading' = 'success', duration = 3500) => {
    setToastNotification({ text, type });
    if (type !== 'loading') {
      setTimeout(() => {
        setToastNotification((prev) => (prev?.text === text ? null : prev));
      }, duration);
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Initialize design configuration from gallery raw_payload or fallback
  const initialDesign: GalleryDesignConfig = useMemo(() => {
    const raw = gallery?.raw_payload?.design;
    if (raw) {
      let presetKey: PresetId = 'cinematic_hero';
      if ([
        'cinematic_hero',
        'editorial_canvas',
        'faded_luxe',
        'split_atelier',
        'monochrome_portal',
        'vintage_scrapbook',
        'grand_maison',
        'editorial_poster',
        'postage_stamp',
        'heirloom_stamp',
        'envelope_keepsake',
        'royal_cameo',
        'lucky_card',
        'cinema_reveal',
      ].includes(raw.preset)) {
        presetKey = raw.preset;
      } else if (raw.preset === 'cinematic_bleed' || raw.preset === 'torn_paper_edge' || raw.preset === 'flowing_silk_veil') {
        presetKey = 'cinematic_hero';
      } else if (raw.preset === 'haute_editorial') {
        presetKey = 'editorial_canvas';
      } else if (raw.preset === 'royal_medallion') {
        presetKey = 'faded_luxe';
      } else if (raw.preset === 'grand_diptych') {
        presetKey = 'split_atelier';
      }

      return {
        ...DEFAULT_DESIGN_CONFIG,
        ...raw,
        preset: presetKey,
        palette: {
          ...DEFAULT_DESIGN_CONFIG.palette,
          ...(raw.palette || {}),
        },
        typography: {
          ...DEFAULT_DESIGN_CONFIG.typography,
          ...(raw.typography || {}),
        },
        cover: {
          ...DEFAULT_DESIGN_CONFIG.cover,
          ...(raw.cover || {}),
        },
        layout: {
          ...DEFAULT_DESIGN_CONFIG.layout,
          ...(raw.layout || {}),
        },
      };
    }
    return DEFAULT_DESIGN_CONFIG;
  }, [gallery]);

  const [design, setDesign] = useState<GalleryDesignConfig>(initialDesign);

  // Per-preset palette isolation: changing palette on one preset never leaks to another preset
  const presetPalettesRef = useRef<Partial<Record<PresetId, GalleryDesignConfig['palette']>>>({
    [initialDesign.preset]: initialDesign.palette,
  });

  const handleSelectPreset = (nextPreset: PresetId) => {
    setDesign((prev) => {
      // Save current preset's palette before switching
      presetPalettesRef.current[prev.preset] = prev.palette;
      const nextPalette =
        presetPalettesRef.current[nextPreset] || PRESET_DEFAULT_PALETTES[nextPreset];
      return {
        ...prev,
        preset: nextPreset,
        palette: { ...nextPalette },
      };
    });
  };

  // Studio branding details
  const studioBranding = gallery?.studio_branding;
  const studioName = studioBranding?.studio_name || 'StudioCore';
  const studioLogo = studioBranding?.logo_url;
  const studioSubtitle =
    studioBranding?.subtitle ||
    studioBranding?.studio_subtitle ||
    studioBranding?.tagline ||
    'Fine Art Wedding Photography & Films';
  const coupleName = gallery?.title || 'Navnath & Priya';
  const eventDateFormatted = gallery?.event_date
    ? new Date(gallery.event_date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    : 'October 24, 2026';

  // Effective cover photo URL and positioning from hash
  const effectiveCoverPhoto = useMemo(() => {
    return (
      design.cover?.url ||
      gallery?.cover_url ||
      (photos.length > 0 ? photos[0].preview_url || photos[0].thumbnail_url : '')
    );
  }, [design.cover?.url, gallery?.cover_url, photos]);

  const coverPositioning = useMemo(() => {
    return parseCoverUrl(effectiveCoverPhoto);
  }, [effectiveCoverPhoto]);

  // Modal crop state
  const [modalDesktopCrop, setModalDesktopCrop] = useState<{ x: number; y: number; zoom: number }>({
    x: coverPositioning.desktop.x,
    y: coverPositioning.desktop.y,
    zoom: coverPositioning.desktop.zoom,
  });
  const [modalMobileCrop, setModalMobileCrop] = useState<{ x: number; y: number; zoom: number }>({
    x: coverPositioning.mobile.x,
    y: coverPositioning.mobile.y,
    zoom: coverPositioning.mobile.zoom,
  });

  // Keep modal crop synced with cover position
  useEffect(() => {
    setModalDesktopCrop({
      x: coverPositioning.desktop.x,
      y: coverPositioning.desktop.y,
      zoom: coverPositioning.desktop.zoom,
    });
    setModalMobileCrop({
      x: coverPositioning.mobile.x,
      y: coverPositioning.mobile.y,
      zoom: coverPositioning.mobile.zoom,
    });
  }, [coverPositioning]);

  // Real photos list to display in the live preview (20 photos for rich scroll simulation)
  const previewPhotos = useMemo(() => {
    if (photos && photos.length > 0) {
      const urls = photos.map((p) => p.preview_url || p.thumbnail_url || p.url).filter(Boolean);
      if (urls.length > 0) {
        if (urls.length >= 20) return urls.slice(0, 20);
        const repeated: string[] = [];
        while (repeated.length < 20) {
          for (const u of urls) {
            if (repeated.length < 20) repeated.push(u);
          }
        }
        return repeated;
      }
    }
    // High-resolution curated wedding photo collection (20 photos) for instant live layout simulation
    return [
      'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1511285560929-80b456fea0bc?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1520854221256-17451cc331bf?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1583939003579-730e3918a45a?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1532712938310-34cb3982ef74?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1519225421980-715cb0215aed?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1465495976277-4387d4b0b4c6?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1606800052052-a08af7148866?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1544077960-604201fe74bc?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1522673607200-164d1b6ce486?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1515934751635-c81c6bc9a2d8?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1537633552985-df8429e8048b?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1529636798458-92182e662485?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1524824267900-2fa9cbf7a506?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1587271407850-8d438ca9fdf2?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1591604466107-ec97de577aff?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1469371670807-013ccf25f16a?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1545232979-8bf68ee9b1af?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1508214751196-bcfd4ca60f91?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1519741497674-611481863552?auto=format&fit=crop&w=600&q=80',
    ];
  }, [photos]);

  // Update theme mode when palette changes
  useEffect(() => {
    const isDark = COLOR_PALETTES.find(
      (p) => p.canvasBg.toLowerCase() === design.palette.canvasBg.toLowerCase() && p.category === 'Dark Regal'
    );
    if (isDark) {
      setPaletteMode('dark');
    }
  }, [design.palette.canvasBg]);

  // Handle Cover Photo Upload (with WebP compression and direct back-end persistence)
  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const targetGalleryId = gallery?.id;
    if (!targetGalleryId && !isGlobalDefault) {
      showToast('Missing gallery identification', 'error');
      return;
    }

    setIsUploadingCover(true);
    showToast(
      isGlobalDefault ? 'Loading demo photo for preview...' : 'Uploading high-resolution cover photo...',
      'loading'
    );

    try {
      const compressedFile = await compressCoverImageToKB(file, { maxWidth: 1600, quality: 0.82 });

      // Global Defaults mode: local temporary demo preview only (never uploaded to server/storage)
      if (isGlobalDefault) {
        const localBlobUrl = URL.createObjectURL(compressedFile);
        const compositeUrl = buildCoverUrl(localBlobUrl, { x: 50, y: 25, zoom: 100 }, { x: 50, y: 25, zoom: 100 });
        setDesign((prev) => ({
          ...prev,
          cover: {
            ...(prev.cover || { overlayOpacity: 45, focalPoint: { x: 50, y: 25 } }),
            url: compositeUrl,
          },
        }));
        showToast('Demo photo loaded! Temporary preview only — not saved to storage.', 'success');
        return;
      }

      const filename = `cover_${Date.now()}_${compressedFile.name.replace(/[^a-zA-Z0-9.-]/g, '_')}`;

      // 1. Request upload authorization URL (accepts both galleryId and gallery_id)
      const upRes = await fetch('/api/gallery/upload-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          galleryId: targetGalleryId || 'global-default',
          filename,
          originalType: compressedFile.type || 'image/webp',
          size_bytes: compressedFile.size,
        }),
      });

      const upJson = await upRes.json();
      if (!upJson.success || !upJson.upload_url) {
        throw new Error(upJson.error || 'Failed to obtain upload authorization');
      }

      // 2. Upload lightweight KB-size WebP directly to Cloudflare R2 / Backblaze B2
      const putRes = await fetch(upJson.upload_url, {
        method: 'PUT',
        headers: { 'Content-Type': compressedFile.type || 'image/webp' },
        body: compressedFile,
      });

      if (!putRes.ok) {
        throw new Error('Failed to upload file to cloud storage');
      }

      const newCoverUrl = upJson.public_url || `/api/gallery/image?key=${encodeURIComponent(upJson.file_key)}`;

      // 3. Update local state with default center focal point
      const compositeUrl = buildCoverUrl(newCoverUrl, { x: 50, y: 25, zoom: 100 }, { x: 50, y: 25, zoom: 100 });

      setDesign((prev) => ({
        ...prev,
        cover: {
          ...(prev.cover || { overlayOpacity: 45, focalPoint: { x: 50, y: 25 } }),
          url: compositeUrl,
        },
      }));

      // 4. Update backend immediately
      if (targetGalleryId) {
        await fetch('/api/gallery/events', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: targetGalleryId,
            cover_url: compositeUrl,
          }),
        });
        if (onUpdateGallery) {
          onUpdateGallery({ ...gallery, cover_url: compositeUrl });
        }
      }

      showToast('HD cover photo uploaded & ready!', 'success');
    } catch (err: any) {
      console.error('Cover upload error:', err);
      showToast(`Cover upload failed: ${err.message}`, 'error');
    } finally {
      setIsUploadingCover(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Save Focal Point & Zoom from Customizer Modal
  const handleSaveModalFocalSettings = async () => {
    if (!effectiveCoverPhoto) return;

    const compositeUrl = buildCoverUrl(coverPositioning.url, modalDesktopCrop, modalMobileCrop);

    setDesign((prev) => ({
      ...prev,
      cover: {
        ...(prev.cover || { overlayOpacity: 45, focalPoint: { x: 50, y: 50 } }),
        url: compositeUrl,
        focalPoint: { x: modalDesktopCrop.x, y: modalDesktopCrop.y },
      },
    }));

    if (gallery?.id) {
      try {
        await fetch('/api/gallery/events', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: gallery.id,
            cover_url: compositeUrl,
          }),
        });
        if (onUpdateGallery) {
          onUpdateGallery({ ...gallery, cover_url: compositeUrl });
        }
      } catch (_) {}
    }

    setIsCoverModalOpen(false);
    showToast('Focal position & crop applied!', 'success');
  };

  // Save & Publish Handler (Dual-Mode: Global Default or Event-Specific)
  const handleSaveAndPublish = async () => {
    setSaving(true);
    showToast(
      isGlobalDefault ? 'Saving global studio gallery design...' : 'Saving event gallery visual presentation...',
      'loading'
    );

    try {
      if (isGlobalDefault) {
        // Never persist temporary demo blob URLs to backend storage/database
        const safeDesign = {
          ...design,
          cover: design.cover?.url?.startsWith('blob:')
            ? { ...design.cover, url: '' }
            : design.cover,
        };
        const res = await fetch('/api/gallery/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspace_id: gallery?.workspace_id || undefined,
            settings: {
              gallery_design: safeDesign,
            },
          }),
        });

        const json = await res.json();
        if (!json.success) throw new Error(json.error || 'Failed to save global design');
        if (onSaveSuccess) onSaveSuccess(safeDesign);
        showToast('Default gallery design saved for all events!', 'success');
      } else {
        if (!gallery?.id) throw new Error('Missing Gallery ID');

        const res = await fetch('/api/gallery/events', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: gallery.id,
            raw_payload: {
              ...(gallery?.raw_payload || {}),
              design,
            },
            cover_url: design.cover?.url || gallery?.cover_url,
          }),
        });

        const json = await res.json();
        if (!json.success) throw new Error(json.error || 'Failed to save event design');

        if (onUpdateGallery) {
          onUpdateGallery({
            ...gallery,
            raw_payload: {
              ...(gallery?.raw_payload || {}),
              design,
            },
            cover_url: design.cover?.url || gallery?.cover_url,
          });
        }
        showToast('Gallery visual presentation saved & published!', 'success');
      }

      if (onSaveSuccess) onSaveSuccess();
    } catch (err: any) {
      console.error('Save design error:', err);
      showToast(`Save Error: ${err.message}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  // Open live client gallery in new tab with instant auto-save & bypass pin/gate
  const handleOpenLivePreview = async () => {
    const target = gallery?.slug || gallery?.id;
    if (!target) {
      showToast('Please save the gallery to generate a public link.', 'info');
      return;
    }

    const resolvedGalleryBg =
      design.palette.galleryBg || (isHexLight(design.palette.canvasBg) ? '#FFFFFF' : '#121317');
    const resolvedGalleryText = isHexLight(resolvedGalleryBg)
      ? (isHexLight(design.palette.textColor) ? '#18181B' : design.palette.textColor)
      : (isHexLight(design.palette.textColor) ? design.palette.textColor : '#F5F5F7');

    // Open a blank tab immediately to avoid popup blocker after async await
    const previewWindow = typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null;
    if (previewWindow) {
      try {
        previewWindow.document.title = 'Opening Live Preview...';
        previewWindow.document.body.innerHTML = `
          <div style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;background:#FAF9F5;color:#18181B;">
            <div style="text-align:center;">
              <div style="width:40px;height:40px;border:3px solid #D97706;border-top-color:transparent;border-radius:50%;margin:0 auto 16px;animation:spin 1s linear infinite;"></div>
              <p style="font-size:16px;font-weight:bold;margin:0 0 6px;">Saving latest design changes...</p>
              <p style="font-size:12px;color:#71717A;margin:0;">Launching direct live preview...</p>
            </div>
            <style>@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }</style>
          </div>
        `;
      } catch (_) {}
    }

    try {
      // Auto-save and publish on the fly
      await handleSaveAndPublish();

      const previewUrl = `/g/${target}?preview=true`;
      if (previewWindow) {
        previewWindow.location.href = previewUrl;
      } else {
        window.open(previewUrl, '_blank');
      }
    } catch (err: any) {
      if (previewWindow) previewWindow.close();
      showToast(`Preview Error: ${err.message}`, 'error');
    }
  };

  return (
    <div className="w-full bg-[#FAF9F5] text-zinc-900 select-none rounded-3xl">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleCoverUpload}
        accept="image/*"
        className="hidden"
      />

      {/* ── TOP HEADER ACTION BAR ── */}
      <div className="border-b border-[#E7E2D8] bg-white px-6 py-4 flex flex-wrap items-center justify-between gap-4 sticky top-0 z-30 shadow-2xs rounded-t-3xl">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-2xl bg-amber-500/10 text-amber-700 flex items-center justify-center font-bold">
            <Palette className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm sm:text-base font-black text-zinc-900 tracking-tight">
                {isGlobalDefault ? 'Global Gallery Design & Defaults' : `${coupleName} Design Studio`}
              </h1>
              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold uppercase tracking-wider">
                {isGlobalDefault ? 'Studio Default' : 'Event Customizer'}
              </span>
            </div>
            <p className="text-xs text-zinc-500 font-medium hidden sm:block">
              {isGlobalDefault
                ? 'Sets default visual cover layout, color palette & typography for all upcoming events.'
                : 'Custom visual identity, layout & fonts tailored specifically for this wedding.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {!isGlobalDefault && gallery?.slug && (
            <button
              type="button"
              onClick={handleOpenLivePreview}
              className="px-4 py-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-800 text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 text-zinc-600" />
              <span>Preview Live</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSaveAndPublish}
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white text-xs font-black shadow-md shadow-amber-600/20 flex items-center gap-2 transition-all active:scale-98 cursor-pointer disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{isGlobalDefault ? 'Save Studio Defaults' : 'Save & Publish'}</span>
          </button>
        </div>
      </div>

      {/* ── 2-COLUMN MAIN STUDIO WORKSPACE ── */}
      <div className="max-w-[1720px] mx-auto p-3 sm:p-5 lg:p-8 rounded-b-3xl">
        {/* Mobile / Tablet Pane Switcher (hidden on Desktop lg+) */}
        <div className="lg:hidden grid grid-cols-2 p-1 bg-[#F4F1EA] rounded-2xl border border-[#E7E2D8] gap-1 mb-4">
          <button
            type="button"
            onClick={() => setMobileStudioPane('controls')}
            className={`py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${
              mobileStudioPane === 'controls'
                ? 'bg-white text-zinc-950 shadow-sm border border-black/5'
                : 'text-zinc-500'
            }`}
          >
            <Palette className="w-3.5 h-3.5 text-amber-600" />
            <span>Customize</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileStudioPane('preview')}
            className={`py-2 rounded-xl text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${
              mobileStudioPane === 'preview'
                ? 'bg-white text-zinc-950 shadow-sm border border-black/5'
                : 'text-zinc-500'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5 text-amber-600" />
            <span>Live Preview</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-start">
          
          {/* ═════════════════════════════════════════════════════════════
              LEFT COLUMN: DESIGN CONTROLS (INDEPENDENT SCROLL)
          ═════════════════════════════════════════════════════════════ */}
          <div className={`${mobileStudioPane === 'controls' ? 'block' : 'hidden lg:block'} lg:col-span-6 xl:col-span-5 lg:sticky lg:top-[96px] lg:self-start lg:overflow-y-auto lg:max-h-[calc(100vh-130px)] lg:pr-2 space-y-5 scrollbar-thin`}>
            
            {/* 4 Main Tabs: Presets, Palette, Fonts, Layout (Sticky / Frozen while scrolling below) */}
            <div className="sticky top-0 z-20 -mt-1 pt-1 pb-2 bg-[#FAF9F5]">
              <div className="grid grid-cols-4 p-1.5 bg-[#F4F1EA] rounded-2xl border border-[#E7E2D8] gap-1 shadow-2xs">
              <button
                type="button"
                onClick={() => setActiveTab('presets')}
                className={`py-2 px-1.5 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'presets'
                    ? 'bg-white text-zinc-950 shadow-sm border border-black/5'
                    : 'text-zinc-500 hover:text-zinc-800'
                }`}
              >
                <Layout className="w-3.5 h-3.5 text-amber-600" />
                <span>Presets</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('palette')}
                className={`py-2 px-1.5 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'palette'
                    ? 'bg-white text-zinc-950 shadow-sm border border-black/5'
                    : 'text-zinc-500 hover:text-zinc-800'
                }`}
              >
                <Palette className="w-3.5 h-3.5 text-amber-600" />
                <span>Palette</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('fonts')}
                className={`py-2 px-1.5 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'fonts'
                    ? 'bg-white text-zinc-950 shadow-sm border border-black/5'
                    : 'text-zinc-500 hover:text-zinc-800'
                }`}
              >
                <Type className="w-3.5 h-3.5 text-amber-600" />
                <span>Fonts</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('layout')}
                className={`py-2 px-1.5 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'layout'
                    ? 'bg-white text-zinc-950 shadow-sm border border-black/5'
                    : 'text-zinc-500 hover:text-zinc-800'
                }`}
              >
                <Grid className="w-3.5 h-3.5 text-amber-600" />
                <span>Layout</span>
              </button>
              </div>
            </div>

            {/* ─────────────────────────────────────────────────────────
                TAB 1: 4 HANDCRAFTED PRESETS
            ───────────────────────────────────────────────────────── */}
            {activeTab === 'presets' && (
              <div className="space-y-6">
                
                {/* Cover Photo Status & Event Cover Customizer Card (Compact) */}
                <div className="p-3 sm:p-3.5 rounded-2xl bg-white border border-[#E7E2D8] shadow-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-amber-600" />
                      <span className="text-[11px] font-bold text-zinc-900">
                        {isGlobalDefault ? 'Demo Cover Photograph' : 'Event Cover Photograph'}
                      </span>
                    </div>
                    {isGlobalDefault ? (
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[9px] font-bold">
                        For Demo
                      </span>
                    ) : coverPositioning.url ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[9px] font-bold">
                        Focal Set
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[9px] font-bold">
                        No Cover Set
                      </span>
                    )}
                  </div>

                  {coverPositioning.url ? (
                    <div className="flex items-center gap-3 p-2 bg-[#FAF9F5] rounded-xl border border-[#E7E2D8]">
                      <div
                        onClick={() => setIsCoverModalOpen(true)}
                        className="w-20 h-14 rounded-lg overflow-hidden bg-zinc-900 shrink-0 cursor-pointer relative group"
                        title="Click to open Event Cover Customizer"
                      >
                        <img
                          src={coverPositioning.url}
                          alt="Cover"
                          className="w-full h-full object-cover"
                          style={{
                            objectPosition: `${coverPositioning.desktop.x}% ${coverPositioning.desktop.y}%`,
                          }}
                        />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                          <Crosshair className="w-4 h-4" />
                        </div>
                      </div>
                      <div className="flex-1 min-w-0 text-left">
                        <span className="text-xs font-bold text-zinc-800 truncate block">Active HD Cover</span>
                        <span className="text-[10px] text-zinc-400">
                          Desktop focal: {coverPositioning.desktop.x}%, {coverPositioning.desktop.y}%
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsCoverModalOpen(true)}
                        className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        <span>Customize Focal &amp; Crop</span>
                      </button>
                    </div>
                  ) : (
                    <div
                      onClick={() => setIsCoverModalOpen(true)}
                      className="border border-dashed border-amber-300 hover:border-amber-500 rounded-xl px-3 py-2.5 bg-amber-50/40 hover:bg-amber-50/70 transition-all cursor-pointer flex items-center gap-3"
                    >
                      <div className="w-8 h-8 rounded-full bg-amber-500/20 text-amber-700 flex items-center justify-center shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0 text-left">
                        <p className="text-[11px] font-bold text-amber-950 truncate">
                          {isGlobalDefault
                            ? 'Upload Photo to Test Preview (For Demo Only)'
                            : 'Upload & Customize Event Cover Photo'}
                        </p>
                        <p className="text-[9.5px] text-amber-700/80 leading-tight">
                          {isGlobalDefault
                            ? 'Temporary local preview only — not saved to backend storage.'
                            : 'Adjust focal centers & zoom for Desktop and Mobile'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Presets List Header */}
                <div className="space-y-1">
                  <h2 className="text-sm font-black text-zinc-900">Cover Hero Layout Presets</h2>
                  <p className="text-xs text-zinc-500">
                    Select how the opening cover and couple introduction appears when guests open the gallery.
                  </p>
                </div>

                {/* Presets Cards (Compact 2-col on mobile/desktop; Cinematic Hero & Monochrome Portal hidden) */}
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                  {PRESETS.filter(
                    (preset) => preset.id !== 'cinematic_hero' && preset.id !== 'monochrome_portal'
                  ).map((preset) => {
                    const isSelected = design.preset === preset.id;
                    const presetThumbUrl = coverPositioning.url || DEMO_COUPLE_COVER;
                    const thumbFocalX = coverPositioning.url ? coverPositioning.desktop.x : 50;
                    const thumbFocalY = coverPositioning.url ? coverPositioning.desktop.y : 22;

                    return (
                      <div
                        key={preset.id}
                        onClick={() => handleSelectPreset(preset.id)}
                        className={`p-2.5 rounded-2xl border-2 transition-all cursor-pointer relative flex flex-col justify-between space-y-2 ${
                          isSelected
                            ? 'border-amber-600 bg-amber-50/30 shadow-md ring-2 ring-amber-600/20'
                            : 'border-[#E7E2D8] bg-white hover:border-zinc-400'
                        }`}
                      >
                        {/* Mini Visual Diagram Representation */}
                        <div className="w-full h-24 sm:h-28 rounded-xl bg-zinc-950 overflow-hidden relative flex flex-col justify-between p-2 text-white">
                          <img
                            src={presetThumbUrl}
                            alt={preset.name}
                            className={`absolute inset-0 w-full h-full object-cover transition-opacity ${
                              preset.id === 'faded_luxe' ? 'opacity-70 filter brightness-105' : 'opacity-85'
                            }`}
                            style={{
                              objectPosition: `${thumbFocalX}% ${thumbFocalY}%`,
                            }}
                          />
                          {preset.id === 'cinematic_hero' && (
                            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/10 pointer-events-none" />
                          )}

                          {/* Center / Layout Representation */}
                          {preset.id === 'cinematic_hero' && (
                            <div className="relative z-10 text-center pb-1 space-y-0.5 mt-auto">
                              <span className="text-[7px] uppercase font-mono tracking-widest text-amber-300 block">
                                GALLERY BY
                              </span>
                              <div className="text-[11px] font-serif font-normal capitalize drop-shadow-sm">{coupleName}</div>
                              <span className="text-[7px] font-mono opacity-80 block">{eventDateFormatted}</span>
                            </div>
                          )}

                          {preset.id === 'editorial_canvas' && (
                            <div className="absolute inset-0 bg-[#F4EFEA] text-zinc-900 p-2 flex flex-col items-center justify-between">
                              <span className="text-[6px] font-mono uppercase tracking-widest opacity-60">TERRE VERDE</span>
                              <div className="text-[10px] font-serif tracking-[0.2em] uppercase font-bold">{coupleName}</div>
                              <div className="w-12 h-16 rounded-xs bg-zinc-800 overflow-hidden shadow-xs">
                                <img
                                  src={presetThumbUrl}
                                  alt=""
                                  className="w-full h-full object-cover"
                                  style={{
                                    objectPosition: `${thumbFocalX}% ${thumbFocalY}%`,
                                  }}
                                />
                              </div>
                              <span className="text-[6px] font-mono opacity-50">{eventDateFormatted}</span>
                            </div>
                          )}

                          {preset.id === 'faded_luxe' && (
                            <div className="absolute inset-0 bg-gradient-to-t from-white via-white/75 to-white/10 flex flex-col justify-end p-2 text-zinc-900">
                              <div className="space-y-0.5 text-center">
                                <span className="text-[5.5px] font-mono uppercase tracking-widest text-zinc-600 block">
                                  GALLERY BY
                                </span>
                                <div className="text-[8.5px] font-serif font-bold uppercase leading-tight truncate">{coupleName}</div>
                                <span className="text-[5.5px] font-mono text-zinc-500 block">{eventDateFormatted}</span>
                              </div>
                            </div>
                          )}

                          {preset.id === 'split_atelier' && (
                            <div className="absolute inset-0 grid grid-cols-2 bg-[#F4EFEA] text-zinc-900">
                              <div className="p-2 flex flex-col justify-center space-y-0.5">
                                <span className="text-[5px] font-mono uppercase tracking-widest opacity-60">
                                  GALLERY BY
                                </span>
                                <div className="text-[9px] font-serif font-bold uppercase leading-tight">{coupleName}</div>
                                <span className="text-[5px] font-mono opacity-50">{eventDateFormatted}</span>
                              </div>
                              <div className="bg-zinc-800 overflow-hidden">
                                <img
                                  src={presetThumbUrl}
                                  alt=""
                                  className="w-full h-full object-cover"
                                  style={{
                                    objectPosition: `${thumbFocalX}% ${thumbFocalY}%`,
                                  }}
                                />
                              </div>
                            </div>
                          )}

                          {preset.id === 'monochrome_portal' && (
                            <div className="absolute inset-0 bg-zinc-950 flex flex-col items-center justify-between p-1.5">
                              <img
                                src={presetThumbUrl}
                                alt=""
                                className="absolute inset-0 w-full h-full object-cover filter grayscale contrast-125 brightness-50"
                                style={{
                                  objectPosition: `${thumbFocalX}% ${thumbFocalY}%`,
                                }}
                              />
                              <span className="relative z-10 text-[6px] font-mono uppercase tracking-widest text-white/80">✦ {studioName.slice(0, 8)} ✦</span>
                              <div className="w-14 h-18 rounded-t-full rounded-b-xs border border-white/50 overflow-hidden shadow-lg relative z-10 bg-zinc-900">
                                <img
                                  src={presetThumbUrl}
                                  alt=""
                                  className="w-full h-full object-cover"
                                  style={{
                                    objectPosition: `${thumbFocalX}% ${thumbFocalY}%`,
                                  }}
                                />
                              </div>
                              <span className="relative z-10 text-[7px] font-serif text-white capitalize font-semibold drop-shadow-sm">{coupleName}</span>
                            </div>
                          )}

                          {preset.id === 'vintage_scrapbook' && (
                            <div
                              className="absolute inset-0 p-2 flex flex-col justify-between overflow-hidden transition-colors duration-300"
                              style={{
                                backgroundColor: isSelected ? design.palette.canvasBg : '#FAF7F2',
                                color: isSelected ? design.palette.textColor : '#18181B',
                              }}
                            >
                              <div className="flex justify-end items-start">
                                <div className="text-right">
                                  <span className="text-[5px] font-mono block opacity-50">OUR</span>
                                  <span
                                    className="text-[7px] font-serif italic leading-none block"
                                    style={{ color: isSelected ? design.palette.accentColor : '#8B1E1E' }}
                                  >
                                    Forever
                                  </span>
                                </div>
                              </div>
                              <div className="flex items-center justify-between gap-1 my-auto">
                                <div className="text-[5px] opacity-75 font-serif leading-tight max-w-[40px]">
                                  <span>Timeless vows</span>
                                  <div
                                    className="mt-1 px-1 py-0.5 rounded-full border text-[5px] font-mono inline-block font-semibold"
                                    style={{
                                      borderColor: isSelected ? design.palette.accentColor : '#8B1E1E',
                                      color: isSelected ? design.palette.accentColor : '#8B1E1E',
                                    }}
                                  >
                                    {eventDateFormatted.slice(0, 6)}
                                  </div>
                                </div>
                                <div className="relative w-14 h-18 bg-white p-1 pb-2 shadow-md rotate-3 border border-stone-200/60 shrink-0">
                                  <div className="absolute -top-1 left-1 w-5 h-1.5 bg-amber-100/90 -rotate-12 border-t border-amber-200/50" />
                                  <div className="w-full h-full bg-stone-900 overflow-hidden">
                                    <img
                                      src={presetThumbUrl}
                                      alt=""
                                      className="w-full h-full object-cover"
                                      style={{
                                        objectPosition: `${thumbFocalX}% ${thumbFocalY}%`,
                                      }}
                                    />
                                  </div>
                                </div>
                              </div>
                              <span className="text-[5px] font-mono text-center opacity-60 truncate">{coupleName}</span>
                            </div>
                          )}

                          {preset.id === 'grand_maison' && (
                            <div className="absolute inset-0 bg-[#540B13] p-1.5 flex flex-col items-center justify-between overflow-hidden text-white">
                              <div className="h-1" />
                              <div className="relative my-auto flex items-center justify-center w-full">
                                <span className="text-[5px] opacity-60 tracking-widest uppercase mr-1">fine art •</span>
                                <div className="w-12 h-16 bg-stone-900 overflow-hidden border border-white/20 shrink-0">
                                  <img
                                    src={presetThumbUrl}
                                    alt=""
                                    className="w-full h-full object-cover"
                                    style={{
                                      objectPosition: `${thumbFocalX}% ${thumbFocalY}%`,
                                    }}
                                  />
                                </div>
                                <span className="text-[5px] opacity-60 tracking-widest uppercase ml-1">• cinema</span>
                              </div>
                              <div className="w-full text-center relative z-10 -mt-2">
                                <div className="text-[8px] font-serif uppercase tracking-[0.1em] font-light truncate drop-shadow-md">{coupleName}</div>
                                <span className="text-[5px] font-mono opacity-60">{eventDateFormatted}</span>
                              </div>
                            </div>
                          )}

                          {preset.id === 'editorial_poster' && (() => {
                            const parts = coupleName.split(/\s*(?:&|and|\+)\s*/i).filter(Boolean);
                            const initA = (parts[0] || coupleName || 'A').charAt(0).toUpperCase();
                            const initB = (parts[1] || coupleName.slice(1) || 'B').charAt(0).toUpperCase();
                            return (
                              <div
                                className="absolute inset-0 p-1.5 flex flex-col justify-between items-center overflow-hidden"
                                style={{
                                  backgroundColor: isSelected ? (design.palette.canvasBg || '#F2EFE9') : '#F2EFE9',
                                  color: isSelected ? (design.palette.textColor || '#18181B') : '#18181B',
                                }}
                              >
                                <div className="w-full flex items-center justify-between text-[3.5px] font-mono uppercase tracking-[0.14em] opacity-70 px-0.5">
                                  <span>Wedding</span>
                                  <span className="font-serif italic text-[5.5px] leading-none tracking-[-0.12em] opacity-100">{initA}{initB}</span>
                                  <span>Archive</span>
                                </div>
                                <div className="text-center leading-none w-full px-0.5">
                                  <div
                                    className="text-[7.5px] uppercase tracking-[0.06em] font-normal truncate"
                                    style={{ fontFamily: design.typography.headingFont }}
                                  >
                                    {coupleName}
                                  </div>
                                  <span className="text-[3.5px] font-mono uppercase tracking-[0.35em] opacity-65 block mt-0.5">Gallery</span>
                                </div>
                                <div className="w-11 h-14 overflow-hidden bg-stone-200 shrink-0 my-0.5">
                                  <img
                                    src={presetThumbUrl}
                                    alt=""
                                    className="w-full h-full object-cover"
                                    style={{ objectPosition: `${thumbFocalX}% ${thumbFocalY}%` }}
                                  />
                                </div>
                                <div className="text-center w-full space-y-0.5">
                                  <div className="text-[4.5px] font-serif italic opacity-80">relive the way it felt.</div>
                                  <div className="border-t border-current/20 pt-0.5 flex items-center justify-between text-[3px] font-mono uppercase tracking-wider opacity-60 px-0.5">
                                    <span className="truncate max-w-[38px]">{studioName}</span>
                                    <span>{eventDateFormatted}</span>
                                  </div>
                                </div>
                              </div>
                            );
                          })()}

                          {preset.id === 'postage_stamp' && (() => {
                            const isCustom = isSelected && design.palette.canvasBg && design.palette.canvasBg !== '#FAF9F5';
                            const stampBg = isCustom ? design.palette.canvasBg : '#42593F';
                            const stampText = isCustom ? design.palette.textColor : '#F5EFE2';
                            const stampBorderColor = isCustom ? (design.palette.cardBg || '#EFE7D6') : '#EFE7D6';
                            const yearLabel = eventDateFormatted.match(/\d{4}/)?.[0] || '2026';
                            return (
                              <div
                                className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 overflow-hidden p-2"
                                style={{ backgroundColor: stampBg, color: stampText }}
                              >
                                <div
                                  className="absolute inset-0 opacity-20 mix-blend-overlay pointer-events-none"
                                  style={{ backgroundImage: PAPER_NOISE_SVG, backgroundSize: '140px 140px' }}
                                />
                                <div className="relative z-10 drop-shadow-md">
                                  <StampFrame stampColor={stampBorderColor} padding={3} holeRadius={1.8} step={6}>
                                    <div className="relative w-12 h-16 overflow-hidden bg-stone-800">
                                      <img
                                        src={presetThumbUrl}
                                        alt=""
                                        className="w-full h-full object-cover"
                                        style={{ objectPosition: `${thumbFocalX}% ${thumbFocalY}%` }}
                                      />
                                      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/20" />
                                      <div className="absolute top-0.5 left-1 right-1 flex items-center justify-between text-[3.5px] font-serif text-white/95">
                                        <span>{yearLabel}</span>
                                        <span className="uppercase tracking-wider">Wedding</span>
                                      </div>
                                      <div
                                        className="absolute bottom-0.5 left-1 right-1 text-[5px] text-white leading-tight font-serif drop-shadow-xs truncate"
                                        style={{ fontFamily: design.typography.headingFont }}
                                      >
                                        {coupleName}
                                      </div>
                                    </div>
                                  </StampFrame>
                                </div>
                                <div className="relative z-10 text-center leading-tight">
                                  <span className="text-[4px] font-serif italic opacity-85 block">gallery by</span>
                                  <span className="text-[4.5px] font-serif block truncate max-w-[90px]">{studioName}</span>
                                </div>
                              </div>
                            );
                          })()}

                          {preset.id === 'heirloom_stamp' && (() => {
                            const isCustom = isSelected && design.palette.canvasBg && design.palette.canvasBg !== '#FAF9F5';
                            const hBg = isCustom ? design.palette.canvasBg : '#5A2D29';
                            const lightBg = isHexLight(hBg);
                            const hText = isCustom
                              ? design.palette.textColor
                              : '#F2EAE0';
                            const hVectorColor = lightBg
                              ? (design.palette.accentColor && !isHexLight(design.palette.accentColor)
                                  ? design.palette.accentColor
                                  : (design.palette.textColor || '#3A2B1D'))
                              : (isCustom && design.palette.cardBg && design.palette.cardBg !== '#FFFFFF' && isHexLight(design.palette.cardBg)
                                  ? design.palette.cardBg
                                  : '#F2EAE0');
                            const hStampColor = lightBg
                              ? (design.palette.accentColor && !isHexLight(design.palette.accentColor)
                                  ? design.palette.accentColor
                                  : (design.palette.textColor || '#3A2B1D'))
                              : (isCustom && design.palette.cardBg && design.palette.cardBg !== '#FFFFFF'
                                  ? design.palette.cardBg
                                  : '#F2EAE0');
                            const tParts = coupleName.split(/\s*(?:&|and|\+)\s*/i).filter(Boolean);
                            const tFirst = tParts.length >= 2 ? tParts[0].trim() : coupleName;
                            const tSecond = tParts.length >= 2 ? tParts.slice(1).join(' ').trim() : '';
                            return (
                              <div
                                className="absolute inset-0 p-2 flex flex-col justify-between overflow-hidden"
                                style={{ backgroundColor: hBg, color: hText }}
                              >
                                {/* Heavy Paper Noise matching live preview */}
                                <div
                                  className="absolute inset-0 opacity-55 mix-blend-overlay pointer-events-none"
                                  style={{ backgroundImage: HEAVY_PAPER_NOISE_SVG, backgroundSize: '120px 120px' }}
                                />
                                <div
                                  className="absolute inset-0 opacity-24 mix-blend-soft-light pointer-events-none"
                                  style={{ backgroundImage: PAPER_NOISE_SVG, backgroundSize: '160px 160px' }}
                                />
                                {/* Top "&" */}
                                <div className="relative z-10 text-center leading-none">
                                  <span
                                    className="text-[10px] italic opacity-95"
                                    style={{ fontFamily: design.typography.headingFont }}
                                  >
                                    {tSecond ? '&' : coupleName}
                                  </span>
                                </div>
                                {/* Center: Left Name + Tilted Stamp + Exact Floral Seal + Right Name */}
                                <div className="relative z-10 flex items-center justify-center my-auto gap-1.5">
                                  {tSecond && (
                                    <span
                                      className="text-[6.5px] font-normal tracking-[0.04em] truncate max-w-[38px] text-right"
                                      style={{ fontFamily: design.typography.headingFont }}
                                    >
                                      {tFirst}
                                    </span>
                                  )}
                                  <div className="relative flex items-center justify-center shrink-0">
                                    <div className="-rotate-12 drop-shadow-md relative z-10">
                                      <StampFrame stampColor={hStampColor} padding={2.5} holeRadius={1.6} step={5.5}>
                                        <div className="w-9 h-12 overflow-hidden bg-zinc-900">
                                          <img
                                            src={presetThumbUrl}
                                            alt=""
                                            className="w-full h-full object-cover grayscale contrast-115"
                                            style={{ objectPosition: `${thumbFocalX}% ${thumbFocalY}%` }}
                                          />
                                        </div>
                                      </StampFrame>
                                    </div>
                                    <HeirloomFloralSeal
                                      color={hStampColor}
                                      className="w-8 h-8 -ml-3 relative z-20 pointer-events-none shrink-0"
                                    />
                                  </div>
                                  {tSecond && (
                                    <span
                                      className="text-[6.5px] font-normal tracking-[0.04em] truncate max-w-[38px] text-left"
                                      style={{ fontFamily: design.typography.headingFont }}
                                    >
                                      {tSecond}
                                    </span>
                                  )}
                                </div>
                                {/* Bottom Dove + Signature */}
                                <div className="relative z-10 flex items-center justify-between text-[3.5px] font-mono uppercase tracking-wider opacity-85">
                                  <div className="flex items-center gap-1 min-w-0">
                                    <HeirloomDove color={hStampColor} className="w-4 h-3 shrink-0 pointer-events-none" />
                                    <span className="truncate max-w-[55px]">{studioName}</span>
                                  </div>
                                  <span className="px-1.5 py-0.5 rounded-full border border-current/60 leading-none shrink-0">→</span>
                                </div>
                              </div>
                            );
                          })()}

                          {preset.id === 'envelope_keepsake' && (() => {
                            const envCol = isSelected && design.palette.cardBg && design.palette.cardBg !== '#FFFFFF'
                              ? design.palette.cardBg
                              : '#969B86';
                            const envTxt = isSelected && isHexLight(envCol) ? design.palette.textColor : '#F7F3EC';
                            return (
                              <div className="absolute inset-0 bg-zinc-900 overflow-hidden flex flex-col items-center justify-center">
                                <img
                                  src={presetThumbUrl}
                                  alt=""
                                  className="absolute inset-0 w-full h-full object-cover grayscale blur-[1.5px] opacity-80 scale-110"
                                  style={{ objectPosition: `${thumbFocalX}% ${thumbFocalY}%` }}
                                />
                                <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-black/10 to-black/45 pointer-events-none" />
                                <div className="relative z-10 w-[86px] h-[56px] mt-3 drop-shadow-lg">
                                  {/* Open Rounded Euro-Flap with Calla-Lily Inner Liner */}
                                  <div
                                    className="absolute left-0 right-0 -top-[42px] h-[42px]"
                                    style={{
                                      backgroundColor: envCol,
                                      clipPath: 'polygon(0% 100%, 4% 88%, 45% 28%, 50% 24%, 55% 28%, 96% 88%, 100% 100%)',
                                    }}
                                  >
                                    <div
                                      className="absolute inset-0 overflow-hidden"
                                      style={{
                                        clipPath: 'polygon(6% 100%, 10% 87%, 46% 35%, 50% 31%, 54% 35%, 90% 87%, 94% 100%)',
                                      }}
                                    >
                                      <img
                                        src="/images/envelope-lily-liner.jpg"
                                        alt=""
                                        className="w-full h-full object-cover object-center"
                                      />
                                    </div>
                                  </div>
                                  {/* Envelope Back Wall */}
                                  <div
                                    className="absolute inset-0 rounded-[2px]"
                                    style={{ backgroundColor: envCol, filter: 'brightness(0.84)' }}
                                  />
                                  {/* Clean Couple Photo Card (no date overlay) */}
                                  <div className="absolute left-[7%] right-[7%] -top-[30px] bottom-[8%] bg-[#FCFBF9] p-[2px] shadow-sm overflow-hidden z-10">
                                    <img
                                      src={presetThumbUrl}
                                      alt=""
                                      className="w-full h-full object-cover"
                                      style={{ objectPosition: `${thumbFocalX}% ${Math.min(thumbFocalY, 24)}%` }}
                                    />
                                  </div>
                                  {/* Left & Right side fold flaps */}
                                  <div
                                    className="absolute inset-0 z-20"
                                    style={{
                                      backgroundColor: envCol,
                                      clipPath: 'polygon(0% 0%, 52% 56%, 0% 100%)',
                                      filter: 'brightness(0.94)',
                                    }}
                                  />
                                  <div
                                    className="absolute inset-0 z-20"
                                    style={{
                                      backgroundColor: envCol,
                                      clipPath: 'polygon(100% 0%, 100% 100%, 48% 56%)',
                                      filter: 'brightness(0.91)',
                                    }}
                                  />
                                  {/* Rounded Front Trapezoid Pocket with Couple Name + Date */}
                                  <div
                                    className="absolute inset-0 z-20 flex flex-col items-center justify-end pb-1.5 px-1 text-center"
                                    style={{
                                      backgroundColor: envCol,
                                      clipPath: 'polygon(0% 100%, 0% 88%, 32% 46%, 40% 41%, 60% 41%, 68% 46%, 100% 88%, 100% 100%)',
                                      color: envTxt,
                                    }}
                                  >
                                    <span
                                      className="text-[5.5px] leading-tight truncate max-w-[74px]"
                                      style={{ fontFamily: design.typography.headingFont }}
                                    >
                                      {coupleName}
                                    </span>
                                    <span className="text-[3px] font-mono uppercase tracking-[0.16em] opacity-75 truncate max-w-[74px]">
                                      {eventDateFormatted}
                                    </span>
                                  </div>
                                </div>
                                <span
                                  className="relative z-10 text-[4px] text-white/85 tracking-[0.06em] mt-1.5 truncate max-w-[100px]"
                                  style={{ fontFamily: design.typography.headingFont }}
                                >
                                  {studioName}
                                </span>
                              </div>
                            );
                          })()}

                          {preset.id === 'royal_cameo' && (() => {
                            const bg = isSelected ? design.palette.canvasBg : '#DEDBD2';
                            const txt = isSelected ? design.palette.textColor : '#2F2C27';
                            const parts = coupleName.split(/\s*(?:&|and|\+)\s*/i).filter(Boolean);
                            const iA = (parts[0] || coupleName || 'P').charAt(0).toUpperCase();
                            const iB = (parts[1] || coupleName.slice(1) || 'P').charAt(0).toUpperCase();
                            return (
                              <div
                                className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 overflow-hidden p-1.5"
                                style={{ backgroundColor: bg, color: txt }}
                              >
                                <div className="relative w-14 h-17 flex items-center justify-center">
                                  <div
                                    className="absolute overflow-hidden rounded-[50%] bg-zinc-900"
                                    style={{ top: '18.5%', bottom: '18.5%', left: '17.5%', right: '17.5%' }}
                                  >
                                    <img
                                      src={presetThumbUrl}
                                      alt=""
                                      className="w-full h-full object-cover grayscale contrast-115"
                                      style={{ objectPosition: `${thumbFocalX}% ${thumbFocalY}%` }}
                                    />
                                    <div className="absolute inset-0 bg-black/20" />
                                  </div>
                                  <img
                                    src="/images/royal-cameo-frame.png"
                                    alt=""
                                    className="absolute inset-0 w-full h-full object-contain pointer-events-none z-10"
                                  />
                                  <span
                                    className="relative z-20 text-white text-[10px] font-light tracking-[-0.08em] drop-shadow-xs"
                                    style={{ fontFamily: design.typography.headingFont }}
                                  >
                                    {iA}
                                    <span className="italic">{iB}</span>
                                  </span>
                                </div>
                                <span
                                  className="text-[4.5px] uppercase tracking-[0.12em] truncate max-w-[92px]"
                                  style={{ fontFamily: design.typography.headingFont }}
                                >
                                  {coupleName}
                                </span>
                                <span className="text-[3px] font-mono opacity-65">{eventDateFormatted}</span>
                              </div>
                            );
                          })()}

                          {preset.id === 'lucky_card' && (() => {
                            const bg = isSelected ? design.palette.canvasBg : '#1A2823';
                            const cCol = isSelected && design.palette.cardBg && design.palette.cardBg !== '#FFFFFF'
                              ? design.palette.cardBg
                              : '#E6DDD0';
                            const sCol = isSelected ? design.palette.accentColor : '#7C1A1F';
                            const parts = coupleName.split(/\s*(?:&|and|\+)\s*/i).filter(Boolean);
                            const iA = (parts[0] || coupleName || 'P').charAt(0).toUpperCase();
                            const iB = (parts[1] || coupleName.slice(1) || 'P').charAt(0).toUpperCase();
                            return (
                              <div
                                className="absolute inset-0 flex items-center justify-center overflow-hidden p-1.5"
                                style={{ backgroundColor: bg }}
                              >
                                {/* Back fanned card */}
                                <div
                                  className="absolute w-12 h-17 rounded-[4px] -rotate-12 -translate-x-2 opacity-80 shadow-sm"
                                  style={{ backgroundColor: cCol }}
                                />
                                {/* Back fanned card 2 */}
                                <div
                                  className="absolute w-12 h-17 rounded-[4px] rotate-12 translate-x-2 opacity-85 shadow-sm"
                                  style={{ backgroundColor: cCol }}
                                />
                                {/* Front Vintage Playing Card */}
                                <div
                                  className="relative z-10 w-13 h-18 rounded-[4px] shadow-md overflow-hidden"
                                  style={{ backgroundColor: cCol }}
                                >
                                  <div
                                    className="absolute top-0.5 left-1 text-[5px] font-bold leading-none flex flex-col items-center"
                                    style={{ color: sCol, fontFamily: design.typography.headingFont }}
                                  >
                                    <span>{iA}</span>
                                    <span className="text-[4px]">♥</span>
                                  </div>
                                  <div
                                    className="absolute bottom-0.5 right-1 text-[5px] font-bold leading-none flex flex-col items-center rotate-180"
                                    style={{ color: sCol, fontFamily: design.typography.headingFont }}
                                  >
                                    <span>{iB}</span>
                                    <span className="text-[4px]">♥</span>
                                  </div>
                                  <div className="absolute top-[16%] bottom-[24%] left-[18%] right-[18%] overflow-hidden bg-zinc-900">
                                    <img
                                      src={presetThumbUrl}
                                      alt=""
                                      className="w-full h-full object-cover grayscale contrast-110"
                                      style={{ objectPosition: `${thumbFocalX}% ${thumbFocalY}%` }}
                                    />
                                  </div>
                                  <div
                                    className="absolute bottom-1.5 left-1 right-2.5 text-center text-[4px] truncate"
                                    style={{ color: sCol, fontFamily: design.typography.headingFont }}
                                  >
                                    {coupleName}
                                  </div>
                                </div>
                              </div>
                            );
                          })()}

                          {preset.id === 'cinema_reveal' && (() => {
                            const txt = isSelected ? (design.palette.textColor || '#FFFFFF') : '#FFFFFF';
                            const stamp = isSelected && design.palette.cardBg ? design.palette.cardBg : '#FFFFFF';
                            return (
                              <div className="absolute inset-0 bg-zinc-900 overflow-hidden flex flex-col items-center justify-between p-1.5 pt-2.5">
                                <img
                                  src={presetThumbUrl}
                                  alt=""
                                  className="absolute inset-0 w-full h-full object-cover grayscale contrast-115 opacity-85"
                                  style={{ objectPosition: `${thumbFocalX}% ${thumbFocalY}%` }}
                                />
                                <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/15 to-black/55 pointer-events-none" />
                                <div
                                  className="relative z-10 text-[7px] uppercase tracking-[0.06em] truncate max-w-full drop-shadow-xs"
                                  style={{ fontFamily: design.typography.headingFont, color: txt }}
                                >
                                  {coupleName}
                                </div>
                                <div className="relative z-10 drop-shadow-md">
                                  <StampFrame stampColor={stamp} padding={2} holeRadius={1.3} step={4.8}>
                                    <div className="w-8 h-10 overflow-hidden bg-stone-800">
                                      <img
                                        src={presetThumbUrl}
                                        alt=""
                                        className="w-full h-full object-cover"
                                        style={{ objectPosition: `${thumbFocalX}% ${thumbFocalY}%` }}
                                      />
                                    </div>
                                  </StampFrame>
                                </div>
                                <div className="relative z-10 text-center text-white leading-tight">
                                  <div className="text-[4px]" style={{ fontFamily: design.typography.headingFont }}>{eventDateFormatted}</div>
                                  <div className="text-[3px] font-mono uppercase tracking-[0.2em] opacity-80">{studioName}</div>
                                </div>
                              </div>
                            );
                          })()}

                          {/* Selected Checkmark Badge */}
                          {isSelected && (
                            <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-amber-600 text-white flex items-center justify-center shadow-md z-20">
                              <Check className="w-3 h-3 stroke-[3]" />
                            </div>
                          )}
                        </div>

                        {/* Title Only (Clean Headline) */}
                        <div className="pt-1">
                          <span className="text-xs font-black text-zinc-900">{preset.name}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

              </div>
            )}

            {/* ─────────────────────────────────────────────────────────
                TAB 2: 20+ LUXURY COLOR PALETTES
            ───────────────────────────────────────────────────────── */}
            {activeTab === 'palette' && (
              <div className="space-y-6">
                
                {/* Light vs. Dark Switch */}
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-black text-zinc-900">Curated Color Palettes</h2>
                    <p className="text-xs text-zinc-500">Fine-tuned background, typography & accent colors.</p>
                  </div>

                  <div className="flex items-center p-1 bg-[#F4F1EA] rounded-xl border border-[#E7E2D8] gap-1">
                    <button
                      type="button"
                      onClick={() => setPaletteMode('light')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                        paletteMode === 'light' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-500 hover:text-zinc-900'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5 text-amber-600" />
                      <span>Light</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaletteMode('dark')}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
                        paletteMode === 'dark' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-500 hover:text-zinc-900'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Dark</span>
                    </button>
                  </div>
                </div>

                {/* Palettes Grid (Circular 4-Column Swatches Matching User Photo 4) */}
                <div className="grid grid-cols-4 gap-y-5 gap-x-2 sm:gap-x-4 pt-1">
                  {COLOR_PALETTES.filter(
                    (p) => (paletteMode === 'light' ? p.category === 'Light Luxury' : p.category === 'Dark Regal')
                  ).map((pal) => {
                    const isSelected = design.palette.canvasBg.toLowerCase() === pal.canvasBg.toLowerCase();

                    return (
                      <div
                        key={pal.id}
                        onClick={() =>
                          setDesign((prev) => ({
                            ...prev,
                            palette: {
                              canvasBg: pal.canvasBg,
                              textColor: pal.textColor,
                              accentColor: pal.accentColor,
                              subtextColor: pal.subtextColor,
                              cardBg: pal.cardBg,
                            },
                          }))
                        }
                        className="flex flex-col items-center gap-1.5 cursor-pointer group"
                      >
                        {/* 3-Band Circular Swatch Matching User Photo 4 */}
                        <div
                          className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full border border-black/15 overflow-hidden flex flex-col transition-all duration-200 relative ${
                            isSelected
                              ? 'ring-2 ring-zinc-900 ring-offset-2 scale-105 shadow-md'
                              : 'group-hover:scale-105 group-hover:shadow-sm'
                          }`}
                        >
                          {/* Background (Top 48%) */}
                          <div className="h-[48%] w-full" style={{ backgroundColor: pal.canvasBg }} />
                          {/* Foreground / Text (Middle 26%) */}
                          <div className="h-[26%] w-full" style={{ backgroundColor: pal.textColor }} />
                          {/* Accent (Bottom 26%) */}
                          <div className="h-[26%] w-full" style={{ backgroundColor: pal.accentColor }} />
                        </div>

                        <span
                          className={`text-[11px] text-center tracking-tight truncate max-w-full ${
                            isSelected ? 'font-bold text-zinc-950' : 'font-medium text-zinc-600'
                          }`}
                        >
                          {pal.name}
                        </span>
                      </div>
                    );
                  })}

                  {/* 16th Swatch: Custom Palette Circle */}
                  {(() => {
                    const matchesAnyPreset = COLOR_PALETTES.some(
                      (p) => p.canvasBg.toLowerCase() === design.palette.canvasBg.toLowerCase()
                    );
                    const isCustomSelected = !matchesAnyPreset;

                    return (
                      <div
                        onClick={() => {}}
                        className="flex flex-col items-center gap-1.5 cursor-pointer group"
                      >
                        <div
                          className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full border border-black/15 overflow-hidden flex flex-col transition-all duration-200 relative ${
                            isCustomSelected
                              ? 'ring-2 ring-zinc-900 ring-offset-2 scale-105 shadow-md'
                              : 'group-hover:scale-105 group-hover:shadow-sm'
                          }`}
                        >
                          <div className="h-[48%] w-full" style={{ backgroundColor: design.palette.canvasBg }} />
                          <div className="h-[26%] w-full" style={{ backgroundColor: design.palette.textColor }} />
                          <div className="h-[26%] w-full" style={{ backgroundColor: design.palette.accentColor }} />
                        </div>
                        <span
                          className={`text-[11px] text-center tracking-tight truncate max-w-full ${
                            isCustomSelected ? 'font-bold text-zinc-950' : 'font-medium text-zinc-600'
                          }`}
                        >
                          Custom
                        </span>
                      </div>
                    );
                  })()}
                </div>

                {/* Custom Palette Card (Matching User Photo 4) */}
                <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E7E2D8] shadow-xs space-y-3.5 mt-6">
                  <div className="flex items-center gap-2 text-zinc-900">
                    <Palette className="w-4 h-4 text-zinc-700" />
                    <span className="text-xs font-bold">Custom palette</span>
                  </div>

                  <p className="text-[11px] text-zinc-500 leading-relaxed font-sans">
                    Pick a canvas, a body text color, and an accent. We derive the muted tones, hairlines, and overlays from these three via color-mix in oklch space so they stay tonally linked.
                  </p>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 select-auto">
                    {/* 1. Cover Background */}
                    <label className="space-y-1.5 block cursor-pointer">
                      <div className="relative h-14 sm:h-16 rounded-xl border border-zinc-200 shadow-2xs overflow-hidden flex items-center justify-center group">
                        <input
                          type="color"
                          value={/^#[0-9A-Fa-f]{6}$/.test(design.palette.canvasBg) ? design.palette.canvasBg : '#FAF9F5'}
                          onChange={(e) =>
                            setDesign((prev) => ({
                              ...prev,
                              palette: { ...prev.palette, canvasBg: e.target.value },
                            }))
                          }
                          className="w-[140%] h-[140%] -m-[20%] cursor-pointer border-0 p-0 bg-transparent shrink-0"
                          aria-label="Pick cover background color"
                        />
                      </div>
                      <div className="text-center">
                        <span className="text-[11px] font-medium text-zinc-700 block">Cover BG</span>
                        <span className="text-[10px] font-mono text-zinc-400 uppercase">{design.palette.canvasBg}</span>
                      </div>
                    </label>

                    {/* 2. Gallery Photos Background (separate from Cover) */}
                    <label className="space-y-1.5 block cursor-pointer">
                      <div className="relative h-14 sm:h-16 rounded-xl border border-zinc-200 shadow-2xs overflow-hidden flex items-center justify-center group">
                        <input
                          type="color"
                          value={
                            /^#[0-9A-Fa-f]{6}$/.test(design.palette.galleryBg || '')
                              ? (design.palette.galleryBg as string)
                              : (isHexLight(design.palette.canvasBg) ? '#FFFFFF' : '#121317')
                          }
                          onChange={(e) =>
                            setDesign((prev) => ({
                              ...prev,
                              palette: { ...prev.palette, galleryBg: e.target.value },
                            }))
                          }
                          className="w-[140%] h-[140%] -m-[20%] cursor-pointer border-0 p-0 bg-transparent shrink-0"
                          aria-label="Pick gallery photos background color"
                        />
                      </div>
                      <div className="text-center">
                        <span className="text-[11px] font-medium text-zinc-700 block">Gallery BG</span>
                        <span className="text-[10px] font-mono text-zinc-400 uppercase">
                          {design.palette.galleryBg || (isHexLight(design.palette.canvasBg) ? '#FFFFFF' : '#121317')}
                        </span>
                      </div>
                    </label>

                    {/* 3. Foreground / Text */}
                    <label className="space-y-1.5 block cursor-pointer">
                      <div className="relative h-14 sm:h-16 rounded-xl border border-zinc-200 shadow-2xs overflow-hidden flex items-center justify-center group">
                        <input
                          type="color"
                          value={/^#[0-9A-Fa-f]{6}$/.test(design.palette.textColor) ? design.palette.textColor : '#18181B'}
                          onChange={(e) =>
                            setDesign((prev) => ({
                              ...prev,
                              palette: { ...prev.palette, textColor: e.target.value },
                            }))
                          }
                          className="w-[140%] h-[140%] -m-[20%] cursor-pointer border-0 p-0 bg-transparent shrink-0"
                          aria-label="Pick text color"
                        />
                      </div>
                      <div className="text-center">
                        <span className="text-[11px] font-medium text-zinc-700 block">Text</span>
                        <span className="text-[10px] font-mono text-zinc-400 uppercase">{design.palette.textColor}</span>
                      </div>
                    </label>

                    {/* 4. Accent */}
                    <label className="space-y-1.5 block cursor-pointer">
                      <div className="relative h-14 sm:h-16 rounded-xl border border-zinc-200 shadow-2xs overflow-hidden flex items-center justify-center group">
                        <input
                          type="color"
                          value={/^#[0-9A-Fa-f]{6}$/.test(design.palette.accentColor) ? design.palette.accentColor : '#D97706'}
                          onChange={(e) =>
                            setDesign((prev) => ({
                              ...prev,
                              palette: { ...prev.palette, accentColor: e.target.value },
                            }))
                          }
                          className="w-[140%] h-[140%] -m-[20%] cursor-pointer border-0 p-0 bg-transparent shrink-0"
                          aria-label="Pick accent color"
                        />
                      </div>
                      <div className="text-center">
                        <span className="text-[11px] font-medium text-zinc-700 block">Accent</span>
                        <span className="text-[10px] font-mono text-zinc-400 uppercase">{design.palette.accentColor}</span>
                      </div>
                    </label>
                  </div>

                  {/* 4. Stamp Border Color (shown when Postage Stamp / Heirloom Stamp preset is selected) */}
                  {(design.preset === 'postage_stamp' || design.preset === 'heirloom_stamp') && (
                    <label className="pt-3 border-t border-[#E7E2D8] flex items-center justify-between gap-3 cursor-pointer select-auto">
                      <div>
                        <span className="text-[11px] font-bold text-zinc-800 block">Stamp Border Color</span>
                        <span className="text-[10px] text-zinc-400 font-mono uppercase">
                          {design.palette.cardBg || '#EFE7D6'}
                        </span>
                      </div>
                      <div className="relative w-12 h-9 rounded-lg border border-zinc-300 shadow-2xs overflow-hidden shrink-0">
                        <input
                          type="color"
                          value={/^#[0-9A-Fa-f]{6}$/.test(design.palette.cardBg || '') ? (design.palette.cardBg as string) : '#EFE7D6'}
                          onChange={(e) =>
                            setDesign((prev) => ({
                              ...prev,
                              palette: { ...prev.palette, cardBg: e.target.value },
                            }))
                          }
                          className="w-[160%] h-[160%] -m-[30%] cursor-pointer border-0 p-0 bg-transparent"
                          aria-label="Pick stamp border color"
                        />
                      </div>
                    </label>
                  )}
                </div>

              </div>
            )}

            {/* ─────────────────────────────────────────────────────────
                TAB 3: AESTHETIC WEDDING FONTS
            ───────────────────────────────────────────────────────── */}
            {activeTab === 'fonts' && (
              <div className="space-y-6">
                
                <div>
                  <h2 className="text-sm font-black text-zinc-900">{AESTHETIC_FONTS.length} Aesthetic Typography Selections</h2>
                  <p className="text-xs text-zinc-500">
                    Hand-curated high-fashion editorial serif and modern sans-serif fonts.
                  </p>
                </div>

                {/* Big Aesthetic Font Cards */}
                <div className="space-y-3">
                  {AESTHETIC_FONTS.map((font) => {
                    const isSelected =
                      design.typography.headingFont.toLowerCase().includes(font.name.toLowerCase()) ||
                      design.typography.headingFont === font.family;

                    return (
                      <div
                        key={font.name}
                        onClick={() =>
                          setDesign((prev) => ({
                            ...prev,
                            typography: {
                              ...prev.typography,
                              headingFont: font.family,
                              bodyFont: font.subFont,
                            },
                          }))
                        }
                        className={`p-4 rounded-2xl border-2 transition-all cursor-pointer relative bg-white hover:border-zinc-400 ${
                          isSelected
                            ? 'border-amber-600 bg-amber-50/20 shadow-sm ring-2 ring-amber-600/20'
                            : 'border-[#E7E2D8]'
                        }`}
                      >
                        <div className="flex items-center justify-between pb-2 border-b border-black/5">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-zinc-900">{font.name}</span>
                            <span className="px-1.5 py-0.5 rounded-sm bg-zinc-100 text-zinc-600 text-[9px] font-mono">
                              {font.tag}
                            </span>
                          </div>

                          {isSelected && (
                            <div className="w-5 h-5 rounded-full bg-amber-600 text-white flex items-center justify-center">
                              <Check className="w-3 h-3 stroke-[3]" />
                            </div>
                          )}
                        </div>

                        {/* Large Headline Text Sample */}
                        <div className="pt-3 pb-1">
                          <p
                            className="text-2xl sm:text-3xl text-zinc-900 truncate leading-snug"
                            style={{ fontFamily: font.family }}
                          >
                            {coupleName}
                          </p>
                          <p
                            className="text-xs text-zinc-500 italic mt-0.5"
                            style={{ fontFamily: font.subFont }}
                          >
                            Fine Art Wedding Memories &bull; {eventDateFormatted}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

              </div>
            )}

            {/* ─────────────────────────────────────────────────────────
                TAB 4: GALLERY LAYOUT & SPACING CONTROLS
            ───────────────────────────────────────────────────────── */}
            {activeTab === 'layout' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-sm font-black text-zinc-900">Photo Grid &amp; Layout Controls</h2>
                  <p className="text-xs text-zinc-500">
                    Customize the grid arrangement, spacing between photographs, and corner rounding.
                  </p>
                </div>

                {/* 1. Grid Style Selector */}
                <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E7E2D8] shadow-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-zinc-900">Grid Arrangement Style</span>
                    <span className="text-[10px] font-mono font-bold text-amber-600 uppercase">
                      {design.layout?.style === 'justified' ? 'Justified Rows' : 'Masonry Columns'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {/* Masonry Button */}
                    <button
                      type="button"
                      onClick={() =>
                        setDesign((prev) => ({
                          ...prev,
                          layout: {
                            ...(prev.layout || { gap: 12, cornerRadius: 12 }),
                            style: 'masonry',
                          },
                        }))
                      }
                      className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                        (design.layout?.style || 'masonry') === 'masonry'
                          ? 'border-amber-600 bg-amber-50/30 ring-2 ring-amber-600/20'
                          : 'border-zinc-200 hover:border-zinc-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-zinc-900">Masonry</span>
                        {(design.layout?.style || 'masonry') === 'masonry' && (
                          <div className="w-4 h-4 rounded-full bg-amber-600 text-white flex items-center justify-center">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </div>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-500 leading-snug">
                        Pinterest-style organic vertical columns respecting natural portrait &amp; landscape heights.
                      </p>
                    </button>

                    {/* Justified Button */}
                    <button
                      type="button"
                      onClick={() =>
                        setDesign((prev) => ({
                          ...prev,
                          layout: {
                            ...(prev.layout || { gap: 12, cornerRadius: 12 }),
                            style: 'justified',
                          },
                        }))
                      }
                      className={`p-3.5 rounded-xl border-2 text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                        design.layout?.style === 'justified'
                          ? 'border-amber-600 bg-amber-50/30 ring-2 ring-amber-600/20'
                          : 'border-zinc-200 hover:border-zinc-300 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-zinc-900">Justified</span>
                        {design.layout?.style === 'justified' && (
                          <div className="w-4 h-4 rounded-full bg-amber-600 text-white flex items-center justify-center">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </div>
                        )}
                      </div>
                      <p className="text-[11px] text-zinc-500 leading-snug">
                        Vogue editorial rows with uniform balanced aspect tiles in a clean structured grid.
                      </p>
                    </button>
                  </div>
                </div>

                {/* 2. Photo Gap / Spacing Controls */}
                <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E7E2D8] shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-zinc-900 block">Photo Spacing (Gap)</span>
                      <span className="text-[10px] text-zinc-400">Distance between photos</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-mono font-bold text-xs">
                      {design.layout?.gap ?? 12}px
                    </span>
                  </div>

                  {/* Slider */}
                  <input
                    type="range"
                    min="0"
                    max="24"
                    step="2"
                    value={design.layout?.gap ?? 12}
                    onChange={(e) =>
                      setDesign((prev) => ({
                        ...prev,
                        layout: {
                          ...(prev.layout || { style: 'masonry', cornerRadius: 12 }),
                          gap: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full h-1.5 bg-zinc-200 rounded-lg appearance-none cursor-pointer accent-amber-600"
                  />

                  {/* Quick Preset Gap Buttons */}
                  <div className="grid grid-cols-6 gap-1.5 pt-1">
                    {[0, 4, 8, 12, 16, 24].map((g) => {
                      const isSelected = (design.layout?.gap ?? 12) === g;
                      return (
                        <button
                          key={g}
                          type="button"
                          onClick={() =>
                            setDesign((prev) => ({
                              ...prev,
                              layout: {
                                ...(prev.layout || { style: 'masonry', cornerRadius: 12 }),
                                gap: g,
                              },
                            }))
                          }
                          className={`py-1.5 px-1 rounded-lg text-xs font-bold font-mono transition cursor-pointer text-center ${
                            isSelected
                              ? 'bg-amber-600 text-white shadow-xs'
                              : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                          }`}
                        >
                          {g}px
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Photo Corner Rounding / Sharpness */}
                <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E7E2D8] shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-zinc-900 block">Corner Radius (Roundness)</span>
                      <span className="text-[10px] text-zinc-400">Edge curvature of photo tiles</span>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 font-mono font-bold text-xs">
                      {design.layout?.cornerRadius ?? 12}px
                    </span>
                  </div>

                  {/* Slider */}
                  <input
                    type="range"
                    min="0"
                    max="32"
                    step="4"
                    value={design.layout?.cornerRadius ?? 12}
                    onChange={(e) =>
                      setDesign((prev) => ({
                        ...prev,
                        layout: {
                          ...(prev.layout || { style: 'masonry', gap: 12 }),
                          cornerRadius: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full h-1.5 bg-zinc-200 rounded-lg appearance-none cursor-pointer accent-amber-600"
                  />

                  {/* Visual Corner Preset Chips */}
                  <div className="grid grid-cols-5 gap-1.5 pt-1">
                    {[
                      { r: 0, label: '0px Sharp' },
                      { r: 8, label: '8px Subtle' },
                      { r: 16, label: '16px Soft' },
                      { r: 24, label: '24px Curved' },
                      { r: 32, label: '32px Oval' },
                    ].map((item) => {
                      const isSelected = (design.layout?.cornerRadius ?? 12) === item.r;
                      return (
                        <button
                          key={item.r}
                          type="button"
                          onClick={() =>
                            setDesign((prev) => ({
                              ...prev,
                              layout: {
                                ...(prev.layout || { style: 'masonry', gap: 12 }),
                                cornerRadius: item.r,
                              },
                            }))
                          }
                          className={`py-2 px-1 rounded-lg text-[10px] font-bold transition cursor-pointer flex flex-col items-center gap-1 ${
                            isSelected
                              ? 'bg-amber-600 text-white shadow-xs'
                              : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-700'
                          }`}
                        >
                          <div
                            className={`w-4 h-4 border ${isSelected ? 'border-white' : 'border-zinc-400'}`}
                            style={{ borderRadius: `${Math.min(item.r / 2, 8)}px` }}
                          />
                          <span>{item.r}px</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

              </div>
            )}

          </div>

          {/* ═════════════════════════════════════════════════════════════
              RIGHT COLUMN: LIVE DUAL SIMULATOR (STICKY & RESPONSIVE)
          ═════════════════════════════════════════════════════════════ */}
          <div className={`${mobileStudioPane === 'preview' ? 'block' : 'hidden lg:block'} lg:col-span-6 xl:col-span-7 lg:sticky lg:top-[96px] self-start`}>
            
            {/* Simulator Header with Embedded Device Toggle */}
            <div className="bg-[#18181B] text-white rounded-t-3xl px-6 py-3.5 flex items-center justify-between border-t border-x border-zinc-700 shadow-lg">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <div className="w-3 h-3 rounded-full bg-rose-500/80" />
                  <div className="w-3 h-3 rounded-full bg-amber-500/80" />
                  <div className="w-3 h-3 rounded-full bg-emerald-500/80" />
                </div>
                <span className="text-xs font-mono text-zinc-400 hidden sm:inline">
                  Client Simulator Live Preview
                </span>
              </div>

              {/* Exact Device Switcher inside Preview Bar */}
              <div className="flex items-center p-1 bg-zinc-800 rounded-xl border border-zinc-700 gap-1">
                <button
                  type="button"
                  onClick={() => setPreviewDevice('desktop')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                    previewDevice === 'desktop' ? 'bg-zinc-100 text-zinc-950 shadow-xs' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDevice('mobile')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                    previewDevice === 'mobile' ? 'bg-zinc-100 text-zinc-950 shadow-xs' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Mobile</span>
                </button>
              </div>
            </div>

            {/* Simulator Frame Container */}
            <div className="bg-[#E7E2D8] border-b border-x border-[#D5CFC3] rounded-b-3xl p-4 sm:p-6 flex items-center justify-center overflow-hidden min-h-[580px]">
              
              {/* ── DESKTOP BROWSER FRAME ── */}
              {previewDevice === 'desktop' && (
                <div className="w-full bg-white rounded-2xl overflow-hidden shadow-2xl border border-black/10 transition-all duration-300">
                  {/* Browser Address Bar */}
                  <div className="bg-zinc-100 px-4 py-2 border-b border-zinc-200 flex items-center justify-between text-[11px] font-mono text-zinc-500">
                    <button
                      type="button"
                      onClick={handleOpenLivePreview}
                      className="truncate max-w-xs hover:text-zinc-900 flex items-center gap-1.5 transition text-left cursor-pointer"
                      title="Click to open live preview in new tab"
                    >
                      <span>https://studiocore.in/g/{gallery?.slug || 'wedding-gallery'}</span>
                      <ExternalLink className="w-3 h-3 text-zinc-400 shrink-0" />
                    </button>
                    <span className="text-[10px] text-zinc-400 font-bold uppercase">Official Guest Portal</span>
                  </div>

                  {/* Desktop Content Scroll Area (True 1024px Viewport Scaled Down) */}
                  <DesktopScaledViewport>
                  <div
                    className="select-none transition-colors duration-500 min-h-full"
                    style={{
                      backgroundColor: design.palette.canvasBg,
                      color: design.palette.textColor,
                      fontFamily: design.typography.bodyFont,
                    }}
                  >
                    {/* 1. Header Bar (Synced with Gallery BG + Auto-Contrast Text) */}
                    {(() => {
                      const gBg = design.palette.galleryBg || (isHexLight(design.palette.canvasBg) ? '#FFFFFF' : '#121317');
                      const gTxt = isHexLight(gBg)
                        ? (isHexLight(design.palette.textColor) ? '#18181B' : design.palette.textColor)
                        : (isHexLight(design.palette.textColor) ? design.palette.textColor : '#F5F5F7');
                      return (
                        <div
                          className="border-b px-6 py-3.5 flex items-center justify-between backdrop-blur-xl backdrop-saturate-150 sticky top-0 z-40 transition-all shadow-2xs"
                          style={{
                            backgroundColor: `${gBg}F2`,
                            borderColor: `${gTxt}18`,
                            color: gTxt,
                          }}
                        >
                      <div className="flex items-center gap-3">
                        {studioLogo ? (
                          <img
                            src={studioLogo}
                            alt={studioName}
                            className="w-7 h-7 rounded-full object-cover ring-1 ring-black/10"
                          />
                        ) : (
                          <div className="w-7 h-7 rounded-full bg-amber-600 text-white text-xs font-black flex items-center justify-center">
                            {studioName.charAt(0)}
                          </div>
                        )}
                        <div>
                          <span className="text-xs font-bold block leading-none" style={{ fontFamily: design.typography.headingFont }}>{studioName}</span>
                          <span className="text-[9px] opacity-65 block leading-tight">{studioSubtitle}</span>
                        </div>
                      </div>

                      {/* Statically Centered Couple / Event Name */}
                      <div className="hidden sm:flex flex-col items-center justify-center text-center px-4 max-w-[200px] truncate">
                        <span className="text-xs font-bold tracking-tight truncate block" style={{ fontFamily: design.typography.headingFont }}>
                          {coupleName}
                        </span>
                      </div>

                      <span className="text-[10px] font-mono font-bold opacity-65">
                        {photos.length > 0 ? `${photos.length} PHOTOS` : '114 PHOTOS'}
                      </span>
                        </div>
                      );
                    })()}

                    {/* 2. Hero Preset Rendered with Exact Focal Point & Zoom */}
                    {renderPresetContent(
                      design,
                      coupleName,
                      eventDateFormatted,
                      studioName,
                      coverPositioning,
                      photos.length,
                      false
                    )}

                    {/* 3. Sub-Events Bar (Synced with Gallery BG + Auto-Contrast Text) */}
                    {(() => {
                      const gBg = design.palette.galleryBg || (isHexLight(design.palette.canvasBg) ? '#FFFFFF' : '#121317');
                      const gTxt = isHexLight(gBg)
                        ? (isHexLight(design.palette.textColor) ? '#18181B' : design.palette.textColor)
                        : (isHexLight(design.palette.textColor) ? design.palette.textColor : '#F5F5F7');
                      return (
                    <div
                      className="px-6 py-2.5 border-y flex items-center justify-between text-xs font-bold transition-all shadow-2xs sticky top-[53px] z-30 backdrop-blur-xl"
                      style={{
                        backgroundColor: `${gBg}F2`,
                        borderColor: `${gTxt}18`,
                        color: gTxt,
                      }}
                    >
                      <div className="flex items-center gap-3 overflow-x-auto py-0.5">
                        <span
                          className="px-3 py-1 rounded-full text-[11px] font-bold shadow-xs whitespace-nowrap"
                          style={{ backgroundColor: design.palette.accentColor, color: '#FFFFFF' }}
                        >
                          All Photos ({photos.length > 0 ? photos.length : 18})
                        </span>
                        <span className="opacity-70 hover:opacity-100 cursor-pointer whitespace-nowrap">Highlights</span>
                        <span className="opacity-70 hover:opacity-100 cursor-pointer whitespace-nowrap">Sangeet</span>
                        <span className="opacity-70 hover:opacity-100 cursor-pointer whitespace-nowrap">Haldi</span>
                        <span className="opacity-70 hover:opacity-100 cursor-pointer whitespace-nowrap">Wedding</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          className="px-2.5 py-1 rounded-full hover:bg-black/5 transition cursor-pointer border flex items-center gap-1.5 text-[11px] font-semibold"
                          style={{
                            color: gTxt,
                            borderColor: `${gTxt}25`,
                          }}
                          title="Search by Face AI"
                        >
                          <FaceAiFocusIcon className="w-3.5 h-3.5" />
                          <span>My Photos</span>
                        </button>
                        <button
                          type="button"
                          className="px-2.5 py-1 rounded-full hover:bg-black/5 transition cursor-pointer border flex items-center gap-1.5 text-[11px] font-semibold"
                          style={{
                            color: gTxt,
                            borderColor: `${gTxt}25`,
                          }}
                          title="Download Gallery"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Download</span>
                        </button>
                      </div>
                    </div>
                      );
                    })()}

                    {/* 4. Real Photos Grid in Preview (Separate Gallery BG from Cover Hero) */}
                    <div
                      className="p-6 transition-colors duration-500"
                      style={{
                        backgroundColor:
                          design.palette.galleryBg || (isHexLight(design.palette.canvasBg) ? '#FFFFFF' : '#121317'),
                      }}
                    >
                      {previewPhotos.length > 0 ? (
                        design.layout?.style === 'justified' ? (
                          <div
                            className="grid grid-cols-3"
                            style={{ gap: `${design.layout?.gap ?? 12}px` }}
                          >
                            {previewPhotos.map((url, idx) => (
                              <div
                                key={idx}
                                className="aspect-[4/3] overflow-hidden shadow-xs bg-black/5 transition-all duration-300"
                                style={{ borderRadius: `${design.layout?.cornerRadius ?? 12}px` }}
                              >
                                <img src={url} alt={`Photo ${idx + 1}`} className="w-full h-full object-cover" />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div
                            className="columns-3"
                            style={{
                              columnGap: `${design.layout?.gap ?? 12}px`,
                            }}
                          >
                            {previewPhotos.map((url, idx) => (
                              <div
                                key={idx}
                                className="break-inside-avoid overflow-hidden shadow-xs bg-black/5 transition-all duration-300"
                                style={{
                                  borderRadius: `${design.layout?.cornerRadius ?? 12}px`,
                                  marginBottom: `${design.layout?.gap ?? 12}px`,
                                }}
                              >
                                <img
                                  src={url}
                                  alt={`Photo ${idx + 1}`}
                                  className={`w-full object-cover ${idx % 3 === 0 ? 'aspect-[3/4]' : idx % 2 === 0 ? 'aspect-[4/3]' : 'aspect-square'}`}
                                />
                              </div>
                            ))}
                          </div>
                        )
                      ) : (
                        <div
                          className="grid grid-cols-3"
                          style={{ gap: `${design.layout?.gap ?? 12}px` }}
                        >
                          {Array.from({ length: 9 }).map((_, idx) => (
                            <div
                              key={idx}
                              className="aspect-square bg-black/5 border border-black/10 flex flex-col items-center justify-center p-3 text-center transition-all duration-300"
                              style={{ borderRadius: `${design.layout?.cornerRadius ?? 12}px` }}
                            >
                              <ImageIcon className="w-5 h-5 opacity-20 mb-1" />
                              <span className="text-[9px] opacity-40 font-mono">Photo {idx + 1}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                  </div>
                  </DesktopScaledViewport>
                </div>
              )}

              {/* ── MOBILE PHONE FRAME (iPhone 16 Pro Style, Responsive on small screens) ── */}
              {previewDevice === 'mobile' && (
                <div className="w-full max-w-[340px] h-[600px] sm:h-[680px] bg-black rounded-[42px] sm:rounded-[48px] p-2.5 sm:p-3 shadow-2xl border-4 border-zinc-800 relative flex flex-col transition-all duration-300">
                  {/* Dynamic Island */}
                  <div className="absolute top-4 left-1/2 -translate-x-1/2 w-24 h-5 bg-black rounded-full z-40 flex items-center justify-center">
                    <div className="w-2.5 h-2.5 rounded-full bg-zinc-900 border border-zinc-800" />
                  </div>

                  {/* Mobile Status Bar Mask (synced with Gallery BG) */}
                  <div
                    className="w-full h-8 rounded-t-[38px] shrink-0 transition-colors duration-500 z-30"
                    style={{
                      backgroundColor:
                        design.palette.galleryBg || (isHexLight(design.palette.canvasBg) ? '#FFFFFF' : '#121317'),
                    }}
                  />

                  {/* Mobile Screen Area */}
                  <div
                    className="w-full flex-1 rounded-b-[38px] overflow-y-auto select-none flex flex-col relative transition-colors duration-500 scrollbar-none"
                    style={{
                      backgroundColor:
                        design.palette.galleryBg || (isHexLight(design.palette.canvasBg) ? '#FFFFFF' : '#121317'),
                      color: design.palette.textColor,
                      fontFamily: design.typography.bodyFont,
                    }}
                  >
                    {/* Mobile Header Bar (Synced with Gallery BG + Auto-Contrast Text) */}
                    {(() => {
                      const gBg = design.palette.galleryBg || (isHexLight(design.palette.canvasBg) ? '#FFFFFF' : '#121317');
                      const gTxt = isHexLight(gBg)
                        ? (isHexLight(design.palette.textColor) ? '#18181B' : design.palette.textColor)
                        : (isHexLight(design.palette.textColor) ? design.palette.textColor : '#F5F5F7');
                      return (
                        <div
                          className="border-b px-4 py-2.5 flex items-center justify-between backdrop-blur-xl backdrop-saturate-150 sticky top-0 z-40 shadow-2xs shrink-0"
                          style={{
                            backgroundColor: gBg,
                            borderColor: `${gTxt}18`,
                            color: gTxt,
                          }}
                        >
                          <div className="flex items-center gap-2">
                            {studioLogo ? (
                              <img src={studioLogo} alt={studioName} className="w-5 h-5 rounded-full object-cover" />
                            ) : (
                              <div className="w-5 h-5 rounded-full bg-amber-600 text-white text-[9px] font-black flex items-center justify-center">
                                {studioName.charAt(0)}
                              </div>
                            )}
                            <span className="text-[11px] font-bold truncate max-w-[140px]" style={{ fontFamily: design.typography.headingFont }}>{studioName}</span>
                          </div>
                          <span className="text-[9px] font-mono font-semibold opacity-65 whitespace-nowrap">
                            {photos.length > 0 ? `${photos.length} Photos` : '114 Photos'}
                          </span>
                        </div>
                      );
                    })()}

                    {/* Mobile Hero Content with Mobile Focal Positioning */}
                    {renderPresetContent(
                      design,
                      coupleName,
                      eventDateFormatted,
                      studioName,
                      coverPositioning,
                      photos.length,
                      true
                    )}

                    {/* Mobile Sub-Events Bar (Synced with Gallery BG + Auto-Contrast Text) */}
                    {(() => {
                      const gBg = design.palette.galleryBg || (isHexLight(design.palette.canvasBg) ? '#FFFFFF' : '#121317');
                      const gTxt = isHexLight(gBg)
                        ? (isHexLight(design.palette.textColor) ? '#18181B' : design.palette.textColor)
                        : (isHexLight(design.palette.textColor) ? design.palette.textColor : '#F5F5F7');
                      return (
                        <div
                          className="px-3 py-2 border-y flex items-center justify-between text-[10px] font-bold shrink-0 sticky top-[41px] z-30 backdrop-blur-xl"
                          style={{
                            backgroundColor: `${gBg}F2`,
                            borderColor: `${gTxt}1A`,
                            color: gTxt,
                          }}
                        >
                          <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 scrollbar-none">
                            <span
                              className="px-2.5 py-1 rounded-full text-[9px] font-bold shadow-xs whitespace-nowrap"
                              style={{ backgroundColor: design.palette.accentColor, color: '#FFFFFF' }}
                            >
                              All ({photos.length > 0 ? photos.length : 18})
                            </span>
                            <span className="opacity-70 whitespace-nowrap">Highlights</span>
                            <span className="opacity-70 whitespace-nowrap">Sangeet</span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              className="p-1 rounded-full hover:bg-black/5 transition cursor-pointer border"
                              style={{
                                color: gTxt,
                                borderColor: `${gTxt}25`,
                              }}
                              title="Search by Face AI"
                            >
                              <FaceAiFocusIcon className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              className="p-1 rounded-full hover:bg-black/5 transition cursor-pointer border"
                              style={{
                                color: gTxt,
                                borderColor: `${gTxt}25`,
                              }}
                              title="Download Gallery"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Mobile Photo Grid (Separate Gallery BG from Cover Hero) */}
                    <div
                      className="p-3 transition-colors duration-500"
                      style={{
                        backgroundColor:
                          design.palette.galleryBg || (isHexLight(design.palette.canvasBg) ? '#FFFFFF' : '#121317'),
                      }}
                    >
                      {previewPhotos.length > 0 ? (
                        design.layout?.style === 'justified' ? (
                          <div
                            className="grid grid-cols-2"
                            style={{ gap: `${design.layout?.gap ?? 12}px` }}
                          >
                            {previewPhotos.map((url, idx) => (
                              <div
                                key={idx}
                                className="aspect-[4/3] overflow-hidden bg-black/5 shadow-2xs transition-all duration-300"
                                style={{ borderRadius: `${design.layout?.cornerRadius ?? 12}px` }}
                              >
                                <img src={url} alt={`Photo ${idx + 1}`} className="w-full h-full object-cover" />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div
                            className="columns-2"
                            style={{ columnGap: `${design.layout?.gap ?? 12}px` }}
                          >
                            {previewPhotos.map((url, idx) => (
                              <div
                                key={idx}
                                className="break-inside-avoid overflow-hidden bg-black/5 shadow-2xs transition-all duration-300"
                                style={{
                                  borderRadius: `${design.layout?.cornerRadius ?? 12}px`,
                                  marginBottom: `${design.layout?.gap ?? 12}px`,
                                }}
                              >
                                <img
                                  src={url}
                                  alt={`Photo ${idx + 1}`}
                                  className={`w-full object-cover ${idx % 2 === 0 ? 'aspect-[3/4]' : 'aspect-square'}`}
                                />
                              </div>
                            ))}
                          </div>
                        )
                      ) : (
                        <div
                          className="grid grid-cols-2"
                          style={{ gap: `${design.layout?.gap ?? 12}px` }}
                        >
                          {[1, 2, 3, 4, 5, 6].map((idx) => (
                            <div
                              key={idx}
                              className="aspect-square bg-black/5 flex items-center justify-center text-[9px] opacity-40 transition-all duration-300"
                              style={{ borderRadius: `${design.layout?.cornerRadius ?? 12}px` }}
                            >
                              Photo {idx}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Home Indicator Bar */}
                    <div className="sticky bottom-1 left-0 right-0 py-2 flex justify-center pointer-events-none">
                      <div className="w-28 h-1 bg-black/30 rounded-full" />
                    </div>
                  </div>
                </div>
              )}

            </div>

          </div>

        </div>
      </div>

      {/* ═════════════════════════════════════════════════════════════
          5B. EXACT EVENT COVER CUSTOMIZER MODAL (DESKTOP & MOBILE)
      ═════════════════════════════════════════════════════════════ */}
      {isCoverModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-md animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-3xl w-full border border-[#E7E2D8] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-[#E7E2D8] flex items-center justify-between bg-[#FAF9F5]">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center shadow-xs">
                  <Camera className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-zinc-900">Event Cover Customizer</h3>
                  <p className="text-[11px] text-zinc-500 font-medium">
                    Adjust focal center &amp; zoom independently for Desktop and Mobile screens
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCoverModalOpen(false)}
                className="p-2 text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 rounded-full transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
              
              {/* Device Preview Switcher & HD Upload Button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FAF9F5] p-3 rounded-2xl border border-[#E7E2D8]">
                {/* Desktop / Mobile Tabs */}
                <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-[#E7E2D8] shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setCoverModalMode('desktop')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      coverModalMode === 'desktop'
                        ? 'bg-zinc-900 text-white shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
                    }`}
                  >
                    <Laptop className="w-3.5 h-3.5" />
                    <span>Desktop (16:9)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCoverModalMode('mobile')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      coverModalMode === 'mobile'
                        ? 'bg-zinc-900 text-white shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Mobile (9:16)</span>
                  </button>
                </div>

                {/* Upload New HD Cover Button */}
                <button
                  type="button"
                  disabled={isUploadingCover}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs font-bold flex items-center gap-1.5 transition shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isUploadingCover ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                  <span>{isUploadingCover ? 'Uploading HD...' : 'Upload New HD Cover'}</span>
                </button>
              </div>

              {/* Interactive Preview Canvas */}
              <div className="flex flex-col items-center">
                <div className="text-[11px] font-bold text-zinc-500 mb-2 flex items-center gap-1.5">
                  <Crosshair className="w-3.5 h-3.5 text-amber-600" />
                  <span>Click anywhere on the preview to place the focal point center</span>
                </div>

                <div className="w-full flex justify-center bg-zinc-950 p-4 rounded-3xl border border-zinc-800 shadow-inner">
                  <div
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const x = Math.round(Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)));
                      const y = Math.round(Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)));
                      if (coverModalMode === 'desktop') {
                        setModalDesktopCrop((prev) => ({ ...prev, x, y }));
                      } else {
                        setModalMobileCrop((prev) => ({ ...prev, x, y }));
                      }
                    }}
                    className={`relative overflow-hidden cursor-crosshair group select-none transition-all duration-300 shadow-2xl border border-white/20 ${
                      coverModalMode === 'desktop' ? 'w-full max-w-xl aspect-[16/9] rounded-2xl' : 'w-64 aspect-[9/16] rounded-3xl'
                    }`}
                  >
                    {coverPositioning.url ? (
                      <img
                        src={coverPositioning.url}
                        alt="Cover Preview"
                        style={{
                          objectPosition: `${coverModalMode === 'desktop' ? modalDesktopCrop.x : modalMobileCrop.x}% ${
                            coverModalMode === 'desktop' ? modalDesktopCrop.y : modalMobileCrop.y
                          }%`,
                          transform: `scale(${
                            (coverModalMode === 'desktop' ? modalDesktopCrop.zoom : modalMobileCrop.zoom) / 100
                          })`,
                          transformOrigin: 'center center',
                        }}
                        className="w-full h-full object-cover pointer-events-none transition-transform duration-100"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-zinc-400">
                        <Camera className="w-10 h-10 mb-2 text-zinc-600" />
                        <span className="text-xs font-bold">No Cover Image Selected</span>
                      </div>
                    )}

                    {/* Gradient Overlay Preview */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-black/30 pointer-events-none" />

                    {/* Glowing Focal Point Indicator / Crosshair */}
                    <div
                      style={{
                        left: `${coverModalMode === 'desktop' ? modalDesktopCrop.x : modalMobileCrop.x}%`,
                        top: `${coverModalMode === 'desktop' ? modalDesktopCrop.y : modalMobileCrop.y}%`,
                      }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full border-2 border-amber-400 bg-amber-400/25 shadow-[0_0_16px_rgba(251,191,36,0.8)] pointer-events-none flex items-center justify-center transition-all duration-100"
                    >
                      <div className="w-2 h-2 rounded-full bg-amber-300 shadow-xs" />
                    </div>

                    {/* Live Portal Title Mockup */}
                    <div className="absolute bottom-4 left-4 right-4 text-white pointer-events-none space-y-1">
                      <div className="inline-block px-2 py-0.5 rounded-full bg-amber-500/30 text-amber-300 text-[9px] font-black uppercase tracking-wider backdrop-blur-md border border-amber-400/30">
                        ✨ Official Wedding Gallery
                      </div>
                      <h4
                        style={{ fontFamily: design.typography.headingFont }}
                        className="text-lg sm:text-xl font-medium text-white truncate drop-shadow-md"
                      >
                        {coupleName}
                      </h4>
                      <p className="text-[10px] text-white/70">{eventDateFormatted}</p>
                    </div>

                    {/* Device Indicator Pill */}
                    <div className="absolute top-3 left-3 px-2 py-1 rounded-lg bg-black/60 backdrop-blur-md text-[10px] font-bold text-white/90 border border-white/20 pointer-events-none flex items-center gap-1.5">
                      {coverModalMode === 'desktop' ? (
                        <>
                          <Laptop className="w-3 h-3 text-amber-400" />
                          <span>Desktop View (16:9)</span>
                        </>
                      ) : (
                        <>
                          <Smartphone className="w-3 h-3 text-amber-400" />
                          <span>Mobile View (9:16)</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Controls Grid: Zoom & Presets */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#FAF9F5] p-4 rounded-2xl border border-[#E7E2D8]">
                {/* Zoom Slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-zinc-700">
                    <span className="flex items-center gap-1.5">
                      <Sliders className="w-3.5 h-3.5 text-amber-600" />
                      <span>{coverModalMode === 'desktop' ? 'Desktop Zoom' : 'Mobile Zoom'}</span>
                    </span>
                    <span className="font-mono text-amber-700">
                      {coverModalMode === 'desktop' ? modalDesktopCrop.zoom : modalMobileCrop.zoom}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="100"
                    max="220"
                    step="5"
                    value={coverModalMode === 'desktop' ? modalDesktopCrop.zoom : modalMobileCrop.zoom}
                    onChange={(e) => {
                      const zoom = parseInt(e.target.value);
                      if (coverModalMode === 'desktop') {
                        setModalDesktopCrop((prev) => ({ ...prev, zoom }));
                      } else {
                        setModalMobileCrop((prev) => ({ ...prev, zoom }));
                      }
                    }}
                    className="w-full accent-amber-600 cursor-pointer"
                  />
                </div>

                {/* Quick Focal Presets */}
                <div className="space-y-1.5">
                  <span className="text-xs font-bold text-zinc-700 block">Quick Focal Presets</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {[
                      { label: 'Faces (Top 25%)', y: 25 },
                      { label: 'Center (50%)', y: 50 },
                      { label: 'Lower (75%)', y: 75 },
                    ].map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          if (coverModalMode === 'desktop') {
                            setModalDesktopCrop((prev) => ({ ...prev, x: 50, y: p.y }));
                          } else {
                            setModalMobileCrop((prev) => ({ ...prev, x: 50, y: p.y }));
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white border border-[#E7E2D8] hover:border-amber-400 text-[11px] font-bold text-zinc-700 cursor-pointer transition shadow-2xs"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

            </div>

            {/* Modal Footer */}
            <div className="px-6 py-4 border-t border-[#E7E2D8] flex items-center justify-between bg-[#FAF9F5]">
              <span className="text-[11px] text-zinc-500 font-medium">
                Focal points persist across all devices.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsCoverModalOpen(false)}
                  className="px-4 py-2 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-700 font-bold text-xs transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveModalFocalSettings}
                  className="px-5 py-2 rounded-full bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white font-bold text-xs transition shadow-md shadow-amber-600/20 cursor-pointer"
                >
                  Apply &amp; Save
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Floating Action Toast Notification */}
      {toastNotification && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-5 py-3 rounded-2xl bg-zinc-950 text-white shadow-2xl border border-white/15 animate-in fade-in slide-in-from-bottom-3 duration-300">
          {toastNotification.type === 'loading' && <Loader2 className="w-4 h-4 animate-spin text-amber-400" />}
          {toastNotification.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
          {toastNotification.type === 'error' && <AlertCircle className="w-4 h-4 text-rose-400" />}
          {toastNotification.type === 'info' && <Sparkles className="w-4 h-4 text-amber-400" />}
          <span className="text-xs font-bold tracking-wide">{toastNotification.text}</span>
        </div>
      )}
    </div>
  );
}

// ── SUB-RENDERER FOR THE 4 EXACT PRESET LAYOUTS WITH EXACT FOCAL POSITIONING ──
function renderPresetContent(
  design: GalleryDesignConfig,
  coupleName: string,
  eventDateFormatted: string,
  studioName: string,
  coverPos: CoverPositioning,
  photoCount: number,
  isMobile: boolean = false
) {
  const headingFont = design.typography.headingFont;
  const countLabel = photoCount > 0 ? `${photoCount} PHOTOS` : '114 PHOTOS';
  const displayCoverUrl = coverPos.url || DEMO_COUPLE_COVER;
  const focalX = coverPos.url ? (isMobile ? coverPos.mobile.x : coverPos.desktop.x) : 50;
  const focalY = coverPos.url ? (isMobile ? coverPos.mobile.y : coverPos.desktop.y) : 22;
  const zoom = coverPos.url ? (isMobile ? coverPos.mobile.zoom : coverPos.desktop.zoom) : 100;

  switch (design.preset) {
    case 'cinematic_hero':
    default:
      return (
        <div
          className={`relative isolate z-0 shrink-0 ${
            isMobile ? 'h-72' : 'h-96'
          } w-full flex flex-col justify-between overflow-hidden text-center`}
        >
          <img
            src={displayCoverUrl}
            alt="Hero"
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-1000 ease-out"
            style={{
              objectPosition: `${focalX}% ${focalY}%`,
              transformOrigin: `${focalX}% ${focalY}%`,
              transform: `scale(${zoom / 100})`,
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/80" />

          {/* Bottom Typography with Slide Animation */}
          <div className="relative z-10 p-4 space-y-1 text-white">
            <span
              className="text-[8px] font-mono uppercase tracking-[0.25em] block font-semibold animate-in fade-in slide-in-from-bottom-2 duration-500"
              style={{ color: design.palette.accentColor || '#FDE68A' }}
            >
              GALLERY BY {studioName.toUpperCase()}
            </span>
            <h2
              className={`${
                isMobile ? 'text-2xl' : 'text-4xl'
              } font-normal tracking-tight text-white capitalize animate-in fade-in slide-in-from-bottom-4 duration-700`}
              style={{ fontFamily: headingFont }}
            >
              {coupleName}
            </h2>
            <span className="text-[10px] text-zinc-300 font-mono tracking-wider block animate-in fade-in slide-in-from-bottom-2 duration-500 delay-150">
              {eventDateFormatted}
            </span>
            <div className="pt-2">
              <ArrowDown className="w-3.5 h-3.5 mx-auto text-white/70 animate-bounce" />
            </div>
          </div>
        </div>
      );

    case 'editorial_canvas':
      return (
        <div
          className="shrink-0 p-6 text-center flex flex-col items-center justify-center space-y-4 transition-colors duration-500"
          style={{ backgroundColor: design.palette.canvasBg, color: design.palette.textColor }}
        >
          <span
            className="text-[9px] font-mono uppercase tracking-[0.25em] font-semibold"
            style={{ color: design.palette.accentColor }}
          >
            {studioName}
          </span>
          <h2
            className={`${
              isMobile ? 'text-2xl tracking-[0.15em]' : 'text-5xl tracking-[0.2em]'
            } font-normal uppercase leading-tight`}
            style={{ fontFamily: headingFont, color: design.palette.textColor }}
          >
            {coupleName}
          </h2>

          <div
            className={`${
              isMobile ? 'w-40 aspect-[3/4]' : 'w-56 aspect-[3/4]'
            } rounded-xs overflow-hidden shadow-xl border-2 bg-black`}
            style={{ borderColor: design.palette.cardBg || '#FFFFFF' }}
          >
            <img
              src={displayCoverUrl}
              alt="Artwork"
              className="w-full h-full object-cover"
              style={{
                objectPosition: `${focalX}% ${focalY}%`,
                transform: `scale(${zoom / 100})`,
              }}
            />
          </div>

          <div className="text-[9px] font-mono tracking-widest uppercase opacity-60">
            <span>{eventDateFormatted}</span>
          </div>
        </div>
      );

    case 'faded_luxe': {
      const canvasBg = design.palette.canvasBg || '#FAF9F5';
      const textColor = design.palette.textColor || '#18181B';

      return (
        <div
          className={`relative isolate z-0 shrink-0 ${
            isMobile ? 'h-[420px]' : 'h-[480px]'
          } w-full flex flex-col justify-end overflow-hidden transition-colors duration-500`}
          style={{ backgroundColor: canvasBg, color: textColor }}
        >
          {/* Clear Background Photo */}
          <img
            src={displayCoverUrl}
            alt="Misty"
            className="absolute inset-0 w-full h-full object-cover opacity-85 sm:opacity-90 filter contrast-[1.02] brightness-[1.02]"
            style={{
              objectPosition: `${focalX}% ${focalY}%`,
              transform: `scale(${zoom / 100})`,
            }}
          />

          {/* Bottom-Up Gradient Fade (strictly 40%-50% from bottom per user request) */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background: `linear-gradient(to top, ${canvasBg} 0%, ${canvasBg}F2 18%, ${canvasBg}99 32%, ${canvasBg}26 44%, transparent 50%)`,
            }}
          />

          {/* Bottom Content: Stacked serif title, date, placed right at bottom */}
          <div className="relative z-10 px-4 pt-6 pb-2 sm:pb-3 text-center space-y-1.5 sm:space-y-2 mt-auto">
            <span className="text-[8px] sm:text-[9px] font-mono uppercase tracking-[0.25em] opacity-60 block font-semibold">
              GALLERY BY {studioName.toUpperCase()}
            </span>
            <h2
              className={`${isMobile ? 'text-2xl sm:text-3xl' : 'text-3xl sm:text-4xl'} font-normal uppercase leading-tight drop-shadow-xs`}
              style={{ fontFamily: headingFont }}
            >
              {coupleName}
            </h2>
            <span className="text-[10px] sm:text-xs font-mono tracking-wider opacity-75 block">{eventDateFormatted}</span>

            {/* Bottom Animated Arrow */}
            <div className="pt-1 flex flex-col items-center">
              <div className="w-px h-4 sm:h-6 bg-current opacity-30" />
              <ArrowDown className="w-3.5 h-3.5 opacity-60 animate-bounce pt-0.5" />
            </div>
          </div>
        </div>
      );
    }

    case 'split_atelier':
      return (
        <div
          className={`shrink-0 grid ${isMobile ? 'grid-cols-1' : 'grid-cols-2'} ${
            isMobile ? 'min-h-[440px]' : 'min-h-[480px]'
          } w-full border-b border-black/10 transition-colors duration-500`}
          style={{ backgroundColor: design.palette.canvasBg, color: design.palette.textColor }}
        >
          <div className="p-6 sm:p-8 flex flex-col justify-between space-y-4">
            {/* Gallery by {studioName} subtitle */}
            <div className="pt-2">
              <span
                className="text-[8px] sm:text-[9px] font-mono uppercase tracking-[0.25em] block font-bold"
                style={{ color: design.palette.accentColor }}
              >
                GALLERY BY {studioName.toUpperCase()}
              </span>
            </div>

            {/* Vertically centered couple name & date */}
            <div className="my-auto space-y-2">
              <h2
                className={`${isMobile ? 'text-2xl sm:text-3xl' : 'text-3xl sm:text-4xl'} font-bold uppercase leading-tight`}
                style={{ fontFamily: headingFont }}
              >
                {coupleName}
              </h2>
              <span className="text-[10px] font-mono opacity-70 block">{eventDateFormatted}</span>
            </div>

            {/* Animated scroll down indicator */}
            <div className="pb-2">
              <ArrowDown className="w-3.5 h-3.5 opacity-60 animate-bounce" />
            </div>
          </div>

          <div className="overflow-hidden bg-zinc-900 min-h-[220px] sm:min-h-full">
            <img
              src={displayCoverUrl}
              alt="Artwork"
              className="w-full h-full object-cover"
              style={{
                objectPosition: `${focalX}% ${focalY}%`,
                transform: `scale(${zoom / 100})`,
              }}
            />
          </div>
        </div>
      );

    case 'monochrome_portal':
      return (
        <div
          className={`relative isolate z-0 shrink-0 ${
            isMobile ? 'h-[460px]' : 'h-[520px]'
          } w-full flex flex-col justify-between items-center overflow-hidden text-center p-4 transition-colors duration-500`}
          style={{ backgroundColor: design.palette.canvasBg || '#09090B', color: design.palette.textColor || '#FFFFFF' }}
        >
          {/* Grayscale Wide Panorama Background with 40% Opacity */}
          <img
            src={displayCoverUrl}
            alt="Monochrome Backdrop"
            className="absolute inset-0 w-full h-full object-cover filter grayscale contrast-125 opacity-40 transition-transform duration-1000 ease-out"
            style={{
              objectPosition: `${focalX}% ${focalY}%`,
              transform: `scale(${zoom / 100})`,
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/20 to-black/85" />

          {/* Top Spacing (Brand name and fine art visuals removed per user request) */}
          <div className="h-4 w-full" />

          {/* Centerpiece Color Arch Portal Window (From User Photo 2) */}
          <div className="relative z-10 my-auto flex items-center justify-center">
            {/* Flanking Hairlines & Pill Badges */}
            <div className="absolute -left-16 sm:-left-24 top-1/2 -translate-y-1/2 hidden sm:flex items-center gap-1.5 text-[8px] font-mono tracking-widest text-white/80 uppercase">
              <span className="w-8 h-px" style={{ backgroundColor: design.palette.accentColor }} />
              <span className="px-2 py-0.5 rounded-full border border-white/25 bg-black/40 backdrop-blur-xs">STORY</span>
            </div>
            <div className="absolute -right-16 sm:-right-24 top-1/2 -translate-y-1/2 hidden sm:flex items-center gap-1.5 text-[8px] font-mono tracking-widest text-white/80 uppercase">
              <span className="px-2 py-0.5 rounded-full border border-white/25 bg-black/40 backdrop-blur-xs">GALLERY</span>
              <span className="w-8 h-px" style={{ backgroundColor: design.palette.accentColor }} />
            </div>

            {/* The Vibrant Color Arch Window Frame */}
            <div
              className={`${
                isMobile ? 'w-44 h-56' : 'w-56 h-72'
              } rounded-t-[100px] sm:rounded-t-[140px] rounded-b-xl overflow-hidden shadow-[0_20px_50px_rgba(0,0,0,0.85)] border-2 relative bg-zinc-900 group`}
              style={{ borderColor: design.palette.accentColor || 'rgba(255,255,255,0.45)' }}
            >
              <img
                src={displayCoverUrl}
                alt="Color Arch Portrait"
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                style={{
                  objectPosition: `${focalX}% ${focalY}%`,
                  transform: `scale(${zoom / 100})`,
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent pointer-events-none" />
            </div>
          </div>

          {/* Bottom Romantic Flourish Typography (Enlarged font, star icons removed per user request) */}
          <div className="relative z-10 pb-2 space-y-1 text-white">
            <h2
              className={`${
                isMobile ? 'text-3xl sm:text-4xl' : 'text-4xl sm:text-5xl md:text-6xl'
              } font-normal tracking-tight text-white uppercase drop-shadow-lg`}
              style={{ fontFamily: headingFont }}
            >
              {coupleName}
            </h2>
            <div className="flex items-center justify-center gap-2 text-[9px] font-mono text-zinc-300 tracking-widest">
              <span>{eventDateFormatted}</span>
              <span>•</span>
              <span>{countLabel}</span>
            </div>
            <div className="pt-1">
              <ArrowDown className="w-3.5 h-3.5 mx-auto text-white/60 animate-bounce" />
            </div>
          </div>
        </div>
      );

    case 'vintage_scrapbook': {
      const canvasBg = design.palette.canvasBg || '#FAF7F2';
      const textColor = design.palette.textColor || '#18181B';
      const accentColor = design.palette.accentColor || '#8B1E1E';

      return (
        <div
          className={`relative isolate z-0 shrink-0 ${
            isMobile ? 'min-h-[480px] p-4' : 'min-h-[540px] p-8'
          } w-full flex flex-col justify-between overflow-hidden border-b border-black/10 transition-colors duration-500`}
          style={{ backgroundColor: canvasBg, color: textColor }}
        >
          {/* Subtle Paper Grain Effect */}
          <div
            className="absolute inset-0 opacity-[0.035] pointer-events-none"
            style={{
              backgroundImage: `radial-gradient(${textColor} 1px, transparent 1px)`,
              backgroundSize: '16px 16px',
            }}
          />

          {/* Top Header Row (Studio name removed per user request) */}
          <div className="relative z-10 w-full flex justify-end">
            <div className="text-right leading-none space-y-0.5">
              <span className="text-[8px] font-mono uppercase tracking-[0.2em] opacity-50 block font-bold">OUR</span>
              <span
                className="text-2xl sm:text-3xl font-normal block"
                style={{ fontFamily: "'Great Vibes', cursive", color: accentColor }}
              >
                Forever
              </span>
              <span className="text-[7px] font-mono uppercase tracking-[0.25em] opacity-65 block font-semibold">
                CHAPTER
              </span>
            </div>
          </div>

          {/* Centerpiece Scrapbook Collage */}
          <div className={`relative z-10 my-auto ${isMobile ? 'flex flex-col items-center gap-5' : 'flex items-center justify-around gap-6'}`}>
            {/* Left Romantic Note & Circled Date */}
            <div className={`${isMobile ? 'text-center order-2 max-w-xs' : 'text-left max-w-[220px]'} space-y-3`}>
              <p className="text-[11px] sm:text-xs opacity-75 font-serif leading-relaxed italic">
                &ldquo;Every single chapter written with love, laughter, and timeless devotion.&rdquo;
              </p>
              <div className="pt-1 flex justify-center sm:justify-start" style={{ color: accentColor }}>
                <HandDrawnOval>
                  <span className="text-xs sm:text-sm font-serif italic tracking-wide font-semibold" style={{ color: accentColor }}>
                    {eventDateFormatted}
                  </span>
                </HandDrawnOval>
              </div>
            </div>

            {/* Right Tilted Polaroid Photo Card with Washi Tape */}
            <div className={`relative ${isMobile ? 'order-1' : ''}`}>
              {/* The White Bordered Photo Card */}
              <div
                className={`relative bg-white p-2.5 sm:p-3.5 pb-7 sm:pb-9 shadow-[0_22px_45px_rgba(0,0,0,0.18)] border border-stone-200/70 transform rotate-3 sm:rotate-4 hover:rotate-1 transition-transform duration-500 ${
                  isMobile ? 'w-48 sm:w-56' : 'w-56 sm:w-64'
                }`}
              >
                {/* Frosted Washi Tape Top-Left */}
                <div className="absolute -top-3 left-4 z-30">
                  <WashiTape className="transform -rotate-12" />
                </div>

                {/* Artwork Photo */}
                <div className="w-full aspect-[4/5] bg-stone-900 overflow-hidden relative">
                  <img
                    src={displayCoverUrl}
                    alt="Scrapbook Memory"
                    className="w-full h-full object-cover"
                    style={{
                      objectPosition: `${focalX}% ${focalY}%`,
                      transformOrigin: `${focalX}% ${focalY}%`,
                      transform: `scale(${zoom / 100})`,
                    }}
                  />
                </div>

                {/* Polaroid Bottom Caption */}
                <div className="pt-2 text-center">
                  <span
                    className="text-base sm:text-lg text-zinc-800 tracking-wide font-normal capitalize block px-1"
                    style={{ fontFamily: headingFont }}
                  >
                    {coupleName}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Studio Attribution & Scroll Indicator */}
          <div className="relative z-10 w-full pt-2 flex flex-col items-center justify-center space-y-1 text-center">
            <span className="text-[8px] font-mono uppercase tracking-[0.25em] text-zinc-400">
              GALLERY BY {studioName.toUpperCase()}
            </span>
            <ArrowDown className="w-3.5 h-3.5 text-zinc-400 animate-bounce" />
          </div>
        </div>
      );
    }

    case 'grand_maison': {
      const bgColor = design.palette.canvasBg && design.palette.canvasBg !== '#FAF9F5' ? design.palette.canvasBg : '#540B13';
      const textColor = design.palette.textColor && design.palette.textColor !== '#18181B' ? design.palette.textColor : '#FAF7F2';

      return (
        <div
          className={`relative isolate z-0 shrink-0 ${
            isMobile ? 'min-h-[500px] p-4' : 'min-h-[580px] p-8'
          } w-full flex flex-col justify-between items-center overflow-hidden transition-colors duration-500`}
          style={{ backgroundColor: bgColor, color: textColor }}
        >
          {/* Top Spacing / Mobile Header Quote (Per user photo: text on top for mobile) */}
          {isMobile ? (
            <div className="pt-2 pb-1 text-center">
              <span className="text-[10px] font-serif uppercase tracking-widest opacity-80 block">
                Creating your timeless love story
              </span>
            </div>
          ) : (
            <div className="h-2 sm:h-4 w-full" />
          )}

          {/* Center Visual: Portrait Image flanked by fine art quotes */}
          <div className="relative z-10 my-auto w-full max-w-4xl flex items-center justify-center sm:justify-around px-2">
            {/* Left Fine Art Quote (Desktop only) */}
            <div className="hidden sm:flex flex-col items-center text-center space-y-1.5 opacity-80 max-w-[140px]">
              <span className="text-[9px] font-serif uppercase tracking-widest leading-relaxed">
                Creating your timeless love story
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60" />
            </div>

            {/* Centered Vertical Portrait Frame */}
            <div
              className={`relative ${
                isMobile ? 'w-48 aspect-[3/4]' : 'w-56 sm:w-64 aspect-[3/4]'
              } overflow-hidden bg-stone-900 border border-white/20 shadow-md`}
            >
              <img
                src={displayCoverUrl}
                alt="Editorial Portrait"
                className="w-full h-full object-cover transition-transform duration-1000 ease-out"
                style={{
                  objectPosition: `${focalX}% ${focalY}%`,
                  transformOrigin: `${focalX}% ${focalY}%`,
                  transform: `scale(${zoom / 100})`,
                }}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent pointer-events-none" />
            </div>

            {/* Right Fine Art Quote (Desktop only, completely removed on mobile per user request) */}
            <div className="hidden sm:flex flex-col items-center text-center space-y-1.5 opacity-80 max-w-[140px]">
              <span className="text-[9px] font-serif uppercase tracking-widest leading-relaxed">
                Fine art wedding photography &amp; film
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60" />
            </div>
          </div>

          {/* Bottom Massive Haute-Couture Serif Typography - overlapping lower 25-30% of portrait photo */}
          <div className="relative z-20 w-full text-center -mt-12 sm:-mt-16 px-2 space-y-1">
            <h2
              className={`${
                isMobile ? 'text-2xl sm:text-3xl' : 'text-3xl sm:text-4xl md:text-5xl'
              } font-serif tracking-[0.12em] uppercase font-normal drop-shadow-xl leading-tight text-center max-w-full break-words`}
              style={{ fontFamily: headingFont }}
            >
              {coupleName}
            </h2>
            <div className="text-[9px] font-mono tracking-widest uppercase opacity-75 pt-1 text-center">
              {eventDateFormatted}
            </div>
            <div className="pt-1">
              <ArrowDown className="w-3.5 h-3.5 mx-auto opacity-70 animate-bounce" />
            </div>
          </div>
        </div>
      );
    }

    case 'editorial_poster': {
      const bgColor = design.palette.canvasBg || '#F2EFE9';
      const textColor = design.palette.textColor || '#18181B';
      const parts = coupleName.split(/\s*(?:&|and|\+)\s*/i).filter(Boolean);
      const initA = (parts[0] || coupleName || 'A').charAt(0).toUpperCase();
      const initB = (parts[1] || coupleName.slice(1) || 'B').charAt(0).toUpperCase();

      return (
        <div
          className={`relative isolate z-0 shrink-0 w-full ${
            isMobile ? 'p-2.5' : 'p-5'
          } transition-colors duration-500`}
          style={{ backgroundColor: `${textColor}14` }}
        >
          <div
            className={`relative w-full flex flex-col justify-between items-center overflow-hidden ${
              isMobile ? 'min-h-[480px] px-4 py-5' : 'min-h-[600px] px-10 py-8'
            }`}
            style={{ backgroundColor: bgColor, color: textColor }}
          >
            {/* Top 3-Column Editorial Metadata Row */}
            <div className="w-full flex items-center justify-between gap-2 text-[8px] font-mono uppercase tracking-[0.2em] opacity-75">
              <span className="truncate">Wedding Collection</span>
              <span
                className="relative inline-flex items-baseline justify-center opacity-100 select-none shrink-0"
                style={{ fontFamily: headingFont }}
              >
                <span className={`${isMobile ? 'text-lg' : 'text-2xl'} italic leading-none`}>{initA}</span>
                <span className={`${isMobile ? 'text-lg' : 'text-2xl'} font-normal leading-none -ml-1.5 translate-y-1`}>{initB}</span>
              </span>
              <span className="truncate text-right">{eventDateFormatted}</span>
            </div>

            {/* Giant Serif Headline + Spaced Subtitle */}
            <div className="w-full text-center pt-3 pb-2 space-y-1.5">
              <h2
                className={`${
                  isMobile ? 'text-[30px]' : 'text-6xl'
                } font-normal uppercase tracking-[0.04em] leading-[1.02] break-words`}
                style={{ fontFamily: headingFont }}
              >
                {coupleName}
              </h2>
              <span className="text-[9px] font-mono uppercase tracking-[0.55em] opacity-75 block pl-[0.55em]">
                Gallery
              </span>
            </div>

            {/* Centered Sharp Vertical Portrait Frame */}
            <div
              className={`${
                isMobile ? 'w-52 aspect-[4/5]' : 'w-72 aspect-[4/5]'
              } overflow-hidden bg-stone-200 my-3 shrink-0`}
            >
              <img
                src={displayCoverUrl}
                alt={coupleName}
                className="w-full h-full object-cover"
                style={{
                  objectPosition: `${focalX}% ${focalY}%`,
                  transformOrigin: `${focalX}% ${focalY}%`,
                  transform: `scale(${zoom / 100})`,
                }}
              />
            </div>

            {/* Poetic Italic Tagline + Metadata Line */}
            <div className="w-full text-center space-y-2 pb-3">
              <p
                className={`${isMobile ? 'text-sm' : 'text-lg'} italic font-normal opacity-90`}
                style={{ fontFamily: headingFont }}
              >
                relive the way it felt.
              </p>
              <div className="text-[8px] font-mono uppercase tracking-[0.22em] opacity-65 flex items-center justify-center flex-wrap gap-x-2.5 gap-y-1">
                <span>{countLabel}</span>
                <span>•</span>
                <span>Full Resolution</span>
                <span>•</span>
                <span>Private Archive</span>
              </div>
            </div>

            {/* Hairline Divider + Bottom 3-Column Footer */}
            <div
              className="w-full border-t pt-3 flex items-center justify-between gap-2 text-[8px] font-mono uppercase tracking-[0.18em]"
              style={{ borderColor: `${textColor}30` }}
            >
              <span
                className={`${isMobile ? 'text-[10px]' : 'text-xs'} font-bold italic normal-case tracking-tight truncate max-w-[140px]`}
                style={{ fontFamily: headingFont }}
              >
                {studioName}
              </span>
              <span className="opacity-70 text-center hidden sm:inline truncate">
                Curated Wedding Gallery
              </span>
              <ArrowDown className="w-3.5 h-3.5 opacity-60 animate-bounce shrink-0" />
            </div>
          </div>
        </div>
      );
    }

    case 'postage_stamp': {
      const isCustom = design.palette.canvasBg && design.palette.canvasBg !== '#FAF9F5';
      const bgColor = isCustom ? design.palette.canvasBg : '#42593F';
      const textColor = isCustom ? design.palette.textColor : '#F5EFE2';
      const stampBorderColor = design.palette.cardBg && design.palette.cardBg !== '#FFFFFF'
        ? design.palette.cardBg
        : '#EFE7D6';
      const yearLabel = eventDateFormatted.match(/\d{4}/)?.[0] || '2026';
      const parts = coupleName.split(/\s*(&|and|\+)\s*/i).filter(Boolean);
      const firstLine = parts.length >= 2 ? `${parts[0].trim()} &` : coupleName;
      const secondLine = parts.length >= 3 ? parts.slice(2).join(' ').trim() : '';

      return (
        <div
          className={`relative isolate z-0 shrink-0 w-full flex flex-col items-center justify-center overflow-hidden transition-colors duration-500 ${
            isMobile ? 'min-h-[500px] px-5 py-10 gap-6' : 'min-h-[600px] px-10 py-14 gap-8'
          }`}
          style={{ backgroundColor: bgColor, color: textColor }}
        >
          {/* Authentic Organic Paper / Film Noise Overlay */}
          <div
            className="absolute inset-0 opacity-28 mix-blend-overlay pointer-events-none"
            style={{ backgroundImage: PAPER_NOISE_SVG, backgroundSize: '180px 180px' }}
          />
          <div
            className="absolute inset-0 opacity-12 pointer-events-none"
            style={{ backgroundImage: PAPER_NOISE_SVG, backgroundSize: '260px 260px' }}
          />

          {/* Centered Vintage Perforated Postage Stamp Frame (Truly Transparent Holes) */}
          <div className="relative z-10 drop-shadow-[0_18px_28px_rgba(0,0,0,0.28)]">
            <StampFrame
              stampColor={stampBorderColor}
              padding={isMobile ? 8 : 11}
              holeRadius={isMobile ? 3.8 : 4.6}
              step={isMobile ? 13 : 16}
            >
              {/* Inner Stamp Photograph */}
              <div
                className={`relative overflow-hidden bg-stone-800 ${
                  isMobile ? 'w-[220px] aspect-[3/4]' : 'w-[300px] aspect-[3/4]'
                }`}
              >
                <img
                  src={displayCoverUrl}
                  alt={coupleName}
                  className="w-full h-full object-cover"
                  style={{
                    objectPosition: `${focalX}% ${focalY}%`,
                    transformOrigin: `${focalX}% ${focalY}%`,
                    transform: `scale(${zoom / 100})`,
                  }}
                />
                {/* Soft Top & Bottom Scrim for Crisp White Stamp Typography */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/25 pointer-events-none" />

                {/* Top Corner Stamp Markings */}
                <div
                  className="absolute top-2.5 left-3 right-3 flex items-center justify-between text-white/95 font-serif"
                  style={{ fontFamily: headingFont }}
                >
                  <span className={`${isMobile ? 'text-xs' : 'text-sm'} tracking-wide`}>{yearLabel}</span>
                  <span className={`${isMobile ? 'text-[9px]' : 'text-[11px]'} uppercase tracking-[0.22em]`}>
                    Wedding
                  </span>
                </div>

                {/* Bottom-Left Stacked Couple Title */}
                <div
                  className="absolute bottom-3 left-3 right-3 text-left text-white drop-shadow-md leading-[1.08]"
                  style={{ fontFamily: headingFont }}
                >
                  <div className={`${isMobile ? 'text-xl' : 'text-2xl'} font-normal`}>{firstLine}</div>
                  {secondLine && (
                    <div className={`${isMobile ? 'text-xl' : 'text-2xl'} font-normal`}>{secondLine}</div>
                  )}
                </div>
              </div>
            </StampFrame>
          </div>

          {/* Minimal Studio Signature Below Stamp */}
          <div className="relative z-10 text-center space-y-1">
            <div className={`${isMobile ? 'text-xs' : 'text-sm'} tracking-wide`}>
              <span className="opacity-85">gallery </span>
              <span className="italic" style={{ fontFamily: headingFont }}>poet</span>
              <span className="opacity-85"> collection</span>
            </div>
            <div className="text-[11px] opacity-75 font-serif">by {studioName}</div>
            <div className="pt-2">
              <ArrowDown className="w-3.5 h-3.5 mx-auto opacity-65 animate-bounce" />
            </div>
          </div>
        </div>
      );
    }

    case 'heirloom_stamp': {
      const isCustom = design.palette.canvasBg && design.palette.canvasBg !== '#FAF9F5';
      const bgColor = isCustom ? design.palette.canvasBg : '#5A2D29';
      const lightBg = isHexLight(bgColor);
      const textColor = isCustom ? design.palette.textColor : '#F2EAE0';
      const accentOrText = design.palette.accentColor && !isHexLight(design.palette.accentColor)
        ? design.palette.accentColor
        : (textColor || '#3A2B1D');
      const stampBorderColor = lightBg
        ? accentOrText
        : (design.palette.cardBg && design.palette.cardBg !== '#FFFFFF' ? design.palette.cardBg : '#F2EAE0');
      const nameParts = coupleName.split(/\s*(?:&|and|\+)\s*/i).filter(Boolean);
      const hasPair = nameParts.length >= 2;
      const firstName = hasPair ? nameParts[0].trim() : coupleName;
      const secondName = hasPair ? nameParts.slice(1).join(' ').trim() : '';

      return (
        <div
          className={`relative isolate z-0 shrink-0 w-full flex flex-col justify-between overflow-hidden transition-colors duration-500 ${
            isMobile ? 'min-h-[520px] px-5 py-6' : 'min-h-[620px] px-10 py-8'
          }`}
          style={{ backgroundColor: bgColor, color: textColor }}
        >
          {/* Heavy Rich Organic Paper / Leather Noise (works on ANY selected color) */}
          <div
            className="absolute inset-0 opacity-55 mix-blend-overlay pointer-events-none"
            style={{ backgroundImage: HEAVY_PAPER_NOISE_SVG, backgroundSize: '150px 150px' }}
          />
          <div
            className="absolute inset-0 opacity-24 mix-blend-soft-light pointer-events-none"
            style={{ backgroundImage: PAPER_NOISE_SVG, backgroundSize: '210px 210px' }}
          />

          {/* Top Aesthetic Couple Name: mobile = full name; desktop = "&" centered on top */}
          <div className="relative z-10 w-full text-center pt-1">
            {!isMobile && hasPair ? (
              <span
                className="text-5xl italic font-normal leading-none opacity-95 block"
                style={{ fontFamily: headingFont }}
              >
                &amp;
              </span>
            ) : (
              <h2
                className={`${isMobile ? 'text-2xl' : 'text-4xl'} font-normal tracking-[0.04em] leading-tight`}
                style={{ fontFamily: headingFont }}
              >
                {coupleName}
              </h2>
            )}
          </div>

          {/* Center Tilted Perforated Stamp + Botanical Seal + Flying Dove Collage */}
          <div className="relative z-10 my-auto flex flex-col items-center justify-center py-5">
            <div className="relative w-full flex items-center justify-center">
              {/* Desktop Left Side: First Name */}
              {!isMobile && hasPair && (
                <div className="flex-1 text-right pr-8 min-w-0">
                  <span
                    className="text-4xl font-normal tracking-[0.04em] leading-tight block truncate"
                    style={{ fontFamily: headingFont }}
                  >
                    {firstName}
                  </span>
                </div>
              )}

              <div className="relative flex items-center justify-center shrink-0">
                {/* Tilted Cream Perforated Stamp Card (Vector SVG Mask — Zero Seams) */}
                <div className="-rotate-12 drop-shadow-[0_20px_30px_rgba(0,0,0,0.4)] relative z-10">
                  <StampFrame
                    stampColor={stampBorderColor}
                    padding={isMobile ? 6 : 9}
                    holeRadius={isMobile ? 3.2 : 4}
                    step={isMobile ? 11 : 14}
                  >
                    <div className={`${isMobile ? 'w-[165px]' : 'w-[235px]'} aspect-[3/4] overflow-hidden bg-zinc-900`}>
                      <img
                        src={displayCoverUrl}
                        alt={coupleName}
                        className="w-full h-full object-cover grayscale contrast-115"
                        style={{
                          objectPosition: `${focalX}% ${focalY}%`,
                          transformOrigin: `${focalX}% ${focalY}%`,
                          transform: `scale(${zoom / 100})`,
                        }}
                      />
                    </div>
                  </StampFrame>
                </div>

                {/* Overlapping Exact Woodcut Botanical Circular Seal */}
                <HeirloomFloralSeal
                  color={stampBorderColor}
                  className={`${isMobile ? 'w-28 h-28 -ml-11' : 'w-40 h-40 -ml-16'} relative z-20 pointer-events-none shrink-0 drop-shadow-sm`}
                />
              </div>

              {/* Desktop Right Side: Second Name */}
              {!isMobile && hasPair && (
                <div className="flex-1 text-left pl-4 min-w-0">
                  <span
                    className="text-4xl font-normal tracking-[0.04em] leading-tight block truncate"
                    style={{ fontFamily: headingFont }}
                  >
                    {secondName}
                  </span>
                </div>
              )}
            </div>

            {/* Dove + Clean Tilted Caption Block (No "Private Archive") */}
            <div className="relative z-10 w-full flex items-start justify-center gap-2 mt-3">
              <HeirloomDove
                color={stampBorderColor}
                className={`${isMobile ? 'w-16 h-11 -mt-2' : 'w-24 h-16 -mt-3'} opacity-90 shrink-0 pointer-events-none`}
              />
              <div
                className={`-rotate-12 ${isMobile ? 'text-[8px] pt-2' : 'text-[10.5px] pt-3'} font-mono uppercase tracking-[0.18em] text-left opacity-92 leading-relaxed`}
              >
                <div>{studioName} • Wedding</div>
                <div>{eventDateFormatted} • {countLabel}</div>
              </div>
            </div>
          </div>

          {/* Bottom 2-Column Signature & Rounded Pill Arrow */}
          <div className="relative z-10 w-full flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div
                className={`${isMobile ? 'text-xs' : 'text-sm'} font-medium leading-tight truncate`}
                style={{ fontFamily: headingFont }}
              >
                {studioName}
              </div>
              <div className="text-[8px] font-mono uppercase tracking-[0.18em] opacity-75">
                Wedding Gallery
              </div>
            </div>
            <div
              className={`${isMobile ? 'px-3 py-1' : 'px-4 py-1.5'} rounded-full border flex items-center justify-center shrink-0`}
              style={{ borderColor: `${textColor}B3` }}
            >
              <span className="text-xs leading-none">→</span>
            </div>
          </div>
        </div>
      );
    }

    case 'envelope_keepsake': {
      const envColor = design.palette.cardBg && design.palette.cardBg !== '#FFFFFF'
        ? design.palette.cardBg
        : '#E8DFD5';
      return (
        <EnvelopeHero
          coverUrl={displayCoverUrl}
          coupleName={coupleName}
          studioName={studioName}
          eventDateFormatted={eventDateFormatted}
          headingFont={headingFont}
          envelopeColor={envColor}
          textColor={design.palette.textColor || '#272320'}
          accentColor={design.palette.accentColor || '#52634F'}
          bgColor={design.palette.canvasBg || '#1C1C1F'}
          focalX={focalX}
          focalY={focalY}
          zoom={zoom}
          isMobile={isMobile}
        />
      );
    }

    case 'royal_cameo': {
      return (
        <RoyalCameoHero
          coverUrl={displayCoverUrl}
          coupleName={coupleName}
          studioName={studioName}
          eventDateFormatted={eventDateFormatted}
          headingFont={headingFont}
          bgColor={design.palette.canvasBg || '#DEDBD2'}
          textColor={design.palette.textColor || '#2F2C27'}
          accentColor={design.palette.accentColor || '#8C7A63'}
          focalX={focalX}
          focalY={focalY}
          zoom={zoom}
          isMobile={isMobile}
        />
      );
    }

    case 'lucky_card': {
      return (
        <PlayingCardHero
          coverUrl={displayCoverUrl}
          coupleName={coupleName}
          studioName={studioName}
          eventDateFormatted={eventDateFormatted}
          headingFont={headingFont}
          bgColor={design.palette.canvasBg || '#1A2823'}
          cardColor={design.palette.cardBg && design.palette.cardBg !== '#FFFFFF' ? design.palette.cardBg : '#E6DDD0'}
          accentColor={design.palette.accentColor || '#7C1A1F'}
          textColor={design.palette.textColor || '#F5EFE2'}
          focalX={focalX}
          focalY={focalY}
          zoom={zoom}
          isMobile={isMobile}
        />
      );
    }

    case 'cinema_reveal': {
      return (
        <CinemaRevealHero
          coverUrl={displayCoverUrl}
          coupleName={coupleName}
          studioName={studioName}
          eventDateFormatted={eventDateFormatted}
          headingFont={headingFont}
          bgColor={design.palette.canvasBg || '#FFFFFF'}
          textColor={design.palette.textColor || '#FFFFFF'}
          accentColor={design.palette.accentColor || '#FFFFFF'}
          stampColor={design.palette.cardBg || '#FFFFFF'}
          focalX={focalX}
          focalY={focalY}
          zoom={zoom}
          isMobile={isMobile}
        />
      );
    }
  }
}
