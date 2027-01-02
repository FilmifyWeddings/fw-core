import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import {
  buildGDrivePhotoKeys,
  extractDriveFolderId,
  scanDriveFolderForGallery,
} from '@/lib/gallery/googleDriveGallery';
import { extractFacesBatchFromS3Keys, normalizeVector } from '@/lib/faceAI';
import {
  DEFAULT_FACE_MATCH_THRESHOLD,
  matchGalleryFacesFast,
  upsertGalleryFacesInCache,
} from '@/lib/gallery/faceMatchEngine';
import { startBackgroundFaceIndex } from '@/lib/gallery/faceIndexWorker';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const isValidUuid = (val: any): boolean =>
  Boolean(val && typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim()));

function slugifyAlbum(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'album'
  );
}

// Short-lived in-memory Drive folder scan cache so GET (Inspect) -> POST (Import) runs in <50ms!
const DRIVE_SCAN_CACHE_TTL_MS = 5 * 60 * 1000;
const gdriveScanCache = new Map<string, { ts: number; data: Awaited<ReturnType<typeof scanDriveFolderForGallery>> }>();

async function cachedScanDriveFolder(opts: {
  folderId: string;
  accountId: string | null;
  includeSubfolders: boolean;
}) {
  const key = `${opts.folderId}::${opts.accountId || 'public'}::${opts.includeSubfolders ? '1' : '0'}`;
  const hit = gdriveScanCache.get(key);
  if (hit && Date.now() - hit.ts < DRIVE_SCAN_CACHE_TTL_MS) {
    return hit.data;
  }
  const data = await scanDriveFolderForGallery(opts);
  if (gdriveScanCache.size > 40) {
    const oldestKey = gdriveScanCache.keys().next().value;
    if (oldestKey) gdriveScanCache.delete(oldestKey);
  }
  gdriveScanCache.set(key, { ts: Date.now(), data });
  return data;
}

/**
 * GET /api/gallery/gdrive
 * Inspects a Google Drive folder (by public link OR connected accountId + folderId)
 * before importing, returning exact photo count, subfolders, and sample thumbnails.
 */
export async function GET(req: NextRequest) {
  const t0 = Date.now();
  try {
    const { searchParams } = new URL(req.url);
    const folderUrlOrId = searchParams.get('url') || searchParams.get('folder_id') || '';
    const accountId = searchParams.get('account_id') || null;
    const includeSubfolders = searchParams.get('include_subfolders') !== 'false';

    const folderId = extractDriveFolderId(folderUrlOrId);
    if (!folderId) {
      return NextResponse.json(
        { success: false, error: 'Invalid Google Drive folder link or ID.' },
        { status: 400 }
      );
    }

    const scan = await cachedScanDriveFolder({
      folderId,
      accountId: isValidUuid(accountId) ? accountId : null,
      includeSubfolders,
    });

    const sampleThumbs = scan.images.slice(0, 6).map((img) => {
      const keys = buildGDrivePhotoKeys({
        accountId: isValidUuid(accountId) ? accountId : 'public',
        fileId: img.id,
        filename: img.name,
      });
      return `/api/gallery/image?key=${encodeURIComponent(keys.thumbKey)}`;
    });

    return NextResponse.json({
      success: true,
      folderId: scan.folderId,
      folderName: scan.folderName,
      totalPhotos: scan.images.length,
      subfolders: scan.subfolders,
      sampleThumbs,
      elapsedMs: Date.now() - t0,
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        error:
          err?.message ||
          'Unable to access this Google Drive folder. Make sure link sharing is set to "Anyone with the link" or connect your Google Drive.',
      },
      { status: 400 }
    );
  }
}

/**
 * POST /api/gallery/gdrive
 * Imports all photos from a Google Drive folder (Connected OAuth OR Public Link) into an Event Gallery:
 *   - 0 bytes Backblaze B2 storage used (size_bytes = 0)
 *   - Deduplicates already-linked Drive file IDs
 *   - Optional subfolder -> Gallery Collection/Album auto-creation
 *   - Launches high-speed NVIDIA L4 GPU Face AI batch indexing + Guest Selfie Auto-Match
 */
export async function POST(req: NextRequest) {
  const t0 = Date.now();
  try {
    const body = await req.json();
    const {
      galleryId,
      folderUrl,
      folderId: rawFolderId,
      accountId,
      targetCollectionId,
      includeSubfolders = true,
      mapSubfoldersToAlbums = true,
    } = body;

    if (!isValidUuid(galleryId)) {
      return NextResponse.json({ success: false, error: 'Valid galleryId is required' }, { status: 400 });
    }

    const folderId = extractDriveFolderId(folderUrl || rawFolderId || '');
    if (!folderId) {
      return NextResponse.json(
        { success: false, error: 'Please select a folder or paste a valid Google Drive folder link.' },
        { status: 400 }
      );
    }

    const cleanAccountId = isValidUuid(accountId) ? accountId : null;

    // 1. Verify gallery & Face AI state
    let isFaceAiEnabled = true;
    let galleryCoverUrl: string | null = null;
    try {
      const { data: gallery } = await supabaseAdmin
        .from('event_galleries')
        .select('id, cover_url, is_face_ai_enabled')
        .eq('id', galleryId)
        .maybeSingle();

      if (gallery) {
        galleryCoverUrl = gallery.cover_url || null;
        if (gallery.is_face_ai_enabled !== undefined && gallery.is_face_ai_enabled !== null) {
          isFaceAiEnabled = Boolean(gallery.is_face_ai_enabled);
        } else if (gallery.cover_url?.includes('face_ai=false')) {
          isFaceAiEnabled = false;
        }
      }
    } catch (_) {}

    // 2. Scan Google Drive folder & subfolders (instant hit if already inspected via GET!)
    const scan = await cachedScanDriveFolder({
      folderId,
      accountId: cleanAccountId,
      includeSubfolders: Boolean(includeSubfolders),
    });

    if (scan.images.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'No photos found in this Google Drive folder. Check folder contents or link sharing permissions.',
        },
        { status: 400 }
      );
    }

    // 3. Deduplicate against existing gdrive photos in this gallery (keyset paginated so >1,000 photos never duplicate)
    const existingDriveFileIds = new Set<string>();
    try {
      let lastId: string | null = null;
      while (true) {
        let q = supabaseAdmin
          .from('gallery_photos')
          .select('id, preview_key, original_key')
          .eq('gallery_id', galleryId)
          .like('preview_key', 'gdrive/%')
          .order('id', { ascending: true })
          .limit(1000);
        if (lastId) q = q.gt('id', lastId);

        const { data: existingRows, error: exErr } = await q;
        if (exErr || !existingRows || existingRows.length === 0) break;

        for (const row of existingRows) {
          const keyStr = row.preview_key || row.original_key || '';
          const parts = keyStr.split('/');
          if (parts.length >= 4 && parts[3]) {
            existingDriveFileIds.add(parts[3]);
          }
        }
        lastId = existingRows[existingRows.length - 1].id;
        if (existingRows.length < 1000) break;
      }
    } catch (_) {}

    const newDriveImages = scan.images.filter((img) => !existingDriveFileIds.has(img.id));
    if (newDriveImages.length === 0) {
      return NextResponse.json({
        success: true,
        importedCount: 0,
        skippedDuplicates: scan.images.length,
        folderName: scan.folderName,
        message: 'All photos from this Google Drive folder are already in this gallery.',
        elapsedMs: Date.now() - t0,
      });
    }

    // 4. Resolve default & subfolder Collections/Albums
    const { data: existingCols } = await supabaseAdmin
      .from('gallery_collections')
      .select('id, name')
      .eq('gallery_id', galleryId)
      .order('created_at', { ascending: true });

    const colNameMap = new Map<string, string>();
    let defaultColId: string | null = isValidUuid(targetCollectionId) ? targetCollectionId : null;

    for (const c of existingCols || []) {
      colNameMap.set((c.name || '').trim().toLowerCase(), c.id);
      if (!defaultColId) defaultColId = c.id;
    }

    if (!defaultColId) {
      const { data: createdDefault } = await supabaseAdmin
        .from('gallery_collections')
        .insert({
          gallery_id: galleryId,
          name: scan.folderName || 'Highlights',
          slug: slugifyAlbum(scan.folderName || 'Highlights'),
        })
        .select('id')
        .maybeSingle();
      if (createdDefault?.id) {
        defaultColId = createdDefault.id;
        colNameMap.set((scan.folderName || 'highlights').trim().toLowerCase(), createdDefault.id);
      }
    }

    if (mapSubfoldersToAlbums) {
      const uniqueSubNames = Array.from(
        new Set(
          newDriveImages
            .map((img) => (img.subfolderName || '').trim())
            .filter((n) => n.length > 0)
        )
      );

      const missingNames = uniqueSubNames.filter((subName) => !colNameMap.has(subName.toLowerCase()));
      if (missingNames.length > 0) {
        const createdCols = await Promise.all(
          missingNames.map(async (subName) => {
            const { data: newCol } = await supabaseAdmin
              .from('gallery_collections')
              .insert({
                gallery_id: galleryId,
                name: subName,
                slug: `${slugifyAlbum(subName)}-${Math.random().toString(36).slice(2, 6)}`,
              })
              .select('id, name')
              .maybeSingle();
            return newCol;
          })
        );
        for (const col of createdCols) {
          if (col?.id && col?.name) {
            colNameMap.set(col.name.trim().toLowerCase(), col.id);
          }
        }
      }
    }

    // 5. Build gallery_photos rows (store real Drive size_bytes for accurate gallery card MB/GB display;
    //    gdrive/* keys are excluded from Backblaze B2 workspace quota!)
    const rowsToInsert = newDriveImages.map((img) => {
      const subColId =
        mapSubfoldersToAlbums && img.subfolderName
          ? colNameMap.get(img.subfolderName.trim().toLowerCase()) || defaultColId
          : defaultColId;

      const keys = buildGDrivePhotoKeys({
        accountId: cleanAccountId || 'public',
        fileId: img.id,
        filename: img.name,
      });

      return {
        gallery_id: galleryId,
        collection_id: subColId,
        folder_id: subColId,
        preview_key: keys.previewKey,
        thumbnail_key: keys.thumbKey,
        thumb_key: keys.thumbKey,
        original_key: keys.originalKey,
        width: img.width || null,
        height: img.height || null,
        size_bytes: Number(img.sizeBytes) || 0,
        face_count: 0,
      };
    });

    // Bulk insert in chunks of 500 for instant database write
    const insertedAll: any[] = [];
    const INSERT_CHUNK = 500;
    for (let i = 0; i < rowsToInsert.length; i += INSERT_CHUNK) {
      const chunk = rowsToInsert.slice(i, i + INSERT_CHUNK);
      let { data: ins, error: insErr } = await supabaseAdmin
        .from('gallery_photos')
        .insert(chunk)
        .select('id, preview_key, thumbnail_key');

      if (insErr) {
        // Resilient fallback if optional thumb_key/folder_id columns vary
        const minimalChunk = chunk.map((r) => ({
          gallery_id: r.gallery_id,
          collection_id: r.collection_id,
          preview_key: r.preview_key,
          thumbnail_key: r.thumbnail_key,
          original_key: r.original_key,
          size_bytes: r.size_bytes,
        }));
        const retry = await supabaseAdmin
          .from('gallery_photos')
          .insert(minimalChunk)
          .select('id, preview_key, thumbnail_key');
        if (retry.error) throw retry.error;
        ins = retry.data;
      }

      if (ins) insertedAll.push(...ins);
    }

    // 6. Auto-set gallery cover_url if gallery doesn't have one yet
    const firstKey = insertedAll[0]?.preview_key;
    if (firstKey && !galleryCoverUrl) {
      await supabaseAdmin
        .from('event_galleries')
        .update({ cover_url: `/api/gallery/image?key=${encodeURIComponent(firstKey)}` })
        .eq('id', galleryId);
    }

    // 7. Start Persistent Backend Face AI Indexing Worker (NO browser tab required!)
    //    Runs on the Node.js VPS server, skips already-scanned photos (zero duplicate scans when
    //    importing Haldi / Mehendi / Sangeet / Wedding separately), and persists progress to disk.
    const totalImportedBytes = newDriveImages.reduce((sum, img) => sum + (Number(img.sizeBytes) || 0), 0);
    let faceIndexJob = null;
    if (isFaceAiEnabled && insertedAll.length > 0) {
      faceIndexJob = startBackgroundFaceIndex(galleryId);
    }

    return NextResponse.json({
      success: true,
      folderName: scan.folderName,
      importedCount: insertedAll.length,
      importedSizeBytes: totalImportedBytes,
      skippedDuplicates: scan.images.length - newDriveImages.length,
      albumsCreated: colNameMap.size,
      faceAiEnabled: isFaceAiEnabled,
      faceAiQueued: isFaceAiEnabled ? insertedAll.length : 0,
      faceIndexJob,
      elapsedMs: Date.now() - t0,
    });
  } catch (err: any) {
    console.error('[GDriveGallery POST] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to import Google Drive folder' },
      { status: 500 }
    );
  }
}
