import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const galleryId = searchParams.get('gallery_id') || searchParams.get('galleryId');
    const workspaceId = searchParams.get('workspace_id');

    if (!galleryId && !workspaceId) {
      return NextResponse.json({ success: false, error: 'gallery_id or workspace_id is required' }, { status: 400 });
    }

    let query = supabaseAdmin
      .from('event_guest_registrations')
      .select('*')
      .order('created_at', { ascending: false });

    if (galleryId) {
      query = query.eq('gallery_id', galleryId);
    } else if (workspaceId && workspaceId !== '00000000-0000-0000-0000-000000000000') {
      query = query.eq('workspace_id', workspaceId);
    }

    const [{ data: guests, error }, logsRes] = await Promise.all([
      query,
      galleryId
        ? supabaseAdmin
            .from('guest_delivery_logs')
            .select('id, guest_id, channel, status, recipient, error_message, payload, created_at')
            .eq('gallery_id', galleryId)
            .order('created_at', { ascending: false })
        : workspaceId && workspaceId !== '00000000-0000-0000-0000-000000000000'
          ? supabaseAdmin
              .from('guest_delivery_logs')
              .select('id, guest_id, channel, status, recipient, error_message, payload, created_at')
              .eq('workspace_id', workspaceId)
              .order('created_at', { ascending: false })
              .limit(600)
          : Promise.resolve({ data: [] as any[] }),
    ]);

    if (error) {
      console.warn('Error fetching guest list:', error.message);
      return NextResponse.json({ success: true, guests: [], count: 0 });
    }

    const latestByGuestChannel = new Map<string, any>();
    for (const row of (logsRes as any)?.data || []) {
      if (!row?.guest_id || !row?.channel) continue;
      const key = `${row.guest_id}:${String(row.channel).toUpperCase()}`;
      if (!latestByGuestChannel.has(key)) {
        latestByGuestChannel.set(key, row);
      }
    }

    const emailSummary = { total: 0, sent: 0, pending: 0, failed: 0, not_sent: 0 };
    const whatsappSummary = { total: 0, delivered: 0, queued: 0, failed: 0, not_sent: 0 };

    const enrichedGuests = (guests || []).map((g: any) => {
      const emailLog = latestByGuestChannel.get(`${g.id}:EMAIL`);
      const waLog = latestByGuestChannel.get(`${g.id}:WHATSAPP`);

      let emailStatus: 'DELIVERED' | 'FAILED' | 'QUEUED' | 'NOT_SENT' = 'NOT_SENT';
      if (emailLog) {
        const st = String(emailLog.status || '').toUpperCase();
        emailStatus = st === 'DELIVERED' || st === 'SENT' ? 'DELIVERED' : st === 'FAILED' ? 'FAILED' : 'QUEUED';
      } else if (g.email_sent_at) {
        emailStatus = 'DELIVERED';
      }

      let waStatus: 'DELIVERED' | 'FAILED' | 'QUEUED' | 'NOT_SENT' = 'NOT_SENT';
      if (waLog) {
        const st = String(waLog.status || '').toUpperCase();
        waStatus = st === 'DELIVERED' || st === 'SENT' ? 'DELIVERED' : st === 'FAILED' ? 'FAILED' : 'QUEUED';
      } else if (g.whatsapp_sent_at) {
        waStatus = 'DELIVERED';
      }

      emailSummary.total += 1;
      if (emailStatus === 'DELIVERED') emailSummary.sent += 1;
      else if (emailStatus === 'FAILED') emailSummary.failed += 1;
      else if (emailStatus === 'QUEUED') emailSummary.pending += 1;
      else emailSummary.not_sent += 1;

      whatsappSummary.total += 1;
      if (waStatus === 'DELIVERED') whatsappSummary.delivered += 1;
      else if (waStatus === 'FAILED') whatsappSummary.failed += 1;
      else if (waStatus === 'QUEUED') whatsappSummary.queued += 1;
      else whatsappSummary.not_sent += 1;

      return {
        ...g,
        email_delivery: {
          status: emailStatus,
          error_message: emailLog?.error_message || emailLog?.payload?.error || null,
          timestamp: emailLog?.created_at || g.email_sent_at || null,
          recipient: emailLog?.recipient || g.guest_email || g.email || null,
        },
        whatsapp_delivery: {
          status: waStatus,
          error_message: waLog?.error_message || waLog?.payload?.error || null,
          timestamp: waLog?.payload?.delivered_at || waLog?.created_at || g.whatsapp_sent_at || null,
          scheduled_for: waLog?.payload?.scheduled_for || null,
          recipient: waLog?.recipient || (g.guest_phone ? String(g.guest_phone).split('#')[0] : null),
          anti_ban_batch: waLog?.payload?.anti_ban_batch || null,
        },
      };
    });

    return NextResponse.json({
      success: true,
      guests: enrichedGuests,
      count: enrichedGuests.length,
      delivery_summary: {
        email: emailSummary,
        whatsapp: whatsappSummary,
      },
    });
  } catch (err: any) {
    console.error('Guest list exception:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
