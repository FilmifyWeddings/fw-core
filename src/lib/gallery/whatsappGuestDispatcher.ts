import { supabaseAdmin } from '@/lib/supabase';

export interface GuestDispatchInput {
  guestId: string;
  guestName: string;
  guestPhone?: string | null;
  matchedCount: number;
  portalUrl: string;
  isResend?: boolean;
}

export interface WhatsAppSessionCheck {
  connected: boolean;
  sessionWorkspaceId: string;
  phoneNumber?: string;
  reason?: string;
}

function normalizeWhatsAppDigits(rawPhone?: string | null): string {
  if (!rawPhone) return '';
  let stripped = String(rawPhone).split('#')[0].replace(/\D/g, '');
  if (!stripped) return '';
  if (stripped.length === 11 && stripped.startsWith('0')) {
    stripped = stripped.slice(1);
  }
  // Default Indian 10-digit mobile without country code -> 91
  if (stripped.length === 10 && /^[6-9]/.test(stripped)) {
    return `91${stripped}`;
  }
  return stripped;
}

function formatStudioPromoFooter(
  variantIdx: number,
  studioBrandName: string,
  studioPhone?: string,
  studioInstagram?: string,
  studioWebsite?: string
): string {
  const cleanPhone = (studioPhone || '').trim();
  const cleanInsta = (studioInstagram || '').trim();
  const cleanWeb = (studioWebsite || '').trim();

  const contactBits: string[] = [];
  if (cleanPhone) contactBits.push(`📞 Bookings & Inquiries: ${cleanPhone}`);
  if (cleanInsta) {
    const instaDisplay = cleanInsta.startsWith('http') || cleanInsta.startsWith('@') ? cleanInsta : `@${cleanInsta}`;
    contactBits.push(`📸 Instagram: ${instaDisplay}`);
  }
  if (cleanWeb) contactBits.push(`🌐 ${cleanWeb}`);

  const contactBlock = contactBits.length > 0 ? `\n${contactBits.join('\n')}` : '';

  switch (variantIdx % 3) {
    case 0:
      return (
        `\n\n━━━━━━━━━━━━━━━\n` +
        `✨ Captured with love by *${studioBrandName}*\n` +
        `Planning a wedding, pre-wedding, or celebration in your family? Connect with *${studioBrandName}* for timeless photography & cinematic films!${contactBlock}`
      );
    case 1:
      return (
        `\n\n━━━━━━━━━━━━━━━\n` +
        `🎬 Official Photography & Films by *${studioBrandName}*\n` +
        `Loved these moments? Save our contact for your upcoming weddings & special celebrations!${contactBlock}`
      );
    default:
      return (
        `\n\n━━━━━━━━━━━━━━━\n` +
        `💛 Curated with passion by *${studioBrandName}*\n` +
        `Looking to capture your own wedding or family celebration? Reach out to *${studioBrandName}*!${contactBlock}`
      );
  }
}

export function buildPersonalizedMessage(
  variantIdx: number,
  guestName: string,
  eventTitle: string,
  studioBrandName: string,
  matchedCount: number,
  portalUrl: string,
  studioPhone?: string,
  studioInstagram?: string,
  studioWebsite?: string
): string {
  const safeGuest = (guestName || 'Guest').trim();
  const safeBrand = (studioBrandName || 'StudioCore').trim();
  const photoLine =
    matchedCount > 0
      ? `Our Face AI matched *${matchedCount} personal photo${matchedCount === 1 ? '' : 's'}* of you in HD!`
      : `Your private access to the full HD celebration gallery is now live!`;
  const promoFooter = formatStudioPromoFooter(
    variantIdx,
    safeBrand,
    studioPhone,
    studioInstagram,
    studioWebsite
  );

  switch (variantIdx % 3) {
    case 0:
      return (
        `Hi ${safeGuest} 👋\n\n` +
        `Your memories from *${eventTitle}* are ready! ✨\n` +
        `${photoLine}\n\n` +
        `🔗 *View & Download Your Photos:*\n${portalUrl}` +
        promoFooter
      );
    case 1:
      return (
        `Hello ${safeGuest}! 🎉\n\n` +
        `*${safeBrand}* has published the *${eventTitle}* photo gallery.\n` +
        `${photoLine}\n\n` +
        `🔗 *Open Your Personal Photo Link:*\n${portalUrl}` +
        promoFooter
      );
    default:
      return (
        `Namaste ${safeGuest} 🙏\n\n` +
        `The *${eventTitle}* wedding & event gallery is now live.\n` +
        `${photoLine}\n\n` +
        `🔗 *Tap to View & Save Your Photos:*\n${portalUrl}` +
        promoFooter
      );
  }
}

/**
 * Checks if the studio owner has an active connected WhatsApp Baileys session.
 */
export async function checkStudioWhatsAppSession(workspaceId: string): Promise<WhatsAppSessionCheck> {
  if (!workspaceId || workspaceId === '00000000-0000-0000-0000-000000000000') {
    return {
      connected: false,
      sessionWorkspaceId: workspaceId,
      reason: 'Missing studio workspace ID',
    };
  }

  try {
    const { data: sessions } = await supabaseAdmin
      .from('baileys_sessions')
      .select('id, workspace_id, user_id, phone_number, conn_state, status, qr_string, updated_at')
      .or(`workspace_id.eq.${workspaceId},user_id.eq.${workspaceId}`)
      .order('updated_at', { ascending: false });

    const active = (sessions || []).find(
      (s: any) =>
        (s.conn_state === 'open' || s.status === 'open' || s.status === 'connected' || s.status === 'CONNECTED') &&
        !s.qr_string &&
        !!(s.phone_number && String(s.phone_number).trim().length > 5)
    );

    if (!active) {
      return {
        connected: false,
        sessionWorkspaceId: workspaceId,
        reason: 'Studio WhatsApp account is disconnected. Please scan QR in Integrations → WhatsApp Web.',
      };
    }

    return {
      connected: true,
      sessionWorkspaceId: active.workspace_id || workspaceId,
      phoneNumber: active.phone_number,
    };
  } catch (err: any) {
    return {
      connected: false,
      sessionWorkspaceId: workspaceId,
      reason: err?.message || 'Unable to verify WhatsApp gateway session',
    };
  }
}

/**
 * Queues guest WhatsApp notifications using Multi-Layer Anti-Ban Scheduling:
 * 1. Validates studio WhatsApp connection (logs real FAILED reason if offline, never fake DELIVERED)
 * 2. Normalizes & validates recipient numbers (<10 digits logged as FAILED immediately)
 * 3. Deduplicates already-queued / recently delivered guests (unless forceResend)
 * 4. Personalizes messages (3 rotating templates + guest name + unique token link)
 * 5. Staggers dispatch timestamps via baileys_action_queue.next_retry_at:
 *    - Randomized 12–26s human-like delay between every guest
 *    - Micro-batch cooldown pause (+45–75s) after every 10 messages
 */
export async function queueAntiBanGalleryWhatsAppBatch(params: {
  workspaceId: string;
  galleryId: string;
  eventTitle: string;
  studioBrandName: string;
  studioPhone?: string;
  studioInstagram?: string;
  studioWebsite?: string;
  guests: GuestDispatchInput[];
  forceResend?: boolean;
}): Promise<{
  sessionConnected: boolean;
  queuedCount: number;
  failedCount: number;
  skippedCount: number;
  sessionReason?: string;
}> {
  const {
    workspaceId,
    galleryId,
    eventTitle,
    studioBrandName,
    studioPhone,
    studioInstagram,
    studioWebsite,
    guests,
    forceResend = false,
  } = params;
  if (!guests || guests.length === 0) {
    return { sessionConnected: true, queuedCount: 0, failedCount: 0, skippedCount: 0 };
  }

  const session = await checkStudioWhatsAppSession(workspaceId);
  let queuedCount = 0;
  let failedCount = 0;
  let skippedCount = 0;

  // Deduplicate: skip guests who already have an active QUEUED or DELIVERED WhatsApp dispatch for this gallery (unless forceResend)
  const recentSentGuestIds = new Set<string>();
  if (!forceResend) {
    try {
      const { data: recentLogs } = await supabaseAdmin
        .from('guest_delivery_logs')
        .select('guest_id, status')
        .eq('gallery_id', galleryId)
        .eq('channel', 'WHATSAPP')
        .in('status', ['QUEUED', 'DELIVERED']);

      for (const rl of recentLogs || []) {
        if (rl.guest_id) recentSentGuestIds.add(rl.guest_id);
      }
    } catch (_) {}
  }

  // Cumulative anti-ban schedule clock
  let cumulativeDelayMs = 1500; // Start first message in ~1.5s
  let queuePosition = 0;

  for (let i = 0; i < guests.length; i++) {
    const g = guests[i];
    const cleanDigits = normalizeWhatsAppDigits(g.guestPhone);
    const displayRecipient = cleanDigits ? `+${cleanDigits}` : (g.guestPhone || 'N/A');

    if (!forceResend && recentSentGuestIds.has(g.guestId)) {
      skippedCount++;
      continue;
    }

    const messageText = buildPersonalizedMessage(
      i,
      g.guestName,
      eventTitle,
      studioBrandName,
      g.matchedCount,
      g.portalUrl,
      studioPhone || (session.phoneNumber ? `+${session.phoneNumber}` : undefined),
      studioInstagram,
      studioWebsite
    );

    // Validation failures -> record honest FAILED audit entry immediately
    if (!cleanDigits || cleanDigits.length < 10 || cleanDigits.length > 15) {
      failedCount++;
      await supabaseAdmin.from('guest_delivery_logs').insert({
        workspace_id: workspaceId,
        gallery_id: galleryId,
        guest_id: g.guestId,
        channel: 'WHATSAPP',
        status: 'FAILED',
        recipient: displayRecipient,
        matched_count: g.matchedCount,
        error_message: 'Invalid phone number (fewer than 10 valid digits)',
        payload: { message: messageText, link: g.portalUrl, is_resend: !!g.isResend },
      });
      await supabaseAdmin
        .from('event_guest_registrations')
        .update({ notification_status: 'FAILED', updated_at: new Date().toISOString() })
        .eq('id', g.guestId);
      continue;
    }

    if (!session.connected) {
      failedCount++;
      await supabaseAdmin.from('guest_delivery_logs').insert({
        workspace_id: workspaceId,
        gallery_id: galleryId,
        guest_id: g.guestId,
        channel: 'WHATSAPP',
        status: 'FAILED',
        recipient: displayRecipient,
        matched_count: g.matchedCount,
        error_message: session.reason || 'Studio WhatsApp account is disconnected',
        payload: { message: messageText, link: g.portalUrl, is_resend: !!g.isResend },
      });
      await supabaseAdmin
        .from('event_guest_registrations')
        .update({ notification_status: 'FAILED', updated_at: new Date().toISOString() })
        .eq('id', g.guestId);
      continue;
    }

    // Anti-ban human-like stagger delay calculation
    if (queuePosition > 0) {
      const jitterMs = 12_000 + Math.floor(Math.random() * 14_000); // 12s – 26s
      cumulativeDelayMs += jitterMs;
      // Micro-batch cooldown break every 10 messages (+45s to +75s)
      if (queuePosition % 10 === 0) {
        cumulativeDelayMs += 45_000 + Math.floor(Math.random() * 30_000);
      }
    }
    const scheduledAtIso = new Date(Date.now() + cumulativeDelayMs).toISOString();
    const batchNumber = Math.floor(queuePosition / 10) + 1;
    queuePosition++;

    // 1. Create tracking row in guest_delivery_logs as QUEUED
    const { data: logRow, error: logErr } = await supabaseAdmin
      .from('guest_delivery_logs')
      .insert({
        workspace_id: workspaceId,
        gallery_id: galleryId,
        guest_id: g.guestId,
        channel: 'WHATSAPP',
        status: 'QUEUED',
        recipient: displayRecipient,
        matched_count: g.matchedCount,
        error_message: null,
        payload: {
          message: messageText,
          link: g.portalUrl,
          is_resend: !!g.isResend,
          anti_ban_batch: batchNumber,
          anti_ban_delay_sec: Math.round(cumulativeDelayMs / 1000),
          scheduled_for: scheduledAtIso,
        },
      })
      .select('id')
      .maybeSingle();

    if (logErr) {
      console.warn('[GalleryWA] Failed inserting guest_delivery_logs row:', logErr.message);
    }

    // 2. Enqueue staggered action into baileys_action_queue (picked up automatically by baileys-worker)
    const { error: qErr } = await supabaseAdmin
      .from('baileys_action_queue')
      .insert({
        workspace_id: session.sessionWorkspaceId,
        action_type: 'send_text',
        status: 'pending',
        priority: 6,
        next_retry_at: scheduledAtIso,
        payload: {
          to: `${cleanDigits}@s.whatsapp.net`,
          text: messageText,
          _guestDeliveryLogId: logRow?.id || null,
          _guestId: g.guestId,
          _galleryId: galleryId,
          _antiBanBatch: batchNumber,
        },
      });

    if (qErr) {
      failedCount++;
      if (logRow?.id) {
        await supabaseAdmin
          .from('guest_delivery_logs')
          .update({ status: 'FAILED', error_message: `Queue error: ${qErr.message}` })
          .eq('id', logRow.id);
      }
    } else {
      queuedCount++;
      await supabaseAdmin
        .from('event_guest_registrations')
        .update({ notification_status: 'QUEUED', updated_at: new Date().toISOString() })
        .eq('id', g.guestId);
    }
  }

  if (queuedCount > 0) {
    const workerPort = process.env.WORKER_PORT || '3002';
    fetch(`http://127.0.0.1:${workerPort}/trigger`, {
      method: 'POST',
      signal: AbortSignal.timeout(2000),
    }).catch(() => {});
  }

  return {
    sessionConnected: session.connected,
    queuedCount,
    failedCount,
    skippedCount,
    sessionReason: session.reason,
  };
}
