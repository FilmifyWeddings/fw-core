import { supabaseAdmin } from '@/lib/supabase';
import { getGoogleDriveCredentials } from '@/lib/google-credentials';

export type GDriveKeyVariant = 'thumb' | 'preview' | 'original';

export interface ParsedGDriveKey {
  accountRef: string; // UUID of storage_drive_accounts OR 'public'
  variant: GDriveKeyVariant;
  fileId: string;
  filename: string;
}

export interface DriveImageFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  thumbnailLink?: string;
  subfolderName?: string | null;
}

export interface DriveSubfolderInfo {
  id: string;
  name: string;
}

// 4-minute hot OAuth access-token cache to eliminate DB round-trips during 100+ concurrent image loads
const tokenCache = new Map<string, { token: string; expiresAt: number }>();

// Hot thumbnailLink cache (12 min TTL) so OAuth thumb/preview fetches jump straight to lh3 CDN
const thumbLinkCache = new Map<string, { url: string; ts: number }>();

// Small hot byte-buffer LRU cache (max 200 entries) for rapid grid->lightbox & Face AI bursts
const hotBufferCache = new Map<string, { buffer: Buffer; contentType: string; ts: number }>();
const MAX_HOT_BUFFERS = 200;

export function isGDriveKey(key?: string | null): boolean {
  if (!key || typeof key !== 'string') return false;
  const clean = key.replace(/^\/+/, '').trim();
  return clean.startsWith('gdrive/');
}

export function sanitizeDriveFilename(name?: string | null, fallbackId = 'photo'): string {
  const raw = (name || `${fallbackId}.jpg`).trim();
  const cleaned = raw.replace(/[/\\?%*:|"<>#\r\n]+/g, '_').replace(/\s+/g, '_');
  if (/\.(jpe?g|png|webp|heic|gif|bmp)$/i.test(cleaned)) {
    return cleaned;
  }
  return `${cleaned}.jpg`;
}

export function buildGDrivePhotoKeys(params: {
  accountId?: string | null;
  fileId: string;
  filename?: string | null;
}): {
  thumbKey: string;
  previewKey: string;
  originalKey: string;
} {
  const acct = params.accountId && params.accountId.trim() ? params.accountId.trim() : 'public';
  const safeName = sanitizeDriveFilename(params.filename, params.fileId);
  return {
    thumbKey: `gdrive/${acct}/thumb/${params.fileId}/${safeName}`,
    previewKey: `gdrive/${acct}/preview/${params.fileId}/${safeName}`,
    originalKey: `gdrive/${acct}/original/${params.fileId}/${safeName}`,
  };
}

export function parseGDriveKey(rawKey: string): ParsedGDriveKey | null {
  if (!rawKey || typeof rawKey !== 'string') return null;
  const clean = rawKey.replace(/^\/+/, '').split('#')[0].split('?')[0].trim();
  if (!clean.startsWith('gdrive/')) return null;

  const parts = clean.split('/');
  // Format: gdrive/{accountRef}/{variant}/{fileId}/{filename}
  if (parts.length >= 4) {
    const accountRef = parts[1] || 'public';
    const rawVar = parts[2];
    const variant: GDriveKeyVariant =
      rawVar === 'thumb' || rawVar === 'original' ? rawVar : 'preview';
    const fileId = parts[3];
    const filename = parts.slice(4).join('/') || `${fileId}.jpg`;
    if (!fileId) return null;
    return { accountRef, variant, fileId, filename };
  }
  return null;
}

/**
 * Extracts a Google Drive Folder ID from any standard Drive folder URL or raw ID string.
 */
export function extractDriveFolderId(input?: string | null): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1. /folders/<ID>
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch?.[1]) return folderMatch[1];

  // 2. ?id=<ID> or &id=<ID>
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idParamMatch?.[1]) return idParamMatch[1];

  // 3. Raw folder ID
  if (/^[a-zA-Z0-9_-]{15,80}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Resolves a valid OAuth Bearer token for a specific storage_drive_accounts ID,
 * or optionally any active Drive account when accessing public "Anyone with the link" folders.
 */
export async function resolveDriveAccessToken(
  accountId?: string | null,
  allowAnyFallback = false,
  forceRefresh = false
): Promise<string | null> {
  const targetKey = accountId && accountId !== 'public' ? accountId : (allowAnyFallback ? '__any__' : null);
  if (!targetKey) return null;

  if (!forceRefresh) {
    const cached = tokenCache.get(targetKey);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.token;
    }
  } else {
    tokenCache.delete(targetKey);
  }

  try {
    let account: any = null;
    if (targetKey !== '__any__') {
      const { data } = await supabaseAdmin
        .from('storage_drive_accounts')
        .select('id, access_token, refresh_token, token_expiry')
        .eq('id', targetKey)
        .maybeSingle();
      account = data;
    }

    if (!account && allowAnyFallback) {
      const { data } = await supabaseAdmin
        .from('storage_drive_accounts')
        .select('id, access_token, refresh_token, token_expiry')
        .eq('is_active', true)
        .not('refresh_token', 'is', null)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      account = data;
    }

    if (!account) return null;

    let accessToken: string | null = account.access_token || null;
    const refreshToken: string | null = account.refresh_token || null;
    const expiryMs = account.token_expiry ? new Date(account.token_expiry).getTime() : 0;
    const needsRefresh = !accessToken || (expiryMs > 0 && Date.now() > expiryMs - 5 * 60 * 1000);

    if (needsRefresh && refreshToken) {
      const { clientId, clientSecret } = getGoogleDriveCredentials();
      const refreshRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret || '',
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }),
      });

      if (refreshRes.ok) {
        const refreshData = await refreshRes.json();
        accessToken = refreshData.access_token;
        const nextExpiry = new Date(Date.now() + (refreshData.expires_in || 3600) * 1000).toISOString();
        await supabaseAdmin
          .from('storage_drive_accounts')
          .update({
            access_token: accessToken,
            token_expiry: nextExpiry,
            updated_at: new Date().toISOString(),
          })
          .eq('id', account.id);
      }
    }

    if (accessToken) {
      tokenCache.set(targetKey, {
        token: accessToken,
        expiresAt: Date.now() + 4 * 60 * 1000,
      });
      if (account.id && account.id !== targetKey) {
        tokenCache.set(account.id, {
          token: accessToken,
          expiresAt: Date.now() + 4 * 60 * 1000,
        });
      }
    }

    return accessToken;
  } catch (err) {
    console.warn('[GDriveGallery] Token resolution notice:', err);
    return null;
  }
}

export function getGoogleApiKey(): string {
  return (
    process.env.GOOGLE_DRIVE_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.NEXT_PUBLIC_GOOGLE_API_KEY ||
    ''
  ).trim();
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'");
}

const RAW_OR_NON_JPG_EXT_REGEX =
  /\.(cr3|cr2|crw|arw|sr2|srf|nef|nrw|dng|raf|orf|rw2|rwl|pef|raw|3fr|iiq|erf|mef|kdc|dcr|srw|gpr|xmp|psd|psb|tiff?|mp4|mov|mxf|avi|mkv|mts|m2ts|wmv|webm|3gp|m4v|mpg|mpeg|pdf|zip|rar|7z)$/i;

const JPG_EXT_REGEX = /\.(jpe?g|jfif)$/i;

function isSupportedImageFile(mimeType?: string | null, name?: string | null): boolean {
  const mime = (mimeType || '').toLowerCase().trim();
  const fileName = (name || '').toLowerCase().trim();

  // 1. Always reject RAW, video, archive, PDF & non-JPG extensions first (even if Drive mislabels MIME!)
  if (fileName && RAW_OR_NON_JPG_EXT_REGEX.test(fileName)) return false;
  if (/raw|arw|cr2|cr3|crw|nef|nrw|dng|raf|orf|rw2|pef|sr2|srf|tiff|video|audio|pdf|photoshop/i.test(mime)) {
    return false;
  }

  // 2. Strictly allow only JPEG / JPG photos
  if (fileName) {
    return JPG_EXT_REGEX.test(fileName);
  }
  return mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/pjpeg';
}

/**
 * Fallback parser for public "Anyone with the link" Google Drive folders when neither OAuth token
 * nor GOOGLE_DRIVE_API_KEY is available (or when an OAuth token has restricted drive.file scope
 * and Drive v3 returns an empty list for a public folder).
 */
async function scrapePublicEmbeddedFolder(folderId: string): Promise<{
  folderName: string;
  images: DriveImageFile[];
  subfolders: DriveSubfolderInfo[];
}> {
  const url = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
  });
  if (!res.ok) {
    throw new Error('Folder is private or link is invalid. Set folder access to "Anyone with the link".');
  }
  const html = await res.text();

  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  const folderName = decodeHtmlEntities(
    titleMatch?.[1]?.replace(/\s*-\s*Google Drive$/i, '').trim() || 'Shared Drive Folder'
  );

  const images: DriveImageFile[] = [];
  const subfolders: DriveSubfolderInfo[] = [];
  const seenIds = new Set<string>();

  const pushEntry = (kind: string, id: string, rawTitle: string) => {
    if (!id || seenIds.has(id)) return;
    seenIds.add(id);
    const title = decodeHtmlEntities(rawTitle.trim());
    if (kind.includes('folder')) {
      subfolders.push({ id, name: title });
    } else if (JPG_EXT_REGEX.test(title) && !RAW_OR_NON_JPG_EXT_REGEX.test(title)) {
      images.push({
        id,
        name: sanitizeDriveFilename(title, id),
        mimeType: 'image/jpeg',
        sizeBytes: 0,
      });
    }
  };

  // Pattern 1: Standard embeddedfolderview href + flip-entry-title
  const entryRegex =
    /href=["']https:\/\/drive\.google\.com\/(file\/d\/|drive\/folders\/|open\?id=)([a-zA-Z0-9_-]{10,})[^"']*["'][^>]*>[\s\S]*?<div[^>]*class=["'][^"']*flip-entry-title[^"']*["'][^>]*>([^<]+)<\/div>/gi;
  let match: RegExpExecArray | null;
  while ((match = entryRegex.exec(html)) !== null) {
    const kindRaw = match[1];
    const id = match[2];
    const rawTitle = match[3];
    // For open?id= links, infer folder if the block mentions flip-entry-folder / folder icon
    const snippet = html.slice(Math.max(0, match.index - 200), match.index + match[0].length + 200);
    const isFolder = kindRaw.includes('folders') || /folder/i.test(snippet.slice(0, 120));
    pushEntry(isFolder ? 'folder' : 'file', id, rawTitle);
  }

  // Pattern 2: Fallback entry-<ID> containers if Google changed href layout
  if (images.length === 0 && subfolders.length === 0) {
    const blockRegex =
      /id=["']entry-([a-zA-Z0-9_-]{10,})["'][\s\S]{0,1200}?class=["'][^"']*flip-entry-title[^"']*["'][^>]*>([^<]+)<\/div>/gi;
    while ((match = blockRegex.exec(html)) !== null) {
      const id = match[1];
      const rawTitle = match[2];
      const snippet = html.slice(match.index, match.index + Math.min(400, match[0].length));
      const isFolder = /drive\/folders\/|mime-type-folder|folder\.png|folder\.svg/i.test(snippet);
      pushEntry(isFolder ? 'folder' : 'file', id, rawTitle);
    }
  }

  return { folderName, images, subfolders };
}

async function queryDriveV3Folder(params: {
  folderId: string;
  accessToken?: string | null;
  apiKey?: string;
  subfolderLabel?: string | null;
  strictMimeFilter?: boolean;
}): Promise<{
  ok: boolean;
  folderName: string;
  images: DriveImageFile[];
  subfolders: DriveSubfolderInfo[];
}> {
  const { folderId, accessToken, apiKey, subfolderLabel = null, strictMimeFilter = true } = params;
  const authHeaders: Record<string, string> = accessToken
    ? { Authorization: `Bearer ${accessToken}` }
    : {};
  const keyParam = !accessToken && apiKey ? `&key=${encodeURIComponent(apiKey)}` : '';

  let folderName = subfolderLabel || 'Google Drive Folder';
  const metaPromise = fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name&supportsAllDrives=true${keyParam}`,
    { headers: authHeaders }
  )
    .then(async (r) => (r.ok ? r.json() : null))
    .catch(() => null);

  const images: DriveImageFile[] = [];
  const subfolders: DriveSubfolderInfo[] = [];
  const seenImg = new Set<string>();
  const seenSub = new Set<string>();
  let pageToken: string | null = null;
  let pages = 0;

  const q = strictMimeFilter
    ? `'${folderId}' in parents and trashed = false and (mimeType = 'application/vnd.google-apps.folder' or mimeType = 'application/vnd.google-apps.shortcut' or mimeType contains 'image/')`
    : `'${folderId}' in parents and trashed = false`;

  do {
    let listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      q
    )}&fields=nextPageToken,files(id,name,mimeType,size,thumbnailLink,imageMediaMetadata(width,height),shortcutDetails(targetId,targetMimeType))&orderBy=name&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${keyParam}`;
    if (pageToken) {
      listUrl += `&pageToken=${encodeURIComponent(pageToken)}`;
    }

    const res = await fetch(listUrl, { headers: authHeaders });
    if (!res.ok) {
      return { ok: false, folderName, images, subfolders };
    }

    const data = await res.json();
    for (const f of data.files || []) {
      if (f.mimeType === 'application/vnd.google-apps.folder') {
        if (!seenSub.has(f.id)) {
          seenSub.add(f.id);
          subfolders.push({ id: f.id, name: f.name });
        }
      } else if (f.mimeType === 'application/vnd.google-apps.shortcut' && f.shortcutDetails?.targetId) {
        const tId = f.shortcutDetails.targetId;
        const tMime = f.shortcutDetails.targetMimeType || '';
        if (tMime === 'application/vnd.google-apps.folder') {
          if (!seenSub.has(tId)) {
            seenSub.add(tId);
            subfolders.push({ id: tId, name: f.name });
          }
        } else if (isSupportedImageFile(tMime, f.name) && !seenImg.has(tId)) {
          seenImg.add(tId);
          images.push({
            id: tId,
            name: f.name,
            mimeType: tMime || 'image/jpeg',
            sizeBytes: Number(f.size) || 0,
            width: f.imageMediaMetadata?.width || undefined,
            height: f.imageMediaMetadata?.height || undefined,
            thumbnailLink: f.thumbnailLink || undefined,
            subfolderName: subfolderLabel,
          });
        }
      } else if (isSupportedImageFile(f.mimeType, f.name) && !seenImg.has(f.id)) {
        seenImg.add(f.id);
        if (f.thumbnailLink) {
          thumbLinkCache.set(f.id, { url: f.thumbnailLink, ts: Date.now() });
        }
        images.push({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType || 'image/jpeg',
          sizeBytes: Number(f.size) || 0,
          width: f.imageMediaMetadata?.width || undefined,
          height: f.imageMediaMetadata?.height || undefined,
          thumbnailLink: f.thumbnailLink || undefined,
          subfolderName: subfolderLabel,
        });
      }
    }

    pageToken = data.nextPageToken || null;
    pages++;
  } while (pageToken && pages < 15); // Up to 15,000 photos per folder

  const meta = await metaPromise;
  if (meta?.name) folderName = meta.name;

  return { ok: true, folderName, images, subfolders };
}

/**
 * Lists all image files (and direct subfolders) inside a Google Drive folder using:
 *   Tier 1: OAuth Bearer token (fastest, 1000 files/page, exact width/height metadata)
 *   Tier 1b: OAuth without strict mimeType filter (catches octet-stream photos/shortcuts)
 *   Tier 2: GOOGLE_DRIVE_API_KEY (for public folders when OAuth is missing or drive.file-scoped!)
 *   Tier 3: Zero-key embeddedfolderview HTML parser for public shared links
 */
async function listSingleFolderContents(params: {
  folderId: string;
  accessToken?: string | null;
  apiKey?: string;
  subfolderLabel?: string | null;
}): Promise<{
  folderName: string;
  images: DriveImageFile[];
  subfolders: DriveSubfolderInfo[];
}> {
  const { folderId, accessToken, apiKey, subfolderLabel = null } = params;
  let bestFolderName = subfolderLabel || 'Google Drive Folder';

  // Tier 1: OAuth Bearer token
  if (accessToken) {
    const r1 = await queryDriveV3Folder({
      folderId,
      accessToken,
      subfolderLabel,
      strictMimeFilter: true,
    });
    if (r1.folderName && r1.folderName !== 'Google Drive Folder') bestFolderName = r1.folderName;
    if (r1.ok && (r1.images.length > 0 || r1.subfolders.length > 0)) {
      return { folderName: r1.folderName, images: r1.images, subfolders: r1.subfolders };
    }
    // Tier 1b: Retry OAuth without mimeType filter (catches octet-stream / unusual image MIME types)
    if (r1.ok) {
      const r1b = await queryDriveV3Folder({
        folderId,
        accessToken,
        subfolderLabel,
        strictMimeFilter: false,
      });
      if (r1b.folderName && r1b.folderName !== 'Google Drive Folder') bestFolderName = r1b.folderName;
      if (r1b.ok && (r1b.images.length > 0 || r1b.subfolders.length > 0)) {
        return { folderName: r1b.folderName, images: r1b.images, subfolders: r1b.subfolders };
      }
    }
  }

  // Tier 2: Public API key (crucial when OAuth token uses drive.file scope and returns 200 [])
  if (apiKey) {
    const r2 = await queryDriveV3Folder({
      folderId,
      accessToken: null,
      apiKey,
      subfolderLabel,
      strictMimeFilter: true,
    });
    if (r2.folderName && r2.folderName !== 'Google Drive Folder') bestFolderName = r2.folderName;
    if (r2.ok && (r2.images.length > 0 || r2.subfolders.length > 0)) {
      return { folderName: r2.folderName, images: r2.images, subfolders: r2.subfolders };
    }
    if (r2.ok) {
      const r2b = await queryDriveV3Folder({
        folderId,
        accessToken: null,
        apiKey,
        subfolderLabel,
        strictMimeFilter: false,
      });
      if (r2b.folderName && r2b.folderName !== 'Google Drive Folder') bestFolderName = r2b.folderName;
      if (r2b.ok && (r2b.images.length > 0 || r2b.subfolders.length > 0)) {
        return { folderName: r2b.folderName, images: r2b.images, subfolders: r2b.subfolders };
      }
    }
  }

  // Tier 3: Zero-key public embeddedfolderview HTML fallback (always runs when API tiers return empty/fail!)
  try {
    const scraped = await scrapePublicEmbeddedFolder(folderId);
    return {
      folderName: scraped.folderName !== 'Shared Drive Folder' ? scraped.folderName : bestFolderName,
      images: scraped.images.map((img) => ({ ...img, subfolderName: subfolderLabel })),
      subfolders: scraped.subfolders,
    };
  } catch (err) {
    // If both API and public scrape failed, only return empty if API succeeded with 0 files
    if (!accessToken && !apiKey) throw err;
    return { folderName: bestFolderName, images: [], subfolders: [] };
  }
}

// Skip scanning non-JPG technical folders completely (massive speedup!)
const SKIP_SCAN_FOLDER_REGEX =
  /^(raw|raws|cr3|cr2|arw|nef|dng|raf|orf|rw2|video|videos|footage|b[\s_-]?roll|audio|music|songs?|sfx|proxy|proxies|cache|lut|luts|project|projects|prproj|xml|backup|trash|bin|temp)$/i;

// Generic nested folder names that should inherit their PARENT event name (e.g. Haldi/JPG -> "Haldi", Mehendi/JPG -> "Mehendi")
const GENERIC_SUBFOLDER_REGEX =
  /^(jpe?gs?|jfif|photos?|images?|pics?|pictures?|files?|data|export(s|ed)?|output|final|edited|edits?|selected|selection|all[\s_-]*photos?|high[\s_-]*res|low[\s_-]*res|web|print(s|ing)?|originals?|dcim|cam(era)?[\s_-]*\d+|card[\s_-]*\d+|slot[\s_-]*\d+)$/i;

function shouldSkipSubfolder(name: string): boolean {
  const clean = (name || '').trim();
  if (!clean) return false;
  if (SKIP_SCAN_FOLDER_REGEX.test(clean)) return true;
  // Also skip patterns like "RAW Files", "Haldi RAW", "Wedding Videos", "Cam 1 Video"
  if (/\b(raws?|cr3|cr2|arw|nef|dng|videos?|footage|proxies)\b/i.test(clean) && !/\b(jpe?g|edited|photo)/i.test(clean)) {
    return true;
  }
  return false;
}

function resolveAlbumLabelForSubfolder(childName: string, parentLabel: string | null): string {
  const cleanChild = (childName || '').trim();
  if (!cleanChild) return parentLabel || 'Photos';
  if (parentLabel && GENERIC_SUBFOLDER_REGEX.test(cleanChild)) {
    return parentLabel;
  }
  return cleanChild;
}

/**
 * Scans a Google Drive folder (and nested event subfolders like Haldi/JPG, Mehendi/JPG, Wedding/JPG)
 * in parallel:
 *   - Automatically SKIPS RAW / CR3 / ARW / Video folders for blazing-fast import!
 *   - Automatically maps technical subfolders (`Haldi/JPG`, `Mehendi/JPG`) back to their real event album name (`Haldi`, `Mehendi`).
 */
export async function scanDriveFolderForGallery(params: {
  folderId: string;
  accountId?: string | null;
  includeSubfolders?: boolean;
}): Promise<{
  folderId: string;
  folderName: string;
  images: DriveImageFile[];
  subfolders: DriveSubfolderInfo[];
}> {
  const { folderId, accountId, includeSubfolders = true } = params;
  let accessToken = await resolveDriveAccessToken(accountId, true);
  const apiKey = getGoogleApiKey();

  let rootResult = await listSingleFolderContents({
    folderId,
    accessToken,
    apiKey,
    subfolderLabel: null,
  });

  // Auto-retry once with a force-refreshed OAuth token if the first attempt returned nothing (prevents first-click "No photos found")
  if (rootResult.images.length === 0 && rootResult.subfolders.length === 0 && accountId) {
    const freshToken = await resolveDriveAccessToken(accountId, true, true);
    if (freshToken && freshToken !== accessToken) {
      accessToken = freshToken;
      rootResult = await listSingleFolderContents({
        folderId,
        accessToken,
        apiKey,
        subfolderLabel: null,
      });
    }
  }

  let allImages = [...rootResult.images];
  const seenImageIds = new Set<string>(allImages.map((img) => img.id));

  if (includeSubfolders && rootResult.subfolders.length > 0) {
    const MAX_DEPTH = 4;
    const MAX_FOLDERS = 80;
    const visitedFolderIds = new Set<string>([folderId]);
    let frontier: Array<{ id: string; name: string; albumLabel: string; depth: number }> = rootResult.subfolders
      .filter((sub) => !shouldSkipSubfolder(sub.name))
      .map((sub) => ({
        id: sub.id,
        name: sub.name,
        albumLabel: resolveAlbumLabelForSubfolder(sub.name, null),
        depth: 1,
      }));

    const CONCURRENCY = 12;
    while (frontier.length > 0 && visitedFolderIds.size < MAX_FOLDERS) {
      const slice = frontier.splice(0, CONCURRENCY);
      const batchToScan = slice.filter((s) => {
        if (visitedFolderIds.has(s.id)) return false;
        visitedFolderIds.add(s.id);
        return true;
      });
      if (batchToScan.length === 0) continue;

      const subResults = await Promise.all(
        batchToScan.map((sub) =>
          listSingleFolderContents({
            folderId: sub.id,
            accessToken,
            apiKey,
            subfolderLabel: sub.albumLabel,
          }).catch(() => ({ folderName: sub.name, images: [], subfolders: [] }))
        )
      );

      for (let i = 0; i < subResults.length; i++) {
        const sr = subResults[i];
        const parentSub = batchToScan[i];
        for (const img of sr.images) {
          if (!seenImageIds.has(img.id)) {
            seenImageIds.add(img.id);
            allImages.push(img);
          }
        }
        if (parentSub.depth < MAX_DEPTH && sr.subfolders.length > 0) {
          for (const nested of sr.subfolders) {
            if (shouldSkipSubfolder(nested.name)) continue;
            if (!visitedFolderIds.has(nested.id) && visitedFolderIds.size + frontier.length < MAX_FOLDERS) {
              frontier.push({
                id: nested.id,
                name: nested.name,
                albumLabel: resolveAlbumLabelForSubfolder(nested.name, parentSub.albumLabel),
                depth: parentSub.depth + 1,
              });
            }
          }
        }
      }
    }
  }

  return {
    folderId,
    folderName: rootResult.folderName,
    images: allImages,
    subfolders: rootResult.subfolders,
  };
}

function putHotBuffer(cacheKey: string, buffer: Buffer, contentType: string) {
  if (buffer.length > 1_500_000) return; // Only cache lightweight thumbs/previews in RAM
  if (hotBufferCache.size >= MAX_HOT_BUFFERS) {
    const oldestKey = hotBufferCache.keys().next().value;
    if (oldestKey) hotBufferCache.delete(oldestKey);
  }
  hotBufferCache.set(cacheKey, { buffer, contentType, ts: Date.now() });
}

/**
 * High-Speed Binary Image Streamer for `gdrive/...` keys.
 * Used by:
 *   - `/api/gallery/image` (Grid Thumbnails w540, Lightbox Previews w1800, & Full-Res Downloads)
 *   - `getGalleryObjectBuffer` -> `faceAI.ts` (Face AI 512-D Extraction w1280)
 */
export async function fetchGDriveImageBuffer(
  rawKey: string,
  options?: { isDownload?: boolean; forFaceAi?: boolean }
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const parsed = parseGDriveKey(rawKey);
  if (!parsed) return null;

  const isDownload = Boolean(options?.isDownload) || parsed.variant === 'original';
  const targetWidth = options?.forFaceAi
    ? 800 // 2x-2.5x faster download & lower RAM; InsightFace internally detects at 640x640
    : parsed.variant === 'thumb'
    ? 540
    : 1800;

  const hotKey = isDownload ? `orig:${parsed.fileId}` : `w${targetWidth}:${parsed.fileId}`;
  const hot = hotBufferCache.get(hotKey);
  if (hot && Date.now() - hot.ts < 5 * 60 * 1000) {
    return { buffer: hot.buffer, contentType: hot.contentType };
  }

  const accessToken = await resolveDriveAccessToken(
    parsed.accountRef !== 'public' ? parsed.accountRef : null,
    parsed.accountRef === 'public'
  );
  const apiKey = getGoogleApiKey();

  const tryFetchBytes = async (url: string, headers?: Record<string, string>) => {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; StudioCoreEdge/2.0)',
          ...(headers || {}),
        },
        redirect: 'follow',
      });
      if (!res.ok) return null;
      const ct = res.headers.get('content-type') || '';
      // Reject HTML login/virus-scan pages
      if (ct.includes('text/html')) return null;
      const arr = await res.arrayBuffer();
      if (!arr || arr.byteLength < 128) return null;
      return {
        buffer: Buffer.from(arr),
        contentType: ct.startsWith('image/') ? ct : 'image/jpeg',
      };
    } catch (_) {
      return null;
    }
  };

  // ── PATH A: THUMBNAIL / PREVIEW / FACE AI (FAST RESIZED IMAGE) ──
  if (!isDownload) {
    // 1. Hot cached OAuth Drive thumbnailLink (lh3.googleusercontent.com =s{W} — fastest 45-90ms Google CDN!)
    const cachedThumb = thumbLinkCache.get(parsed.fileId);
    if (cachedThumb?.url && Date.now() - cachedThumb.ts <= 12 * 60 * 1000) {
      const sizedUrl = cachedThumb.url.replace(/=s\d+/, `=s${targetWidth}`);
      const got = await tryFetchBytes(sizedUrl);
      if (got) {
        putHotBuffer(hotKey, got.buffer, got.contentType);
        return got;
      }
    }

    // 2. Public Google Drive high-speed CDN thumbnail endpoints (no per-photo metadata API burst -> avoids 429!)
    const publicThumbCandidates = [
      `https://lh3.googleusercontent.com/d/${encodeURIComponent(parsed.fileId)}=w${targetWidth}`,
      `https://drive.google.com/thumbnail?id=${encodeURIComponent(parsed.fileId)}&sz=w${targetWidth}`,
    ];
    for (const candidate of publicThumbCandidates) {
      const got = await tryFetchBytes(
        candidate,
        accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined
      );
      if (got) {
        putHotBuffer(hotKey, got.buffer, got.contentType);
        return got;
      }
    }

    // 3. Fallback: Fetch OAuth Drive v3 thumbnailLink only when direct CDN endpoints fail (e.g. private Drive file)
    if (accessToken) {
      try {
        const metaRes = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(parsed.fileId)}?fields=thumbnailLink&supportsAllDrives=true`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (metaRes.ok) {
          const meta = await metaRes.json();
          if (meta?.thumbnailLink) {
            thumbLinkCache.set(parsed.fileId, { url: meta.thumbnailLink, ts: Date.now() });
            const sizedUrl = meta.thumbnailLink.replace(/=s\d+/, `=s${targetWidth}`);
            const got = await tryFetchBytes(sizedUrl);
            if (got) {
              putHotBuffer(hotKey, got.buffer, got.contentType);
              return got;
            }
          }
        }
      } catch (_) {}
    }
  }

  // ── PATH B: ORIGINAL FULL-RES DOWNLOAD (OR FALLBACK IF THUMB UNAVAILABLE) ──
  if (accessToken) {
    const got = await tryFetchBytes(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(parsed.fileId)}?alt=media&supportsAllDrives=true`,
      { Authorization: `Bearer ${accessToken}` }
    );
    if (got) return got;
  }

  if (apiKey) {
    const got = await tryFetchBytes(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(parsed.fileId)}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(apiKey)}`
    );
    if (got) return got;
  }

  const publicDownloadCandidates = [
    `https://drive.usercontent.google.com/download?id=${encodeURIComponent(parsed.fileId)}&export=download&confirm=t`,
    `https://drive.google.com/uc?export=download&id=${encodeURIComponent(parsed.fileId)}`,
    `https://drive.google.com/thumbnail?id=${encodeURIComponent(parsed.fileId)}&sz=w2400`,
  ];
  for (const url of publicDownloadCandidates) {
    const got = await tryFetchBytes(url);
    if (got) return got;
  }

  return null;
}
