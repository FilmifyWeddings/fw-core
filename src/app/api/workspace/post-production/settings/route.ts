import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { verifyMetaAuth } from '@/lib/meta-auth';
import {
  DEFAULT_POST_PRODUCTION_CATEGORIES,
  DEFAULT_POST_PRODUCTION_STATUSES,
  ensureGroupedStatuses,
  normalizePreset,
  PostProductionCategorySetting,
  PostProductionSettingsData,
} from '@/lib/post-production-settings';
import { DEFAULT_WORKSPACE_QUOTATION_SETTINGS } from '@/lib/workspace-settings';

export const dynamic = 'force-dynamic';

function inferDeliverableCategoryName(title: string, explicitCategory?: string): 'Photos' | 'Videos' | 'Albums' {
  const cat = (explicitCategory || '').toLowerCase();
  if (cat.includes('album') || cat.includes('print') || cat.includes('book') || cat.includes('gift') || cat.includes('frame')) {
    return 'Albums';
  }
  if (cat.includes('video') || cat.includes('film') || cat.includes('cinema') || cat.includes('reel')) {
    return 'Videos';
  }
  if (cat.includes('photo') || cat.includes('image') || cat.includes('still')) {
    return 'Photos';
  }

  const t = (title || '').toLowerCase();
  if (
    /album|book|sheet|frame|calendar|calender|magazine|box|acrylic|canvas|print|gift|pendrive|hard\s*drive|hdd|ssd/i.test(
      t
    )
  ) {
    return 'Albums';
  }
  if (/video|film|teaser|trailer|reel|highlight|cinematic|traditional\s*video|footage|edit\s*film|promo/i.test(t)) {
    return 'Videos';
  }
  return 'Photos';
}

function mergeStudioCatalogIntoCategories(
  rawCategories: PostProductionCategorySetting[] | null | undefined,
  quotationSettings: any
): PostProductionCategorySetting[] {
  const baseCategories: PostProductionCategorySetting[] =
    Array.isArray(rawCategories) && rawCategories.length > 0
      ? rawCategories.map((c) => ({
          id: c.id || `cat_${c.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
          name: c.name,
          presets: Array.isArray(c.presets) ? [...c.presets] : [],
        }))
      : DEFAULT_POST_PRODUCTION_CATEGORIES.map((c) => ({
          ...c,
          presets: [...c.presets],
        }));

  // Ensure standard Photos, Videos, Albums buckets exist
  const ensureBucket = (name: 'Photos' | 'Videos' | 'Albums', id: string) => {
    let found = baseCategories.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!found) {
      found = { id, name, presets: [] };
      baseCategories.push(found);
    }
    return found;
  };

  const photosBucket = ensureBucket('Photos', 'cat_photos');
  const videosBucket = ensureBucket('Videos', 'cat_videos');
  const albumsBucket = ensureBucket('Albums', 'cat_albums');

  const bucketMap = {
    Photos: photosBucket,
    Videos: videosBucket,
    Albums: albumsBucket,
  };

  const existingTitleSet = new Set<string>();
  for (const cat of baseCategories) {
    for (const p of cat.presets || []) {
      const norm = normalizePreset(p);
      if (norm.title) existingTitleSet.add(norm.title.toLowerCase());
    }
  }

  // Merge Studio Owner's Quotation Deliverables, Pre-Wedding Deliverables, and Special Addons/Gifts
  const studioItems: Array<{ title: string; category?: string }> = [];
  const qSettings = quotationSettings && typeof quotationSettings === 'object' ? quotationSettings : {};

  const deliverables =
    Array.isArray(qSettings.deliverables) && qSettings.deliverables.length > 0
      ? qSettings.deliverables
      : DEFAULT_WORKSPACE_QUOTATION_SETTINGS.deliverables;
  const preWeddingDeliverables =
    Array.isArray(qSettings.preWeddingDeliverables) && qSettings.preWeddingDeliverables.length > 0
      ? qSettings.preWeddingDeliverables
      : [];
  const specialAddons =
    Array.isArray(qSettings.specialAddons) && qSettings.specialAddons.length > 0
      ? qSettings.specialAddons
      : [];

  for (const item of [...deliverables, ...preWeddingDeliverables, ...specialAddons]) {
    const title = typeof item === 'string' ? item.trim() : (item?.title || item?.name || '').trim();
    if (!title) continue;
    studioItems.push({ title, category: typeof item === 'object' ? item?.category : undefined });
  }

  for (const item of studioItems) {
    const key = item.title.toLowerCase();
    if (existingTitleSet.has(key)) continue;
    existingTitleSet.add(key);

    const bucketName = inferDeliverableCategoryName(item.title, item.category);
    bucketMap[bucketName].presets.push({
      id: `preset_${bucketName.toLowerCase()}_${bucketMap[bucketName].presets.length + 1}`,
      title: item.title,
      specs: '',
    });
  }

  return baseCategories;
}

/**
 * GET /api/workspace/post-production/settings?workspace_id=...
 * Dual-reads from `post_production_settings` AND `workspace_quotation_settings.settings.postProductionSettings`,
 * and syncs Studio Owner's configured Quotation Deliverables into Post-Production categories.
 */
export async function GET(req: NextRequest) {
  try {
    const requestedWsId = req.nextUrl.searchParams.get('workspace_id');
    const auth = await verifyMetaAuth(req, requestedWsId);
    if (!auth.authorized) {
      return auth.errorResponse || NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const workspaceId = auth.workspaceId || requestedWsId || '';

    const [ppTableRes, quoteSettingsRes] = await Promise.all([
      supabaseAdmin
        .from('post_production_settings')
        .select('categories, statuses, updated_at')
        .eq('workspace_id', workspaceId)
        .maybeSingle(),
      supabaseAdmin
        .from('workspace_quotation_settings')
        .select('settings, updated_at')
        .eq('workspace_id', workspaceId)
        .order('updated_at', { ascending: false })
        .limit(1),
    ]);

    const quoteRow =
      Array.isArray(quoteSettingsRes.data) && quoteSettingsRes.data.length > 0
        ? quoteSettingsRes.data[0]
        : null;
    const quoteJson = (quoteRow?.settings && typeof quoteRow.settings === 'object') ? quoteRow.settings : {};
    const embeddedPp = quoteJson.postProductionSettings || null;

    // Pick freshest source between dedicated table and embedded JSONB
    let sourceCategories: PostProductionCategorySetting[] | null = null;
    let sourceStatuses: any[] | null = null;

    const ppTableData = !ppTableRes.error && ppTableRes.data ? ppTableRes.data : null;
    const ppTableTime = ppTableData?.updated_at ? new Date(ppTableData.updated_at).getTime() : 0;
    const embeddedTime = embeddedPp?.updated_at ? new Date(embeddedPp.updated_at).getTime() : 0;

    if (embeddedPp && embeddedTime >= ppTableTime) {
      sourceCategories = embeddedPp.categories || ppTableData?.categories || null;
      sourceStatuses = embeddedPp.statuses || ppTableData?.statuses || null;
    } else if (ppTableData) {
      sourceCategories = ppTableData.categories || embeddedPp?.categories || null;
      sourceStatuses = ppTableData.statuses || embeddedPp?.statuses || null;
    }

    const mergedCategories = mergeStudioCatalogIntoCategories(sourceCategories, quoteJson);
    const mergedStatuses = ensureGroupedStatuses(sourceStatuses || DEFAULT_POST_PRODUCTION_STATUSES);

    const settings: PostProductionSettingsData = {
      categories: mergedCategories,
      statuses: mergedStatuses,
    };

    return NextResponse.json({
      success: true,
      workspaceId,
      settings,
    });
  } catch (err: any) {
    console.error('[API post-production/settings GET error]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}

/**
 * POST /api/workspace/post-production/settings
 * Body: { workspace_id, settings: { categories, statuses }, newDeliverableSync?: { category, title, specs } }
 * Permanently persists in Supabase (`workspace_quotation_settings` JSONB + `post_production_settings` table if present).
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const requestedWsId = body?.workspace_id || body?.workspaceId || req.nextUrl.searchParams.get('workspace_id');
    const auth = await verifyMetaAuth(req, requestedWsId);
    if (!auth.authorized) {
      return auth.errorResponse || NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const workspaceId = auth.workspaceId || requestedWsId || '';
    const incoming = body?.settings && typeof body.settings === 'object' ? body.settings : {};
    const newDeliverableSync = body?.newDeliverableSync;
    const now = new Date().toISOString();

    const cleanCategories: PostProductionCategorySetting[] =
      Array.isArray(incoming.categories) && incoming.categories.length > 0
        ? incoming.categories
        : DEFAULT_POST_PRODUCTION_CATEGORIES;
    const cleanStatuses = ensureGroupedStatuses(incoming.statuses);

    // 1. Best-effort upsert to dedicated `post_production_settings` table (succeeds automatically if table exists)
    try {
      const { data: existingPp } = await supabaseAdmin
        .from('post_production_settings')
        .select('workspace_id')
        .eq('workspace_id', workspaceId)
        .maybeSingle();

      if (existingPp) {
        await supabaseAdmin
          .from('post_production_settings')
          .update({
            categories: cleanCategories,
            statuses: cleanStatuses,
            updated_at: now,
          })
          .eq('workspace_id', workspaceId);
      } else {
        await supabaseAdmin.from('post_production_settings').insert([
          {
            workspace_id: workspaceId,
            categories: cleanCategories,
            statuses: cleanStatuses,
            updated_at: now,
          },
        ]);
      }
    } catch (_) {
      // Dedicated table may not be created yet; JSONB persistence below guarantees zero data loss.
    }

    // 2. Authoritative guaranteed persistence in `workspace_quotation_settings.settings` JSONB
    const { data: existingQuoteRows } = await supabaseAdmin
      .from('workspace_quotation_settings')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('updated_at', { ascending: false });

    const currentQuoteSettings =
      existingQuoteRows && existingQuoteRows.length > 0 && existingQuoteRows[0]?.settings
        ? { ...existingQuoteRows[0].settings }
        : { ...DEFAULT_WORKSPACE_QUOTATION_SETTINGS };

    // Optional bidirectional deliverable catalog sync when Studio Owner adds a custom deliverable from Post-Production
    if (newDeliverableSync && typeof newDeliverableSync.title === 'string' && newDeliverableSync.title.trim()) {
      const cleanTitle = newDeliverableSync.title.trim();
      const existingDelivs: any[] = Array.isArray(currentQuoteSettings.deliverables)
        ? [...currentQuoteSettings.deliverables]
        : [...DEFAULT_WORKSPACE_QUOTATION_SETTINGS.deliverables];

      const alreadyInQuoteCatalog = existingDelivs.some((d: any) => {
        const t = typeof d === 'string' ? d : d?.title || '';
        return t.trim().toLowerCase() === cleanTitle.toLowerCase();
      });

      if (!alreadyInQuoteCatalog) {
        existingDelivs.push({
          id: `deliv_pp_${Date.now()}`,
          title: cleanTitle,
          category: newDeliverableSync.category || inferDeliverableCategoryName(cleanTitle),
          is_default: false,
          display_order: existingDelivs.length + 1,
        });
        currentQuoteSettings.deliverables = existingDelivs;
      }
    }

    currentQuoteSettings.postProductionSettings = {
      categories: cleanCategories,
      statuses: cleanStatuses,
      updated_at: now,
    };

    if (existingQuoteRows && existingQuoteRows.length > 0) {
      const { error: updateErr } = await supabaseAdmin
        .from('workspace_quotation_settings')
        .update({
          settings: currentQuoteSettings,
          updated_at: now,
        })
        .eq('workspace_id', workspaceId);

      if (updateErr) {
        console.error('[API post-production/settings POST update error]:', updateErr.message);
        return NextResponse.json({ success: false, error: updateErr.message }, { status: 500 });
      }
    } else {
      const { error: insertErr } = await supabaseAdmin.from('workspace_quotation_settings').insert([
        {
          workspace_id: workspaceId,
          settings: currentQuoteSettings,
          created_at: now,
          updated_at: now,
        },
      ]);

      if (insertErr) {
        console.error('[API post-production/settings POST insert error]:', insertErr.message);
        return NextResponse.json({ success: false, error: insertErr.message }, { status: 500 });
      }
    }

    return NextResponse.json({
      success: true,
      persisted: true,
      workspaceId,
      settings: {
        categories: cleanCategories,
        statuses: cleanStatuses,
      },
      updatedAt: now,
    });
  } catch (err: any) {
    console.error('[API post-production/settings POST exception]:', err?.message || err);
    return NextResponse.json({ success: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}
