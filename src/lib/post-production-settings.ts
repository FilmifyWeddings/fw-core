import { supabase } from '@/lib/supabase';

export type StatusCategoryGroup = 'Photos' | 'Videos' | 'Albums' | 'Printing';

export interface PostProductionPresetItem {
  id?: string;
  title: string;
  specs?: string;
  count?: string;
}

export type PostProductionPreset = string | PostProductionPresetItem;

export interface PostProductionCategorySetting {
  id: string;
  name: string;
  presets: PostProductionPreset[];
}

export interface PostProductionStatusSetting {
  id: string;
  name: string;
  color: string;
  group?: StatusCategoryGroup;
}

export interface PostProductionSettingsData {
  categories: PostProductionCategorySetting[];
  statuses: PostProductionStatusSetting[];
}

export function normalizePreset(preset: PostProductionPreset): { id?: string; title: string; specs: string } {
  if (typeof preset === 'string') {
    return { title: preset.trim(), specs: '' };
  }
  return {
    id: preset.id,
    title: (preset.title || '').trim(),
    specs: (preset.specs || preset.count || '').toString().trim(),
  };
}

export function normalizeStatusGroup(rawGroup?: string | null, statusName?: string | null): StatusCategoryGroup {
  const g = (rawGroup || '').trim().toLowerCase();
  if (g === 'printing' || g === 'print' || g === 'lab') return 'Printing';
  if (g === 'videos' || g === 'video') return 'Videos';
  if (g === 'albums' || g === 'album') return 'Albums';
  if (g === 'photos' || g === 'photo') return 'Photos';

  const n = (statusName || '').toLowerCase();
  if (/sent\s*for\s*print|printing|in\s*print|lab|printed|dispatch|bind/i.test(n)) return 'Printing';
  if (/sheet|album|layout|proof/i.test(n)) return 'Albums';
  if (/footage|cut|sound|render|film|reel|sync/i.test(n)) return 'Videos';
  return 'Photos';
}

export function getOrderedStatusGroups(activeCategory?: string | null): StatusCategoryGroup[] {
  const c = (activeCategory || '').trim().toLowerCase();
  if (c.includes('print') || c.includes('lab')) {
    return ['Printing', 'Albums', 'Photos', 'Videos'];
  }
  if (c.includes('video') || c.includes('film')) {
    return ['Videos', 'Photos', 'Albums', 'Printing'];
  }
  if (c.includes('album') || c.includes('book') || c.includes('gift')) {
    return ['Albums', 'Printing', 'Photos', 'Videos'];
  }
  return ['Photos', 'Videos', 'Albums', 'Printing'];
}

export const DEFAULT_POST_PRODUCTION_CATEGORIES: PostProductionCategorySetting[] = [
  {
    id: 'cat_photos',
    name: 'Photos',
    presets: [
      { title: 'Edited Photos', specs: '500 Photos' },
      { title: 'Save the Date Photo', specs: '5 Photos' },
      { title: 'Instagram Posts', specs: '15 Photos' },
      { title: 'Teaser Stills', specs: '20 Photos' },
      { title: 'Raw Photos', specs: '1500+ Photos' },
    ],
  },
  {
    id: 'cat_videos',
    name: 'Videos',
    presets: [
      { title: 'Cinematic Teaser', specs: '1-2 Mins' },
      { title: 'Full Wedding Film', specs: '25-30 Mins' },
      { title: 'Traditional Video', specs: '2-3 Hours' },
      { title: 'Instagram Reels', specs: '5 Reels' },
      { title: 'Raw Footage', specs: 'All Cameras' },
    ],
  },
  {
    id: 'cat_albums',
    name: 'Albums',
    presets: [
      { title: 'Canvas Bound Album', specs: '40 Pages' },
      { title: 'Mini Photo Book', specs: '20 Pages' },
      { title: 'Parent Album', specs: '30 Pages' },
      { title: 'Flush Mount Album', specs: '50 Pages' },
    ],
  },
];

export const DEFAULT_POST_PRODUCTION_STATUSES: PostProductionStatusSetting[] = [
  // Photos Statuses
  { id: 'st_ph_upcoming', name: 'Upcoming', color: '#f59e0b', group: 'Photos' },
  { id: 'st_ph_raw', name: 'Raw Data Received', color: '#6366f1', group: 'Photos' },
  { id: 'st_ph_progress', name: 'In Progress', color: '#0ea5e9', group: 'Photos' },
  { id: 'st_ph_review', name: 'Under Review', color: '#a855f7', group: 'Photos' },
  { id: 'st_ph_done', name: 'Done', color: '#10b981', group: 'Photos' },
  // Videos Statuses
  { id: 'st_vid_upcoming', name: 'Upcoming', color: '#f59e0b', group: 'Videos' },
  { id: 'st_vid_sync', name: 'Footage Synced', color: '#6366f1', group: 'Videos' },
  { id: 'st_vid_progress', name: 'In Progress', color: '#0ea5e9', group: 'Videos' },
  { id: 'st_vid_review', name: 'Under Review', color: '#a855f7', group: 'Videos' },
  { id: 'st_vid_revision', name: 'Revision In Progress', color: '#ec4899', group: 'Videos' },
  { id: 'st_vid_done', name: 'Done', color: '#10b981', group: 'Videos' },
  // Albums Statuses
  { id: 'st_alb_upcoming', name: 'Upcoming', color: '#f59e0b', group: 'Albums' },
  { id: 'st_alb_selection', name: 'Photo Selection Pending', color: '#f97316', group: 'Albums' },
  { id: 'st_alb_design', name: 'Sheet Designing', color: '#0ea5e9', group: 'Albums' },
  { id: 'st_alb_approval', name: 'Client Approval Pending', color: '#a855f7', group: 'Albums' },
  { id: 'st_alb_print', name: 'Sent for Printing', color: '#6366f1', group: 'Albums' },
  { id: 'st_alb_dispatched', name: 'Dispatched', color: '#14b8a6', group: 'Albums' },
  { id: 'st_alb_done', name: 'Done', color: '#10b981', group: 'Albums' },
  // Printing Statuses
  { id: 'st_prt_pending', name: 'Pending Printing', color: '#f59e0b', group: 'Printing' },
  { id: 'st_prt_sent', name: 'Sent to Lab', color: '#6366f1', group: 'Printing' },
  { id: 'st_prt_progress', name: 'In Printing', color: '#0ea5e9', group: 'Printing' },
  { id: 'st_prt_qc', name: 'Quality Check', color: '#a855f7', group: 'Printing' },
  { id: 'st_prt_ready', name: 'Printed & Ready', color: '#14b8a6', group: 'Printing' },
  { id: 'st_prt_dispatched', name: 'Dispatched', color: '#ec4899', group: 'Printing' },
  { id: 'st_prt_done', name: 'Done', color: '#10b981', group: 'Printing' },
];

export const DEFAULT_POST_PRODUCTION_SETTINGS: PostProductionSettingsData = {
  categories: DEFAULT_POST_PRODUCTION_CATEGORIES,
  statuses: DEFAULT_POST_PRODUCTION_STATUSES,
};

export function ensureGroupedStatuses(rawStatuses?: PostProductionStatusSetting[] | null): PostProductionStatusSetting[] {
  if (!Array.isArray(rawStatuses) || rawStatuses.length === 0) {
    return DEFAULT_POST_PRODUCTION_STATUSES;
  }

  // Normalize existing statuses
  const normalized = rawStatuses
    .filter((s) => s && typeof s.name === 'string' && s.name.trim())
    .map((s, idx) => ({
      id: s.id || `st_${idx}_${Date.now()}`,
      name: s.name.trim(),
      color: s.color || '#6366f1',
      group: normalizeStatusGroup(s.group, s.name),
    }));

  // If legacy workspace only had ungrouped flat statuses (e.g. 4 defaults in Photos only),
  // seed Videos & Albums groups non-destructively so all 3 category groups exist out of the box!
  const hasVideos = normalized.some((s) => s.group === 'Videos');
  const hasAlbums = normalized.some((s) => s.group === 'Albums');
  const hasPrinting = normalized.some((s) => s.group === 'Printing');

  const result: PostProductionStatusSetting[] = [...normalized];
  if (!hasVideos) {
    result.push(...DEFAULT_POST_PRODUCTION_STATUSES.filter((s) => s.group === 'Videos'));
  }
  if (!hasAlbums) {
    result.push(...DEFAULT_POST_PRODUCTION_STATUSES.filter((s) => s.group === 'Albums'));
  }
  if (!hasPrinting) {
    result.push(...DEFAULT_POST_PRODUCTION_STATUSES.filter((s) => s.group === 'Printing'));
  }
  return result;
}

const STORAGE_KEY = 'fw_post_production_settings';
const CACHE_TTL_MS = 90000;

const memoryCache: Record<string, PostProductionSettingsData | undefined> = {};
const inFlightPromise: Record<string, Promise<PostProductionSettingsData> | undefined> = {};
const lastFetchTime: Record<string, number | undefined> = {};

function resolveTargetWsId(workspaceId?: string): string {
  let targetWsId: string = workspaceId || '';
  if (!targetWsId && typeof window !== 'undefined') {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      targetWsId =
        urlParams.get('studio') ||
        urlParams.get('workspace_id') ||
        localStorage.getItem('active_workspace_id') ||
        '';
    } catch (_) {}
  }
  return targetWsId || 'ws_demo';
}

export function getCachedPostProductionSettings(workspaceId?: string): PostProductionSettingsData {
  const finalWsId = resolveTargetWsId(workspaceId);
  if (memoryCache[finalWsId]) {
    return memoryCache[finalWsId]!;
  }
  if (typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem(`${STORAGE_KEY}_${finalWsId}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed.categories && parsed.statuses) {
          const normalized: PostProductionSettingsData = {
            categories: parsed.categories,
            statuses: ensureGroupedStatuses(parsed.statuses),
          };
          memoryCache[finalWsId] = normalized;
          return normalized;
        }
      }
    } catch (_) {}
  }
  return DEFAULT_POST_PRODUCTION_SETTINGS;
}

export async function fetchPostProductionSettings(
  workspaceId?: string,
  forceFresh = false
): Promise<PostProductionSettingsData> {
  const finalWsId = resolveTargetWsId(workspaceId);
  const cachedMem = memoryCache[finalWsId];
  const lastTime = lastFetchTime[finalWsId] || 0;

  if (!forceFresh && cachedMem && Date.now() - lastTime < CACHE_TTL_MS) {
    return cachedMem;
  }

  if (!forceFresh && inFlightPromise[finalWsId]) {
    return inFlightPromise[finalWsId]!;
  }

  inFlightPromise[finalWsId] = syncFromBackend(finalWsId).finally(() => {
    delete inFlightPromise[finalWsId];
  });

  return inFlightPromise[finalWsId]!;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.access_token) {
      return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      };
    }
  } catch (_) {}
  return { 'Content-Type': 'application/json' };
}

async function syncFromBackend(workspaceId: string): Promise<PostProductionSettingsData> {
  if (!workspaceId || workspaceId === 'ws_demo') {
    return DEFAULT_POST_PRODUCTION_SETTINGS;
  }

  try {
    const headers = await getAuthHeaders();
    const res = await fetch(
      `/api/workspace/post-production/settings?workspace_id=${encodeURIComponent(workspaceId)}`,
      { headers }
    );
    if (res.ok) {
      const json = await res.json();
      if (json.success && json.settings) {
        const result: PostProductionSettingsData = {
          categories:
            Array.isArray(json.settings.categories) && json.settings.categories.length > 0
              ? json.settings.categories
              : DEFAULT_POST_PRODUCTION_CATEGORIES,
          statuses: ensureGroupedStatuses(json.settings.statuses),
        };
        memoryCache[workspaceId] = result;
        lastFetchTime[workspaceId] = Date.now();
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(`${STORAGE_KEY}_${workspaceId}`, JSON.stringify(result));
          } catch (_) {}
        }
        return result;
      }
    }
  } catch (err) {
    console.warn('[PostProductionSettings] API sync fallback:', err);
  }

  return memoryCache[workspaceId] || getCachedPostProductionSettings(workspaceId);
}

export async function savePostProductionSettings(
  workspaceId: string,
  settings: PostProductionSettingsData,
  newDeliverableSync?: { category: string; title: string; specs?: string }
): Promise<boolean> {
  const finalWsId = resolveTargetWsId(workspaceId);
  const normalizedSettings: PostProductionSettingsData = {
    categories: settings.categories,
    statuses: ensureGroupedStatuses(settings.statuses),
  };

  memoryCache[finalWsId] = normalizedSettings;
  lastFetchTime[finalWsId] = Date.now();

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`${STORAGE_KEY}_${finalWsId}`, JSON.stringify(normalizedSettings));
      window.dispatchEvent(
        new CustomEvent('post_production_settings_updated', {
          detail: { workspaceId: finalWsId, settings: normalizedSettings },
        })
      );
    } catch (_) {}
  }

  try {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/workspace/post-production/settings', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        workspace_id: finalWsId,
        settings: normalizedSettings,
        newDeliverableSync,
      }),
    });
    if (res.ok) {
      const json = await res.json();
      if (json.success && typeof window !== 'undefined') {
        try {
          const quoteCacheKey = `wg_quote_settings_${finalWsId}`;
          const cachedRaw = localStorage.getItem(quoteCacheKey);
          if (cachedRaw && Array.isArray(json.deliverables)) {
            const parsed = JSON.parse(cachedRaw);
            if (parsed && typeof parsed === 'object' && Array.isArray(parsed.specialAddons)) {
              const nextQuote = {
                ...parsed,
                deliverables: json.deliverables,
                postProductionSettings: {
                  ...(parsed.postProductionSettings || {}),
                  categories: json.settings?.categories || normalizedSettings.categories,
                  statuses: json.settings?.statuses || normalizedSettings.statuses,
                  updated_at: json.updatedAt || new Date().toISOString(),
                },
              };
              localStorage.setItem(quoteCacheKey, JSON.stringify(nextQuote));
              window.dispatchEvent(new CustomEvent('workspace_quotation_settings_updated', { detail: nextQuote }));
            } else {
              window.dispatchEvent(new CustomEvent('workspace_quotation_settings_updated'));
            }
          } else {
            window.dispatchEvent(new CustomEvent('workspace_quotation_settings_updated'));
          }
        } catch (_) {}
      }
      return Boolean(json.success);
    }
  } catch (err) {
    console.warn('[PostProductionSettings] Failed saving via API:', err);
  }

  return false;
}

/**
 * Adds a custom deliverable preset created inside Post-Production directly into the Studio Owner's
 * Post-Production Settings AND Quotation Deliverables Catalog in Supabase so everything stays synced!
 */
export async function syncCustomDeliverableToStudioCatalog(params: {
  workspaceId?: string;
  category: string;
  title: string;
  specs?: string;
}): Promise<void> {
  const cleanTitle = (params.title || '').trim();
  if (!cleanTitle) return;
  const finalWsId = resolveTargetWsId(params.workspaceId);
  const current = memoryCache[finalWsId] || await fetchPostProductionSettings(finalWsId, true);
  const catLower = (params.category || 'Photos').trim().toLowerCase();

  let matchedCat = false;
  const nextCategories = current.categories.map((cat) => {
    if (cat.name.trim().toLowerCase() === catLower) {
      matchedCat = true;
      const already = cat.presets.some(
        (p) => normalizePreset(p).title.toLowerCase() === cleanTitle.toLowerCase()
      );
      if (already) return cat;
      return {
        ...cat,
        presets: [
          ...cat.presets,
          {
            id: `preset_${Date.now()}`,
            title: cleanTitle,
            specs: params.specs?.trim() || undefined,
          },
        ],
      };
    }
    return cat;
  });

  if (!matchedCat) {
    nextCategories.push({
      id: `cat_${Date.now()}`,
      name: params.category.trim() || 'Custom',
      presets: [
        {
          id: `preset_${Date.now()}`,
          title: cleanTitle,
          specs: params.specs?.trim() || undefined,
        },
      ],
    });
  }

  const saved = await savePostProductionSettings(
    finalWsId,
    { categories: nextCategories, statuses: current.statuses },
    { category: params.category, title: cleanTitle, specs: params.specs }
  );
  if (!saved) {
    console.warn('[PostProductionSettings] Failed to persist custom deliverable to backend:', cleanTitle);
  }
}

/**
 * Updates (renames title, changes specs/count, and/or moves category) a deliverable inside
 * the Studio Owner's Post-Production Settings AND Quotation Deliverables Catalog atomically.
 */
export async function updateDeliverableInStudioCatalog(params: {
  workspaceId?: string;
  oldTitle: string;
  newTitle: string;
  newSpecs?: string;
  newCategory: string;
}): Promise<boolean> {
  const cleanOld = (params.oldTitle || '').trim();
  const cleanNew = (params.newTitle || '').trim();
  if (!cleanOld || !cleanNew) return false;

  const finalWsId = resolveTargetWsId(params.workspaceId);
  const current = memoryCache[finalWsId] || await fetchPostProductionSettings(finalWsId, true);
  const oldLower = cleanOld.toLowerCase();
  const targetCatLower = (params.newCategory || 'Photos').trim().toLowerCase();
  const cleanSpecs = params.newSpecs !== undefined ? params.newSpecs.trim() : undefined;

  let existingId: string | undefined;
  let existingCatLower = '';
  let updatedInPlace = false;

  // Check if item stays in same category (update in place to preserve order)
  const categoriesAfterEdit = current.categories.map((cat) => {
    const catLower = cat.name.trim().toLowerCase();
    const hasOld = cat.presets.some((p) => normalizePreset(p).title.toLowerCase() === oldLower);
    if (hasOld) {
      existingCatLower = catLower;
      if (catLower === targetCatLower) {
        updatedInPlace = true;
        return {
          ...cat,
          presets: cat.presets.map((p) => {
            const norm = normalizePreset(p);
            if (norm.title.toLowerCase() === oldLower) {
              existingId = norm.id;
              return {
                id: norm.id || `preset_${Date.now()}`,
                title: cleanNew,
                specs: cleanSpecs !== undefined ? (cleanSpecs || undefined) : (norm.specs || undefined),
              };
            }
            return p;
          }),
        };
      }
      // Remove from old category when moving to a new category
      return {
        ...cat,
        presets: cat.presets.filter((p) => {
          const norm = normalizePreset(p);
          if (norm.title.toLowerCase() === oldLower) {
            existingId = norm.id;
            return false;
          }
          return true;
        }),
      };
    }
    return cat;
  });

  let finalCategories = categoriesAfterEdit;
  if (!updatedInPlace) {
    let addedToTarget = false;
    finalCategories = categoriesAfterEdit.map((cat) => {
      if (cat.name.trim().toLowerCase() === targetCatLower) {
        addedToTarget = true;
        const already = cat.presets.some((p) => normalizePreset(p).title.toLowerCase() === cleanNew.toLowerCase());
        if (already) return cat;
        return {
          ...cat,
          presets: [
            ...cat.presets,
            {
              id: existingId || `preset_${Date.now()}`,
              title: cleanNew,
              specs: cleanSpecs || undefined,
            },
          ],
        };
      }
      return cat;
    });

    if (!addedToTarget) {
      finalCategories = [
        ...finalCategories,
        {
          id: `cat_${Date.now()}`,
          name: params.newCategory.trim() || 'Photos',
          presets: [
            {
              id: existingId || `preset_${Date.now()}`,
              title: cleanNew,
              specs: cleanSpecs || undefined,
            },
          ],
        },
      ];
    }
  }

  return savePostProductionSettings(finalWsId, {
    categories: finalCategories,
    statuses: current.statuses,
  });
}

/**
 * Deletes a deliverable from ALL categories in Post-Production Settings AND
 * Quotation Deliverables Catalog atomically so it never comes back on reload.
 */
export async function deleteDeliverableFromStudioCatalog(params: {
  workspaceId?: string;
  title: string;
}): Promise<boolean> {
  const cleanTitle = (params.title || '').trim();
  if (!cleanTitle) return false;
  const finalWsId = resolveTargetWsId(params.workspaceId);
  const current = memoryCache[finalWsId] || await fetchPostProductionSettings(finalWsId, true);
  const targetLower = cleanTitle.toLowerCase();

  const nextCategories = current.categories.map((cat) => ({
    ...cat,
    presets: cat.presets.filter((p) => normalizePreset(p).title.toLowerCase() !== targetLower),
  }));

  return savePostProductionSettings(finalWsId, {
    categories: nextCategories,
    statuses: current.statuses,
  });
}
