import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { extractEmbeddingFromBase64, normalizeVector } from '@/lib/faceAI';
import { matchGalleryFacesFast, DEFAULT_FACE_MATCH_THRESHOLD } from '@/lib/gallery/faceMatchEngine';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import { galleryB2Client, B2_GALLERY_BUCKET_NAME } from '@/lib/storage/galleryB2Client';
import sharp from 'sharp';
import crypto from 'crypto';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { gallery_id, guest_name, guest_phone, guest_email, selfieBase64 } = body;

    if (!gallery_id || !guest_name || !guest_phone) {
      return NextResponse.json({
        success: false,
        error: 'gallery_id, guest_name, and guest_phone are required',
      }, { status: 400 });
    }

    // 1. Fetch gallery & workspace
    const { data: gallery, error: galErr } = await supabaseAdmin
      .from('event_galleries')
      .select('id, workspace_id, title, slug, status')
      .eq('id', gallery_id)
      .maybeSingle();

    if (galErr || !gallery) {
      return NextResponse.json({ success: false, error: 'Gallery event not found' }, { status: 404 });
    }

    const workspaceId = gallery.workspace_id || '00000000-0000-0000-0000-000000000000';
    const cleanPhone = guest_phone.replace(/[^0-9+]/g, '');
    const basePhone = cleanPhone.split('#')[0];
    const cleanEmail = guest_email?.trim()?.toLowerCase() || null;
    const inputName = guest_name.trim();
    const normalizedInputName = inputName.toLowerCase();

    // 2. Multi-Guest Registration Engine:
    // Query existing registrations for this gallery matching this phone or email
    let existingQuery = supabaseAdmin
      .from('event_guest_registrations')
      .select('*')
      .eq('gallery_id', gallery.id);

    if (basePhone && cleanEmail) {
      existingQuery = existingQuery.or(`guest_phone.ilike.${basePhone}%,guest_email.eq.${cleanEmail}`);
    } else if (basePhone) {
      existingQuery = existingQuery.ilike('guest_phone', `${basePhone}%`);
    } else if (cleanEmail) {
      existingQuery = existingQuery.eq('guest_email', cleanEmail);
    }

    const { data: existingGuests } = await existingQuery;

    // Check if there is an exact name match (Same person re-registering or updating selfie)
    const existingGuest = (existingGuests || []).find(
      (g) => g.guest_name && g.guest_name.trim().toLowerCase() === normalizedInputName
    ) || null;

    // Disambiguate phone numbers for family members sharing the same number:
    // Postgres has a UNIQUE (gallery_id, guest_phone) constraint.
    // Person 1: +919876543210
    // Person 2 (Spouse/Child): +919876543210#2
    // Person 3: +919876543210#3
    let finalPhone = cleanPhone;
    if (!existingGuest) {
      const samePhoneGuests = (existingGuests || []).filter(
        (g) => g.guest_phone && (g.guest_phone === basePhone || g.guest_phone.startsWith(`${basePhone}#`))
      );
      if (samePhoneGuests.length > 0) {
        finalPhone = `${basePhone}#${samePhoneGuests.length + 1}`;
      } else {
        finalPhone = basePhone;
      }
    }

    // 3 & 4. Concurrently upload compressed selfie to Backblaze B2 and extract 512-D Embedding
    let selfie_url: string | null = null;
    let embedding: number[] = [];

    const uploadSelfieTask = async () => {
      if (!selfieBase64 || !selfieBase64.startsWith('data:image')) return null;
      try {
        const base64Data = selfieBase64.replace(/^data:image\/[a-z0-9]+;base64,/, '');
        const rawBuffer = Buffer.from(base64Data, 'base64');
        let webpBuffer = rawBuffer;
        try {
          webpBuffer = await sharp(rawBuffer)
            .resize(360, 360, { fit: 'cover', position: 'center' })
            .webp({ quality: 80 })
            .toBuffer();
        } catch (_) {}

        const selfieKey = `events/${gallery.slug || gallery.id}/guests/${cleanPhone.replace(/[^0-9]/g, '')}_${Date.now()}.webp`;
        const putCmd = new PutObjectCommand({
          Bucket: B2_GALLERY_BUCKET_NAME,
          Key: selfieKey,
          Body: webpBuffer,
          ContentType: 'image/webp',
        });
        await galleryB2Client.send(putCmd);
        return `/api/gallery/image?key=${encodeURIComponent(selfieKey)}`;
      } catch (uploadErr) {
        console.warn('[GuestRegister] Failed to upload selfie to Backblaze B2:', uploadErr);
        return null;
      }
    };

    const extractEmbeddingTask = async () => {
      if (!selfieBase64) return [];
      try {
        return await extractEmbeddingFromBase64(selfieBase64);
      } catch (e) {
        console.warn('[GuestRegister] Embedding extraction error:', e);
        return [];
      }
    };

    const [uploadRes, embRes] = await Promise.all([
      uploadSelfieTask(),
      extractEmbeddingTask()
    ]);
    selfie_url = uploadRes;
    embedding = embRes || [];

    if ((!embedding || embedding.length !== 512) && existingGuest?.face_embedding && Array.isArray(existingGuest.face_embedding) && existingGuest.face_embedding.length === 512) {
      embedding = existingGuest.face_embedding;
    }
    if (embedding && embedding.length === 512) {
      embedding = normalizeVector(embedding);
    } else {
      embedding = [];
    }

    // 4.5. Compute instant matches across ALL indexed photo faces in this gallery (paginated & cached, never truncated at 1000)
    const matchedPhotoIds: string[] = [];
    if (embedding && embedding.length === 512) {
      try {
        const fastMatches = await matchGalleryFacesFast(
          gallery.id,
          embedding,
          DEFAULT_FACE_MATCH_THRESHOLD,
          false
        );
        for (const m of fastMatches) {
          matchedPhotoIds.push(m.photoId);
        }
      } catch (err) {
        console.warn('[GuestRegister] Fast face matching warning:', err);
      }
    }

    // If guest is already registered: Return existing profile and update matched photos
    if (existingGuest) {
      const mergedMatches = Array.from(
        new Set([
          ...(Array.isArray(existingGuest.matched_photo_ids) ? existingGuest.matched_photo_ids : []),
          ...matchedPhotoIds,
        ])
      );

      const updatePayload: any = {
        updated_at: new Date().toISOString(),
      };
      if (selfie_url) updatePayload.selfie_url = selfie_url;
      if (embedding.length === 512) updatePayload.face_embedding = embedding;
      if (guest_name?.trim()) updatePayload.guest_name = guest_name.trim();
      if (mergedMatches.length > 0) updatePayload.matched_photo_ids = mergedMatches;

      const { data: updatedGuest } = await supabaseAdmin
        .from('event_guest_registrations')
        .update(updatePayload)
        .eq('id', existingGuest.id)
        .select()
        .maybeSingle();

      const activeRecord = updatedGuest || existingGuest;

      let matchedPhotos: any[] = [];
      if (mergedMatches.length > 0) {
        try {
          const chunks: string[][] = [];
          for (let i = 0; i < mergedMatches.length; i += 200) {
            chunks.push(mergedMatches.slice(i, i + 200));
          }
          const chunkResults = await Promise.all(
            chunks.map((slice) =>
              supabaseAdmin
                .from('gallery_photos')
                .select('id, gallery_id, collection_id, preview_key, thumbnail_key, original_key, width, height, created_at, is_selected')
                .in('id', slice)
            )
          );
          const allRows = chunkResults.flatMap((r) => r.data || []);
          matchedPhotos = allRows.map((p: any) => ({
            ...p,
            preview_url: `/api/gallery/image?key=${encodeURIComponent(p.preview_key)}`,
            thumbnail_url: `/api/gallery/image?key=${encodeURIComponent(p.thumbnail_key || p.preview_key)}`,
          }));
        } catch (pErr) {
          console.warn('[GuestRegister] Failed to fetch matched photo rows:', pErr);
        }
      }

      return NextResponse.json({
        success: true,
        isExistingGuest: true,
        message: 'You have already registered for this event.',
        registration: activeRecord,
        guest: activeRecord,
        guest_id: activeRecord.id,
        access_token: activeRecord.access_token,
        gallery_title: gallery.title,
        gallery_slug: gallery.slug,
        status: gallery.status,
        matched_photos: matchedPhotos,
        photos: matchedPhotos,
        matched_photos_count: matchedPhotos.length,
        embedding: embedding.length === 512 ? embedding : null,
        face_detected: embedding.length === 512,
      });
    }

    const accessToken = crypto.randomBytes(16).toString('hex');

    // 5. Insert new unique record into event_guest_registrations with instant matched photos
    const registrationRecord = {
      workspace_id: workspaceId,
      gallery_id: gallery.id,
      guest_name: inputName,
      guest_phone: finalPhone,
      guest_email: cleanEmail,
      selfie_url: selfie_url,
      face_embedding: embedding,
      access_token: accessToken,
      matched_photo_ids: matchedPhotoIds,
      notification_status: 'PENDING',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { data: registered, error: regErr } = await supabaseAdmin
      .from('event_guest_registrations')
      .insert(registrationRecord)
      .select()
      .maybeSingle();

    if (regErr) {
      console.error('Registration Insert Error:', regErr);
      return NextResponse.json({ success: false, error: regErr.message }, { status: 500 });
    }

    const [, waSessRes] = await Promise.all([
      (async () => {
        try {
          const { count } = await supabaseAdmin
            .from('event_guest_registrations')
            .select('*', { count: 'exact', head: true })
            .eq('gallery_id', gallery.id);

          if (typeof count === 'number') {
            await supabaseAdmin
              .from('event_galleries')
              .update({ total_registered_guests: count })
              .eq('id', gallery.id);
          }
        } catch (_) {}
      })(),
      workspaceId && workspaceId !== '00000000-0000-0000-0000-000000000000'
        ? supabaseAdmin
            .from('baileys_sessions')
            .select('phone_number, conn_state, status')
            .or(`workspace_id.eq.${workspaceId},user_id.eq.${workspaceId}`)
            .order('updated_at', { ascending: false })
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null as any }),
    ]);

    const waSess = (waSessRes as any)?.data;
    const studioWaPhone =
      waSess &&
      (waSess.conn_state === 'open' || waSess.status === 'open' || waSess.status === 'CONNECTED') &&
      waSess.phone_number
        ? String(waSess.phone_number).replace(/\D/g, '')
        : null;

    let matchedPhotos: any[] = [];
    if (matchedPhotoIds.length > 0) {
      try {
        const chunks: string[][] = [];
        for (let i = 0; i < matchedPhotoIds.length; i += 200) {
          chunks.push(matchedPhotoIds.slice(i, i + 200));
        }
        const chunkResults = await Promise.all(
          chunks.map((slice) =>
            supabaseAdmin
              .from('gallery_photos')
              .select('id, gallery_id, collection_id, preview_key, thumbnail_key, original_key, width, height, created_at, is_selected')
              .in('id', slice)
          )
        );
        const allRows = chunkResults.flatMap((r) => r.data || []);
        matchedPhotos = allRows.map((p: any) => ({
          ...p,
          preview_url: `/api/gallery/image?key=${encodeURIComponent(p.preview_key)}`,
          thumbnail_url: `/api/gallery/image?key=${encodeURIComponent(p.thumbnail_key || p.preview_key)}`,
        }));
      } catch (pErr) {
        console.warn('[GuestRegister] Failed to fetch matched photo rows:', pErr);
      }
    }

    return NextResponse.json({
      success: true,
      isExistingGuest: false,
      message: 'Guest registered successfully',
      registration: registered || registrationRecord,
      guest: registered || registrationRecord,
      guest_id: registered?.id,
      access_token: accessToken,
      gallery_title: gallery.title,
      gallery_slug: gallery.slug,
      status: gallery.status,
      studio_whatsapp_phone: studioWaPhone,
      matched_photos: matchedPhotos,
      photos: matchedPhotos,
      matched_photos_count: matchedPhotos.length,
      embedding: embedding.length === 512 ? embedding : null,
      face_detected: embedding.length === 512,
    });
  } catch (err: any) {
    console.error('Guest registration exception:', err);
    return NextResponse.json({ success: false, error: err.message || 'Registration failed' }, { status: 500 });
  }
}
