import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { normalizeVector } from '@/lib/faceAI';
import { sendGuestGalleryPublishedEmail } from '@/lib/email-service';
import { resolveOfficialStudioBranding } from '@/lib/gallery/studioBranding';
import { matchGalleryFacesFast, DEFAULT_FACE_MATCH_THRESHOLD } from '@/lib/gallery/faceMatchEngine';
import { checkStudioWhatsAppSession, queueAntiBanGalleryWhatsAppBatch, type GuestDispatchInput } from '@/lib/gallery/whatsappGuestDispatcher';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      gallery_id,
      galleryId,
      similarityThreshold = DEFAULT_FACE_MATCH_THRESHOLD,
      send_email = true,
      send_whatsapp = false,
      notifyChannels,
    } = body;
    const targetId = gallery_id || galleryId;

    if (!targetId) {
      return NextResponse.json({ success: false, error: 'gallery_id is required' }, { status: 400 });
    }

    const explicitChannels = Array.isArray(notifyChannels) ? notifyChannels.map((c: string) => String(c).toUpperCase()) : null;
    const wantEmail = explicitChannels ? explicitChannels.includes('EMAIL') : Boolean(send_email);
    const wantWhatsApp = explicitChannels ? explicitChannels.includes('WHATSAPP') : Boolean(send_whatsapp);

    // 1. Fetch Event Gallery Details
    const { data: gallery, error: galErr } = await supabaseAdmin
      .from('event_galleries')
      .select('id, workspace_id, title, slug, status')
      .eq('id', targetId)
      .maybeSingle();

    if (galErr || !gallery) {
      return NextResponse.json({ success: false, error: 'Event gallery not found' }, { status: 404 });
    }

    const workspaceId = gallery.workspace_id || '00000000-0000-0000-0000-000000000000';

    // 2. Immediately mark Gallery Status to PUBLISHED (fast <50ms DB write)
    const { error: updateGalleryErr } = await supabaseAdmin
      .from('event_galleries')
      .update({
        status: 'PUBLISHED',
        is_active: true,
      })
      .eq('id', targetId);

    if (updateGalleryErr) {
      console.error('[PublishEvent] Failed to update event_galleries status:', updateGalleryErr);
      return NextResponse.json({ success: false, error: updateGalleryErr.message }, { status: 500 });
    }

    // 3. Fast count of registered guests + WhatsApp check (returns HTTP in milliseconds)
    const [{ data: registeredGuests }, waSession] = await Promise.all([
      supabaseAdmin
        .from('event_guest_registrations')
        .select('*')
        .eq('gallery_id', targetId),
      wantWhatsApp ? checkStudioWhatsAppSession(workspaceId) : Promise.resolve({ connected: false, sessionWorkspaceId: workspaceId }),
    ]);

    const guestsList = registeredGuests || [];

    // 4. Fire-and-forget asynchronous matching + Email & Anti-Ban WhatsApp dispatch
    if ((wantEmail || wantWhatsApp) && guestsList.length > 0) {
      (async () => {
        try {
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
          const effectiveThreshold = Number(similarityThreshold) || DEFAULT_FACE_MATCH_THRESHOLD;

          // Avoid duplicate email dispatches to guests who already received a DELIVERED email for this gallery
          const alreadyEmailedGuestIds = new Set<string>();
          if (wantEmail) {
            try {
              const { data: sentMailLogs } = await supabaseAdmin
                .from('guest_delivery_logs')
                .select('guest_id')
                .eq('gallery_id', targetId)
                .eq('channel', 'EMAIL')
                .eq('status', 'DELIVERED');
              for (const row of sentMailLogs || []) {
                if (row.guest_id) alreadyEmailedGuestIds.add(row.guest_id);
              }
            } catch (_) {}
          }

          const waDispatchInputs: GuestDispatchInput[] = [];
          const emailTasks: Array<() => Promise<void>> = [];
          let totalNotified = 0;

          // Match each guest using fast paginated Float32 cache (face matching runs in parallel; emails throttle below)
          await Promise.allSettled(
            guestsList.map(async (guest) => {
              const existingMatched = new Set<string>(
                Array.isArray(guest.matched_photo_ids) ? guest.matched_photo_ids : []
              );

              const rawEmb = Array.isArray(guest.face_embedding)
                ? guest.face_embedding
                : (typeof guest.face_embedding === 'string' ? JSON.parse(guest.face_embedding) : null);

              if (rawEmb && rawEmb.length === 512) {
                const guestVector = normalizeVector(rawEmb);
                const matches = await matchGalleryFacesFast(targetId, guestVector, effectiveThreshold, false);
                for (const m of matches) {
                  existingMatched.add(m.photoId);
                }
              }

              const matchedPhotoIds = Array.from(existingMatched);
              const guestPortalUrl = `${baseUrl}/g/${gallery.slug}?guest=${guest.id}&token=${guest.access_token || ''}`;

              // Persist updated matched_photo_ids
              if (matchedPhotoIds.length > 0) {
                await supabaseAdmin
                  .from('event_guest_registrations')
                  .update({ matched_photo_ids: matchedPhotoIds, updated_at: new Date().toISOString() })
                  .eq('id', guest.id);
              }

              if (wantWhatsApp && guest.guest_phone) {
                waDispatchInputs.push({
                  guestId: guest.id,
                  guestName: guest.guest_name || 'Guest',
                  guestPhone: guest.guest_phone,
                  matchedCount: matchedPhotoIds.length,
                  portalUrl: guestPortalUrl,
                });
              }

              if (wantEmail && guest.guest_email && !alreadyEmailedGuestIds.has(guest.id)) {
                emailTasks.push(async () => {
                  try {
                    const emailRes = await sendGuestGalleryPublishedEmail({
                      toEmail: guest.guest_email,
                      guestName: guest.guest_name,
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
                      gallery_id: targetId,
                      guest_id: guest.id,
                      channel: 'EMAIL',
                      status: emailRes.success ? 'DELIVERED' : 'FAILED',
                      recipient: guest.guest_email,
                      matched_count: matchedPhotoIds.length,
                      error_message: emailRes.success ? null : String((emailRes as any).error || 'Email delivery failed'),
                      payload: {
                        subject: `📸 ${guest.guest_name}, your photos from ${gallery.title} are ready!`,
                        link: guestPortalUrl,
                        error: (emailRes as any).error,
                      },
                    });

                    if (emailRes.success) {
                      totalNotified++;
                      await supabaseAdmin
                        .from('event_guest_registrations')
                        .update({
                          notification_status: 'SENT',
                          email_sent_at: new Date().toISOString(),
                          updated_at: new Date().toISOString(),
                        })
                        .eq('id', guest.id);
                    } else if (!wantWhatsApp) {
                      await supabaseAdmin
                        .from('event_guest_registrations')
                        .update({
                          notification_status: 'FAILED',
                          updated_at: new Date().toISOString(),
                        })
                        .eq('id', guest.id);
                    }
                  } catch (mailErr: any) {
                    console.warn('[PublishEmail] Background email error:', mailErr?.message);
                    await supabaseAdmin.from('guest_delivery_logs').insert({
                      workspace_id: workspaceId,
                      gallery_id: targetId,
                      guest_id: guest.id,
                      channel: 'EMAIL',
                      status: 'FAILED',
                      recipient: guest.guest_email,
                      matched_count: matchedPhotoIds.length,
                      error_message: mailErr?.message || 'Email dispatch exception',
                      payload: {
                        subject: `📸 ${guest.guest_name}, your photos from ${gallery.title} are ready!`,
                        link: guestPortalUrl,
                        error: mailErr?.message || 'Email dispatch exception',
                      },
                    });
                  }
                });
              }
            })
          );

          // Throttled email pool (max 3 concurrent, 250ms spacing) to prevent SMTP / Resend 429 & connection-limit failures
          if (emailTasks.length > 0) {
            const EMAIL_CONCURRENCY = 3;
            for (let idx = 0; idx < emailTasks.length; idx += EMAIL_CONCURRENCY) {
              const slice = emailTasks.slice(idx, idx + EMAIL_CONCURRENCY);
              await Promise.allSettled(slice.map((fn) => fn()));
              if (idx + EMAIL_CONCURRENCY < emailTasks.length) {
                await new Promise((r) => setTimeout(r, 350));
              }
            }
          }

          // Queue WhatsApp batch with Anti-Ban staggered jitter delays
          if (wantWhatsApp && waDispatchInputs.length > 0) {
            const waSummary = await queueAntiBanGalleryWhatsAppBatch({
              workspaceId,
              galleryId: targetId,
              eventTitle: gallery.title,
              studioBrandName: studioName,
              studioPhone,
              studioInstagram,
              studioWebsite,
              guests: waDispatchInputs,
            });
            totalNotified += waSummary.queuedCount;
          }

          await supabaseAdmin
            .from('event_galleries')
            .update({ total_notified_guests: totalNotified })
            .eq('id', targetId);
        } catch (bgErr: any) {
          console.error('[PublishEvent Background Dispatch Error]:', bgErr?.message || bgErr);
        }
      })();
    }

    return NextResponse.json({
      success: true,
      message: `Event "${gallery.title}" published instantly!`,
      gallery_status: 'PUBLISHED',
      total_registered: guestsList.length,
      email_dispatched: wantEmail && guestsList.length > 0,
      whatsapp_queued: wantWhatsApp && guestsList.length > 0,
      whatsapp_connected: waSession.connected,
      whatsapp_error: wantWhatsApp && !waSession.connected ? (waSession as any).reason : null,
    });
  } catch (err: any) {
    console.error('Publish event exception:', err);
    return NextResponse.json({ success: false, error: err.message || 'Publishing failed' }, { status: 500 });
  }
}
