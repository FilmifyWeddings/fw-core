import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { verifyMetaAuth } from '@/lib/meta-auth';
import { getSwrCached } from '@/lib/server-swr-cache';

export const dynamic = 'force-dynamic';

function extractClientPmFallback(notesRaw: any): { pmId: string | null; pmName: string | null } {
  if (!notesRaw) return { pmId: null, pmName: null };
  try {
    const parsed = typeof notesRaw === 'string' ? JSON.parse(notesRaw) : notesRaw;
    if (parsed && typeof parsed === 'object') {
      return {
        pmId: parsed.project_manager_id || parsed?.extended?.project_manager_id || null,
        pmName: parsed.project_manager_name || parsed?.extended?.project_manager_name || null,
      };
    }
  } catch {
    // notes may be plain text or contain an embedded JSON suffix
    if (typeof notesRaw === 'string' && notesRaw.includes('project_manager')) {
      const jsonIdx = notesRaw.indexOf('{');
      if (jsonIdx !== -1) {
        try {
          const sub = JSON.parse(notesRaw.slice(jsonIdx));
          return {
            pmId: sub?.project_manager_id || null,
            pmName: sub?.project_manager_name || null,
          };
        } catch {}
      }
    }
  }
  return { pmId: null, pmName: null };
}

/**
 * GET /api/workspace/team-events?workspace_id=...
 * Coalesced, SWR-cached single-roundtrip bundle for Team & Events (/team-manager).
 * Replaces 12+ concurrent browser Supabase RLS queries with 1 fast server payload,
 * eliminating Chrome 6-connection pool queueing across multiple open tabs.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const requestedWsId = searchParams.get('workspace_id');
    const bypass = searchParams.get('fresh') === '1' || searchParams.get('_nocache') === 'true';

    const auth = await verifyMetaAuth(req, requestedWsId);
    if (!auth.authorized) {
      return auth.errorResponse || NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const effectiveWsId = auth.workspaceId || requestedWsId;
    if (!effectiveWsId || effectiveWsId === 'all') {
      return NextResponse.json({ error: 'Single workspace identifier required' }, { status: 400 });
    }

    const { data: payload, cacheStatus } = await getSwrCached(
      `team_events_bundle_v1_${effectiveWsId}`,
      effectiveWsId,
      async () => {
        const [
          projectsRes,
          fwMembersRes,
          wsMembersRes,
          ratesRes,
          permsRes,
          clientsRes,
        ] = await Promise.all([
          supabaseAdmin
            .from('fw_projects')
            .select(`
              *,
              fw_sub_events (
                *,
                fw_assignments (*)
              )
            `)
            .eq('user_id', effectiveWsId)
            .neq('status', 'trash')
            .order('created_at', { ascending: false }),
          supabaseAdmin
            .from('fw_team_members')
            .select('id, user_id, name, email, phone_number, country_code, primary_role, roles, role_code, member_types, primary_type, default_daily_rate, payout_frequency, default_currency, is_active, is_sales_person, avatar_url, auth_user_id')
            .eq('user_id', effectiveWsId)
            .order('name', { ascending: true }),
          supabaseAdmin
            .from('workspace_members')
            .select('id, workspace_id, user_id, name, email, phone, primary_role, roles, status, member_types, primary_type, default_daily_rate, default_currency, payout_frequency, avatar_url, auth_user_id')
            .eq('workspace_id', effectiveWsId),
          supabaseAdmin
            .from('workspace_team_member_rates')
            .select('team_member_id, default_daily_rate, payout_frequency')
            .eq('workspace_id', effectiveWsId),
          supabaseAdmin
            .from('studio_member_permissions')
            .select('*')
            .eq('owner_id', effectiveWsId),
          supabaseAdmin
            .from('workspace_clients')
            .select('id, name, project_manager_id, project_manager_name, notes')
            .eq('user_id', effectiveWsId),
        ]);

        if (projectsRes.error) {
          throw new Error(projectsRes.error.message);
        }

        const ratesMap: Record<string, { rate: number; frequency: string }> = {};
        for (const r of ratesRes.data || []) {
          if (r.team_member_id) {
            ratesMap[r.team_member_id] = {
              rate: Number(r.default_daily_rate) || 0,
              frequency: r.payout_frequency === 'monthly' ? 'monthly' : 'daily',
            };
          }
        }

        // Strip bulky client notes JSON on server — ship only lightweight PM fields
        const slimClients = (clientsRes.data || []).map((c: any) => {
          let pmId = c.project_manager_id || null;
          let pmName = c.project_manager_name || null;
          if ((!pmId || !pmName) && c.notes) {
            const fb = extractClientPmFallback(c.notes);
            if (!pmId && fb.pmId) pmId = fb.pmId;
            if (!pmName && fb.pmName) pmName = fb.pmName;
          }
          return {
            id: c.id,
            name: c.name || '',
            project_manager_id: pmId,
            project_manager_name: pmName,
          };
        });

        return {
          projects: projectsRes.data || [],
          fwMembers: fwMembersRes.data || [],
          workspaceMembers: wsMembersRes.data || [],
          ratesMap,
          memberPermissions: permsRes.data || [],
          clients: slimClients,
        };
      },
      { freshMs: 12_000, staleMs: 120_000, bypass }
    );

    return NextResponse.json(
      {
        success: true,
        authUserId: auth.userId,
        workspaceId: effectiveWsId,
        ...payload,
      },
      {
        headers: {
          'Cache-Control': 'private, max-age=5, stale-while-revalidate=30',
          'X-Cache': cacheStatus,
        },
      }
    );
  } catch (err: any) {
    console.error('[API workspace/team-events GET Error]:', err?.message || err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load team events bundle' },
      { status: 500 }
    );
  }
}
