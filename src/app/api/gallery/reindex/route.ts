import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { extractFacesBatchFromS3Keys, normalizeVector } from '@/lib/faceAI';
import {
  DEFAULT_FACE_MATCH_THRESHOLD,
  matchGalleryFacesFast,
  upsertGalleryFacesInCache,
} from '@/lib/gallery/faceMatchEngine';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const galleryId = searchParams.get('gallery_id');
    const offset = parseInt(searchParams.get('offset') || '0', 10);
    const limit = Math.min(parseInt(searchParams.get('limit') || '32', 10), 64);
    const onlyUnindexed = searchParams.get('only_unindexed') === 'true';
    const rematchGuests = searchParams.get('rematch_guests') === 'true';

    // Strict Face AI ON/OFF Gate: Never scan or spend GPU compute when Face AI is OFF
    if (galleryId) {
      const { data: gallery } = await supabaseAdmin
        .from('event_galleries')
        .select('id, is_face_ai_enabled, cover_url')
        .eq('id', galleryId)
        .maybeSingle();

      const faceAiExplicitlyOff =
        gallery &&
        (gallery.is_face_ai_enabled === false ||
          (gallery.is_face_ai_enabled == null && String(gallery.cover_url || '').includes('face_ai=false')));

      if (faceAiExplicitlyOff) {
        return NextResponse.json({
          success: true,
          skipped: true,
          reason: 'face_ai_disabled',
          totalPhotos: 0,
          offset,
          limit,
          hasMore: false,
          indexedCount: 0,
          totalFacesFound: 0,
        });
      }
    }

    // Optional fast guest re-match pass (after all unindexed batches complete)
    if (galleryId && rematchGuests && searchParams.get('match_only') === 'true') {
      const { data: guests } = await supabaseAdmin
        .from('event_guest_registrations')
        .select('id, face_embedding')
        .eq('gallery_id', galleryId);

      let matchedGuests = 0;
      for (const guest of guests || []) {
        const rawEmb = Array.isArray(guest.face_embedding)
          ? guest.face_embedding
          : typeof guest.face_embedding === 'string'
          ? (() => { try { return JSON.parse(guest.face_embedding); } catch { return null; } })()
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
        matchedGuests++;
      }

      const { count: faceCount } = await supabaseAdmin
        .from('photo_faces')
        .select('id', { count: 'estimated', head: true })
        .eq('gallery_id', galleryId);

      return NextResponse.json({
        success: true,
        rematchedGuests: matchedGuests,
        totalFaces: faceCount ?? 0,
        hasMore: false,
      });
    }

    let countQuery = supabaseAdmin
      .from('gallery_photos')
      .select('id', { count: 'exact', head: true });

    if (galleryId) {
      countQuery = countQuery.eq('gallery_id', galleryId);
    }
    if (onlyUnindexed) {
      countQuery = countQuery.or('face_count.is.null,face_count.eq.0');
    }

    const { count: totalCount, error: countErr } = await countQuery;
    if (countErr) {
      return NextResponse.json({ success: false, error: countErr.message }, { status: 500 });
    }

    const totalPhotos = totalCount || 0;
    if (totalPhotos === 0 || offset >= totalPhotos) {
      return NextResponse.json({
        success: true,
        totalPhotos,
        offset,
        limit,
        hasMore: false,
        indexedCount: 0,
        totalFacesFound: 0,
      });
    }

    // Fetch batch slice ordered deterministically by id so paging never skips photos
    let query = supabaseAdmin
      .from('gallery_photos')
      .select('id, gallery_id, preview_key, thumbnail_key, width, height')
      .order('id', { ascending: true })
      .range(offset, offset + limit - 1);

    if (galleryId) {
      query = query.eq('gallery_id', galleryId);
    }
    if (onlyUnindexed) {
      query = query.or('face_count.is.null,face_count.eq.0');
    }

    const { data: photos, error } = await query;
    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    let indexedCount = 0;
    let totalFacesFound = 0;

    // Process 2 concurrent L4 GPU batches of 16 photos (32 photos in flight per request -> ultra fast & low GPU idle cost)
    const BATCH_SIZE = 16;
    const batches: any[][] = [];
    for (let i = 0; i < (photos || []).length; i += BATCH_SIZE) {
      batches.push((photos || []).slice(i, i + BATCH_SIZE));
    }

    await Promise.all(
      batches.map(async (chunk) => {
        const batchItems = chunk.map((p) => ({
          id: p.id,
          key: p.preview_key || p.thumbnail_key,
        }));

        const resultMap = await extractFacesBatchFromS3Keys(batchItems);

        const allFaceRecords: any[] = [];
        const photoUpdatePromises: Promise<any>[] = [];

        for (const p of chunk) {
          const faces = resultMap.get(p.id) || [];
          if (faces.length > 0) {
            totalFacesFound += faces.length;
            indexedCount++;
            for (const f of faces) {
              allFaceRecords.push({
                photo_id: p.id,
                gallery_id: p.gallery_id,
                bounding_box: f.box,
                embedding: f.embedding,
              });
            }
            photoUpdatePromises.push(
              Promise.resolve(
                supabaseAdmin.from('gallery_photos').update({ face_count: faces.length }).eq('id', p.id)
              )
            );
          } else {
            // Mark -1 on empty/scanned photos? Keep 0 for compatibility with UI badges (face_count >= 0)
            photoUpdatePromises.push(
              Promise.resolve(
                supabaseAdmin.from('gallery_photos').update({ face_count: 0 }).eq('id', p.id)
              )
            );
          }
        }

        const photoIds = chunk.map((p) => p.id);
        let insertOk = true;
        const { error: delErr } = await supabaseAdmin.from('photo_faces').delete().in('photo_id', photoIds);
        if (delErr) {
          console.error('[reindex] photo_faces delete error:', delErr.message);
          insertOk = false;
        }
        if (insertOk && allFaceRecords.length > 0) {
          for (let fi = 0; fi < allFaceRecords.length; fi += 200) {
            const { error: insErr } = await supabaseAdmin.from('photo_faces').insert(allFaceRecords.slice(fi, fi + 200));
            if (insErr) {
              console.error('[reindex] photo_faces insert error:', insErr.message);
              insertOk = false;
              break;
            }
          }
        }
        if (insertOk) {
          if (galleryId) {
            upsertGalleryFacesInCache(
              galleryId,
              photoIds,
              allFaceRecords.map((r) => ({ photoId: r.photo_id, embedding: r.embedding }))
            );
          }
          await Promise.all(photoUpdatePromises);
        }
      })
    );

    const nextOffset = offset + (photos?.length || 0);
    const hasMore = nextOffset < totalPhotos;

    return NextResponse.json({
      success: true,
      totalPhotos,
      offset,
      nextOffset,
      limit,
      hasMore,
      indexedCount,
      totalFacesFound,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
