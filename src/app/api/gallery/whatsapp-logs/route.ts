import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { resolveRequestUser } from '@/lib/auth/admin-guard';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const galleryId = searchParams.get('gallery_id') || searchParams.get('galleryId');
    const requestedWsId = searchParams.get('workspace_id') || searchParams.get('workspaceId');
    const statusFilter = searchParams.get('status');
    const auth = await resolveRequestUser(req);
    if (!auth.userId) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    let workspaceId = requestedWsId || auth.userId || null;

    if (galleryId) {
      const { data: gal } = await supabaseAdmin
        .from('event_galleries')
        .select('workspace_id')
        .eq('id', galleryId)
        .maybeSingle();
      if (gal?.workspace_id) workspaceId = gal.workspace_id;
    }

    if (!workspaceId && !galleryId) {
      return NextResponse.json({ success: false, error: 'workspace_id or gallery_id required' }, { status: 400 });
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(workspaceId || ''));
    if (!isUuid) {
      return NextResponse.json({ success: false, error: 'Invalid workspace_id' }, { status: 400 });
    }

    // Verify ownership or membership unless superadmin
    if (!auth.isSuperAdmin && workspaceId !== auth.userId) {
      const { data: member } = await supabaseAdmin
        .from('workspace_members')
        .select('workspace_id')
        .eq('workspace_id', workspaceId)
        .eq('user_id', auth.userId)
        .maybeSingle();
      if (!member) {
        return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
      }
    }

    let query = supabaseAdmin
      .from('guest_delivery_logs')
      .select('id, workspace_id, gallery_id, guest_id, channel, status, recipient, matched_count, payload, error_message, created_at')
      .eq('channel', 'WHATSAPP')
      .order('created_at', { ascending: false })
      .limit(400);

    if (galleryId) {
      query = query.eq('gallery_id', galleryId);
    } else if (workspaceId) {
      query = query.eq('workspace_id', workspaceId);
    }

    if (statusFilter && statusFilter !== 'ALL') {
      query = query.eq('status', statusFilter.toUpperCase());
    }

    const { data: logs, error } = await query;
    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    const rows = logs || [];
    const galleryIds = Array.from(new Set(rows.map((r: any) => r.gallery_id).filter(Boolean)));
    const guestIds = Array.from(new Set(rows.map((r: any) => r.guest_id).filter(Boolean)));

    const [galsRes, guestsRes, waSessRes] = await Promise.all([
      galleryIds.length > 0
        ? supabaseAdmin.from('event_galleries').select('id, title, slug').in('id', galleryIds)
        : Promise.resolve({ data: [] }),
      guestIds.length > 0
        ? supabaseAdmin.from('event_guest_registrations').select('id, guest_name, guest_phone, guest_email').in('id', guestIds)
        : Promise.resolve({ data: [] }),
      workspaceId
        ? supabaseAdmin
            .from('baileys_sessions')
            .select('phone_number, conn_state, status')
            .or(`workspace_id.eq.${workspaceId},user_id.eq.${workspaceId}`)
            .order('updated_at', { ascending: false })
            .limit(1)
        : Promise.resolve({ data: [] }),
    ]);

    const galMap = new Map<string, any>();
    (galsRes.data || []).forEach((g: any) => galMap.set(g.id, g));

    const guestMap = new Map<string, any>();
    (guestsRes.data || []).forEach((g: any) => guestMap.set(g.id, g));

    const waSess = (waSessRes.data || [])[0];
    const whatsappConnected = Boolean(
      waSess &&
      (waSess.conn_state === 'open' || waSess.status === 'open' || waSess.status === 'connected' || waSess.status === 'CONNECTED') &&
      waSess.phone_number
    );

    const enrichedLogs = rows.map((r: any) => {
      const gal = galMap.get(r.gallery_id);
      const guest = guestMap.get(r.guest_id);
      return {
        id: r.id,
        gallery_id: r.gallery_id,
        gallery_title: gal?.title || 'Event Gallery',
        gallery_slug: gal?.slug || '',
        guest_id: r.guest_id,
        guest_name: guest?.guest_name || 'Guest',
        recipient: r.recipient,
        status: (r.status || 'PENDING').toUpperCase(),
        matched_count: r.matched_count || 0,
        error_message: r.error_message || r.payload?.error || null,
        scheduled_for: r.payload?.scheduled_for || null,
        delivered_at: r.payload?.delivered_at || null,
        anti_ban_batch: r.payload?.anti_ban_batch || null,
        anti_ban_delay_sec: r.payload?.anti_ban_delay_sec || null,
        link: r.payload?.link || '',
        created_at: r.created_at,
      };
    });

    const summary = {
      total: enrichedLogs.length,
      delivered: enrichedLogs.filter((l: any) => l.status === 'DELIVERED').length,
      queued: enrichedLogs.filter((l: any) => l.status === 'QUEUED' || l.status === 'PENDING').length,
      failed: enrichedLogs.filter((l: any) => l.status === 'FAILED').length,
      whatsappConnected,
      connectedPhone: waSess?.phone_number || null,
    };

    // Group card-wise summary for global views
    const cardMap = new Map<string, any>();
    for (const item of enrichedLogs) {
      const key = item.gallery_id || 'unknown';
      if (!cardMap.has(key)) {
        cardMap.set(key, {
          gallery_id: item.gallery_id,
          gallery_title: item.gallery_title,
          gallery_slug: item.gallery_slug,
          total: 0,
          delivered: 0,
          queued: 0,
          failed: 0,
          last_dispatched_at: item.created_at,
        });
      }
      const c = cardMap.get(key);
      c.total += 1;
      if (item.status === 'DELIVERED') c.delivered += 1;
      else if (item.status === 'FAILED') c.failed += 1;
      else c.queued += 1;
    }

    return NextResponse.json({
      success: true,
      summary,
      cards: Array.from(cardMap.values()),
      logs: enrichedLogs,
    });
  } catch (err: any) {
    console.error('[GalleryWhatsAppLogs API Error]:', err);
    return NextResponse.json({ success: false, error: err.message || 'Failed to load logs' }, { status: 500 });
  }
}
