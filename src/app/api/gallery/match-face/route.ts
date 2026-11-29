import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { extractEmbeddingFromBase64, normalizeVector } from '@/lib/faceAI';
import { matchGalleryFacesFast, DEFAULT_FACE_MATCH_THRESHOLD } from '@/lib/gallery/faceMatchEngine';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      gallery_id,
      galleryId,
      embedding,
      query_embedding,
      queryEmbedding: rawQueryEmbedding,
      selfieBase64,
      image_base64,
      image,
      threshold,
      match_threshold,
      similarityThreshold,
      forceRefresh = false,
    } = body;

    const targetGalleryId = gallery_id || galleryId;
    let queryEmbedding = embedding || query_embedding || rawQueryEmbedding;
    const base64Input = selfieBase64 || image_base64 || image;

    if (!queryEmbedding && base64Input) {
      queryEmbedding = await extractEmbeddingFromBase64(base64Input);
    }

    if (!targetGalleryId || !queryEmbedding) {
      return NextResponse.json({ error: 'Missing gallery_id or embedding', photos: [], count: 0 }, { status: 400 });
    }

    const normalizedQuery = normalizeVector(queryEmbedding);
    const finalThreshold = Number(match_threshold ?? threshold ?? similarityThreshold ?? DEFAULT_FACE_MATCH_THRESHOLD);

    // Fast paginated + cached Float32 scan across ALL indexed faces (never truncated at 1000 rows, never times out on RPC)
    const fastMatches = await matchGalleryFacesFast(
      targetGalleryId,
      normalizedQuery,
      finalThreshold,
      Boolean(forceRefresh)
    );

    if (fastMatches.length === 0) {
      return NextResponse.json({ success: true, photos: [], count: 0, matches: [] });
    }

    const matchedPhotoMap = new Map<string, number>();
    for (const m of fastMatches) {
      matchedPhotoMap.set(m.photoId, m.similarity);
    }
    const matchedPhotoIds = fastMatches.map((m) => m.photoId);

    // Fetch matched photo details in chunks of 200 to avoid PostgREST URL length limits
    const matchedPhotos: any[] = [];
    for (let i = 0; i < matchedPhotoIds.length; i += 200) {
      const slice = matchedPhotoIds.slice(i, i + 200);
      const { data: chunkPhotos, error: photoErr } = await supabaseAdmin
        .from('gallery_photos')
        .select('id, gallery_id, collection_id, preview_key, thumbnail_key, original_key, width, height, face_count, created_at')
        .in('id', slice);

      if (photoErr) {
        return NextResponse.json({ error: photoErr.message, photos: [], count: 0 }, { status: 500 });
      }
      if (chunkPhotos) matchedPhotos.push(...chunkPhotos);
    }

    const formattedPhotos = matchedPhotos
      .map((p: any) => {
        const sim = Number(matchedPhotoMap.get(p.id) || 0.45);
        return {
          id: p.id,
          gallery_id: p.gallery_id,
          collection_id: p.collection_id,
          preview_url: `/api/gallery/image?key=${encodeURIComponent(p.preview_key)}`,
          thumbnail_url: `/api/gallery/image?key=${encodeURIComponent(p.thumbnail_key || p.preview_key)}`,
          original_key: p.original_key,
          width: p.width,
          height: p.height,
          face_count: p.face_count || 1,
          similarity: sim,
          confidencePercent: Math.round(sim * 100),
        };
      })
      .sort((a, b) => b.confidencePercent - a.confidencePercent);

    return NextResponse.json({
      success: true,
      photos: formattedPhotos,
      count: formattedPhotos.length,
    });
  } catch (err: any) {
    console.error('Match Face Exception:', err);
    return NextResponse.json({ error: err.message, photos: [], count: 0 }, { status: 500 });
  }
}
