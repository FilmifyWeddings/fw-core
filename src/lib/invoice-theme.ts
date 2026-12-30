import { COLOR_THEMES } from '@/lib/quotation-theme';
import { supabase } from '@/lib/supabase';

export type InvoiceHeaderStyle = 'classic' | 'banner' | 'split' | 'minimal' | 'accent_bar' | 'monogram';
export type InvoiceThemeScope = 'client' | 'team';
export type InvoiceLogoShape = 'png' | 'round' | 'square';

export interface InvoiceThemeConfig {
  themeId: string;
  useCustomColors: boolean;
  primaryColor: string;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  headingFont: string;
  bodyFont: string;
  headerStyle: InvoiceHeaderStyle;
  showLogo: boolean;
  logoShape: InvoiceLogoShape;
  showStudioAddress: boolean;
  showStudioContact: boolean;
  showBankDetails: boolean;
  showUpi: boolean;
  showSignature: boolean;
  signatureUrl: string;
  showWatermark: boolean;
  watermarkText: string;
  footerNote: string;
  studioTagline: string;
}

export function getInvoiceLogoClassName(shape?: InvoiceLogoShape, size: 'sm' | 'md' | 'lg' = 'md'): string {
  if (shape === 'round') {
    const dim = size === 'sm' ? 'h-9 w-9' : size === 'lg' ? 'h-14 w-14' : 'h-11 w-11';
    return `${dim} rounded-full object-cover border border-black/10 shrink-0`;
  }
  if (shape === 'square') {
    const dim = size === 'sm' ? 'h-9 w-9' : size === 'lg' ? 'h-14 w-14' : 'h-11 w-11';
    return `${dim} rounded-xl object-cover border border-black/10 shrink-0`;
  }
  const h = size === 'sm' ? 'h-8' : size === 'lg' ? 'h-12' : 'h-10';
  return `${h} w-auto max-w-[160px] object-contain shrink-0`;
}

export const INVOICE_HEADING_FONTS = [
  { label: 'Playfair Display (Serif)', value: "'Playfair Display', Georgia, serif" },
  { label: 'Cormorant Garamond (Luxury)', value: "'Cormorant Garamond', Georgia, serif" },
  { label: 'Cinzel (Royal)', value: "'Cinzel', Georgia, serif" },
  { label: 'Montserrat (Modern)', value: "'Montserrat', sans-serif" },
  { label: 'Poppins (Clean)', value: "'Poppins', sans-serif" },
  { label: 'Inter (Minimal)', value: "'Inter', sans-serif" },
];

export const INVOICE_BODY_FONTS = [
  { label: 'Inter (Clean)', value: "'Inter', system-ui, sans-serif" },
  { label: 'Poppins (Rounded)', value: "'Poppins', sans-serif" },
  { label: 'DM Sans (Crisp)', value: "'DM Sans', sans-serif" },
  { label: 'Lato (Friendly)', value: "'Lato', sans-serif" },
  { label: 'Georgia (Classic)', value: 'Georgia, serif' },
];

export const INVOICE_THEME_PRESETS = Object.values(COLOR_THEMES).map((t: any) => ({
  id: t.id as string,
  name: t.name as string,
  primary: t.primary as string,
  background: t.background as string,
  text: t.text as string,
  kicker: (t.kicker || t.primary) as string,
  borderColor: (t.borderColor || 'rgba(0,0,0,0.12)') as string,
  boxBgColor: (t.boxBgColor || 'rgba(0,0,0,0.04)') as string,
  isDark: Boolean(t.isDark),
}));

export const DEFAULT_INVOICE_THEME: InvoiceThemeConfig = {
  themeId: 'feldgrau-wheat',
  useCustomColors: false,
  primaryColor: '#3A4B41',
  backgroundColor: '#FFFDF9',
  textColor: '#1E293B',
  accentColor: '#D97706',
  headingFont: "'Playfair Display', Georgia, serif",
  bodyFont: "'Inter', system-ui, sans-serif",
  headerStyle: 'banner',
  showLogo: true,
  logoShape: 'png',
  showStudioAddress: true,
  showStudioContact: true,
  showBankDetails: true,
  showUpi: true,
  showSignature: true,
  signatureUrl: '',
  showWatermark: false,
  watermarkText: 'PAID',
  footerNote: 'Thank you for working with us. This is a computer-generated statement/invoice.',
  studioTagline: 'Photography • Films • Post-Production',
};

function sanitizeWorkspace(workspaceId?: string | null): string {
  return (workspaceId || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
}

function getLegacyStorageKey(workspaceId?: string | null): string {
  return `studiocore_invoice_theme_${sanitizeWorkspace(workspaceId)}`;
}

function getScopedStorageKey(workspaceId: string | null | undefined, scope: InvoiceThemeScope): string {
  return `studiocore_invoice_theme_${scope}_${sanitizeWorkspace(workspaceId)}`;
}

export function loadInvoiceTheme(
  workspaceId?: string | null,
  scope: InvoiceThemeScope = 'client'
): InvoiceThemeConfig {
  if (typeof window === 'undefined') return DEFAULT_INVOICE_THEME;
  try {
    const raw =
      localStorage.getItem(getScopedStorageKey(workspaceId, scope)) ||
      localStorage.getItem(getScopedStorageKey('default', scope)) ||
      localStorage.getItem(getLegacyStorageKey(workspaceId)) ||
      localStorage.getItem(getLegacyStorageKey('default'));
    if (!raw) return DEFAULT_INVOICE_THEME;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_INVOICE_THEME, ...(parsed || {}) };
  } catch {
    return DEFAULT_INVOICE_THEME;
  }
}

const persistTimers: Record<string, ReturnType<typeof setTimeout>> = {};

/**
 * Persist ONLY lightweight invoice template JSON (never generated invoices/PDFs)
 * to the studio owner's backend via /api/settings.
 */
export async function persistInvoiceThemeToBackend(
  workspaceId: string | null | undefined,
  theme: InvoiceThemeConfig,
  scope: InvoiceThemeScope = 'client'
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return false;
    const targetWs = workspaceId || session.user.id;
    const fieldKey = scope === 'team' ? 'invoice_theme_team' : 'invoice_theme_client';
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        workspace_id: targetWs,
        settings: {
          [fieldKey]: theme,
        },
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchInvoiceThemeFromBackend(
  workspaceId?: string | null,
  scope: InvoiceThemeScope = 'client'
): Promise<InvoiceThemeConfig | null> {
  if (typeof window === 'undefined') return null;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;
    const targetWs = workspaceId || session.user.id;
    const res = await fetch(`/api/settings?workspace_id=${encodeURIComponent(targetWs)}`, {
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });
    if (!res.ok) return null;
    const data = await res.json();
    const s = data?.settings;
    if (!s) return null;
    const raw = scope === 'team' ? s.invoice_theme_team : s.invoice_theme_client;
    if (raw && typeof raw === 'object') {
      const merged: InvoiceThemeConfig = { ...DEFAULT_INVOICE_THEME, ...raw };
      try {
        const serialized = JSON.stringify(merged);
        localStorage.setItem(getScopedStorageKey(workspaceId, scope), serialized);
        localStorage.setItem(getScopedStorageKey('default', scope), serialized);
      } catch (_) {}
      return merged;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveInvoiceTheme(
  workspaceId: string | null | undefined,
  theme: InvoiceThemeConfig,
  scope: InvoiceThemeScope = 'client',
  immediateBackendSync = false
): void {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(theme);
    localStorage.setItem(getScopedStorageKey(workspaceId, scope), serialized);
    localStorage.setItem(getScopedStorageKey('default', scope), serialized);
    window.dispatchEvent(
      new CustomEvent('studiocore_invoice_theme_updated', {
        detail: { scope, theme, ...theme },
      })
    );

    const timerKey = `${sanitizeWorkspace(workspaceId)}_${scope}`;
    if (persistTimers[timerKey]) clearTimeout(persistTimers[timerKey]);
    if (immediateBackendSync) {
      void persistInvoiceThemeToBackend(workspaceId, theme, scope);
    } else {
      persistTimers[timerKey] = setTimeout(() => {
        void persistInvoiceThemeToBackend(workspaceId, theme, scope);
      }, 600);
    }
  } catch (_) {}
}

export function resolveInvoiceColors(theme: InvoiceThemeConfig): {
  primary: string;
  background: string;
  text: string;
  accent: string;
  border: string;
  boxBg: string;
  isDark: boolean;
} {
  if (theme.useCustomColors) {
    return {
      primary: theme.primaryColor || '#3A4B41',
      background: theme.backgroundColor || '#FFFDF9',
      text: theme.textColor || '#1E293B',
      accent: theme.accentColor || '#D97706',
      border: 'rgba(15, 23, 42, 0.14)',
      boxBg: 'rgba(15, 23, 42, 0.035)',
      isDark: false,
    };
  }
  const preset = COLOR_THEMES[theme.themeId] || COLOR_THEMES['feldgrau-wheat'] || INVOICE_THEME_PRESETS[0];
  return {
    primary: preset.primary || '#3A4B41',
    background: preset.background || '#FFFDF9',
    text: preset.text || '#1E293B',
    accent: preset.kicker || preset.primary || '#D97706',
    border: preset.borderColor || 'rgba(0,0,0,0.12)',
    boxBg: preset.boxBgColor || 'rgba(0,0,0,0.04)',
    isDark: Boolean(preset.isDark),
  };
}
