import type {
  PostProductionCategorySetting,
  PostProductionPreset,
} from '@/lib/post-production-settings';
import { DEFAULT_WORKSPACE_QUOTATION_SETTINGS } from '@/lib/workspace-settings';

// Server-safe copy (src/lib/post-production-settings.ts has 'use client',
// so runtime functions imported from it crash inside Next.js API routes!)
function normalizePresetSafe(preset: PostProductionPreset): { id?: string; title: string; specs: string } {
  if (typeof preset === 'string') {
    return { title: preset.trim(), specs: '' };
  }
  return {
    id: preset?.id,
    title: String(preset?.title || '').trim(),
    specs: String(preset?.specs || preset?.count || '').trim(),
  };
}

const DEFAULT_CATEGORIES_SAFE: PostProductionCategorySetting[] = [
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

export function inferDeliverableCategory(
  title: string,
  explicitCategory?: string
): 'Photos' | 'Videos' | 'Albums' {
  const cat = String(explicitCategory || '').toLowerCase();
  if (cat.includes('album') || cat.includes('print') || cat.includes('book') || cat.includes('gift') || cat.includes('frame') || cat.includes('box')) {
    return 'Albums';
  }
  if (cat.includes('video') || cat.includes('film') || cat.includes('cinema') || cat.includes('reel') || cat.includes('teaser')) {
    return 'Videos';
  }
  if (cat.includes('photo') || cat.includes('image') || cat.includes('still') || cat.includes('candid')) {
    return 'Photos';
  }

  const t = String(title || '').toLowerCase();
  if (/album|book|sheet|frame|calendar|calender|magazine|box|acrylic|canvas|print|gift|pendrive|hard\s*drive|hdd|ssd|mug|cushion/i.test(t)) {
    return 'Albums';
  }
  if (/(edited|selected|raw|couple|portrait|still|save\s*the\s*date|countdown)\s*(photo|pic|image)/i.test(t) && !/reel|video|film|teaser|trailer/i.test(t)) {
    return 'Photos';
  }
  if (/video|film|teaser|trailer|reel|highlight|cinematic|traditional\s*video|footage|edit\s*film|promo|drone/i.test(t)) {
    return 'Videos';
  }
  return 'Photos';
}

/**
 * Normalizes a deliverable title into a strict deduplication base key.
 * Strips trailing specs/counts like "(50)", "50 Photos", "100 photo", "- 40 Pages"
 * so "Unlimited Photo" + "50" and "Unlimited Photo" + "100" ALWAYS share the exact same key.
 */
export function normalizeDeliverableBaseKey(rawTitle?: string | null): string {
  const cleaned = String(rawTitle || '').trim();
  if (!cleaned) return '';
  const stripped = cleaned
    .replace(/\s*\([^)]*\d+[^)]*\)\s*$/i, '')
    .replace(/\s*[-–•:|]\s*\d+[\s\w+.-]*$/i, '')
    .replace(/\s+\d+\+?\s*(?:photos?|pics?|pictures?|images?|edited|raw|reels?|videos?|films?|mins?|minutes?|hours?|hrs?|pages?|sheets?|frames?|albums?|prints?|copies)?\s*$/i, '')
    .trim();
  return (stripped || cleaned).toLowerCase().replace(/\s+/g, ' ');
}

function getItemTitle(item: any): string {
  if (typeof item === 'string') return item.trim();
  return String(item?.title || item?.name || '').trim();
}

/**
 * Authoritatively derives Quotation & Proposal `deliverables` directly from
 * Post-Production `categories` (single source of truth).
 * Guarantees Add, Rename (title/specs), Category move, and Delete propagate 1:1
 * with zero resurrection of deleted items and zero rename duplication.
 */
export function deriveDeliverablesFromCategories(
  categories: PostProductionCategorySetting[] | null | undefined
): Array<{
  id: string;
  title: string;
  category: 'Photos' | 'Videos' | 'Albums';
  specs?: string;
  count?: string;
  is_default: boolean;
  display_order: number;
}> {
  const source = Array.isArray(categories) ? categories : [];
  const result: Array<{
    id: string;
    title: string;
    category: 'Photos' | 'Videos' | 'Albums';
    specs?: string;
    count?: string;
    is_default: boolean;
    display_order: number;
  }> = [];
  const seenKeys = new Set<string>();

  for (const cat of source) {
    const catName = inferDeliverableCategory('', cat?.name);
    const presets = Array.isArray(cat?.presets) ? cat.presets : [];
    for (const p of presets) {
      const norm = normalizePresetSafe(p);
      const key = normalizeDeliverableBaseKey(norm.title);
      if (!norm.title || !key || seenKeys.has(key)) continue;
      seenKeys.add(key);

      result.push({
        id: norm.id || `deliv_cat_${result.length + 1}`,
        title: norm.title,
        category: catName,
        ...(norm.specs ? { specs: norm.specs, count: norm.specs } : {}),
        is_default: false,
        display_order: result.length + 1,
      });
    }
  }

  return result;
}

/**
 * Bidirectional, non-destructive merge between:
 *  - Quotations & Proposals catalog (`deliverables`, `preWeddingDeliverables`, `specialAddons`)
 *  - Post-Production category presets (`Photos`, `Videos`, `Albums`, plus any custom categories)
 *
 * Guarantees zero duplicates (case-insensitive) and zero deletions of existing studio data.
 */
export function syncDeliverablesCatalogBidirectional(params: {
  quotationSettings?: any;
  postProductionCategories?: PostProductionCategorySetting[] | null;
}) {
  const qSettings = params.quotationSettings && typeof params.quotationSettings === 'object'
    ? params.quotationSettings
    : {};

  // 1. Initialize Post-Production categories
  const baseCategories: PostProductionCategorySetting[] =
    Array.isArray(params.postProductionCategories) && params.postProductionCategories.length > 0
      ? params.postProductionCategories.map((c) => ({
          id: c.id || `cat_${String(c.name || 'custom').toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
          name: c.name,
          presets: Array.isArray(c.presets) ? [...c.presets] : [],
        }))
      : DEFAULT_CATEGORIES_SAFE.map((c) => ({
          ...c,
          presets: [...c.presets],
        }));

  const ensureBucket = (name: 'Photos' | 'Videos' | 'Albums', id: string) => {
    let found = baseCategories.find((c) => String(c.name || '').trim().toLowerCase() === name.toLowerCase());
    if (!found) {
      found = { id, name, presets: [] };
      baseCategories.push(found);
    }
    return found;
  };

  const bucketMap = {
    Photos: ensureBucket('Photos', 'cat_photos'),
    Videos: ensureBucket('Videos', 'cat_videos'),
    Albums: ensureBucket('Albums', 'cat_albums'),
  };

  const ppTitles = new Set<string>();
  for (const cat of baseCategories) {
    for (const p of cat.presets || []) {
      const norm = normalizePresetSafe(p);
      const key = normalizeDeliverableBaseKey(norm.title);
      if (key) ppTitles.add(key);
    }
  }

  // 2. Initialize Quotation deliverables list (strict base-title dedupe)
  const mergedDeliverables: any[] = [];
  const quoteTitles = new Set<string>();
  const rawBaseDelivs =
    Array.isArray(qSettings.deliverables) && qSettings.deliverables.length > 0
      ? qSettings.deliverables
      : DEFAULT_WORKSPACE_QUOTATION_SETTINGS.deliverables || [];

  for (const d of rawBaseDelivs) {
    const t = getItemTitle(d);
    const key = normalizeDeliverableBaseKey(t);
    if (!key || quoteTitles.has(key)) continue;
    quoteTitles.add(key);
    mergedDeliverables.push(d);
  }

  for (const d of [
    ...(Array.isArray(qSettings.preWeddingDeliverables) ? qSettings.preWeddingDeliverables : []),
    ...(Array.isArray(qSettings.specialAddons) ? qSettings.specialAddons : []),
  ]) {
    const t = getItemTitle(d);
    const key = normalizeDeliverableBaseKey(t);
    if (key) quoteTitles.add(key);
  }

  let addedToPP = 0;
  let addedToQuote = 0;

  // 3. Direction A: Quotations & Proposals -> Post-Production
  const allQuoteItems = [
    ...mergedDeliverables,
    ...(Array.isArray(qSettings.preWeddingDeliverables) ? qSettings.preWeddingDeliverables : []),
    ...(Array.isArray(qSettings.specialAddons) ? qSettings.specialAddons : []),
  ];

  for (const item of allQuoteItems) {
    const title = getItemTitle(item);
    const key = normalizeDeliverableBaseKey(title);
    if (!title || !key) continue;
    if (ppTitles.has(key)) continue;
    ppTitles.add(key);

    const catName = inferDeliverableCategory(title, typeof item === 'object' ? item?.category : undefined);
    bucketMap[catName].presets.push({
      id: `preset_${catName.toLowerCase()}_${bucketMap[catName].presets.length + 1}`,
      title,
      specs: typeof item === 'object' ? String(item?.specs || item?.count || '').trim() : '',
    });
    addedToPP++;
  }

  // 4. Direction B: Post-Production -> Quotations & Proposals
  for (const cat of baseCategories) {
    const catName = inferDeliverableCategory('', cat.name);
    for (const p of cat.presets || []) {
      const norm = normalizePresetSafe(p);
      const key = normalizeDeliverableBaseKey(norm.title);
      if (!norm.title || !key) continue;
      if (quoteTitles.has(key)) continue;
      quoteTitles.add(key);

      mergedDeliverables.push({
        id: `deliv_sync_${Date.now()}_${mergedDeliverables.length + 1}`,
        title: norm.title,
        category: catName,
        is_default: false,
        display_order: mergedDeliverables.length + 1,
      });
      addedToQuote++;
    }
  }

  return {
    mergedCategories: baseCategories,
    mergedDeliverables,
    addedToPP,
    addedToQuote,
  };
}
