export type GalleryShareTemplateType = 'guest' | 'full' | 'selection';

export interface GalleryShareTemplates {
  guest: string;
  full: string;
  selection: string;
}

export const DEFAULT_GALLERY_SHARE_TEMPLATES: GalleryShareTemplates = {
  guest: `Hi! Here are the photos from {{couple_name}}'s {{event_type}} by {{studio_name}} ✨

📸 View & Find Your Photos:
{{link}}
🔑 PIN / Passkey: {{pin}}`,
  full: `Hi! Here is the Full Access gallery link for {{couple_name}}'s {{event_type}} by {{studio_name}} ✨

📂 View All Photos:
{{link}}
🔑 PIN / Passkey: {{pin}}`,
  selection: `Hi! Please select your favourite photos for the album from {{couple_name}}'s {{event_type}} ({{studio_name}}) ✨

✅ Photo Selection Link:
{{link}}
🔑 Passkey: {{passkey}}
🖼️ Max Selection Limit: {{max_limit}} photos`,
};

export const SHARE_TEMPLATE_VARIABLES: { token: string; label: string }[] = [
  { token: '{{couple_name}}', label: 'Couple Name' },
  { token: '{{event_type}}', label: 'Event Type' },
  { token: '{{link}}', label: 'Link' },
  { token: '{{pin}}', label: 'PIN' },
  { token: '{{passkey}}', label: 'Passkey' },
  { token: '{{max_limit}}', label: 'Max Limit' },
  { token: '{{studio_name}}', label: 'Studio Name' },
];

const STORAGE_KEY_PREFIX = 'sc_gallery_share_templates_';

export function loadGalleryShareTemplates(workspaceId?: string | null): GalleryShareTemplates {
  if (typeof window === 'undefined') return { ...DEFAULT_GALLERY_SHARE_TEMPLATES };
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY_PREFIX}${workspaceId || 'default'}`);
    if (!raw) return { ...DEFAULT_GALLERY_SHARE_TEMPLATES };
    const parsed = JSON.parse(raw);
    return {
      guest: typeof parsed?.guest === 'string' && parsed.guest.trim() ? parsed.guest : DEFAULT_GALLERY_SHARE_TEMPLATES.guest,
      full: typeof parsed?.full === 'string' && parsed.full.trim() ? parsed.full : DEFAULT_GALLERY_SHARE_TEMPLATES.full,
      selection: typeof parsed?.selection === 'string' && parsed.selection.trim() ? parsed.selection : DEFAULT_GALLERY_SHARE_TEMPLATES.selection,
    };
  } catch {
    return { ...DEFAULT_GALLERY_SHARE_TEMPLATES };
  }
}

export function saveGalleryShareTemplates(workspaceId: string | null | undefined, templates: GalleryShareTemplates): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${STORAGE_KEY_PREFIX}${workspaceId || 'default'}`, JSON.stringify(templates));
  } catch {}
}

export function renderGalleryShareMessage(
  template: string,
  vars: {
    coupleName?: string;
    eventType?: string;
    link: string;
    pin?: string | null;
    passkey?: string | null;
    maxLimit?: number | string | null;
    studioName?: string;
  }
): string {
  const pinVal = String(vars.pin || '').trim();
  const passkeyVal = String(vars.passkey || vars.pin || '').trim();
  const maxVal = vars.maxLimit !== undefined && vars.maxLimit !== null && String(vars.maxLimit).trim() !== '' && Number(vars.maxLimit) > 0
    ? String(vars.maxLimit)
    : '';

  const lines = String(template || '').split('\n');
  const filteredLines = lines.filter((line) => {
    // Automatically omit empty PIN / passkey / limit lines
    if (line.includes('{{pin}}') && !pinVal) return false;
    if (line.includes('{{passkey}}') && !passkeyVal) return false;
    if (line.includes('{{max_limit}}') && !maxVal) return false;
    return true;
  });

  return filteredLines
    .join('\n')
    .replaceAll('{{couple_name}}', vars.coupleName || 'Couple')
    .replaceAll('{{event_type}}', vars.eventType || 'Event')
    .replaceAll('{{link}}', vars.link || '')
    .replaceAll('{{pin}}', pinVal)
    .replaceAll('{{passkey}}', passkeyVal)
    .replaceAll('{{max_limit}}', maxVal)
    .replaceAll('{{studio_name}}', vars.studioName || 'Our Studio')
    .trim();
}
