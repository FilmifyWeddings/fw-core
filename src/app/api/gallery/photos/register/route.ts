import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getGalleryPresignedDownloadUrl } from '@/lib/storage/galleryB2Client';
import { extractFacesFromS3Key, extractFacesBatchFromS3Keys, normalizeVector } from '@/lib/faceAI';
import { upsertGalleryFacesInCache, matchGalleryFacesFast, DEFAULT_FACE_MATCH_THRESHOLD } from '@/lib/gallery/faceMatchEngine';
import { incrementWorkspaceStorage } from '@/lib/storage/galleryStorageQuota';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { galleryId, photos } = body;

    if (!galleryId || !Array.isArray(photos) || photos.length === 0) {
      return NextResponse.json({ success: false, error: 'Invalid galleryId or empty photos array' }, { status: 400 });
    }

    // 1. Fetch gallery to verify, get studio workspace_id, and check Face AI toggle
    let isFaceAiEnabled = true;
    let workspaceId = '00000000-0000-0000-0000-000000000000';
    let galleryCoverUrl: string | null = null;

    try {
      const { data: gallery } = await supabaseAdmin
        .from('event_galleries')
        .select('id, workspace_id, cover_url, is_face_ai_enabled')
        .eq('id', galleryId)
        .maybeSingle();

      if (gallery) {
        workspaceId = gallery.workspace_id || workspaceId;
        galleryCoverUrl = gallery.cover_url || null;
        if (gallery.is_face_ai_enabled !== undefined && gallery.is_face_ai_enabled !== null) {
          isFaceAiEnabled = Boolean(gallery.is_face_ai_enabled);
        } else if (gallery.cover_url && typeof gallery.cover_url === 'string') {
          if (gallery.cover_url.includes('face_ai=false') || gallery.cover_url.includes('face_ai=0')) {
            isFaceAiEnabled = false;
          }
        }
      }
    } catch (_) {
      // Fallback query if is_face_ai_enabled column does not exist yet
      try {
        const { data: fallbackGal } = await supabaseAdmin
          .from('event_galleries')
          .select('id, workspace_id, cover_url')
          .eq('id', galleryId)
          .maybeSingle();
        if (fallbackGal) {
          workspaceId = fallbackGal.workspace_id || workspaceId;
          galleryCoverUrl = fallbackGal.cover_url || null;
          if (fallbackGal.cover_url?.includes('face_ai=false')) {
            isFaceAiEnabled = false;
          }
        }
      } catch (_) {}
    }

    const isValidUuid = (val: any): boolean => {
      if (!val || typeof val !== 'string') return false;
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
    };

    // Auto-resolve default collection ID for this gallery if collection_id / folder_id is missing or 'default'
    let defaultColId: string | null = null;
    try {
      const { data: cols } = await supabaseAdmin
        .from('gallery_collections')
        .select('id')
        .eq('gallery_id', galleryId)
        .order('created_at', { ascending: true })
        .limit(1);

      if (cols && cols.length > 0) {
        defaultColId = cols[0].id;
      } else {
        const { data: newCol } = await supabaseAdmin
          .from('gallery_collections')
          .insert({ gallery_id: galleryId, name: 'Highlights', slug: 'highlights' })
          .select('id')
          .maybeSingle();
        if (newCol) defaultColId = newCol.id;
      }
    } catch (_) {}

    // 2. Normalize and insert photos into gallery_photos
    const normalizedPhotos = photos.map((p: any) => {
      const colId = isValidUuid(p.collection_id)
        ? p.collection_id
        : (isValidUuid(p.folder_id) ? p.folder_id : defaultColId);

      const folId = isValidUuid(p.folder_id)
        ? p.folder_id
        : (isValidUuid(p.collection_id) ? p.collection_id : defaultColId);

      const targetPreview = p.preview_key || p.preview_url || '';
      const targetThumb = p.thumb_key || p.thumbnail_key || targetPreview;
      const targetOriginal = p.original_key || targetPreview;

      return {
        gallery_id: galleryId,
        collection_id: colId,
        folder_id: folId,
        preview_key: targetPreview,
        thumbnail_key: targetThumb,
        thumb_key: targetThumb,
        original_key: targetOriginal,
        width: p.width,
        height: p.height,
        size_bytes: Number(p.size_bytes) || 0,
        face_count: p.face_count || 0,
      };
    });

    let inserted: any[] | null = null;
    let { data: insertedData, error: insertError } = await supabaseAdmin
      .from('gallery_photos')
      .insert(normalizedPhotos)
      .select('*');

    if (insertError) {
      console.warn('[GalleryRegister] Initial insert notice (retrying without folder_id/thumb_key):', insertError.message);
      // Fallback in case folder_id or thumb_key columns are not yet migrated
      const fallbackPhotos = normalizedPhotos.map((p) => ({
        gallery_id: p.gallery_id,
        collection_id: p.collection_id,
        preview_key: p.preview_key,
        thumbnail_key: p.thumbnail_key,
        original_key: p.original_key,
        width: p.width,
        height: p.height,
        size_bytes: p.size_bytes,
        face_count: p.face_count,
      }));

      const fallbackRes = await supabaseAdmin
        .from('gallery_photos')
        .insert(fallbackPhotos)
        .select('*');

      if (fallbackRes.error) {
        console.error('Error inserting photos:', fallbackRes.error);
        return NextResponse.json({ success: false, error: fallbackRes.error.message }, { status: 500 });
      }
      inserted = fallbackRes.data;
    } else {
      inserted = insertedData;
    }

    // 2B. Accurately update storage used bytes for workspace
    const totalBytesAdded = (inserted || []).reduce(
      (sum: number, p: any) => sum + (Number(p.size_bytes) || 0),
      0
    );
    if (totalBytesAdded > 0 && workspaceId && workspaceId !== '00000000-0000-0000-0000-000000000000') {
      incrementWorkspaceStorage(workspaceId, galleryId, totalBytesAdded).catch((e) =>
        console.warn('[GalleryRegister] Storage quota increment notice:', e)
      );
    }

    // 3. Set immortal cover_url on event_galleries if it does not have one
    const firstPreview = inserted?.[0]?.preview_key;
    if (firstPreview && !galleryCoverUrl) {
      const coverUrl = `/api/gallery/image?key=${encodeURIComponent(firstPreview)}`;
      await supabaseAdmin
        .from('event_galleries')
        .update({ cover_url: coverUrl })
        .eq('id', galleryId);
    }

    // 4. Ultra-Fast Multi-Face Batch Indexing (Rule 1, 2, 3)
    if (inserted && inserted.length > 0 && isFaceAiEnabled) {
      // Non-blocking background face extraction: returns immediate 200 OK so uploads finish in milliseconds
      (async () => {
        try {
          // Rule 2 & 3: Process in batches of 16 using 640px thumbnail_key
          const BATCH_SIZE = 16;
          for (let i = 0; i < inserted.length; i += BATCH_SIZE) {
            const chunk = inserted.slice(i, i + BATCH_SIZE);
            const batchItems = chunk.map((p) => ({
              id: p.id,
              // High-accuracy extraction: use preview_key (~150-400KB WebP) so small/angled/full-body faces keep clear facial landmarks
              key: p.preview_key || p.thumbnail_key,
            }));

            const resultMap = await extractFacesBatchFromS3Keys(batchItems);

            const allFaceRecords: any[] = [];
            const photoUpdatePromises: Promise<any>[] = [];

            for (const p of chunk) {
              const faces = resultMap.get(p.id) || [];
              if (faces.length > 0) {
                for (const f of faces) {
                  allFaceRecords.push({
                    photo_id: p.id,
                    gallery_id: galleryId,
                    bounding_box: f.box,
                    embedding: f.embedding,
                  });
                }
                photoUpdatePromises.push(
                  supabaseAdmin.from('gallery_photos').update({ face_count: faces.length }).eq('id', p.id)
                );
              } else {
                photoUpdatePromises.push(
                  supabaseAdmin.from('gallery_photos').update({ face_count: 0 }).eq('id', p.id)
                );
              }
            }

            // Clean previous records and bulk insert new faces in safe <=200 row chunks
            const photoIds = chunk.map((p) => p.id);
            let insertOk = true;
            const { error: delErr } = await supabaseAdmin.from('photo_faces').delete().in('photo_id', photoIds);
            if (delErr) {
              console.error('[photos/register] photo_faces delete error:', delErr.message);
              insertOk = false;
            }
            if (insertOk && allFaceRecords.length > 0) {
              for (let fi = 0; fi < allFaceRecords.length; fi += 200) {
                const { error: insErr } = await supabaseAdmin.from('photo_faces').insert(allFaceRecords.slice(fi, fi + 200));
                if (insErr) {
                  console.error('[photos/register] photo_faces insert error:', insErr.message);
                  insertOk = false;
                  break;
                }
              }
            }
            if (insertOk) {
              upsertGalleryFacesInCache(
                galleryId,
                photoIds,
                allFaceRecords.map((r) => ({ photoId: r.photo_id, embedding: r.embedding }))
              );
              await Promise.all(photoUpdatePromises);
            }
          }

          // Update gallery aggregate total_faces safely (estimated count avoids sequential scan timeout)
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

          // Automatic Race-Free Guest Re-Sync using full cached gallery vector index
          const { data: guests } = await supabaseAdmin
            .from('event_guest_registrations')
            .select('id, face_embedding, matched_photo_ids')
            .eq('gallery_id', galleryId);

          if (guests && guests.length > 0) {
            for (const guest of guests) {
              const rawEmb = Array.isArray(guest.face_embedding)
                ? guest.face_embedding
                : (typeof guest.face_embedding === 'string' ? JSON.parse(guest.face_embedding) : null);

              if (!rawEmb || rawEmb.length !== 512) continue;
              const guestVector = normalizeVector(rawEmb);
              const fullMatches = await matchGalleryFacesFast(
                galleryId,
                guestVector,
                DEFAULT_FACE_MATCH_THRESHOLD,
                false
              );
              const nextIds = fullMatches.map((m) => m.photoId);
              if (nextIds.length > 0) {
                const { data: latestGuest } = await supabaseAdmin
                  .from('event_guest_registrations')
                  .select('matched_photo_ids')
                  .eq('id', guest.id)
                  .maybeSingle();
                const merged = Array.from(
                  new Set([
                    ...(Array.isArray(latestGuest?.matched_photo_ids) ? latestGuest.matched_photo_ids : []),
                    ...nextIds,
                  ])
                );
                await supabaseAdmin
                  .from('event_guest_registrations')
                  .update({
                    matched_photo_ids: merged,
                    updated_at: new Date().toISOString(),
                  })
                  .eq('id', guest.id);
              }
            }
          }
        } catch (bgErr) {
          console.warn('[FaceIndex Background Task Notice]:', bgErr);
        }
      })();
    } else if (inserted && inserted.length > 0 && !isFaceAiEnabled) {
      // Face AI is disabled for this event: zero out face_count immediately
      try {
        await supabaseAdmin
          .from('gallery_photos')
          .update({ face_count: 0 })
          .in('id', inserted.map((p) => p.id));
      } catch (_) {}
    }

    const enrichedPhotos = (inserted || []).map((p: any) => ({
      id: p.id,
      gallery_id: p.gallery_id,
      collection_id: p.collection_id,
      original_key: p.original_key,
      preview_key: p.preview_key,
      thumbnail_key: p.thumbnail_key,
      preview_url: `/api/gallery/image?key=${encodeURIComponent(p.preview_key)}`,
      thumbnail_url: `/api/gallery/image?key=${encodeURIComponent(p.thumbnail_key || p.preview_key)}`,
      width: p.width,
      height: p.height,
      size_bytes: p.size_bytes,
      face_count: p.face_count || 0,
      created_at: p.created_at,
    }));

    return NextResponse.json({
      success: true,
      registeredCount: inserted?.length || 0,
      photos: enrichedPhotos,
    });
  } catch (err: any) {
    console.error('Error in /api/gallery/photos/register:', err);
    return NextResponse.json({ success: false, error: err.message || 'Registration failed' }, { status: 500 });
  }
}
