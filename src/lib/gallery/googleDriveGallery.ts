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

// Small hot byte-buffer LRU cache (max 80 entries, ~25MB cap) for rapid grid->lightbox & Face AI bursts
const hotBufferCache = new Map<string, { buffer: Buffer; contentType: string; ts: number }>();
const MAX_HOT_BUFFERS = 80;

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
  allowAnyFallback = false
): Promise<string | null> {
  const targetKey = accountId && accountId !== 'public' ? accountId : (allowAnyFallback ? '__any__' : null);
  if (!targetKey) return null;

  const cached = tokenCache.get(targetKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.token;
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

/**
 * Fallback parser for public "Anyone with the link" Google Drive folders when neither OAuth token
 * nor GOOGLE_DRIVE_API_KEY is available: parses Google's lightweight embeddedfolderview HTML.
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
    },
  });
  if (!res.ok) {
    throw new Error('Folder is private or link is invalid. Set folder access to "Anyone with the link".');
  }
  const html = await res.text();

  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  const folderName = titleMatch?.[1]?.replace(/\s*-\s*Google Drive$/i, '').trim() || 'Shared Drive Folder';

  const images: DriveImageFile[] = [];
  const subfolders: DriveSubfolderInfo[] = [];
  const seenIds = new Set<string>();

  // Match entry blocks in embeddedfolderview: /file/d/<ID>/ or /drive/folders/<ID>
  const entryRegex = /href="https:\/\/drive\.google\.com\/(file\/d\/|drive\/folders\/)([a-zA-Z0-9_-]{10,})[^"]*"[^>]*>[\s\S]*?<div class="flip-entry-title">([^<]+)<\/div>/gi;
  let match: RegExpExecArray | null;
  while ((match = entryRegex.exec(html)) !== null) {
    const kind = match[1];
    const id = match[2];
    const rawTitle = match[3].trim();
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);

    if (kind.includes('folders')) {
      subfolders.push({ id, name: rawTitle });
    } else if (/\.(jpe?g|png|webp|heic|bmp|gif)$/i.test(rawTitle) || !rawTitle.includes('.')) {
      images.push({
        id,
        name: sanitizeDriveFilename(rawTitle, id),
        mimeType: 'image/jpeg',
        sizeBytes: 0,
      });
    }
  }

  return { folderName, images, subfolders };
}

/**
 * Lists all image files (and direct subfolders) inside a Google Drive folder using:
 *   Tier 1: OAuth Bearer token (fastest, 1000 files/page, exact width/height metadata)
 *   Tier 2: GOOGLE_DRIVE_API_KEY (1000 files/page for public folders)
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

  if (!accessToken && !apiKey) {
    const scraped = await scrapePublicEmbeddedFolder(folderId);
    return {
      folderName: scraped.folderName,
      images: scraped.images.map((img) => ({ ...img, subfolderName: subfolderLabel })),
      subfolders: scraped.subfolders,
    };
  }

  const authHeaders: Record<string, string> = accessToken
    ? { Authorization: `Bearer ${accessToken}` }
    : {};
  const keyParam = !accessToken && apiKey ? `&key=${encodeURIComponent(apiKey)}` : '';

  // 1. Fetch folder title in parallel with first page of items
  let folderName = subfolderLabel || 'Google Drive Folder';
  const metaPromise = fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name&supportsAllDrives=true${keyParam}`,
    { headers: authHeaders }
  )
    .then(async (r) => (r.ok ? r.json() : null))
    .catch(() => null);

  const images: DriveImageFile[] = [];
  const subfolders: DriveSubfolderInfo[] = [];
  let pageToken: string | null = null;
  let pages = 0;

  const q = `'${folderId}' in parents and trashed = false and (mimeType = 'application/vnd.google-apps.folder' or mimeType contains 'image/')`;

  do {
    let listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
      q
    )}&fields=nextPageToken,files(id,name,mimeType,size,thumbnailLink,imageMediaMetadata(width,height))&orderBy=name&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${keyParam}`;
    if (pageToken) {
      listUrl += `&pageToken=${encodeURIComponent(pageToken)}`;
    }

    const res = await fetch(listUrl, { headers: authHeaders });
    if (!res.ok) {
      // If OAuth token belongs to a different user and Drive v3 denied public fallback, try zero-key public scrape
      if (pages === 0) {
        const scraped = await scrapePublicEmbeddedFolder(folderId);
        return {
          folderName: scraped.folderName,
          images: scraped.images.map((img) => ({ ...img, subfolderName: subfolderLabel })),
          subfolders: scraped.subfolders,
        };
      }
      break;
    }

    const data = await res.json();
    for (const f of data.files || []) {
      if (f.mimeType === 'application/vnd.google-apps.folder') {
        subfolders.push({ id: f.id, name: f.name });
      } else if (typeof f.mimeType === 'string' && f.mimeType.startsWith('image/')) {
        // Skip RAW files if Drive labels them image/x-sony-arw etc. (keep web-viewable photos)
        if (/raw|arw|cr2|cr3|nef|dng|raf|orf|rw2/i.test(f.mimeType)) continue;
        if (f.thumbnailLink) {
          thumbLinkCache.set(f.id, { url: f.thumbnailLink, ts: Date.now() });
        }
        images.push({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType,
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

  return { folderName, images, subfolders };
}

/**
 * Scans a Google Drive folder (and optionally 1 level of event subfolders like Haldi/Wedding/Reception)
 * in parallel for ultra-fast Gallery import.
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
  const accessToken = await resolveDriveAccessToken(accountId, true);
  const apiKey = getGoogleApiKey();

  const rootResult = await listSingleFolderContents({
    folderId,
    accessToken,
    apiKey,
    subfolderLabel: null,
  });

  let allImages = [...rootResult.images];

  if (includeSubfolders && rootResult.subfolders.length > 0) {
    // Scan up to 20 event subfolders in parallel batches of 5
    const targetSubs = rootResult.subfolders.slice(0, 20);
    const CONCURRENCY = 5;
    for (let i = 0; i < targetSubs.length; i += CONCURRENCY) {
      const slice = targetSubs.slice(i, i + CONCURRENCY);
      const subResults = await Promise.all(
        slice.map((sub) =>
          listSingleFolderContents({
            folderId: sub.id,
            accessToken,
            apiKey,
            subfolderLabel: sub.name,
          }).catch(() => ({ folderName: sub.name, images: [], subfolders: [] }))
        )
      );
      for (const sr of subResults) {
        allImages = allImages.concat(sr.images);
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
    ? 1280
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
    // 1. OAuth Drive thumbnailLink (lh3.googleusercontent.com =s{W} — fastest 45-90ms Google CDN!)
    if (accessToken) {
      let cachedThumb = thumbLinkCache.get(parsed.fileId);
      if (!cachedThumb || Date.now() - cachedThumb.ts > 12 * 60 * 1000) {
        try {
          const metaRes = await fetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(parsed.fileId)}?fields=thumbnailLink&supportsAllDrives=true`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          if (metaRes.ok) {
            const meta = await metaRes.json();
            if (meta?.thumbnailLink) {
              cachedThumb = { url: meta.thumbnailLink, ts: Date.now() };
              thumbLinkCache.set(parsed.fileId, cachedThumb);
            }
          }
        } catch (_) {}
      }

      if (cachedThumb?.url) {
        const sizedUrl = cachedThumb.url.replace(/=s\d+/, `=s${targetWidth}`);
        const got = await tryFetchBytes(sizedUrl);
        if (got) {
          putHotBuffer(hotKey, got.buffer, got.contentType);
          return got;
        }
      }
    }

    // 2. Public Google Drive high-speed thumbnail endpoints
    const publicThumbCandidates = [
      `https://drive.google.com/thumbnail?id=${encodeURIComponent(parsed.fileId)}&sz=w${targetWidth}`,
      `https://lh3.googleusercontent.com/d/${encodeURIComponent(parsed.fileId)}=w${targetWidth}`,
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
