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

export const dynamic = 'force-dynamic';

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

    const scan = await scanDriveFolderForGallery({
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

    // 2. Scan Google Drive folder & subfolders
    const scan = await scanDriveFolderForGallery({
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

    // 3. Deduplicate against existing gdrive photos in this gallery
    const existingDriveFileIds = new Set<string>();
    try {
      const { data: existingRows } = await supabaseAdmin
        .from('gallery_photos')
        .select('preview_key, original_key')
        .eq('gallery_id', galleryId)
        .like('preview_key', 'gdrive/%');

      for (const row of existingRows || []) {
        const keyStr = row.preview_key || row.original_key || '';
        const parts = keyStr.split('/');
        if (parts.length >= 4 && parts[3]) {
          existingDriveFileIds.add(parts[3]);
        }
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

      for (const subName of uniqueSubNames) {
        const key = subName.toLowerCase();
        if (!colNameMap.has(key)) {
          const { data: newCol } = await supabaseAdmin
            .from('gallery_collections')
            .insert({
              gallery_id: galleryId,
              name: subName,
              slug: `${slugifyAlbum(subName)}-${Math.random().toString(36).slice(2, 6)}`,
            })
            .select('id')
            .maybeSingle();
          if (newCol?.id) {
            colNameMap.set(key, newCol.id);
          }
        }
      }
    }

    // 5. Build gallery_photos rows (size_bytes = 0 -> ZERO Backblaze B2 quota consumed!)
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
        size_bytes: 0,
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
          size_bytes: 0,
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

    // 7. Non-blocking High-Speed Parallel Face AI Indexing (NVIDIA L4 GPU Batches of 16)
    if (insertedAll.length > 0 && isFaceAiEnabled) {
      (async () => {
        try {
          const BATCH_SIZE = 16;
          // Process 2 GPU batches concurrently (32 photos in flight at a time)
          const CONCURRENT_BATCHES = 2;
          const batches: any[][] = [];
          for (let i = 0; i < insertedAll.length; i += BATCH_SIZE) {
            batches.push(insertedAll.slice(i, i + BATCH_SIZE));
          }

          for (let b = 0; b < batches.length; b += CONCURRENT_BATCHES) {
            const activeBatches = batches.slice(b, b + CONCURRENT_BATCHES);
            await Promise.all(
              activeBatches.map(async (chunk) => {
                const batchItems = chunk.map((p) => ({
                  id: p.id,
                  key: p.preview_key || p.thumbnail_key,
                }));

                const resultMap = await extractFacesBatchFromS3Keys(batchItems);
                const allFaceRecords: any[] = [];
                const updates: Promise<any>[] = [];

                for (const p of chunk) {
                  const faces = resultMap.get(p.id) || [];
                  for (const f of faces) {
                    allFaceRecords.push({
                      photo_id: p.id,
                      gallery_id: galleryId,
                      bounding_box: f.box,
                      embedding: f.embedding,
                    });
                  }
                  updates.push(
                    Promise.resolve(
                      supabaseAdmin
                        .from('gallery_photos')
                        .update({ face_count: faces.length })
                        .eq('id', p.id)
                    )
                  );
                }

                const photoIds = chunk.map((p) => p.id);
                await supabaseAdmin.from('photo_faces').delete().in('photo_id', photoIds);
                if (allFaceRecords.length > 0) {
                  await supabaseAdmin.from('photo_faces').insert(allFaceRecords);
                }
                upsertGalleryFacesInCache(
                  galleryId,
                  photoIds,
                  allFaceRecords.map((r) => ({ photoId: r.photo_id, embedding: r.embedding }))
                );
                await Promise.all(updates);
              })
            );
          }

          const { count: faceCount } = await supabaseAdmin
            .from('photo_faces')
            .select('id', { count: 'estimated', head: true })
            .eq('gallery_id', galleryId);

          if (typeof faceCount === 'number') {
            await supabaseAdmin
              .from('event_galleries')
              .update({ total_faces: faceCount })
              .eq('id', galleryId);
          }

          // Re-match any pre-registered wedding guests automatically
          const { data: guests } = await supabaseAdmin
            .from('event_guest_registrations')
            .select('id, face_embedding')
            .eq('gallery_id', galleryId);

          for (const guest of guests || []) {
            const rawEmb = Array.isArray(guest.face_embedding)
              ? guest.face_embedding
              : typeof guest.face_embedding === 'string'
              ? JSON.parse(guest.face_embedding)
              : null;
            if (!rawEmb || rawEmb.length !== 512) continue;
            const guestVec = normalizeVector(rawEmb);
            const matches = await matchGalleryFacesFast(
              galleryId,
              guestVec,
              DEFAULT_FACE_MATCH_THRESHOLD,
              false
            );
            await supabaseAdmin
              .from('event_guest_registrations')
              .update({ matched_photo_ids: matches.map((m) => m.photoId) })
              .eq('id', guest.id);
          }
        } catch (bgErr) {
          console.warn('[GDriveGallery] Background Face AI indexing warning:', bgErr);
        }
      })();
    }

    return NextResponse.json({
      success: true,
      folderName: scan.folderName,
      importedCount: insertedAll.length,
      skippedDuplicates: scan.images.length - newDriveImages.length,
      albumsCreated: colNameMap.size,
      faceAiQueued: isFaceAiEnabled ? insertedAll.length : 0,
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
