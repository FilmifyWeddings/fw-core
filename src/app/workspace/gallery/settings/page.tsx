'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Settings,
  Sparkles,
  Camera,
  Globe,
  Phone,
  Mail,
  MapPin,
  MessageCircle,
  Save,
  Check,
  Palette,
  Layout,
  Smartphone,
  Monitor,
  Sliders,
  Shield,
  Heart,
  ChevronRight,
  UploadCloud,
  Image as ImageIcon,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';
import { useWorkspace } from '@/lib/context/BhamstraContext';
import StudioCoreLiquidLoader from '@/components/ui/StudioCoreLiquidLoader';
import GalleryDesignStudio from '@/components/gallery/GalleryDesignStudio';
import CountryPhoneInput from '@/components/ui/CountryPhoneInput';
import GalleryWhatsAppLogsPanel from '@/components/gallery/GalleryWhatsAppLogsPanel';
import GalleryShareTemplatesEditor from '@/components/gallery/GalleryShareTemplatesEditor';

function InstagramIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5"/>
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/>
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5"/>
    </svg>
  );
}

function YoutubeIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z"/>
      <polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02"/>
    </svg>
  );
}

function FacebookIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>
    </svg>
  );
}

function WhatsAppIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M20.52 3.48A11.86 11.86 0 0 0 12.06 0C5.47 0 .1 5.37.1 11.96c0 2.11.55 4.17 1.6 5.99L0 24l6.2-1.62a11.92 11.92 0 0 0 5.86 1.5h.01c6.59 0 11.96-5.37 11.96-11.96 0-3.2-1.25-6.2-3.51-8.44ZM12.07 21.86h-.01a9.89 9.89 0 0 1-5.04-1.38l-.36-.21-3.68.96.98-3.59-.23-.37a9.88 9.88 0 0 1-1.52-5.31c0-5.46 4.44-9.9 9.9-9.9 2.64 0 5.13 1.03 7 2.9a9.84 9.84 0 0 1 2.9 7c0 5.46-4.44 9.9-9.94 9.9Zm5.43-7.41c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.76-1.66-2.06-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.61-.92-2.21-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.62.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.69.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35Z" />
    </svg>
  );
}

interface GallerySettingsData {
  studio_name: string;
  studio_subtitle: string;
  owner_name: string;
  tagline: string;
  about_bio: string;
  logo_url: string;
  favicon_url: string;
  phone: string;
  email: string;
  website: string;
  google_maps_url: string;
  studio_address: string;
  social_links: {
    instagram: string;
    facebook: string;
    youtube: string;
    whatsapp: string;
  };
  social_visibility: {
    whatsapp: boolean;
    instagram: boolean;
    facebook: boolean;
    youtube: boolean;
  };
  template_preset: 'royal_classic' | 'minimalist_ivory' | 'cinematic_velvet';
  accent_color: string;
  font_pairing: 'playfair_inter' | 'cormorant_jakarta' | 'cinzel_outfit' | 'syne_inter';
  show_branding_watermark: boolean;
  enable_client_favorites: boolean;
  enable_pin_protection_default: boolean;
  cover_focal_point: { x: number; y: number };
  cover_zoom: number;
  cover_overlay_opacity: number;
  gallery_design?: any;
}

const DEFAULT_SETTINGS: GallerySettingsData = {
  studio_name: 'StudioCore Photography',
  studio_subtitle: 'Luxury Wedding Photography & Cinematography',
  owner_name: 'Lead Artist',
  tagline: 'Preserving Sacred & Timeless Celebrations',
  about_bio: 'Crafting heartfelt visual legacies for couples who cherish authentic emotion, cinematic beauty, and timeless romance.',
  logo_url: '',
  favicon_url: '',
  phone: '+91 98765 43210',
  email: 'studio@studiocore.in',
  website: 'https://studiocore.in',
  google_maps_url: '',
  studio_address: 'Bandra West, Mumbai, Maharashtra 400050',
  social_links: {
    instagram: 'https://instagram.com/',
    facebook: 'https://facebook.com/',
    youtube: 'https://youtube.com/',
    whatsapp: '+919876543210',
  },
  social_visibility: {
    whatsapp: true,
    instagram: true,
    facebook: true,
    youtube: true,
  },
  template_preset: 'royal_classic',
  accent_color: '#D97706',
  font_pairing: 'cormorant_jakarta',
  show_branding_watermark: true,
  enable_client_favorites: true,
  enable_pin_protection_default: false,
  cover_focal_point: { x: 50, y: 50 },
  cover_zoom: 1,
  cover_overlay_opacity: 40,
};

type ActiveTab = 'profile' | 'branding' | 'design' | 'share_messages' | 'whatsapp_logs';

export default function GallerySettingsPage() {
  const { workspaceId, activeWorkspace, workspaceName, workspaceConfig, userId, loading: wsLoading } = useWorkspace();
  const effectiveWsId = workspaceId || activeWorkspace?.workspaceId || userId || '';
  const effectiveLogo = workspaceConfig?.logoUrl || activeWorkspace?.avatarUrl || '';

  const [activeTab, setActiveTab] = useState<ActiveTab>('profile');
  const [settings, setSettings] = useState<GallerySettingsData>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [logoInput, setLogoInput] = useState('');

  // Load existing gallery settings & auto-sync with CRM workspace profile
  useEffect(() => {
    async function loadSettings() {
      if (!effectiveWsId) {
        if (!wsLoading) setLoading(false);
        return;
      }
      try {
        const res = await fetch(`/api/gallery/settings?workspace_id=${encodeURIComponent(effectiveWsId)}`);
        const json = await res.json();
        if (json.success && json.settings) {
          const syncedBrand = activeWorkspace?.studioName || workspaceName || json.settings.studio_name || '';
          const syncedLogo = workspaceConfig?.logoUrl || activeWorkspace?.avatarUrl || json.settings.logo_url || '';

          setSettings({
            ...DEFAULT_SETTINGS,
            ...json.settings,
            studio_name: json.settings.studio_name || syncedBrand,
            logo_url: json.settings.logo_url || syncedLogo,
            social_links: {
              ...DEFAULT_SETTINGS.social_links,
              ...(json.settings.social_links || {}),
            },
            social_visibility: {
              ...DEFAULT_SETTINGS.social_visibility,
              ...(json.settings.social_visibility || {}),
            },
          });
          setLogoInput(json.settings.logo_url || syncedLogo);
        }
      } catch (err) {
        console.error('Failed to load gallery settings:', err);
      } finally {
        setLoading(false);
      }
    }
    loadSettings();
  }, [effectiveWsId, wsLoading, activeWorkspace, workspaceName, workspaceConfig]);

  // Handle Save
  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!effectiveWsId) return;

    setSaving(true);
    setSaveSuccess(false);

    try {
      const resolvedLogo = logoInput.trim() || effectiveLogo || settings.logo_url;
      const payload = {
        ...settings,
        logo_url: resolvedLogo,
      };

      const res = await fetch('/api/gallery/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspace_id: effectiveWsId,
          settings: payload,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 3000);
      } else {
        alert(json.error || 'Failed to save settings');
      }
    } catch (err: any) {
      alert(`Error saving settings: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  const tabs: { id: ActiveTab; label: string; icon: any; desc: string }[] = [
    { id: 'profile', label: 'Profile & Identity', icon: Camera, desc: 'Studio name, bio & guest portal logo' },
    { id: 'branding', label: 'Branding & Social', icon: Globe, desc: 'Contact info, phone & social channels' },
    { id: 'design', label: 'Design & Templates', icon: Palette, desc: 'Color palettes, typography & themes' },
    { id: 'share_messages', label: 'Share Messages', icon: MessageCircle, desc: 'Custom WhatsApp templates for Guest, Full & Selection links' },
    { id: 'whatsapp_logs', label: 'WhatsApp Logs', icon: WhatsAppIcon, desc: 'Card-wise guest dispatch & anti-ban audit' },
  ];

  if (loading) {
    return <StudioCoreLiquidLoader label="Loading Gallery Settings..." fullscreen={false} />;
  }

  return (
    <div className="min-h-screen bg-[#FAF9F5] text-zinc-900 font-sans p-3 sm:p-6 lg:p-8 space-y-4 sm:space-y-6 max-w-[1440px] mx-auto">
      
      {/* ─────────────────────────────────────────────────────────────
          1. HEADER & SAVE BAR
      ───────────────────────────────────────────────────────────── */}
      <div className="bg-white rounded-3xl p-6 sm:p-8 border border-[#E7E2D8] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center border border-amber-200 shadow-2xs">
              <Settings className="w-4 h-4 text-amber-700" />
            </span>
            <span className="text-[11px] font-black uppercase tracking-wider bg-[#F4F1EA] text-zinc-600 px-3 py-1 rounded-full border border-[#E7E2D8]">
              AI Gallery Customizer
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-zinc-900 tracking-tight">
            Gallery Brand Settings
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 font-medium">
            Customize how your studio looks and feels across all public client galleries and QR guest portals.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/workspace/gallery"
            className="px-4 py-2.5 rounded-full bg-[#F4F1EA] hover:bg-white text-zinc-700 font-bold text-xs border border-[#E7E2D8] transition"
          >
            ← Back to Events
          </Link>

          <button
            onClick={() => handleSave()}
            disabled={saving}
            className={`px-6 py-2.5 rounded-full font-bold text-xs transition-all flex items-center gap-2 shadow-sm cursor-pointer select-none ${
              saveSuccess
                ? 'bg-emerald-600 text-white shadow-emerald-600/20'
                : 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white shadow-amber-500/20'
            }`}
          >
            {saving ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-white" />
            ) : saveSuccess ? (
              <Check className="w-3.5 h-3.5 text-white" />
            ) : (
              <Save className="w-3.5 h-3.5 text-white" />
            )}
            <span>{saving ? 'Saving...' : saveSuccess ? 'Saved Perfectly!' : 'Save Settings'}</span>
          </button>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          2. LEFT VERTICAL MENU + RIGHT CONTENT PANEL
      ───────────────────────────────────────────────────────────── */}
      <div className="flex flex-col lg:flex-row gap-5 items-start">
        <aside className="group w-full lg:w-[68px] lg:hover:w-64 transition-all duration-200 shrink-0 flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-hidden pb-1 lg:pb-2 lg:sticky lg:top-6 bg-white rounded-3xl p-2 border border-[#E7E2D8] shadow-2xs">
          {tabs.map((tab) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                title={tab.label}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-3 px-2.5 lg:px-2 lg:group-hover:px-3 py-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer shrink-0 lg:w-full text-left overflow-hidden whitespace-nowrap ${
                  isSelected
                    ? 'bg-amber-50 text-zinc-900 border border-amber-200/80 shadow-2xs'
                    : 'bg-transparent text-zinc-600 hover:text-zinc-900 hover:bg-[#FAF9F5] border border-transparent'
                }`}
              >
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  isSelected ? 'bg-amber-500 text-white shadow-2xs' : 'bg-[#F4F1EA] text-zinc-500'
                }`}>
                  <tab.icon className="w-4 h-4" />
                </div>
                <div className="min-w-0 lg:opacity-0 lg:group-hover:opacity-100 transition-opacity duration-150">
                  <span className="block leading-tight font-extrabold truncate">{tab.label}</span>
                  <span className="hidden lg:block text-[10px] font-normal text-zinc-400 mt-0.5 truncate">{tab.desc}</span>
                </div>
              </button>
            );
          })}
        </aside>

        {/* RIGHT: TAB CONTENT PANELS */}
        <div className={`flex-1 min-w-0 w-full bg-white rounded-3xl border border-[#E7E2D8] shadow-2xs ${activeTab === 'design' ? 'p-0' : 'p-6 sm:p-8 space-y-6'}`}>

        {/* TAB 1: PROFILE & IDENTITY */}
        {activeTab === 'profile' && (
          <div className="space-y-6 max-w-3xl">
            <div className="space-y-1">
              <h2 className="text-lg font-black text-zinc-900">Studio Profile &amp; Portal Identity</h2>
              <p className="text-xs text-zinc-500 font-medium">
                Information displayed in client gallery footers, headers, and the mobile guest scanner.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-zinc-700">Studio Brand Name *</label>
                <input
                  type="text"
                  value={settings.studio_name}
                  onChange={(e) => setSettings({ ...settings, studio_name: e.target.value })}
                  placeholder="e.g. Royal Wedding Cinema"
                  className="w-full px-4 py-2.5 bg-[#FBF9F5] rounded-2xl border border-[#E7E2D8] text-xs font-bold text-zinc-900 focus:bg-white focus:outline-hidden focus:border-amber-500 transition"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-zinc-700">Studio Subtitle</label>
                <input
                  type="text"
                  value={settings.studio_subtitle || ''}
                  onChange={(e) => setSettings({ ...settings, studio_subtitle: e.target.value })}
                  placeholder="e.g. Luxury Wedding Photography & Cinematography"
                  className="w-full px-4 py-2.5 bg-[#FBF9F5] rounded-2xl border border-[#E7E2D8] text-xs font-bold text-zinc-900 focus:bg-white focus:outline-hidden focus:border-amber-500 transition"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-zinc-700">Owner / Lead Photographer</label>
                <input
                  type="text"
                  value={settings.owner_name}
                  onChange={(e) => setSettings({ ...settings, owner_name: e.target.value })}
                  placeholder="e.g. Rohan Verma"
                  className="w-full px-4 py-2.5 bg-[#FBF9F5] rounded-2xl border border-[#E7E2D8] text-xs font-bold text-zinc-900 focus:bg-white focus:outline-hidden focus:border-amber-500 transition"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-zinc-700">About Studio Bio</label>
              <textarea
                rows={3}
                value={settings.about_bio}
                onChange={(e) => setSettings({ ...settings, about_bio: e.target.value })}
                placeholder="Write a brief introduction about your studio's creative philosophy..."
                className="w-full px-4 py-2.5 bg-[#FBF9F5] rounded-2xl border border-[#E7E2D8] text-xs font-medium text-zinc-900 focus:bg-white focus:outline-hidden focus:border-amber-500 transition resize-none"
              />
            </div>

            {/* Auto-Synced Studio Profile & Logo Card */}
            <div className="p-5 rounded-2xl bg-[#FBF9F5] border border-[#E7E2D8] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                {(logoInput || effectiveLogo || settings.logo_url) ? (
                  <div className="w-14 h-14 rounded-2xl bg-white border border-[#E7E2D8] p-1.5 flex items-center justify-center overflow-hidden shadow-2xs shrink-0">
                    <img
                      src={logoInput || effectiveLogo || settings.logo_url}
                      alt="Studio Logo"
                      className="max-w-full max-h-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-amber-600 to-amber-400 text-white font-serif font-black flex items-center justify-center text-xl shadow-xs shrink-0">
                    {(settings.studio_name || 'S').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-zinc-900 block">{settings.studio_name || 'Studio Profile'}</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                      ✓ Auto-Synced
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-500 leading-snug">
                    Official studio logo &amp; brand name automatically synchronize from your CRM workspace profile across all client galleries, covers, and headers.
                  </p>
                </div>
              </div>

              <Link
                href="/workspace/settings"
                className="px-3.5 py-2 rounded-xl bg-white border border-[#E7E2D8] hover:border-amber-400 text-zinc-700 text-xs font-bold transition text-center shrink-0 shadow-2xs hover:text-amber-700"
              >
                Manage Studio Profile →
              </Link>
            </div>
          </div>
        )}

        {/* TAB 2: BRANDING & SOCIAL */}
        {activeTab === 'branding' && (
          <div className="space-y-6 max-w-3xl">
            <div className="space-y-1">
              <h2 className="text-lg font-black text-zinc-900">Branding, Contacts &amp; Social Channels</h2>
              <p className="text-xs text-zinc-500 font-medium">
                Provide contact info and authentic social handles so clients and event guests can connect directly with you.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-zinc-700 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-amber-600" />
                  <span>Studio Phone Number</span>
                </label>
                <input
                  type="text"
                  value={settings.phone}
                  onChange={(e) => setSettings({ ...settings, phone: e.target.value })}
                  placeholder="+91 98765 43210"
                  className="w-full px-4 py-2.5 bg-[#FBF9F5] rounded-2xl border border-[#E7E2D8] text-xs font-bold text-zinc-900 focus:bg-white focus:outline-hidden focus:border-amber-500 transition"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-zinc-700 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-amber-600" />
                  <span>Public Email Address</span>
                </label>
                <input
                  type="email"
                  value={settings.email}
                  onChange={(e) => setSettings({ ...settings, email: e.target.value })}
                  placeholder="hello@studio.in"
                  className="w-full px-4 py-2.5 bg-[#FBF9F5] rounded-2xl border border-[#E7E2D8] text-xs font-bold text-zinc-900 focus:bg-white focus:outline-hidden focus:border-amber-500 transition"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-zinc-700 flex items-center gap-1.5">
                  <Globe className="w-3.5 h-3.5 text-amber-600" />
                  <span>Website URL</span>
                </label>
                <input
                  type="url"
                  value={settings.website}
                  onChange={(e) => setSettings({ ...settings, website: e.target.value })}
                  placeholder="https://studiocore.in"
                  className="w-full px-4 py-2.5 bg-[#FBF9F5] rounded-2xl border border-[#E7E2D8] text-xs font-bold text-zinc-900 focus:bg-white focus:outline-hidden focus:border-amber-500 transition"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-zinc-700 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-amber-600" />
                  <span>Google Maps Review URL</span>
                </label>
                <input
                  type="url"
                  value={settings.google_maps_url}
                  onChange={(e) => setSettings({ ...settings, google_maps_url: e.target.value })}
                  placeholder="https://maps.app.goo.gl/..."
                  className="w-full px-4 py-2.5 bg-[#FBF9F5] rounded-2xl border border-[#E7E2D8] text-xs font-bold text-zinc-900 focus:bg-white focus:outline-hidden focus:border-amber-500 transition"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-zinc-700">Studio Address</label>
              <input
                type="text"
                value={settings.studio_address}
                onChange={(e) => setSettings({ ...settings, studio_address: e.target.value })}
                placeholder="e.g. 402, Signature Tower, Mumbai, India"
                className="w-full px-4 py-2.5 bg-[#FBF9F5] rounded-2xl border border-[#E7E2D8] text-xs font-bold text-zinc-900 focus:bg-white focus:outline-hidden focus:border-amber-500 transition"
              />
            </div>

            {/* Social Channels with Monochrome Authentic Icons & Uniform Toggles */}
            <div className="p-5 rounded-3xl bg-[#FBF9F5] border border-[#E7E2D8] space-y-4">
              <div className="space-y-0.5">
                <span className="text-xs font-black text-zinc-900 block">Social Media Handles</span>
                <span className="text-[11px] text-zinc-400">Direct links displayed as luxury buttons on the client portal</span>
              </div>

              <div className="grid grid-cols-1 gap-3.5">
                {/* 1. WhatsApp */}
                <div className="p-4 rounded-2xl bg-white border border-[#E7E2D8] shadow-2xs space-y-3 transition">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#F4F1EA] border border-[#E7E2D8] text-zinc-700 flex items-center justify-center shrink-0 overflow-hidden p-1.5">
                        <img src="/assets/icons/Whatsapp.png" alt="WhatsApp" className="w-full h-full object-contain grayscale opacity-80" />
                      </div>
                      <div>
                        <span className="text-xs font-black text-zinc-900 leading-tight block">WhatsApp Contact</span>
                        <span className="text-[11px] text-zinc-400 font-medium">Click-to-chat button on gallery footer</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className={`text-[10px] font-bold uppercase tracking-wider ${settings.social_visibility?.whatsapp !== false ? 'text-zinc-900' : 'text-zinc-400'}`}>
                        {settings.social_visibility?.whatsapp !== false ? 'Shown' : 'Hidden'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.social_visibility?.whatsapp !== false}
                        onClick={() => {
                          const curr = settings.social_visibility?.whatsapp !== false;
                          setSettings({
                            ...settings,
                            social_visibility: {
                              ...settings.social_visibility,
                              whatsapp: !curr,
                            },
                          });
                        }}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                          settings.social_visibility?.whatsapp !== false ? 'bg-zinc-900' : 'bg-zinc-200'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            settings.social_visibility?.whatsapp !== false ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                  <div>
                    <CountryPhoneInput
                      value={settings.social_links.whatsapp}
                      onChange={(full) =>
                        setSettings({
                          ...settings,
                          social_links: { ...settings.social_links, whatsapp: full },
                        })
                      }
                      placeholder="98765 43210"
                      disabled={settings.social_visibility?.whatsapp === false}
                    />
                  </div>
                </div>

                {/* 2. Instagram */}
                <div className="p-4 rounded-2xl bg-white border border-[#E7E2D8] shadow-2xs space-y-3 transition">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#F4F1EA] border border-[#E7E2D8] text-zinc-700 flex items-center justify-center shrink-0">
                        <InstagramIcon className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-xs font-black text-zinc-900 leading-tight block">Instagram</span>
                        <span className="text-[11px] text-zinc-400 font-medium">Link to studio Instagram portfolio</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className={`text-[10px] font-bold uppercase tracking-wider ${settings.social_visibility?.instagram !== false ? 'text-zinc-900' : 'text-zinc-400'}`}>
                        {settings.social_visibility?.instagram !== false ? 'Shown' : 'Hidden'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.social_visibility?.instagram !== false}
                        onClick={() => {
                          const curr = settings.social_visibility?.instagram !== false;
                          setSettings({
                            ...settings,
                            social_visibility: {
                              ...settings.social_visibility,
                              instagram: !curr,
                            },
                          });
                        }}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                          settings.social_visibility?.instagram !== false ? 'bg-zinc-900' : 'bg-zinc-200'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            settings.social_visibility?.instagram !== false ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={settings.social_links.instagram}
                    disabled={settings.social_visibility?.instagram === false}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        social_links: { ...settings.social_links, instagram: e.target.value },
                      })
                    }
                    placeholder="https://instagram.com/yourhandle"
                    className="w-full px-4 py-2.5 bg-[#FBF9F5] rounded-xl border border-[#E7E2D8] text-xs font-bold text-zinc-900 focus:bg-white focus:outline-hidden focus:border-zinc-500 disabled:opacity-50 transition"
                  />
                </div>

                {/* 3. Facebook */}
                <div className="p-4 rounded-2xl bg-white border border-[#E7E2D8] shadow-2xs space-y-3 transition">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#F4F1EA] border border-[#E7E2D8] text-zinc-700 flex items-center justify-center shrink-0">
                        <FacebookIcon className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-xs font-black text-zinc-900 leading-tight block">Facebook</span>
                        <span className="text-[11px] text-zinc-400 font-medium">Link to studio Facebook page</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className={`text-[10px] font-bold uppercase tracking-wider ${settings.social_visibility?.facebook !== false ? 'text-zinc-900' : 'text-zinc-400'}`}>
                        {settings.social_visibility?.facebook !== false ? 'Shown' : 'Hidden'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.social_visibility?.facebook !== false}
                        onClick={() => {
                          const curr = settings.social_visibility?.facebook !== false;
                          setSettings({
                            ...settings,
                            social_visibility: {
                              ...settings.social_visibility,
                              facebook: !curr,
                            },
                          });
                        }}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                          settings.social_visibility?.facebook !== false ? 'bg-zinc-900' : 'bg-zinc-200'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            settings.social_visibility?.facebook !== false ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={settings.social_links.facebook}
                    disabled={settings.social_visibility?.facebook === false}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        social_links: { ...settings.social_links, facebook: e.target.value },
                      })
                    }
                    placeholder="https://facebook.com/yourpage"
                    className="w-full px-4 py-2.5 bg-[#FBF9F5] rounded-xl border border-[#E7E2D8] text-xs font-bold text-zinc-900 focus:bg-white focus:outline-hidden focus:border-zinc-500 disabled:opacity-50 transition"
                  />
                </div>

                {/* 4. YouTube */}
                <div className="p-4 rounded-2xl bg-white border border-[#E7E2D8] shadow-2xs space-y-3 transition">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-[#F4F1EA] border border-[#E7E2D8] text-zinc-700 flex items-center justify-center shrink-0">
                        <YoutubeIcon className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-xs font-black text-zinc-900 leading-tight block">YouTube</span>
                        <span className="text-[11px] text-zinc-400 font-medium">Link to films and wedding teasers</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className={`text-[10px] font-bold uppercase tracking-wider ${settings.social_visibility?.youtube !== false ? 'text-zinc-900' : 'text-zinc-400'}`}>
                        {settings.social_visibility?.youtube !== false ? 'Shown' : 'Hidden'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.social_visibility?.youtube !== false}
                        onClick={() => {
                          const curr = settings.social_visibility?.youtube !== false;
                          setSettings({
                            ...settings,
                            social_visibility: {
                              ...settings.social_visibility,
                              youtube: !curr,
                            },
                          });
                        }}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-hidden ${
                          settings.social_visibility?.youtube !== false ? 'bg-zinc-900' : 'bg-zinc-200'
                        }`}
                      >
                        <span
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                            settings.social_visibility?.youtube !== false ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    value={settings.social_links.youtube}
                    disabled={settings.social_visibility?.youtube === false}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        social_links: { ...settings.social_links, youtube: e.target.value },
                      })
                    }
                    placeholder="https://youtube.com/@channel"
                    className="w-full px-4 py-2.5 bg-[#FBF9F5] rounded-xl border border-[#E7E2D8] text-xs font-bold text-zinc-900 focus:bg-white focus:outline-hidden focus:border-zinc-500 disabled:opacity-50 transition"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: DESIGN & TEMPLATES (GLOBAL STUDIO DEFAULTS) */}
        {activeTab === 'design' && (
          <div className="w-full bg-white rounded-3xl">
            <GalleryDesignStudio
              isGlobalDefault={true}
              gallery={{
                workspace_id: effectiveWsId,
                title: 'Prem & Pranita',
                event_date: new Date().toISOString(),
                studio_branding: {
                  studio_name: settings.studio_name,
                  logo_url: settings.logo_url,
                  tagline: settings.tagline,
                  subtitle: settings.studio_subtitle,
                },
                raw_payload: {
                  design: (settings as any).gallery_design,
                },
              }}
              onSaveSuccess={(savedDesign?: any) => {
                if (savedDesign) {
                  setSettings((prev) => ({ ...prev, gallery_design: savedDesign } as any));
                }
                setSaveSuccess(true);
                setTimeout(() => setSaveSuccess(false), 3000);
              }}
            />
          </div>
        )}

        {activeTab === 'share_messages' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-black text-zinc-900">Share Message Templates</h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Customize WhatsApp messages for Guest Access, Full Access, and Photo Selection links. Changes sync automatically with every event&apos;s Share modal.
              </p>
            </div>
            <GalleryShareTemplatesEditor workspaceId={effectiveWsId} />
          </div>
        )}

        {activeTab === 'whatsapp_logs' && (
          <GalleryWhatsAppLogsPanel
            workspaceId={effectiveWsId}
            title="All Galleries WhatsApp Delivery Audit"
            subtitle="Card-wise & guest-wise record of every gallery WhatsApp notification, delivery status, and failure reason."
          />
        )}
        </div>
      </div>
    </div>
  );
}
