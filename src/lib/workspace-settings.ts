import { supabase } from '@/lib/supabase';

export interface WorkspaceEventType {
  id: string;
  workspace_id?: string;
  name: string;
  category?: string;
  is_default?: boolean;
  display_order?: number;
}

export interface WorkspaceCrewRole {
  id: string;
  workspace_id?: string;
  name: string;
  short_code: string;
  category?: string;
  is_default?: boolean;
  display_order?: number;
}

export interface WorkspaceQuotationDeliverable {
  id: string;
  title: string;
  category?: string;
  specs?: string;
  count?: string;
  is_default?: boolean;
  display_order?: number;
}

export interface WorkspaceQuotationSpecialAddon {
  id: string;
  title: string;
  category?: string;
  is_default?: boolean;
  display_order?: number;
}

export interface WorkspaceQuotationPaidAddon {
  id: string;
  title: string;
  price: number;
  category?: string;
  is_default?: boolean;
  display_order?: number;
}

export interface WorkspaceQuotationDefaultFunction {
  id: string;
  name: string;
  startTime?: string;
  endTime?: string;
  durationSlot?: string;
  location?: string;
  requirements: Array<{ name: string; qty: number }>;
  notes?: string;
  display_order?: number;
}

export interface WorkspaceQuotationPaymentStep {
  id: string;
  name: string;
  display_order?: number;
}

export interface WorkspaceAiShortcut {
  id: string;
  trigger: string;
  description?: string;
  mappedDeliverables?: string[];
  mappedCrew?: Array<{ name: string; qty: number }>;
  mappedPrice?: number;
  mappedSpecialAddons?: string[];
}

export interface WorkspaceAiRules {
  customInstructions?: string;
  shortcuts?: WorkspaceAiShortcut[];
}

export interface WorkspaceQuotationSettings {
  deliverables: WorkspaceQuotationDeliverable[];
  specialAddons: WorkspaceQuotationSpecialAddon[];
  paidAddons: WorkspaceQuotationPaidAddon[];
  defaultFunctions: WorkspaceQuotationDefaultFunction[];
  requirements: string[];
  preWeddingDeliverables: string[];
  durationSlots: string[];
  paymentSteps: string[];
  pdfTheme?: string;
  quoteTerms?: string;
  contractClauses?: string;
  quoteExpiryDays?: number;
  currency?: string;
  aiRules?: WorkspaceAiRules;
}

export const DEFAULT_EVENT_TYPES: WorkspaceEventType[] = [
  { id: 'def_ev_1', name: 'Wedding Ceremony', category: 'Main Wedding', is_default: true, display_order: 1 },
  { id: 'def_ev_2', name: 'Haldi', category: 'Pre-Wedding', is_default: true, display_order: 2 },
  { id: 'def_ev_3', name: 'Sangeet', category: 'Pre-Wedding', is_default: true, display_order: 3 },
  { id: 'def_ev_4', name: 'Mehendi', category: 'Pre-Wedding', is_default: true, display_order: 4 },
  { id: 'def_ev_5', name: 'Reception', category: 'Post-Wedding', is_default: true, display_order: 5 },
  { id: 'def_ev_6', name: 'Pre-Wedding Shoot', category: 'Shoots', is_default: true, display_order: 6 },
  { id: 'def_ev_7', name: 'Ring Ceremony / Engagement', category: 'Pre-Wedding', is_default: true, display_order: 7 },
  { id: 'def_ev_8', name: 'Cocktail Party', category: 'Pre-Wedding', is_default: true, display_order: 8 },
  { id: 'def_ev_9', name: 'Reception Dinner', category: 'Post-Wedding', is_default: true, display_order: 9 },
  { id: 'def_ev_10', name: 'Pool Party', category: 'Pre-Wedding', is_default: true, display_order: 10 },
  { id: 'def_ev_11', name: 'Varmala & Pheras', category: 'Main Wedding', is_default: true, display_order: 11 },
];

export const DEFAULT_CREW_ROLES: WorkspaceCrewRole[] = [
  { id: 'def_role_sp', name: 'Sales Person', short_code: 'SP', category: 'Sales', is_default: true, display_order: 1 },
  { id: 'def_role_tm', name: 'Team Manager', short_code: 'TM', category: 'Management', is_default: true, display_order: 2 },
  { id: 'def_role_tp', name: 'Traditional Photographer', short_code: 'TP', category: 'Photography', is_default: true, display_order: 3 },
  { id: 'def_role_tv', name: 'Traditional Videographer', short_code: 'TV', category: 'Cinematography', is_default: true, display_order: 4 },
  { id: 'def_role_cp', name: 'Candid Photographer', short_code: 'CP', category: 'Photography', is_default: true, display_order: 5 },
  { id: 'def_role_cv', name: 'Cinematographer', short_code: 'CV', category: 'Cinematography', is_default: true, display_order: 6 },
  { id: 'def_role_fp', name: 'Family Photographer', short_code: 'FP', category: 'Photography', is_default: true, display_order: 7 },
  { id: 'def_role_as', name: 'Assistant', short_code: 'AS', category: 'Assistance', is_default: true, display_order: 8 },
];

export const CORE_DEFAULT_ROLE_NAMES = [
  'sales person',
  'salesperson',
  'team manager',
  'traditional photographer',
  'traditional videographer',
  'candid photographer',
  'cinematographer',
  'family photographer',
  'assistant',
];

export function isCoreDefaultRole(roleName?: string | null): boolean {
  if (!roleName) return false;
  const clean = roleName.trim().toLowerCase();
  return CORE_DEFAULT_ROLE_NAMES.includes(clean);
}

export function broadcastSettingsChange(wsId?: string, eventName: 'events_changed' | 'roles_changed' = 'events_changed') {
  if (typeof window === 'undefined' || !wsId) return;
  try {
    const channel = supabase.channel('studio_settings_sync_' + wsId);
    channel.send({
      type: 'broadcast',
      event: eventName,
      payload: { timestamp: Date.now(), workspace_id: wsId }
    }).catch(() => {});
  } catch (_) {}
}


export const DEFAULT_RITUAL_TYPES: string[] = [
  'Hindu',
  'Muslim',
  'Marwadi',
  'Gujarati',
  'Christian',
  'South Indian',
  'Kerala',
  'Punjabi',
  'Jain',
  'Sindhi',
  'Bengali',
  'Buddhist',
  'Sikh',
  'Maharashtrian',
  'Pahadi',
  'Parsi',
  'Assamese',
  'Odia',
  'Inter-caste',
  'Destination',
];

export function extractRitualsFromNotes(notes?: string | null): string[] {
  if (!notes || typeof notes !== 'string') return [];
  const match = notes.match(/\[Ritual:\s*([^\]]+)\]/i);
  if (!match || !match[1]) return [];
  return match[1]
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

export function formatRitualNotes(existingNotes: string | undefined | null, rituals: string[]): string {
  const base = (existingNotes || '').replace(/\s*\[Ritual:[^\]]*\]/gi, '').trim();
  if (!rituals || rituals.length === 0) return base;
  const tag = `[Ritual: ${rituals.join(', ')}]`;
  return base ? `${base}\n${tag}` : tag;
}

export function cleanNotesForDisplay(notes?: string | null): string {
  if (!notes || typeof notes !== 'string') return '';
  return notes.replace(/\s*\[Ritual:[^\]]*\]/gi, '').trim();
}

export function getSubEventRituals(subEvent: any): string[] {
  if (!subEvent) return [];
  if (Array.isArray(subEvent.ritual_type)) {
    return subEvent.ritual_type.filter(Boolean);
  }
  if (typeof subEvent.ritual_type === 'string' && subEvent.ritual_type.trim()) {
    return subEvent.ritual_type.split(',').map((s: string) => s.trim()).filter(Boolean);
  }
  if (Array.isArray(subEvent.ritual_types)) {
    return subEvent.ritual_types.filter(Boolean);
  }
  const fromNotes = extractRitualsFromNotes(subEvent.operational_notes || subEvent.notes);
  if (fromNotes.length > 0) return fromNotes;
  return [];
}

export async function fetchWorkspaceRitualTypes(workspaceId?: string): Promise<string[]> {
  const wsId = await resolveWorkspaceId(workspaceId);
  try {
    if (isUuid(wsId)) {
      const { data, error } = await supabase
        .from('workspace_event_types')
        .select('name')
        .eq('workspace_id', wsId)
        .eq('category', 'Ritual')
        .order('display_order', { ascending: true })
        .order('name', { ascending: true });

      if (!error && data && data.length > 0) {
        const customNames = data.map(d => d.name.trim()).filter(Boolean);
        const combined = [...DEFAULT_RITUAL_TYPES];
        customNames.forEach(c => {
          if (!combined.some(x => x.toLowerCase() === c.toLowerCase())) {
            combined.push(c);
          }
        });
        if (typeof window !== 'undefined') {
          localStorage.setItem(`wg_ritual_types_${wsId}`, JSON.stringify(combined));
        }
        return combined;
      }
    }
  } catch (err: any) {
    console.error('[WorkspaceSettings] Exception fetching ritual types:', err?.message || err);
  }

  if (typeof window !== 'undefined' && wsId) {
    try {
      const local = localStorage.getItem(`wg_ritual_types_${wsId}`);
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (_) {}
  }

  return DEFAULT_RITUAL_TYPES;
}

export async function saveWorkspaceRitualType(workspaceId?: string, name?: string): Promise<string | null> {
  const cleanName = (name || '').trim();
  if (!cleanName) return null;
  const wsId = await resolveWorkspaceId(workspaceId);

  try {
    if (wsId) {
      await fetch('/api/workspace/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspace_id: wsId,
          name: cleanName,
          category: 'Ritual',
          display_order: 99
        })
      });
    }
  } catch (err: any) {
    console.error('[WorkspaceSettings] Error saving ritual type:', err?.message || err);
  }

  if (typeof window !== 'undefined' && wsId) {
    try {
      const local = localStorage.getItem(`wg_ritual_types_${wsId}`);
      const list = local ? JSON.parse(local) : [...DEFAULT_RITUAL_TYPES];
      if (!list.some((r: string) => r.toLowerCase() === cleanName.toLowerCase())) {
        list.push(cleanName);
        localStorage.setItem(`wg_ritual_types_${wsId}`, JSON.stringify(list));
      }
    } catch (_) {}
    window.dispatchEvent(new CustomEvent('workspace_ritual_types_updated'));
  }

  return cleanName;
}

export const DEFAULT_QUOTATION_DELIVERABLES: WorkspaceQuotationDeliverable[] = [
  { id: 'deliv_1', title: '1 Teaser Video (1-2 Min)', category: 'Video', is_default: true, display_order: 1 },
  { id: 'deliv_2', title: '1 Main Highlight Film (15-20 Min)', category: 'Video', is_default: true, display_order: 2 },
  { id: 'deliv_3', title: '3 Instagram Reels', category: 'Social Media', is_default: true, display_order: 3 },
  { id: 'deliv_4', title: 'All Raw Photos & Footage in Hard Drive', category: 'Data', is_default: true, display_order: 4 },
  { id: 'deliv_5', title: '75-80 Retouched High-Res Images', category: 'Photo', is_default: true, display_order: 5 },
  { id: 'deliv_6', title: 'Pre-Wedding Teaser Video', category: 'Video', is_default: true, display_order: 6 },
  { id: 'deliv_7', title: 'Traditional Long Video (2-3 Hours)', category: 'Video', is_default: true, display_order: 7 },
  { id: 'deliv_8', title: 'Custom Printed Coffee Table Album', category: 'Album', is_default: true, display_order: 8 },
  { id: 'deliv_9', title: 'Full Ultra HD Super-Fine Raw Photos', category: 'Photo', is_default: true, display_order: 9 },
  { id: 'deliv_10', title: 'Approx. 50 High Resolution Edited Images', category: 'Photo', is_default: true, display_order: 10 },
  { id: 'deliv_11', title: '3 Save The Dates Photos', category: 'Photo', is_default: true, display_order: 11 },
  { id: 'deliv_12', title: '1 Countdown Reel', category: 'Social Media', is_default: true, display_order: 12 },
];

export const DEFAULT_QUOTATION_SPECIAL_ADDONS: WorkspaceQuotationSpecialAddon[] = [
  { id: 'sp_1', title: 'Complimentary Pre-Wedding Session (1 Day)', category: 'Shoots', is_default: true, display_order: 1 },
  { id: 'sp_2', title: 'Free Luxury Album Upgrade (40 Pages)', category: 'Album', is_default: true, display_order: 2 },
  { id: 'sp_3', title: 'Drone Coverage Included for Wedding & Sangeet', category: 'Drone', is_default: true, display_order: 3 },
  { id: 'sp_4', title: 'Same Day Edit Reel for Instagram', category: 'Social Media', is_default: true, display_order: 4 },
  { id: 'sp_5', title: 'Free Raw Data Hard Drive (1TB)', category: 'Data', is_default: true, display_order: 5 },
  { id: 'sp_6', title: 'Complimentary LED Wall Feed Live Output', category: 'Live Output', is_default: true, display_order: 6 },
];

export const DEFAULT_QUOTATION_PAID_ADDONS: WorkspaceQuotationPaidAddon[] = [
  { id: 'paid_1', title: 'Additional Candid Photographer', price: 15000, category: 'Photography', is_default: true, display_order: 1 },
  { id: 'paid_2', title: 'Additional Cinematographer', price: 22000, category: 'Cinematography', is_default: true, display_order: 2 },
  { id: 'paid_3', title: 'FPV Drone Pilot (Per Event)', price: 18000, category: 'Drone', is_default: true, display_order: 3 },
  { id: 'paid_4', title: 'Live Streaming Setup (Per Event)', price: 25000, category: 'Live Tech', is_default: true, display_order: 4 },
  { id: 'paid_5', title: 'Extra Album Pages (Per 10 Pages)', price: 5000, category: 'Album', is_default: true, display_order: 5 },
  { id: 'paid_6', title: 'Express 7-Day Video Edit Delivery', price: 20000, category: 'Post-Production', is_default: true, display_order: 6 },
  { id: 'paid_7', title: 'Same-Day Edit Video Reel', price: 12000, category: 'Social Media', is_default: true, display_order: 7 },
  { id: 'paid_8', title: 'Crane / Jimmy Jib Setup', price: 35000, category: 'Equipment', is_default: true, display_order: 8 },
];

export const DEFAULT_QUOTATION_FUNCTIONS: WorkspaceQuotationDefaultFunction[] = [
  {
    id: 'qfunc_1',
    name: 'Haldi & Sangeet',
    startTime: '10:00 AM',
    endTime: '05:00 PM',
    durationSlot: '7 Hours',
    location: 'JW MARRIOTT, MUMBAI',
    requirements: [
      { name: 'Candid Photography', qty: 2 },
      { name: 'Cinematography', qty: 2 },
      { name: 'Drone', qty: 1 },
    ],
    notes: 'Includes traditional setup & evening sangeet performances coverage.',
    display_order: 1
  },
  {
    id: 'qfunc_2',
    name: 'Wedding',
    startTime: '04:00 PM',
    endTime: '11:00 PM',
    durationSlot: '7 Hours',
    location: 'PALACE GROUNDS, MUMBAI',
    requirements: [
      { name: 'Candid Photography', qty: 2 },
      { name: 'Cinematography', qty: 2 },
      { name: 'Drone', qty: 1 },
      { name: 'Traditional Video', qty: 1 },
    ],
    notes: 'Varmala & Pheras high speed cinema capture.',
    display_order: 2
  },
  {
    id: 'qfunc_3',
    name: 'Reception',
    startTime: '07:00 PM',
    endTime: '11:30 PM',
    durationSlot: '5 Hours',
    location: 'TAJ LANDS END, MUMBAI',
    requirements: [
      { name: 'Candid Photography', qty: 1 },
      { name: 'Cinematography', qty: 1 },
      { name: 'Traditional Video', qty: 1 },
    ],
    notes: 'Stage couple portraits & guest greeting coverage.',
    display_order: 3
  }
];

export const DEFAULT_PRE_WEDDING_REQUIREMENTS: string[] = [
  'Candid Photography',
  'Cinematography',
  'Drone',
  'Traditional Video',
  'Semi Cinematic',
  'Semi Standard',
  'Pre-Wedding Film',
  'Portable Changing Room',
];

export const DEFAULT_PRE_WEDDING_DELIVERABLES: string[] = [
  'Full Ultra HD Super-Fine Raw Photos',
  'Approx. 50 High Resolution Edited Images',
  '3 Save The Dates Photos',
  '1 Countdown Reel',
  '1 Video Reel',
  'Teaser Video (1-2 Min)',
  'Main Highlight Film (15-20 Min)',
];

export const DEFAULT_DURATION_SLOTS: string[] = [
  'None',
  '2 Hours',
  '3 Hours',
  '4 Hours',
  '5 Hours',
  '6 Hours',
  '7 Hours',
  '8 Hours',
  '10 Hours',
  '12 Hours',
  'Full Day',
];

export const DEFAULT_QUOTATION_PAYMENT_STEPS: string[] = [
  'Token Amount',
  'Advance Amount',
  'On Wedding Day',
  'After Event',
];

export const DEFAULT_WORKSPACE_QUOTATION_SETTINGS: WorkspaceQuotationSettings = {
  deliverables: DEFAULT_QUOTATION_DELIVERABLES,
  specialAddons: DEFAULT_QUOTATION_SPECIAL_ADDONS,
  paidAddons: DEFAULT_QUOTATION_PAID_ADDONS,
  defaultFunctions: DEFAULT_QUOTATION_FUNCTIONS,
  requirements: DEFAULT_PRE_WEDDING_REQUIREMENTS,
  preWeddingDeliverables: DEFAULT_PRE_WEDDING_DELIVERABLES,
  durationSlots: DEFAULT_DURATION_SLOTS,
  paymentSteps: DEFAULT_QUOTATION_PAYMENT_STEPS,
  pdfTheme: 'royal_gold',
  quoteTerms: 'Deliverables will be compiled and sent within 45 days of wedding event completion.',
  contractClauses: '1. Standard contract terms apply for all assignments.\\n2. Final deliverables delivered post clearance.\\n3. Studio retains copyright for portfolio presentation.',
  quoteExpiryDays: 14,
  currency: 'INR',
  aiRules: {
    customInstructions: '',
    shortcuts: [
      {
        id: 'sc_droppers',
        trigger: 'all droppers',
        description: 'Standard studio deliverables package',
        mappedDeliverables: [
          '1 Teaser Video (1-2 Min)',
          '1 Main Highlight Film (15-20 Min)',
          'Traditional Long Video (2-3 Hours)',
          'Custom Printed Coffee Table Album',
          'All Raw Photos & Footage in Hard Drive',
          '3 Instagram Reels'
        ]
      },
      {
        id: 'sc_crew',
        trigger: 'standard crew',
        description: 'Standard 4-person wedding coverage crew',
        mappedCrew: [
          { name: 'Candid Photographer', qty: 2 },
          { name: 'Cinematographer', qty: 2 },
          { name: 'Traditional Videographer', qty: 1 },
          { name: 'Drone Pilot', qty: 1 }
        ]
      }
    ]
  }
};

/**
 * Splits a role into its base name and numeric suffix.
 * e.g., "Traditional Videographer 2" -> { baseRole: "Traditional Videographer", number: 2 }
 * e.g., "Traditional Videographer" -> { baseRole: "Traditional Videographer", number: 1 }
 * e.g., "TV 3" -> { baseRole: "TV", number: 3 }
 * e.g., "TV" -> { baseRole: "TV", number: 1 }
 */
export function parseRoleAndNumber(roleStr?: string | null): { baseRole: string; number: number } {
  const clean = String(roleStr || '').trim();
  if (!clean) return { baseRole: '', number: 1 };

  // Match ending numbers like " 2", " 3", "-2", etc.
  const match = clean.match(/^(.*?)(?:\s+|[-_])(\d+)$/);
  if (match && match[1] && match[2]) {
    const num = parseInt(match[2], 10);
    if (!isNaN(num) && num >= 1) {
      return { baseRole: match[1].trim(), number: num };
    }
  }

  return { baseRole: clean, number: 1 };
}

/**
 * Formats a base role with a sequential number.
 * If number <= 1, returns baseRole directly ("TV", NOT "TV 1").
 * If number > 1, returns `${baseRole} ${number}` ("TV 2", "TV 3").
 */
export function formatRoleWithNumber(baseRole: string, number: number): string {
  const clean = (baseRole || '').trim();
  if (number <= 1) return clean;
  return `${clean} ${number}`;
}

/**
 * Resolves short code for any given role name (custom or default).
 * Preserves sequential numbering if present (e.g. TV, TV 2, TV 3).
 */
export function getRoleShortCode(roleName?: string | null, customRoles?: WorkspaceCrewRole[]): string {
  if (!roleName) return 'CRW';
  const { baseRole, number } = parseRoleAndNumber(roleName);
  const clean = baseRole.trim();
  if (!clean) return 'CRW';

  let baseCode = '';

  // 1. Check in custom / loaded roles
  if (customRoles && customRoles.length > 0) {
    const found = customRoles.find(r => r.name.toLowerCase() === clean.toLowerCase() || r.short_code.toLowerCase() === clean.toLowerCase());
    if (found?.short_code) baseCode = found.short_code.toUpperCase();
  }

  // 2. Check in default roles
  if (!baseCode) {
    const defaultFound = DEFAULT_CREW_ROLES.find(r => r.name.toLowerCase() === clean.toLowerCase() || r.short_code.toLowerCase() === clean.toLowerCase());
    if (defaultFound?.short_code) baseCode = defaultFound.short_code.toUpperCase();
  }

  // 3. Fallback heuristic mappings
  if (!baseCode) {
    const lower = clean.toLowerCase();
    if (lower.includes('sales') || lower.includes('sp')) baseCode = 'SP';
    else if (lower.includes('project') || lower.includes('pm')) baseCode = 'PM';
    else if (lower.includes('team') || lower.includes('tm')) baseCode = 'TM';
    else if (lower.includes('lead')) baseCode = 'LP';
    // CHECK SEMI ROLES FIRST BEFORE GENERAL
    else if (lower.includes('semi') && (lower.includes('cine') || lower.includes('kinematic') || lower.includes('sc'))) baseCode = 'SC';
    else if (lower.includes('semi') && (lower.includes('standard') || lower.includes('trad') || lower.includes('ss'))) baseCode = 'SS';
    // CHECK VIDEOGRAPHER / CINE FIRST BEFORE PHOTO / TRADITIONAL
    else if (lower.includes('trad') && (lower.includes('vid') || lower.includes('cine') || lower.includes('tv'))) baseCode = 'TV';
    else if (lower.includes('trad') && (lower.includes('photo') || lower.includes('tp'))) baseCode = 'TP';
    else if (lower.includes('candid') && (lower.includes('cine') || lower.includes('vid'))) baseCode = 'CV';
    else if (lower.includes('candid') && lower.includes('photo')) baseCode = 'CP';
    else if (lower.includes('cine') || lower.includes('video')) baseCode = 'CV';
    else if (lower.includes('drone') || lower.includes('dp')) baseCode = 'DP';
    else if (lower.includes('assist') || lower.includes('helper') || lower.includes('as') || lower.includes('ast')) baseCode = 'AS';
    else if (lower.includes('reel') || lower.includes('social')) baseCode = 'RC';
    else if (lower.includes('live')) baseCode = 'LS';
    else if (lower.includes('album')) baseCode = 'AD';
    else if (lower.includes('edit') && lower.includes('photo')) baseCode = 'PE';
    else if (lower.includes('edit') && lower.includes('vid')) baseCode = 'VE';
    else if (lower.includes('editor')) baseCode = 'ED';
    else {
      // 4. Generate initials from words
      const words = clean.split(/[\s\-_]+/);
      if (words.length >= 2) {
        baseCode = (words[0][0] + words[1][0]).toUpperCase();
      } else {
        baseCode = clean.slice(0, 3).toUpperCase();
      }
    }
  }

  return formatRoleWithNumber(baseCode, number);
}

/**
 * ⚡ Canonical Role Matcher
 * Resolves short codes (TP, CP, CV, Ass, Dron), full role names, sequential numbered roles (TP 1, TP 2),
 * and common wedding aliases (e.g. Wedding Photographer <-> Traditional Photographer).
 */
export function isRoleMatching(targetRole?: string | null, candidateRole?: string | null): boolean {
  if (!targetRole || !candidateRole) return false;

  const t = String(targetRole).trim().toLowerCase();
  const c = String(candidateRole).trim().toLowerCase();
  if (!t || !c) return false;

  // 1. Direct case-insensitive match
  if (t === c) return true;

  // 2. Base role match stripping numbers (e.g. "TP 1", "TP 2", "Traditional Photographer 2")
  const parsedT = parseRoleAndNumber(targetRole);
  const parsedC = parseRoleAndNumber(candidateRole);
  const baseT = parsedT.baseRole.trim().toLowerCase();
  const baseC = parsedC.baseRole.trim().toLowerCase();
  if (baseT === baseC) return true;

  // 3. Short codes normalization via getRoleShortCode
  const codeT = getRoleShortCode(baseT).toLowerCase();
  const codeC = getRoleShortCode(baseC).toLowerCase();
  if (codeT && codeC && codeT === codeC) return true;

  // 4. Common wedding photography/videography heuristics
  const isTradPhoto = (s: string) => s.includes('trad') && (s.includes('photo') || s.includes('tp'));
  const isCandidPhoto = (s: string) => s.includes('candid') && (s.includes('photo') || s.includes('cp'));
  const isTradVideo = (s: string) => s.includes('trad') && (s.includes('vid') || s.includes('tv'));
  const isCine = (s: string) => s.includes('cine') || s.includes('kinematic') || s.includes('cv');
  const isDrone = (s: string) => s.includes('dron') || s.includes('dp');
  const isAssistant = (s: string) => s.includes('assist') || s.includes('helper') || s.includes('ass') || s.includes('ast');

  if (isTradPhoto(t) && isTradPhoto(c)) return true;
  if (isCandidPhoto(t) && isCandidPhoto(c)) return true;
  if (isTradVideo(t) && isTradVideo(c)) return true;
  if (isCine(t) && isCine(c)) return true;
  if (isDrone(t) && isDrone(c)) return true;
  if (isAssistant(t) && isAssistant(c)) return true;

  // 5. Generic "Wedding Photographer" / "Photographer" matching photo roles
  if (t.includes('wedding photographer') || t === 'photographer') {
    if (c.includes('photo') || c === 'tp' || c === 'cp' || isTradPhoto(c) || isCandidPhoto(c)) return true;
  }
  if (c.includes('wedding photographer') || c === 'photographer') {
    if (t.includes('photo') || t === 'tp' || t === 'cp' || isTradPhoto(t) || isCandidPhoto(t)) return true;
  }

  // 6. Substring match for custom roles (e.g. "Live Camera", "Face AI", "Makeup Art")
  if (t.includes(c) || c.includes(t)) return true;

  return false;
}

export function getRoleAbbr(role: string = '', customRoles?: WorkspaceCrewRole[]): string {
  if (!role) return 'CR';
  const { baseRole, number } = parseRoleAndNumber(role);
  const clean = baseRole.trim();
  if (!clean) return 'CR';

  let baseAbbr = '';

  // 1. Check in custom / loaded roles
  if (customRoles && customRoles.length > 0) {
    const found = customRoles.find(r => r.name.toLowerCase() === clean.toLowerCase() || r.short_code.toLowerCase() === clean.toLowerCase());
    if (found?.short_code) baseAbbr = found.short_code.toUpperCase();
  }

  // 2. Check in default roles
  if (!baseAbbr) {
    const defaultFound = DEFAULT_CREW_ROLES.find(r => r.name.toLowerCase() === clean.toLowerCase() || r.short_code.toLowerCase() === clean.toLowerCase());
    if (defaultFound?.short_code) baseAbbr = defaultFound.short_code.toUpperCase();
  }

  if (!baseAbbr) {
    const r = clean.toLowerCase();
    if (r.includes('project') || r.includes('pm')) baseAbbr = 'PM';
    else if (r.includes('team') || r.includes('tm')) baseAbbr = 'TM';
    // CHECK SEMI ROLES FIRST BEFORE GENERAL
    else if (r.includes('semi') && (r.includes('cine') || r.includes('kinematic') || r.includes('sc'))) baseAbbr = 'SC';
    else if (r.includes('semi') && (r.includes('standard') || r.includes('trad') || r.includes('ss'))) baseAbbr = 'SS';
    // CHECK VIDEOGRAPHER / CINE FIRST BEFORE PHOTO / TRADITIONAL
    else if (r.includes('traditional') && (r.includes('video') || r.includes('vid') || r.includes('tv') || r.includes('cine'))) baseAbbr = 'TV';
    else if (r.includes('tv') && !r.includes('photo')) baseAbbr = 'TV';
    else if (r.includes('traditional') || r.includes('tp')) baseAbbr = 'TP';
    else if (r.includes('cinematographer') || r.includes('cin') || r.includes('cv') || r.includes('video')) baseAbbr = 'CV';
    else if (r.includes('candid') || r.includes('cp')) baseAbbr = 'CP';
    else if (r.includes('drone') || r.includes('dp')) baseAbbr = 'DP';
    else if (r.includes('lead') || r.includes('lp')) baseAbbr = 'LP';
    else if (r.includes('editor') || r.includes('ed')) baseAbbr = 'ED';
    else if (r.includes('assist') || r.includes('helper') || r.includes('ast') || r.includes('as')) baseAbbr = 'AS';
    else if (r.includes('reel') || r.includes('social') || r.includes('rc')) baseAbbr = 'RC';
    else if (r.includes('family') || r.includes('fp')) baseAbbr = 'FP';
    else baseAbbr = clean.slice(0, 2).toUpperCase() || 'CR';
  }

  return formatRoleWithNumber(baseAbbr, number);
}

/**
 * Resolves active authenticated workspace ID safely
 */
export const isUuid = (id?: string | null): boolean => {
  if (!id) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id.trim());
};

export async function resolveWorkspaceId(workspaceId?: string): Promise<string> {
  if (workspaceId && workspaceId.trim() && isUuid(workspaceId)) {
    return workspaceId.trim();
  }
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.id && isUuid(session.user.id)) return session.user.id;
  } catch (_) {}
  return '';
}

/**
 * Fetch workspace event types from Supabase.
 * If brand new workspace with 0 event types, seeds defaults into DB.
 * Never forces back deleted default events.
 */
export async function fetchWorkspaceEventTypes(workspaceId?: string): Promise<WorkspaceEventType[]> {
  const wsId = await resolveWorkspaceId(workspaceId);
  try {
    if (isUuid(wsId)) {
      // 0. Primary: Call dedicated server API route (bypasses browser RLS and handles auto-seeding)
      try {
        const res = await fetch(`/api/workspace/events?workspace_id=${wsId}`);
        if (res.ok) {
          const json = await res.json();
          if (json.success && Array.isArray(json.events) && json.events.length > 0) {
            if (typeof window !== 'undefined') {
              localStorage.setItem(`wg_custom_event_types_${wsId}`, JSON.stringify(json.events));
            }
            return json.events;
          }
        }
      } catch (_) {}

      // 1. Try RPC first if available
      try {
        const { data: rpcData, error: rpcErr } = await supabase.rpc('get_workspace_event_types', {
          target_ws_id: wsId,
          target_user_id: wsId
        });
        if (!rpcErr && rpcData && rpcData.length > 0) {
          if (typeof window !== 'undefined') {
            localStorage.setItem(`wg_custom_event_types_${wsId}`, JSON.stringify(rpcData));
          }
          return rpcData;
        }
      } catch (_) {}

      // 2. Direct Query from workspace_event_types table
      const { data, error } = await supabase
        .from('workspace_event_types')
        .select('*')
        .eq('workspace_id', wsId)
        .order('display_order', { ascending: true })
        .order('name', { ascending: true });

      if (!error && data && data.length > 0) {
        if (typeof window !== 'undefined') {
          localStorage.setItem(`wg_custom_event_types_${wsId}`, JSON.stringify(data));
        }
        return data;
      }
    }
  } catch (err: any) {
    console.error('[WorkspaceSettings] Exception fetching workspace_event_types:', err?.message || err);
  }

  // Fallback to localStorage if offline
  if (typeof window !== 'undefined') {
    try {
      const local = localStorage.getItem(`wg_custom_event_types_${wsId || 'default'}`);
      if (local) {
        const parsed = JSON.parse(local);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (_) {}
  }

  return DEFAULT_EVENT_TYPES;
}

/**
 * Save new event type to workspace
 */
export async function saveWorkspaceEventType(
  workspaceId?: string,
  name?: string,
  category = 'General',
  displayOrder?: number
): Promise<WorkspaceEventType | null> {
  const cleanName = (name || '').trim();
  if (!cleanName) return null;

  const wsId = await resolveWorkspaceId(workspaceId);
  const targetOrder = typeof displayOrder === 'number' ? displayOrder : 99;

  let savedItem: WorkspaceEventType = {
    id: `ev_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    workspace_id: wsId || undefined,
    name: cleanName,
    category,
    is_default: false,
    display_order: targetOrder
  };

  try {
    if (wsId) {
      // 1. Try server API route
      const res = await fetch('/api/workspace/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspace_id: wsId,
          name: cleanName,
          category,
          display_order: targetOrder
        })
      });

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.event) {
          savedItem = json.event;
        }
      } else if (res.status === 409) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || `The function "${cleanName}" already exists.`);
      } else {
        const payload: any = {
          name: cleanName,
          category: category || 'General',
          is_default: false,
          display_order: targetOrder,
          updated_at: new Date().toISOString()
        };
        if (isUuid(wsId)) payload.workspace_id = wsId;
        const { data } = await supabase.from('workspace_event_types').insert([payload]).select().single();
        if (data) savedItem = data;
      }
    }
  } catch (err: any) {
    if (err?.message?.includes('already exists')) throw err;
    console.error('[WorkspaceSettings] Error saving workspace_event_type:', err?.message || err);
  }

  // Update local cache & dispatch realtime broadcast
  if (typeof window !== 'undefined' && wsId) {
    try {
      const local = localStorage.getItem(`wg_custom_event_types_${wsId}`);
      const list = local ? JSON.parse(local) : [];
      const filtered = Array.isArray(list) ? list.filter((e: any) => e.name?.toLowerCase() !== cleanName.toLowerCase()) : [];
      filtered.push(savedItem);
      localStorage.setItem(`wg_custom_event_types_${wsId}`, JSON.stringify(filtered));
    } catch (_) {}
    window.dispatchEvent(new CustomEvent('workspace_event_types_updated'));
    broadcastSettingsChange(wsId, 'events_changed');
  }

  return savedItem;
}

/**
 * Update existing event type (works for both custom and default events)
 */
export async function updateWorkspaceEventType(
  idOrName: string,
  newName: string,
  category = 'General',
  workspaceId?: string,
  displayOrder?: number
): Promise<WorkspaceEventType | null> {
  const cleanNewName = newName.trim();
  if (!cleanNewName) return null;
  const wsId = await resolveWorkspaceId(workspaceId);

  let updatedItem: WorkspaceEventType = { 
    id: idOrName, 
    workspace_id: wsId, 
    name: cleanNewName, 
    category,
    display_order: displayOrder ?? 0 
  };

  try {
    if (wsId) {
      const res = await fetch('/api/workspace/events', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: idOrName,
          name: cleanNewName,
          category,
          workspace_id: wsId,
          display_order: displayOrder
        })
      });

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.event) updatedItem = json.event;
      } else if (res.status === 409) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || `Another function named "${cleanNewName}" already exists.`);
      } else {
        let query = supabase.from('workspace_event_types').update({
          name: cleanNewName,
          category,
          ...(typeof displayOrder === 'number' ? { display_order: displayOrder } : {}),
          updated_at: new Date().toISOString()
        });
        if (idOrName.length > 20 && !idOrName.startsWith('def_') && !idOrName.startsWith('ev_')) {
          query = query.eq('id', idOrName);
        } else {
          query = query.eq('workspace_id', wsId).eq('name', idOrName);
        }
        const { data } = await query.select().single();
        if (data) updatedItem = data;
      }
    }
  } catch (err: any) {
    if (err?.message?.includes('already exists')) throw err;
    console.warn('[WorkspaceSettings] Error updating workspace_event_type:', err);
  }

  if (typeof window !== 'undefined' && wsId) {
    try {
      const local = localStorage.getItem(`wg_custom_event_types_${wsId}`);
      if (local) {
        const list = JSON.parse(local);
        if (Array.isArray(list)) {
          const updatedList = list.map((e: any) => 
            (e.id === idOrName || e.name?.toLowerCase() === idOrName.toLowerCase())
              ? { ...e, name: cleanNewName, category }
              : e
          );
          localStorage.setItem(`wg_custom_event_types_${wsId}`, JSON.stringify(updatedList));
        }
      }
    } catch (_) {}
    window.dispatchEvent(new CustomEvent('workspace_event_types_updated'));
    broadcastSettingsChange(wsId, 'events_changed');
  }

  return updatedItem;
}

export async function deleteWorkspaceEventType(
  id: string,
  workspaceId?: string,
  name?: string
): Promise<boolean> {
  const wsId = await resolveWorkspaceId(workspaceId);
  try {
    if (wsId) {
      try {
        await fetch(`/api/workspace/events?id=${id}&workspace_id=${wsId}&name=${encodeURIComponent(name || '')}`, {
          method: 'DELETE'
        });
      } catch (_) {}

      // Fallback
      if (id && id.length > 20 && !id.startsWith('def_') && !id.startsWith('ev_')) {
        await supabase.from('workspace_event_types').delete().eq('id', id);
      } else if (name) {
        await supabase.from('workspace_event_types').delete().eq('workspace_id', wsId).eq('name', name);
      }

      if (typeof window !== 'undefined') {
        try {
          const local = localStorage.getItem(`wg_custom_event_types_${wsId}`);
          if (local) {
            const parsed = JSON.parse(local);
            if (Array.isArray(parsed)) {
              const filtered = parsed.filter((e: any) => e.id !== id && (!name || e.name?.toLowerCase() !== name.toLowerCase()));
              localStorage.setItem(`wg_custom_event_types_${wsId}`, JSON.stringify(filtered));
            }
          }
        } catch (_) {}
        window.dispatchEvent(new CustomEvent('workspace_event_types_updated'));
        broadcastSettingsChange(wsId, 'events_changed');
      }
    }
    return true;
  } catch (err) {
    console.warn('[WorkspaceSettings] Error deleting workspace_event_type:', err);
    return false;
  }
}

export async function saveAllWorkspaceEventTypes(
  workspaceId: string | undefined,
  events: string[]
): Promise<void> {
  const wsId = await resolveWorkspaceId(workspaceId);
  if (!wsId || !Array.isArray(events)) return;

  try {
    // 1. Delete events not in the new list
    const { data: existing } = await supabase
      .from('workspace_event_types')
      .select('id, name')
      .eq('workspace_id', wsId);

    const newNamesLower = new Set(events.map(e => e.trim().toLowerCase()));
    if (existing && existing.length > 0) {
      const toDeleteIds = existing
        .filter(ex => !newNamesLower.has(ex.name.trim().toLowerCase()))
        .map(ex => ex.id);

      if (toDeleteIds.length > 0) {
        await supabase.from('workspace_event_types').delete().in('id', toDeleteIds);
      }
    }

    // 2. Upsert each event with its current display_order
    const upserts = events.map((name, idx) => ({
      workspace_id: wsId,
      name: name.trim(),
      display_order: idx,
      category: 'General',
      updated_at: new Date().toISOString()
    }));

    await supabase
      .from('workspace_event_types')
      .upsert(upserts, { onConflict: 'workspace_id, name' });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('workspace_event_types_updated'));
    }
  } catch (err) {
    console.warn('[WorkspaceSettings] Error in saveAllWorkspaceEventTypes:', err);
  }
}

/**
 * Fetch workspace crew roles with short codes from Supabase master_crew_roles
 * Calls get_workspace_crew_roles RPC or direct master_crew_roles query
 */
export async function fetchWorkspaceCrewRoles(workspaceId?: string, userId?: string): Promise<WorkspaceCrewRole[]> {
  const wsId = await resolveWorkspaceId(workspaceId);
  try {
    if (wsId) {
      // 0. Primary: Call dedicated server API route
      try {
        const res = await fetch(`/api/workspace/crew-roles?workspace_id=${wsId}`);
        if (res.ok) {
          const json = await res.json();
          if (json.success && Array.isArray(json.roles) && json.roles.length > 0) {
            return deduplicateCrewRoles(json.roles);
          }
        }
      } catch (_) {}

      // 1. Primary DB RPC Function
      try {
        const { data: rpcData, error: rpcErr } = await supabase.rpc('get_workspace_crew_roles', {
          target_ws_id: wsId,
          target_user_id: userId || wsId
        });

        if (!rpcErr && Array.isArray(rpcData) && rpcData.length > 0) {
          return deduplicateCrewRoles(rpcData);
        }
      } catch (_) {}

      // 2. Direct Query on master_crew_roles strictly by workspace_id
      const { data, error } = await supabase
        .from('master_crew_roles')
        .select('*')
        .eq('workspace_id', wsId)
        .order('created_at', { ascending: true });

      if (!error && data && data.length > 0) {
        return deduplicateCrewRoles(data);
      }

      return DEFAULT_CREW_ROLES;
    }
  } catch (err) {
    console.warn('[WorkspaceSettings] Error fetching master_crew_roles:', err);
  }

  return DEFAULT_CREW_ROLES;
}

/**
 * Deduplicate crew roles array and ensure the 8 core default roles appear in exact requested lineup
 */
function deduplicateCrewRoles(roles: any[]): WorkspaceCrewRole[] {
  const seen = new Set<string>();
  const unique: WorkspaceCrewRole[] = [];

  for (const d of roles) {
    const key = (d.name || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const isCore = isCoreDefaultRole(d.name);
    const isSalesPerson = key === 'sales person';

    unique.push({
      id: d.id,
      workspace_id: d.workspace_id,
      name: d.name,
      short_code: (d.short_code || getRoleShortCode(d.name)).toUpperCase(),
      category: d.category || (isSalesPerson ? 'Sales' : 'Crew'),
      is_default: Boolean(isCore || isSalesPerson || d.is_default || !d.is_customized),
      display_order: d.display_order || unique.length + 1
    });
  }

  // Ensure all 8 core default roles exist in the array
  const CORE_LINEUP = [
    { name: 'Sales Person', short_code: 'SP', category: 'Sales' },
    { name: 'Team Manager', short_code: 'TM', category: 'Management' },
    { name: 'Traditional Photographer', short_code: 'TP', category: 'Photography' },
    { name: 'Traditional Videographer', short_code: 'TV', category: 'Cinematography' },
    { name: 'Candid Photographer', short_code: 'CP', category: 'Photography' },
    { name: 'Cinematographer', short_code: 'CV', category: 'Cinematography' },
    { name: 'Family Photographer', short_code: 'FP', category: 'Photography' },
    { name: 'Assistant', short_code: 'AS', category: 'Assistance' },
  ];

  CORE_LINEUP.forEach((core, idx) => {
    const exists = unique.some(r => r.name.toLowerCase().trim() === core.name.toLowerCase());
    if (!exists) {
      unique.push({
        id: `def_role_${core.short_code.toLowerCase()}`,
        workspace_id: roles[0]?.workspace_id,
        name: core.name,
        short_code: core.short_code,
        category: core.category,
        is_default: true,
        display_order: idx + 1,
      });
    }
  });

  // Sort: 8 core default roles in exact lineup order, followed by custom roles
  const coreOrder = CORE_LINEUP.map(c => c.name.toLowerCase());
  unique.sort((a, b) => {
    const aLower = (a.name || '').trim().toLowerCase();
    const bLower = (b.name || '').trim().toLowerCase();
    const aIdx = coreOrder.indexOf(aLower);
    const bIdx = coreOrder.indexOf(bLower);

    if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
    if (aIdx !== -1) return -1;
    if (bIdx !== -1) return 1;
    return (a.display_order || 0) - (b.display_order || 0);
  });

  return unique;
}

/**
 * Save new crew role strictly for current workspace
 */
export async function saveWorkspaceCrewRole(
  workspaceId?: string,
  name?: string,
  shortCode?: string,
  category = 'Crew',
  userId?: string
): Promise<WorkspaceCrewRole | null> {
  const cleanName = (name || '').trim();
  if (!cleanName) return null;
  const cleanCode = (shortCode ? shortCode.trim() : getRoleShortCode(cleanName)).toUpperCase();
  const wsId = await resolveWorkspaceId(workspaceId);

  try {
    if (wsId) {
      // 1. Try server API route
      const res = await fetch('/api/workspace/crew-roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspace_id: wsId,
          name: cleanName,
          short_code: cleanCode,
          category
        })
      });

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.role) {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('workspace_crew_roles_updated'));
            broadcastSettingsChange(wsId, 'roles_changed');
          }
          return {
            id: json.role.id,
            workspace_id: json.role.workspace_id,
            name: json.role.name,
            short_code: json.role.short_code,
            category: json.role.category || category,
            is_default: false
          };
        }
      } else if (res.status === 409) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || `Crew role "${cleanName}" already exists.`);
      }

      // Fallback direct insert
      const { data: masterData, error } = await supabase
        .from('master_crew_roles')
        .insert([{
          workspace_id: wsId,
          created_by: userId || wsId,
          name: cleanName,
          short_code: cleanCode,
          is_customized: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        }])
        .select()
        .single();

      if (!error && masterData) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('workspace_crew_roles_updated'));
          broadcastSettingsChange(wsId, 'roles_changed');
        }
        return {
          id: masterData.id,
          workspace_id: masterData.workspace_id,
          name: masterData.name,
          short_code: masterData.short_code,
          category,
          is_default: false
        };
      }
    }
  } catch (err: any) {
    if (err?.message?.includes('already exists') || err?.message?.includes('already in use')) throw err;
    console.warn('[WorkspaceSettings] Error saving master_crew_roles:', err);
  }

  if (typeof window !== 'undefined' && wsId) {
    window.dispatchEvent(new CustomEvent('workspace_crew_roles_updated'));
    broadcastSettingsChange(wsId, 'roles_changed');
  }
  return { id: `role_${Date.now()}`, workspace_id: wsId, name: cleanName, short_code: cleanCode, category, is_default: false };
}

/**
 * Update existing crew role strictly by ID
 */
export async function updateWorkspaceCrewRole(
  id: string,
  name: string,
  shortCode: string,
  category = 'Crew',
  workspaceId?: string
): Promise<WorkspaceCrewRole | null> {
  const cleanName = name.trim();
  if (!cleanName) return null;
  const cleanCode = (shortCode ? shortCode.trim() : getRoleShortCode(cleanName)).toUpperCase();
  const wsId = await resolveWorkspaceId(workspaceId);

  try {
    if (wsId) {
      const res = await fetch('/api/workspace/crew-roles', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          name: cleanName,
          short_code: cleanCode,
          workspace_id: wsId,
          category
        })
      });

      if (res.ok) {
        const json = await res.json();
        if (json.success && json.role) {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('workspace_crew_roles_updated'));
            broadcastSettingsChange(wsId, 'roles_changed');
          }
          return {
            id: json.role.id,
            workspace_id: json.role.workspace_id,
            name: json.role.name,
            short_code: json.role.short_code,
            category: json.role.category || category,
            is_default: json.role.is_default || false
          };
        }
      } else if (res.status === 409 || res.status === 403) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || `Could not update crew role "${cleanName}".`);
      }
    }

    // Direct fallback
    const cleanPayload = {
      name: cleanName,
      short_code: cleanCode,
      updated_at: new Date().toISOString()
    };

    const { data } = await supabase
      .from('master_crew_roles')
      .update(cleanPayload)
      .eq('id', id)
      .select()
      .single();

    if (data) {
      if (typeof window !== 'undefined' && wsId) {
        window.dispatchEvent(new CustomEvent('workspace_crew_roles_updated'));
        broadcastSettingsChange(wsId, 'roles_changed');
      }
      return {
        id: data.id,
        workspace_id: data.workspace_id,
        name: data.name,
        short_code: data.short_code,
        category: data.category || category,
        is_default: data.is_default || false
      };
    }
  } catch (err: any) {
    if (err?.message?.includes('already exists') || err?.message?.includes('already in use') || err?.message?.includes('cannot be modified')) throw err;
    console.warn('[WorkspaceSettings] Error updating master_crew_roles:', err);
  }

  if (typeof window !== 'undefined' && wsId) {
    window.dispatchEvent(new CustomEvent('workspace_crew_roles_updated'));
    broadcastSettingsChange(wsId, 'roles_changed');
  }
  return { id, workspace_id: wsId, name: cleanName, short_code: cleanCode, category, is_default: false };
}

/**
 * Delete crew role strictly by ID
 */
export async function deleteWorkspaceCrewRole(
  id: string,
  workspaceId?: string
): Promise<boolean> {
  const wsId = await resolveWorkspaceId(workspaceId);
  try {
    if (wsId) {
      const res = await fetch(`/api/workspace/crew-roles?id=${id}&workspace_id=${wsId}`, {
        method: 'DELETE'
      });
      if (res.status === 403) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || 'Core default role cannot be deleted.');
      }
    }

    await supabase
      .from('master_crew_roles')
      .delete()
      .eq('id', id);

    if (typeof window !== 'undefined' && wsId) {
      window.dispatchEvent(new CustomEvent('workspace_crew_roles_updated'));
      broadcastSettingsChange(wsId, 'roles_changed');
    }
    return true;
  } catch (err: any) {
    if (err?.message?.includes('cannot be deleted')) throw err;
    console.error('[WorkspaceSettings] Error deleting master_crew_roles:', err);
    return false;
  }
}

export async function syncQuotationCrewRole(
  workspaceId?: string,
  oldName?: string,
  newName?: string,
  shortCode?: string,
  roleId?: string
): Promise<WorkspaceCrewRole | null> {
  const wsId = await resolveWorkspaceId(workspaceId);
  const cleanNew = (newName || '').trim();
  const cleanOld = (oldName || '').trim();
  if (!cleanNew) return null;
  const cleanCode = (shortCode ? shortCode.trim() : getRoleShortCode(cleanNew)).toUpperCase();

  try {
    if (wsId) {
      // 1. Try sync_workspace_crew_role RPC if available
      try {
        const { data: rpcData, error: rpcErr } = await supabase.rpc('sync_workspace_crew_role', {
          p_workspace_id: wsId,
          p_name: cleanNew,
          p_short_code: cleanCode,
          p_id: roleId || null
        });
        if (!rpcErr && rpcData) {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('workspace_crew_roles_updated'));
          }
          return rpcData;
        }
      } catch (_) {}

      // 2. Direct fallback update by ID or oldName
      if (roleId) {
        return await updateWorkspaceCrewRole(roleId, cleanNew, cleanCode, 'Photography', wsId);
      } else if (cleanOld) {
        const { data: existing } = await supabase
          .from('master_crew_roles')
          .select('id')
          .eq('workspace_id', wsId)
          .ilike('name', cleanOld)
          .limit(1)
          .maybeSingle();

        if (existing?.id) {
          return await updateWorkspaceCrewRole(existing.id, cleanNew, cleanCode, 'Photography', wsId);
        }
      }

      // 3. Otherwise save as new
      return await saveWorkspaceCrewRole(wsId, cleanNew, cleanCode);
    }
  } catch (err) {
    console.warn('[WorkspaceSettings] Error in syncQuotationCrewRole:', err);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('workspace_crew_roles_updated'));
  }
  return { id: `role_${Date.now()}`, workspace_id: wsId, name: cleanNew, short_code: cleanCode, category: 'Photography', is_default: false };
}

/**
 * Delete crew role by name or ID from Quotation Builder
 */
export async function deleteQuotationCrewRole(
  workspaceId?: string,
  roleName?: string,
  roleId?: string
): Promise<boolean> {
  const wsId = await resolveWorkspaceId(workspaceId);
  const clean = (roleName || '').trim();
  if (!wsId || (!clean && !roleId)) return false;

  try {
    if (roleId) {
      return await deleteWorkspaceCrewRole(roleId, wsId);
    } else if (clean) {
      const { data: existing } = await supabase
        .from('master_crew_roles')
        .select('id')
        .eq('workspace_id', wsId)
        .ilike('name', clean)
        .limit(1)
        .maybeSingle();

      if (existing?.id) {
        return await deleteWorkspaceCrewRole(existing.id, wsId);
      }
    }
  } catch (err) {
    console.warn('[WorkspaceSettings] Error in deleteQuotationCrewRole:', err);
  }
  return false;
}

// ==============================================================================
// QUOTATION SETTINGS (DELIVERABLES, SPECIAL ADDONS, PAID ADDONS, DEFAULT FUNCTIONS)
// ==============================================================================

function normalizeWorkspaceQuotationSettingsPayload(s: any): WorkspaceQuotationSettings {
  const src = s && typeof s === 'object' ? s : {};
  return {
    deliverables: Array.isArray(src.deliverables) && src.deliverables.length > 0 ? src.deliverables : DEFAULT_QUOTATION_DELIVERABLES,
    specialAddons: Array.isArray(src.specialAddons) && src.specialAddons.length > 0 ? src.specialAddons : DEFAULT_QUOTATION_SPECIAL_ADDONS,
    paidAddons: Array.isArray(src.paidAddons) && src.paidAddons.length > 0 ? src.paidAddons : DEFAULT_QUOTATION_PAID_ADDONS,
    defaultFunctions: Array.isArray(src.defaultFunctions) && src.defaultFunctions.length > 0 ? src.defaultFunctions : DEFAULT_QUOTATION_FUNCTIONS,
    requirements: Array.isArray(src.requirements) && src.requirements.length > 0 ? src.requirements : DEFAULT_PRE_WEDDING_REQUIREMENTS,
    preWeddingDeliverables: Array.isArray(src.preWeddingDeliverables) && src.preWeddingDeliverables.length > 0 ? src.preWeddingDeliverables : DEFAULT_PRE_WEDDING_DELIVERABLES,
    durationSlots: Array.isArray(src.durationSlots) && src.durationSlots.length > 0 ? src.durationSlots : DEFAULT_DURATION_SLOTS,
    paymentSteps: Array.isArray(src.paymentSteps) && src.paymentSteps.length > 0 ? src.paymentSteps : DEFAULT_QUOTATION_PAYMENT_STEPS,
    pdfTheme: src.pdfTheme || DEFAULT_WORKSPACE_QUOTATION_SETTINGS.pdfTheme,
    quoteTerms: src.quoteTerms || DEFAULT_WORKSPACE_QUOTATION_SETTINGS.quoteTerms,
    contractClauses: src.contractClauses || DEFAULT_WORKSPACE_QUOTATION_SETTINGS.contractClauses,
    quoteExpiryDays: src.quoteExpiryDays ?? DEFAULT_WORKSPACE_QUOTATION_SETTINGS.quoteExpiryDays,
    currency: src.currency || DEFAULT_WORKSPACE_QUOTATION_SETTINGS.currency,
    aiRules: src.aiRules && typeof src.aiRules === 'object'
      ? {
          customInstructions: typeof src.aiRules.customInstructions === 'string' ? src.aiRules.customInstructions : '',
          shortcuts: Array.isArray(src.aiRules.shortcuts) ? src.aiRules.shortcuts : [],
        }
      : { customInstructions: '', shortcuts: [] },
  };
}

/**
 * Fetch full workspace quotation settings from authoritative API / Supabase
 * with strict per-studio tenant isolation.
 */
export async function fetchWorkspaceQuotationSettings(workspaceId?: string): Promise<WorkspaceQuotationSettings> {
  const wsId = await resolveWorkspaceId(workspaceId);
  let sessionUserId = '';
  let accessToken = '';
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.id) sessionUserId = session.user.id;
    if (session?.access_token) accessToken = session.access_token;
  } catch (_) {}

  const effectiveId = isUuid(wsId) ? wsId : (isUuid(sessionUserId) ? sessionUserId : '');
  let result: WorkspaceQuotationSettings = { ...DEFAULT_WORKSPACE_QUOTATION_SETTINGS };

  if (typeof window !== 'undefined' && effectiveId) {
    try {
      // Remove legacy shared non-tenant key if present so studios never bleed across accounts
      if (localStorage.getItem('wg_quote_settings_default')) {
        localStorage.removeItem('wg_quote_settings_default');
      }
    } catch (_) {}
  }

  // 1. Primary: Authoritative server API route (bypasses RLS/missing-unique issues & checks ownership)
  if (typeof window !== 'undefined' && effectiveId) {
    try {
      const headers: Record<string, string> = {};
      if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
      const res = await fetch(`/api/workspace/quotation-settings?workspace_id=${encodeURIComponent(effectiveId)}`, {
        headers,
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (json?.success && json?.settings) {
          const normalized = normalizeWorkspaceQuotationSettingsPayload(json.settings);
          const resolvedOwnerId = isUuid(json.workspaceId) ? json.workspaceId : effectiveId;
          try {
            localStorage.setItem(`wg_quote_settings_${resolvedOwnerId}`, JSON.stringify(normalized));
            if (effectiveId !== resolvedOwnerId) {
              localStorage.setItem(`wg_quote_settings_${effectiveId}`, JSON.stringify(normalized));
            }
          } catch (_) {}
          return normalized;
        }
      }
    } catch (apiErr) {
      console.warn('[WorkspaceSettings] API quotation-settings fetch notice:', apiErr);
    }
  }

  // 2. Fallback: Direct Supabase query ordered by latest updated_at (strictly scoped to effectiveId)
  try {
    if (effectiveId) {
      const { data: rows, error } = await supabase
        .from('workspace_quotation_settings')
        .select('settings, updated_at')
        .eq('workspace_id', effectiveId)
        .order('updated_at', { ascending: false })
        .limit(1);

      const latest = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
      if (!error && latest?.settings && typeof latest.settings === 'object') {
        result = normalizeWorkspaceQuotationSettingsPayload(latest.settings);
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(`wg_quote_settings_${effectiveId}`, JSON.stringify(result));
          } catch (_) {}
        }
        return result;
      }
    }
  } catch (err) {
    console.warn('[WorkspaceSettings] Error fetching workspace_quotation_settings:', err);
  }

  // 3. Offline fallback ONLY for this exact studio ID (never fall back to shared default across accounts)
  if (typeof window !== 'undefined' && effectiveId) {
    try {
      const local = localStorage.getItem(`wg_quote_settings_${effectiveId}`);
      if (local) {
        const parsed = JSON.parse(local);
        if (parsed && typeof parsed === 'object') {
          return normalizeWorkspaceQuotationSettingsPayload(parsed);
        }
      }
    } catch (_) {}
  }

  return result;
}

/**
 * Save complete workspace quotation settings to authoritative backend + per-studio cache.
 * Throws explicitly if persistence fails so UI never shows false success.
 */
export async function saveAllWorkspaceQuotationSettings(
  workspaceId?: string,
  settings?: Partial<WorkspaceQuotationSettings>
): Promise<WorkspaceQuotationSettings> {
  const wsId = await resolveWorkspaceId(workspaceId);
  let accessToken = '';
  let sessionUserId = '';
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.access_token) accessToken = session.access_token;
    if (session?.user?.id) sessionUserId = session.user.id;
  } catch (_) {}

  const effectiveId = isUuid(wsId) ? wsId : (isUuid(sessionUserId) ? sessionUserId : '');
  const existing = await fetchWorkspaceQuotationSettings(effectiveId);
  const updated: WorkspaceQuotationSettings = normalizeWorkspaceQuotationSettingsPayload({
    ...existing,
    ...settings,
  });

  let persisted = false;
  let resolvedOwnerId = effectiveId;

  // 1. Primary: Authoritative server API route (handles missing UNIQUE index & strict tenant ownership)
  if (typeof window !== 'undefined' && effectiveId) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;

    const res = await fetch('/api/workspace/quotation-settings', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        workspace_id: effectiveId,
        settings: updated,
      }),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      throw new Error(json?.error || `Failed to save quotation settings (HTTP ${res.status})`);
    }
    if (json?.settings) {
      Object.assign(updated, normalizeWorkspaceQuotationSettingsPayload(json.settings));
    }
    if (isUuid(json?.workspaceId)) {
      resolvedOwnerId = json.workspaceId;
    }
    persisted = true;
  }

  // 2. Non-browser or fallback direct DB write (safe update-or-insert)
  if (!persisted && effectiveId) {
    const now = new Date().toISOString();
    const { data: existingRows, error: selErr } = await supabase
      .from('workspace_quotation_settings')
      .select('workspace_id')
      .eq('workspace_id', effectiveId)
      .limit(1);

    if (selErr) {
      throw new Error(selErr.message || 'Failed to read existing quotation settings');
    }

    if (existingRows && existingRows.length > 0) {
      const { error: updErr } = await supabase
        .from('workspace_quotation_settings')
        .update({ settings: updated, updated_at: now })
        .eq('workspace_id', effectiveId);
      if (updErr) throw new Error(updErr.message || 'Failed to update quotation settings');
    } else {
      const { error: insErr } = await supabase
        .from('workspace_quotation_settings')
        .insert([{ workspace_id: effectiveId, settings: updated, updated_at: now }]);
      if (insErr) throw new Error(insErr.message || 'Failed to insert quotation settings');
    }
  }

  // 3. Cache ONLY under exact studio owner ID and broadcast instant sync event
  if (typeof window !== 'undefined' && resolvedOwnerId) {
    try {
      localStorage.setItem(`wg_quote_settings_${resolvedOwnerId}`, JSON.stringify(updated));
      if (effectiveId && effectiveId !== resolvedOwnerId) {
        localStorage.setItem(`wg_quote_settings_${effectiveId}`, JSON.stringify(updated));
      }
      window.dispatchEvent(new CustomEvent('workspace_quotation_settings_updated', { detail: updated }));
    } catch (_) {}
  }

  return updated;
}

/**
 * Deliverables CRUD
 */
export async function saveWorkspaceQuotationDeliverable(
  workspaceId?: string,
  title?: string,
  category = 'Photos'
): Promise<WorkspaceQuotationDeliverable | null> {
  const cleanTitle = (title || '').trim();
  if (!cleanTitle) return null;
  const current = await fetchWorkspaceQuotationSettings(workspaceId);

  const normalizeKey = (raw: string) =>
    raw
      .trim()
      .replace(/\s*\([^)]*\d+[^)]*\)\s*$/i, '')
      .replace(/\s*[-–•:|]\s*\d+[\s\w+.-]*$/i, '')
      .replace(/\s+\d+\+?\s*(?:photos?|pics?|pictures?|images?|edited|raw|reels?|videos?|films?|mins?|minutes?|hours?|hrs?|pages?|sheets?|frames?|albums?|prints?|copies)?\s*$/i, '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ') || raw.trim().toLowerCase();

  const targetKey = normalizeKey(cleanTitle);
  const existingIdx = current.deliverables.findIndex(d => normalizeKey(d.title) === targetKey);
  if (existingIdx !== -1) {
    // Strictly block duplicate base titles (even if count/specs differ!)
    return null;
  }

  const newDeliverable: WorkspaceQuotationDeliverable = {
    id: `deliv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    title: cleanTitle,
    category,
    is_default: false,
    display_order: current.deliverables.length + 1
  };

  const updatedDeliverables = [...current.deliverables, newDeliverable];
  await saveAllWorkspaceQuotationSettings(workspaceId, { deliverables: updatedDeliverables });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('post_production_settings_updated', { detail: { workspaceId } }));
  }
  return newDeliverable;
}

export async function updateWorkspaceQuotationDeliverable(
  id: string,
  title: string,
  category = 'General',
  workspaceId?: string
): Promise<WorkspaceQuotationDeliverable | null> {
  const cleanTitle = title.trim();
  if (!cleanTitle) return null;
  const current = await fetchWorkspaceQuotationSettings(workspaceId);

  const updatedDeliverables = current.deliverables.map(d => 
    d.id === id || d.title.toLowerCase() === id.toLowerCase() ? { ...d, title: cleanTitle, category } : d
  );

  await saveAllWorkspaceQuotationSettings(workspaceId, { deliverables: updatedDeliverables });
  return { id, title: cleanTitle, category };
}

export async function deleteWorkspaceQuotationDeliverable(
  idOrTitle: string,
  workspaceId?: string
): Promise<boolean> {
  const current = await fetchWorkspaceQuotationSettings(workspaceId);
  const updatedDeliverables = current.deliverables.filter(d => 
    d.id !== idOrTitle && d.title.toLowerCase() !== idOrTitle.toLowerCase()
  );
  await saveAllWorkspaceQuotationSettings(workspaceId, { deliverables: updatedDeliverables });
  return true;
}

/**
 * Special Value Additions (Complimentary Add-ons) CRUD
 */
export async function saveWorkspaceQuotationSpecialAddon(
  workspaceId?: string,
  title?: string,
  category = 'Complimentary'
): Promise<WorkspaceQuotationSpecialAddon | null> {
  const cleanTitle = (title || '').trim();
  if (!cleanTitle) return null;
  const current = await fetchWorkspaceQuotationSettings(workspaceId);

  const existingIdx = current.specialAddons.findIndex(s => s.title.toLowerCase() === cleanTitle.toLowerCase());
  if (existingIdx !== -1) {
    return current.specialAddons[existingIdx];
  }

  const newAddon: WorkspaceQuotationSpecialAddon = {
    id: `sp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    title: cleanTitle,
    category,
    is_default: false,
    display_order: current.specialAddons.length + 1
  };

  const updatedSpecial = [...current.specialAddons, newAddon];
  await saveAllWorkspaceQuotationSettings(workspaceId, { specialAddons: updatedSpecial });
  return newAddon;
}

export async function updateWorkspaceQuotationSpecialAddon(
  id: string,
  title: string,
  category = 'Complimentary',
  workspaceId?: string
): Promise<WorkspaceQuotationSpecialAddon | null> {
  const cleanTitle = title.trim();
  if (!cleanTitle) return null;
  const current = await fetchWorkspaceQuotationSettings(workspaceId);

  const updatedSpecial = current.specialAddons.map(s => 
    s.id === id || s.title.toLowerCase() === id.toLowerCase() ? { ...s, title: cleanTitle, category } : s
  );

  await saveAllWorkspaceQuotationSettings(workspaceId, { specialAddons: updatedSpecial });
  return { id, title: cleanTitle, category };
}

export async function deleteWorkspaceQuotationSpecialAddon(
  idOrTitle: string,
  workspaceId?: string
): Promise<boolean> {
  const current = await fetchWorkspaceQuotationSettings(workspaceId);
  const updatedSpecial = current.specialAddons.filter(s => 
    s.id !== idOrTitle && s.title.toLowerCase() !== idOrTitle.toLowerCase()
  );
  await saveAllWorkspaceQuotationSettings(workspaceId, { specialAddons: updatedSpecial });
  return true;
}

/**
 * Paid Add-Ons & Upgrades CRUD
 */
export async function saveWorkspaceQuotationPaidAddon(
  workspaceId?: string,
  title?: string,
  price = 10000,
  category = 'Extra Service'
): Promise<WorkspaceQuotationPaidAddon | null> {
  const cleanTitle = (title || '').trim();
  if (!cleanTitle) return null;
  const current = await fetchWorkspaceQuotationSettings(workspaceId);

  const existingIdx = current.paidAddons.findIndex(p => p.title.toLowerCase() === cleanTitle.toLowerCase());
  if (existingIdx !== -1) {
    return current.paidAddons[existingIdx];
  }

  const newPaidAddon: WorkspaceQuotationPaidAddon = {
    id: `paid_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    title: cleanTitle,
    price: Number(price) || 0,
    category,
    is_default: false,
    display_order: current.paidAddons.length + 1
  };

  const updatedPaid = [...current.paidAddons, newPaidAddon];
  await saveAllWorkspaceQuotationSettings(workspaceId, { paidAddons: updatedPaid });
  return newPaidAddon;
}

export async function updateWorkspaceQuotationPaidAddon(
  id: string,
  title: string,
  price: number,
  category = 'Extra Service',
  workspaceId?: string
): Promise<WorkspaceQuotationPaidAddon | null> {
  const cleanTitle = title.trim();
  if (!cleanTitle) return null;
  const current = await fetchWorkspaceQuotationSettings(workspaceId);

  const updatedPaid = current.paidAddons.map(p => 
    p.id === id || p.title.toLowerCase() === id.toLowerCase() ? { ...p, title: cleanTitle, price: Number(price) || 0, category } : p
  );

  await saveAllWorkspaceQuotationSettings(workspaceId, { paidAddons: updatedPaid });
  return { id, title: cleanTitle, price: Number(price) || 0, category };
}

export async function deleteWorkspaceQuotationPaidAddon(
  idOrTitle: string,
  workspaceId?: string
): Promise<boolean> {
  const current = await fetchWorkspaceQuotationSettings(workspaceId);
  const updatedPaid = current.paidAddons.filter(p => 
    p.id !== idOrTitle && p.title.toLowerCase() !== idOrTitle.toLowerCase()
  );
  await saveAllWorkspaceQuotationSettings(workspaceId, { paidAddons: updatedPaid });
  return true;
}

/**
 * Default Functions CRUD (Functions template pre-loaded for new quotations)
 */
export async function saveWorkspaceQuotationDefaultFunction(
  workspaceId?: string,
  func?: Partial<WorkspaceQuotationDefaultFunction>
): Promise<WorkspaceQuotationDefaultFunction | null> {
  const cleanName = (func?.name || '').trim();
  if (!cleanName) return null;
  const current = await fetchWorkspaceQuotationSettings(workspaceId);

  const newFunc: WorkspaceQuotationDefaultFunction = {
    id: func?.id || `qfunc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    name: cleanName,
    startTime: func?.startTime || '10:00 AM',
    endTime: func?.endTime || '05:00 PM',
    durationSlot: func?.durationSlot || '7 Hours',
    location: func?.location || 'VENUE / HOTEL NAME',
    requirements: Array.isArray(func?.requirements) ? func!.requirements : [
      { name: 'Candid Photography', qty: 2 },
      { name: 'Cinematography', qty: 2 }
    ],
    notes: func?.notes || '',
    display_order: current.defaultFunctions.length + 1
  };

  const updatedFunctions = [...current.defaultFunctions, newFunc];
  await saveAllWorkspaceQuotationSettings(workspaceId, { defaultFunctions: updatedFunctions });
  return newFunc;
}

export async function updateWorkspaceQuotationDefaultFunction(
  id: string,
  updatedData: Partial<WorkspaceQuotationDefaultFunction>,
  workspaceId?: string
): Promise<WorkspaceQuotationDefaultFunction | null> {
  const current = await fetchWorkspaceQuotationSettings(workspaceId);

  const updatedFunctions = current.defaultFunctions.map(f => {
    if (f.id === id) {
      return {
        ...f,
        ...updatedData,
        name: (updatedData.name || f.name).trim(),
      };
    }
    return f;
  });

  await saveAllWorkspaceQuotationSettings(workspaceId, { defaultFunctions: updatedFunctions });
  const found = updatedFunctions.find(f => f.id === id);
  return found || null;
}

export async function deleteWorkspaceQuotationDefaultFunction(
  id: string,
  workspaceId?: string
): Promise<boolean> {
  const current = await fetchWorkspaceQuotationSettings(workspaceId);
  const updatedFunctions = current.defaultFunctions.filter(f => f.id !== id);
  await saveAllWorkspaceQuotationSettings(workspaceId, { defaultFunctions: updatedFunctions });
  return true;
}

// ==============================================================================
// REORDERING & PAYMENT STEP NAMES CRUD
// ==============================================================================

/**
 * Reorder Deliverables in Workspace Settings
 */
export async function reorderWorkspaceQuotationDeliverables(
  reorderedList: WorkspaceQuotationDeliverable[],
  workspaceId?: string
): Promise<WorkspaceQuotationDeliverable[]> {
  const normalized = reorderedList.map((item, idx) => ({ ...item, display_order: idx + 1 }));
  await saveAllWorkspaceQuotationSettings(workspaceId, { deliverables: normalized });
  return normalized;
}

/**
 * Reorder Special Add-ons in Workspace Settings
 */
export async function reorderWorkspaceQuotationSpecialAddons(
  reorderedList: WorkspaceQuotationSpecialAddon[],
  workspaceId?: string
): Promise<WorkspaceQuotationSpecialAddon[]> {
  const normalized = reorderedList.map((item, idx) => ({ ...item, display_order: idx + 1 }));
  await saveAllWorkspaceQuotationSettings(workspaceId, { specialAddons: normalized });
  return normalized;
}

/**
 * Reorder Extra Paid Add-ons in Workspace Settings
 */
export async function reorderWorkspaceQuotationPaidAddons(
  reorderedList: WorkspaceQuotationPaidAddon[],
  workspaceId?: string
): Promise<WorkspaceQuotationPaidAddon[]> {
  const normalized = reorderedList.map((item, idx) => ({ ...item, display_order: idx + 1 }));
  await saveAllWorkspaceQuotationSettings(workspaceId, { paidAddons: normalized });
  return normalized;
}

/**
 * Save / Add Payment Step Name
 */
export async function saveWorkspacePaymentStepName(
  workspaceId?: string,
  stepName?: string
): Promise<string[] | null> {
  const cleanName = (stepName || '').trim();
  if (!cleanName) return null;
  const current = await fetchWorkspaceQuotationSettings(workspaceId);
  const steps = Array.isArray(current.paymentSteps) ? current.paymentSteps : DEFAULT_QUOTATION_PAYMENT_STEPS;
  if (!steps.includes(cleanName)) {
    const updated = [...steps, cleanName];
    await saveAllWorkspaceQuotationSettings(workspaceId, { paymentSteps: updated });
    return updated;
  }
  return steps;
}

/**
 * Update Payment Step Name
 */
export async function updateWorkspacePaymentStepName(
  oldName: string,
  newName: string,
  workspaceId?: string
): Promise<string[] | null> {
  const cleanNew = newName.trim();
  if (!cleanNew) return null;
  const current = await fetchWorkspaceQuotationSettings(workspaceId);
  const steps = Array.isArray(current.paymentSteps) ? current.paymentSteps : DEFAULT_QUOTATION_PAYMENT_STEPS;
  const updated = steps.map((s: string) => s === oldName ? cleanNew : s);
  await saveAllWorkspaceQuotationSettings(workspaceId, { paymentSteps: updated });
  return updated;
}

/**
 * Delete Payment Step Name
 */
export async function deleteWorkspacePaymentStepName(
  nameToDelete: string,
  workspaceId?: string
): Promise<string[]> {
  const current = await fetchWorkspaceQuotationSettings(workspaceId);
  const steps = Array.isArray(current.paymentSteps) ? current.paymentSteps : DEFAULT_QUOTATION_PAYMENT_STEPS;
  const updated = steps.filter((s: string) => s !== nameToDelete);
  await saveAllWorkspaceQuotationSettings(workspaceId, { paymentSteps: updated });
  return updated;
}

/**
 * Reorder Payment Step Names
 */
export async function reorderWorkspacePaymentStepNames(
  reorderedSteps: string[],
  workspaceId?: string
): Promise<string[]> {
  await saveAllWorkspaceQuotationSettings(workspaceId, { paymentSteps: reorderedSteps });
  return reorderedSteps;
}
