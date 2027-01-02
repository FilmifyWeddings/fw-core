import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { verifyMetaAuth } from '@/lib/meta-auth';
import { sendGuestGalleryPublishedEmail } from '@/lib/email-service';
import { resolveOfficialStudioBranding } from '@/lib/gallery/studioBranding';
import { queueAntiBanGalleryWhatsAppBatch, type GuestDispatchInput } from '@/lib/gallery/whatsappGuestDispatcher';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { gallery_id, galleryId, guest_id, guestId } = body;
    const targetGalleryId = gallery_id || galleryId;
    const targetGuestId = guest_id || guestId;

    if (!targetGalleryId) {
      return NextResponse.json({ success: false, error: 'gallery_id is required' }, { status: 400 });
    }

    // 1. Fetch Gallery Details
    const { data: gallery, error: galErr } = await supabaseAdmin
      .from('event_galleries')
      .select('*')
      .eq('id', targetGalleryId)
      .maybeSingle();

    if (galErr || !gallery) {
      return NextResponse.json({ success: false, error: 'Gallery not found' }, { status: 404 });
    }

    const auth = await verifyMetaAuth(req, gallery.workspace_id);
    if (!auth.authorized) return auth.errorResponse!;

    const workspaceId = gallery.workspace_id || '00000000-0000-0000-0000-000000000000';
    let baseUrl = (process.env.NEXT_PUBLIC_APP_URL || 'https://studiocore.in').trim();
    if (
      baseUrl.includes('nip.io') ||
      baseUrl.includes('143.244.133.235') ||
      baseUrl.includes('localhost') ||
      baseUrl.includes('127.0.0.1') ||
      baseUrl.includes('ngrok')
    ) {
      baseUrl = 'https://studiocore.in';
    }

    const {
      studioName,
      studioLogoUrl,
      studioPhone,
      studioInstagram,
      studioWebsite,
    } = await resolveOfficialStudioBranding(workspaceId);

    // 2. Fetch Guests to Resend
    let guestQuery = supabaseAdmin
      .from('event_guest_registrations')
      .select('*')
      .eq('gallery_id', targetGalleryId);

    if (targetGuestId) {
      guestQuery = guestQuery.eq('id', targetGuestId);
    } else {
      // Resend to failed or pending
      guestQuery = guestQuery.or('notification_status.eq.FAILED,notification_status.eq.PENDING,notification_status.is.null');
    }

    const { data: guests, error: guestErr } = await guestQuery;

    if (guestErr || !guests || guests.length === 0) {
      return NextResponse.json({
        success: true,
        message: 'No guests requiring notification resend.',
        resentCount: 0,
      });
    }

    let resentCount = 0;
    let failedCount = 0;

    // Process guests in batches of 3 to avoid SMTP / Resend concurrency rate limits
    const RESEND_CONCURRENCY = 3;
    for (let idx = 0; idx < guests.length; idx += RESEND_CONCURRENCY) {
      const batch = guests.slice(idx, idx + RESEND_CONCURRENCY);
      await Promise.allSettled(
        batch.map(async (guest) => {
        const guestName = guest.guest_name || guest.name || 'Guest';
        const guestEmail = guest.guest_email || guest.email;
        const guestPhone = guest.guest_phone || guest.phone;
        const matchedPhotoIds = Array.isArray(guest.matched_photo_ids) ? guest.matched_photo_ids : [];
        const guestPortalUrl = `${baseUrl}/g/${gallery.slug}?guest=${guest.id}&token=${guest.access_token || ''}`;

        let sentSuccess = false;

        // 1. Resend Email (Parallel Dispatch)
        if (guestEmail) {
          try {
            const emailRes = await sendGuestGalleryPublishedEmail({
              toEmail: guestEmail,
              guestName,
              eventTitle: gallery.title,
              gallerySlug: gallery.slug,
              matchedCount: matchedPhotoIds.length,
              portalUrl: guestPortalUrl,
              studioName,
              studioLogoUrl,
              studioPhone,
            });

            await supabaseAdmin.from('guest_delivery_logs').insert({
              workspace_id: workspaceId,
              gallery_id: targetGalleryId,
              guest_id: guest.id,
              channel: 'EMAIL',
              status: emailRes.success ? 'DELIVERED' : 'FAILED',
              recipient: guestEmail,
              matched_count: matchedPhotoIds.length,
              error_message: emailRes.success ? null : String((emailRes as any).error || 'Email delivery failed'),
              payload: {
                subject: `📸 ${guestName}, your photos from ${gallery.title} are ready!`,
                link: guestPortalUrl,
                is_resend: true,
                error: (emailRes as any).error,
              },
            });

            if (emailRes.success) sentSuccess = true;
          } catch (e: any) {
            console.warn('[ResendNotification] Email error:', e?.message);
            await supabaseAdmin.from('guest_delivery_logs').insert({
              workspace_id: workspaceId,
              gallery_id: targetGalleryId,
              guest_id: guest.id,
              channel: 'EMAIL',
              status: 'FAILED',
              recipient: guestEmail,
              matched_count: matchedPhotoIds.length,
              error_message: e?.message || 'Email dispatch failed',
              payload: {
                subject: `📸 ${guestName}, your photos from ${gallery.title} are ready!`,
                link: guestPortalUrl,
                is_resend: true,
                error: e?.message || 'Email dispatch failed',
              },
            });
          }
        }

        // 2. Queue Real Anti-Ban WhatsApp Resend
        if (guestPhone) {
          const waRes = await queueAntiBanGalleryWhatsAppBatch({
            workspaceId,
            galleryId: targetGalleryId,
            eventTitle: gallery.title,
            studioBrandName: studioName,
            studioPhone,
            studioInstagram,
            studioWebsite,
            forceResend: true,
            guests: [{
              guestId: guest.id,
              guestName,
              guestPhone,
              matchedCount: matchedPhotoIds.length,
              portalUrl: guestPortalUrl,
              isResend: true,
            }],
          });
          if (waRes.queuedCount > 0) sentSuccess = true;
        }

        if (sentSuccess) {
          resentCount++;
          await supabaseAdmin
            .from('event_guest_registrations')
            .update({
              notification_status: 'SENT',
              notified_at: new Date().toISOString(),
            })
            .eq('id', guest.id);
        } else {
          failedCount++;
          await supabaseAdmin
            .from('event_guest_registrations')
            .update({
              notification_status: 'FAILED',
            })
            .eq('id', guest.id);
        }
        })
      );
      if (idx + RESEND_CONCURRENCY < guests.length) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }

    return NextResponse.json({
      success: true,
      resentCount,
      failedCount,
      totalGuests: guests.length,
      message: `Notifications resent: ${resentCount} succeeded, ${failedCount} failed.`,
    });
  } catch (err: any) {
    console.error('[ResendNotification] Error:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
