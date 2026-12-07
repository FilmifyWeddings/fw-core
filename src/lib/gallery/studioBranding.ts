import { supabaseAdmin } from '@/lib/supabase';

export interface OfficialStudioBranding {
  studioName: string;
  studioLogoUrl: string;
  studioPhone: string;
  studioInstagram?: string;
  studioWebsite?: string;
}

const GENERIC_PLACEHOLDERS = new Set([
  '',
  'studiocore',
  'studiocore photography',
  'studio core photography',
  'my studio',
  'studiocore workspace',
]);

function pickValidName(...candidates: Array<string | undefined | null>): string | null {
  for (const raw of candidates) {
    const cleaned = typeof raw === 'string' ? raw.trim() : '';
    if (!cleaned) continue;
    if (!GENERIC_PLACEHOLDERS.has(cleaned.toLowerCase())) {
      return cleaned;
    }
  }
  return null;
}

/**
 * Resolves the exact Official Studio Brand Name configured by the studio owner
 * in Studio Profile & Branding / Gallery Settings without ever querying non-existent columns
 * or injecting unwanted suffixes like "Photography".
 */
export async function resolveOfficialStudioBranding(workspaceId: string): Promise<OfficialStudioBranding> {
  let studioName = '';
  let studioLogoUrl = '';
  let studioPhone = '';
  let studioInstagram = '';
  let studioWebsite = '';

  if (!workspaceId || workspaceId === '00000000-0000-0000-0000-000000000000') {
    return { studioName: 'StudioCore', studioLogoUrl: '', studioPhone: '', studioInstagram: '', studioWebsite: '' };
  }

  try {
    const [wsSettingsRes, wsRes, profRes] = await Promise.all([
      supabaseAdmin
        .from('workspace_settings')
        .select('config')
        .eq('workspace_id', workspaceId)
        .maybeSingle(),
      supabaseAdmin
        .from('workspaces')
        .select('name, logo_url, owner_id')
        .eq('id', workspaceId)
        .maybeSingle(),
      supabaseAdmin
        .from('profiles')
        .select('workspace_name, business_name, full_name, company, logo_url, avatar_url, phone, studio_settings')
        .eq('id', workspaceId)
        .maybeSingle(),
    ]);

    const cfg = wsSettingsRes.data?.config || {};
    const gSet = cfg.gallery_settings || {};
    const sProf = cfg.studio_profile || cfg.branding || {};
    const ws = wsRes.data;
    const prof = profRes.data;
    const profSettings = prof?.studio_settings || {};

    // If workspaceId was a workspace UUID rather than owner UUID, also check owner's profile
    let ownerProf: any = null;
    if (!prof && ws?.owner_id && ws.owner_id !== workspaceId) {
      const { data: op } = await supabaseAdmin
        .from('profiles')
        .select('workspace_name, business_name, full_name, company, logo_url, avatar_url, phone, studio_settings')
        .eq('id', ws.owner_id)
        .maybeSingle();
      ownerProf = op;
    }

    const chosenName = pickValidName(
      profSettings?.brand_name,
      profSettings?.studio_name,
      sProf?.studio_name,
      sProf?.brand_name,
      gSet?.studio_name,
      prof?.business_name,
      prof?.workspace_name,
      ws?.name,
      prof?.company,
      ownerProf?.business_name,
      ownerProf?.workspace_name,
      prof?.full_name,
      ownerProf?.full_name
    );

    studioName = chosenName || 'StudioCore';

    studioLogoUrl =
      gSet?.logo_url ||
      sProf?.logo_url ||
      profSettings?.logo_url ||
      ws?.logo_url ||
      prof?.logo_url ||
      prof?.avatar_url ||
      ownerProf?.logo_url ||
      ownerProf?.avatar_url ||
      '';

    studioPhone =
      gSet?.phone ||
      sProf?.phone ||
      profSettings?.phone ||
      prof?.phone ||
      ownerProf?.phone ||
      '';

    studioInstagram =
      gSet?.instagram ||
      gSet?.instagram_url ||
      sProf?.instagram ||
      sProf?.instagram_url ||
      profSettings?.instagram ||
      profSettings?.instagram_url ||
      '';

    studioWebsite =
      gSet?.website ||
      gSet?.website_url ||
      sProf?.website ||
      sProf?.website_url ||
      profSettings?.website ||
      profSettings?.website_url ||
      '';
  } catch (err) {
    console.warn('[StudioBranding] Fallback resolution error:', err);
  }

  return {
    studioName: studioName || 'StudioCore',
    studioLogoUrl,
    studioPhone,
    studioInstagram,
    studioWebsite,
  };
}
