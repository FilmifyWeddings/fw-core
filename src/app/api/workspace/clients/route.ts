import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { verifyMetaAuth } from '@/lib/meta-auth';
import { getSwrCached } from '@/lib/server-swr-cache';

export const dynamic = 'force-dynamic';

/**
 * GET /api/workspace/clients?workspace_id=...
 * Enterprise-grade server endpoint that securely bypasses client-side RLS blockers
 * for authorized workspace members and studio owners.
 * Optimized for ultra-fast <50ms response times with lightweight presentation metadata.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const requestedWsId = searchParams.get('workspace_id');

    const auth = await verifyMetaAuth(req, requestedWsId);
    if (!auth.authorized) {
      return auth.errorResponse || NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const effectiveWsId = auth.workspaceId || requestedWsId;
    if (!effectiveWsId) {
      return NextResponse.json({ error: 'Missing workspace identifier' }, { status: 400 });
    }

    const bypass = searchParams.get('fresh') === '1' || searchParams.get('_nocache') === 'true';
    const { data: payload, cacheStatus } = await getSwrCached(
      `clients_${effectiveWsId}`,
      effectiveWsId,
      async () => {
    // Ultra-fast parallel fetch with supabaseAdmin using verified database schemas
    const [
      clientsRes,
      financeRes,
      leadsRes,
      qRowsRes,
      teamMembersRes,
      wsMembersRes,
      ownerProfRes,
      ownerWsRes,
    ] = await Promise.all([
      // 1. Workspace Clients
      supabaseAdmin
        .from('workspace_clients')
        .select('*')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`)
        .order('created_at', { ascending: false }),

      // 2. Client Finance Records
      supabaseAdmin
        .from('client_finance_records')
        .select('*')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`),

      // 3. Leads (scoped to workspace_id, verified columns only)
      supabaseAdmin
        .from('leads')
        .select('id, name, full_name, phone, phone_number, email, event_date, status, raw_payload, final_quotation_id, client_id, workspace_id, notes')
        .eq('workspace_id', effectiveWsId)
        .order('created_at', { ascending: false })
        .limit(100),

      // 4. Quotations (Lightweight presentation metadata only - NO heavy content_json blobs!)
      supabaseAdmin
        .from('quotations')
        .select('id, quotation_number, client_id, client_name, couple_names, status, is_final, financials, user_id, workspace_id')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`)
        .order('created_at', { ascending: false }),

      // 5. FW Team Members (including avatar_url)
      supabaseAdmin
        .from('fw_team_members')
        .select('id, name, primary_role, primary_type, member_types, phone_number, email, avatar_url, user_id, auth_user_id')
        .eq('user_id', effectiveWsId),

      // 6. Workspace Members (including avatar_url)
      supabaseAdmin
        .from('workspace_members')
        .select('id, name, email, phone, primary_role, primary_type, member_types, avatar_url, status')
        .eq('workspace_id', effectiveWsId),

      // 7. Studio Owner Profile & Workspace Branding (1st priority: Studio Brand Name + Logo, 2nd: Full Name + Personal Avatar)
      supabaseAdmin
        .from('profiles')
        .select('id, full_name, workspace_name, business_name, email, avatar_url, logo_url')
        .eq('id', effectiveWsId)
        .maybeSingle(),

      supabaseAdmin
        .from('workspaces')
        .select('id, name, logo_url')
        .or(`id.eq.${effectiveWsId},owner_id.eq.${effectiveWsId}`)
        .limit(1)
        .maybeSingle(),
    ]);

    const memberEmails = Array.from(
      new Set(
        [...(teamMembersRes.data || []), ...(wsMembersRes.data || [])]
          .map((m: any) => String(m.email || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );

    const portalAvatarMap = new Map<string, string>();
    if (memberEmails.length > 0) {
      const { data: profilesData } = await supabaseAdmin
        .from('profiles')
        .select('email, avatar_url, logo_url')
        .in('email', memberEmails);
      (profilesData || []).forEach((p: any) => {
        const em = String(p.email || '').trim().toLowerCase();
        const pic = p.avatar_url || p.logo_url || '';
        if (em && pic) portalAvatarMap.set(em, pic);
      });
    }

    const memberMap = new Map<string, any>();
    const normMemberName = (s?: string | null) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

    (wsMembersRes.data || []).forEach((m: any) => {
      if (m.status && String(m.status).toUpperCase() === 'REMOVED') return;
      const em = String(m.email || '').trim().toLowerCase();
      const portalPic = em ? portalAvatarMap.get(em) : undefined;
      memberMap.set(m.id, {
        id: m.id,
        name: m.name,
        email: m.email || '',
        phone: m.phone || '',
        role: m.primary_role || '',
        primary_role: m.primary_role || '',
        primary_type: m.primary_type || '',
        member_types: Array.isArray(m.member_types) && m.member_types.length > 0 ? m.member_types : (m.primary_type ? [m.primary_type] : []),
        avatar_url: portalPic || m.avatar_url || '',
        auth_user_id: null,
        user_id: effectiveWsId,
      });
    });

    (teamMembersRes.data || []).forEach((m: any) => {
      const em = String(m.email || '').trim().toLowerCase();
      const nm = normMemberName(m.name);
      const portalPic = em ? portalAvatarMap.get(em) : undefined;
      let existingKey: string | null = memberMap.has(m.id) ? m.id : null;
      if (!existingKey) {
        for (const [k, v] of memberMap.entries()) {
          const vEm = String(v.email || '').trim().toLowerCase();
          const vNm = normMemberName(v.name);
          if ((em && vEm && em === vEm) || (nm && vNm && nm === vNm)) {
            existingKey = k;
            break;
          }
        }
      }
      const existing = existingKey ? memberMap.get(existingKey) : null;
      const resolvedAvatar = portalPic || m.avatar_url || existing?.avatar_url || '';
      const resolvedPrimaryType = m.primary_type || existing?.primary_type || 'FREELANCER';
      const resolvedTypes =
        Array.isArray(m.member_types) && m.member_types.length > 0
          ? m.member_types
          : Array.isArray(existing?.member_types) && existing.member_types.length > 0
            ? existing.member_types
            : [resolvedPrimaryType];

      memberMap.set(existingKey || m.id, {
        ...(existing || {}),
        id: existing?.id || m.id,
        fw_member_id: m.id,
        name: m.name || existing?.name,
        email: m.email || existing?.email || '',
        phone: m.phone_number || existing?.phone || '',
        role: m.primary_role || existing?.role || '',
        primary_role: m.primary_role || existing?.primary_role || '',
        primary_type: resolvedPrimaryType,
        member_types: resolvedTypes,
        avatar_url: resolvedAvatar,
        auth_user_id: m.auth_user_id || null,
        user_id: m.user_id,
      });
    });

    const ownerProf = ownerProfRes?.data || null;
    const ownerWs = ownerWsRes?.data || null;
    const studioBrandName = (ownerWs?.name || ownerProf?.workspace_name || ownerProf?.business_name || '').trim();
    const officialStudioLogo = (ownerWs?.logo_url || ownerProf?.logo_url || '').trim();
    const ownerFullName = (ownerProf?.full_name || '').trim();
    const ownerPersonalPhoto = (ownerProf?.avatar_url || '').trim();
    const preferredOwnerName = studioBrandName || ownerFullName || '';
    const preferredOwnerAvatar = officialStudioLogo || ownerPersonalPhoto || '';
    const ownerEmailLower = String(ownerProf?.email || '').trim().toLowerCase();

    if (preferredOwnerName) {
      const existingOwnerKey = ownerEmailLower && memberMap.has(ownerEmailLower)
        ? ownerEmailLower
        : Array.from(memberMap.keys()).find((k) => {
            const v = memberMap.get(k);
            return (ownerEmailLower && String(v?.email || '').toLowerCase() === ownerEmailLower) || String(v?.id || '') === effectiveWsId;
          });
      if (existingOwnerKey) {
        const prev = memberMap.get(existingOwnerKey);
        memberMap.set(existingOwnerKey, {
          ...prev,
          name: preferredOwnerName,
          avatar_url: preferredOwnerAvatar || prev.avatar_url || '',
          role: 'owner',
          primary_role: 'Owner',
          primary_type: 'IN_HOUSE',
          isOwner: true,
        });
      } else {
        memberMap.set(ownerProf?.id || effectiveWsId, {
          id: ownerProf?.id || effectiveWsId,
          name: preferredOwnerName,
          email: ownerEmailLower,
          phone: '',
          role: 'owner',
          primary_role: 'Owner',
          primary_type: 'IN_HOUSE',
          member_types: ['IN_HOUSE'],
          avatar_url: preferredOwnerAvatar,
          auth_user_id: ownerProf?.id || effectiveWsId,
          user_id: effectiveWsId,
          isOwner: true,
        });
      }
    }

    const mappedTeamMembers = Array.from(memberMap.values());

    return {
      success: true,
      workspace_id: effectiveWsId,
      clients: clientsRes.data || [],
      financeRecords: financeRes.data || [],
      leads: leadsRes.data || [],
      quotations: qRowsRes.data || [],
      teamMembers: mappedTeamMembers,
    };
      },
      { freshMs: 12_000, staleMs: 120_000, bypass }
    );
    return NextResponse.json(payload, {
      headers: { 'X-Cache': cacheStatus, 'Cache-Control': 'private, max-age=10, stale-while-revalidate=60' }
    });
  } catch (err: any) {
    console.error('[API /api/workspace/clients] Error:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
