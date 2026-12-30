import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { verifyMetaAuth } from '@/lib/meta-auth';
import { invalidateWorkspaceCache } from '@/lib/server-swr-cache';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '');
    const wsId = req.nextUrl.searchParams.get('workspace_id');

    if (!token || !wsId || wsId === 'ws_demo' || wsId === 'null' || wsId === 'undefined') {
      return NextResponse.json({ success: true, members: [] });
    }

    const auth = await verifyMetaAuth(req, wsId);
    if (!auth.authorized) {
      return auth.errorResponse || NextResponse.json({ success: false, error: 'Unauthorized', members: [] }, { status: 401 });
    }

    let membersToReturn: any[] = [];
    try {
      const { data: members, error: memErr } = await supabaseAdmin
        .from('workspace_members')
        .select(`
          *,
          member_permissions (*)
        `)
        .eq('workspace_id', wsId)
        .order('created_at', { ascending: false });

      if (!memErr && members) {
        membersToReturn = members;
      }
    } catch (_) {}

    if (membersToReturn.length === 0) {
      const { data: fallbackMembers } = await supabaseAdmin
        .from('workspace_members')
        .select('*')
        .eq('workspace_id', wsId)
        .order('created_at', { ascending: false });
      membersToReturn = fallbackMembers || [];
    }

    try {
      const { data: smpList } = await supabaseAdmin
        .from('studio_member_permissions')
        .select('*')
        .eq('owner_id', auth.workspaceId || auth.userId);

      if (smpList && smpList.length > 0) {
        const smpMap = new Map(smpList.map(p => [p.member_id, p]));
        membersToReturn = membersToReturn.map(m => {
          const sp = smpMap.get(m.id);
          if (sp) {
            return {
              ...m,
              permissions: sp,
              studio_member_permissions: sp,
            };
          }
          return m;
        });
      }
    } catch (_) {}

    return NextResponse.json({ success: true, members: membersToReturn });
  } catch (err: any) {
    return NextResponse.json({ success: true, members: [] });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    const {
      workspace_id: rawWorkspaceId,
      name,
      email,
      phone,
      primary_role,
      roles,
      member_types,
      primary_type,
      avatar_url,
      default_daily_rate,
      default_currency,
      payout_frequency,
      permissions
    } = body;

    const auth = await verifyMetaAuth(req, rawWorkspaceId);
    if (!auth.authorized) {
      return auth.errorResponse || NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const workspace_id = auth.workspaceId || rawWorkspaceId;
    const user = { id: auth.userId };

    if (!workspace_id || !name || !email) {
      return NextResponse.json({ success: false, error: 'Missing required fields (workspace_id, name, email)' }, { status: 400 });
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanMemberTypes = Array.isArray(member_types) && member_types.length > 0 
      ? member_types 
      : [primary_type || 'IN_HOUSE'];
    const cleanPrimaryType = primary_type || cleanMemberTypes[0] || 'IN_HOUSE';
    const numDailyRate = Number(default_daily_rate) || 0;
    const cleanCurrency = default_currency || 'INR';
    const cleanFrequency = payout_frequency === 'monthly' ? 'monthly' : 'daily';

    // 1. Check if user already exists in auth profiles
    let invitedUserId: string | null = null;
    try {
      const { data: userData } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('email', cleanEmail)
        .maybeSingle();
      if (userData?.id) invitedUserId = userData.id;
    } catch (_) {}

    const explicitId = body.id || body.member_id;
    let existingMember: any = null;

    // 1. Look up existing member by explicit ID first, then by workspace_id and email
    if (explicitId) {
      const { data: memById } = await supabaseAdmin
        .from('workspace_members')
        .select('id')
        .eq('id', explicitId)
        .maybeSingle();
      if (memById?.id) {
        existingMember = memById;
      }
    }

    if (!existingMember) {
      const { data: memByEmail } = await supabaseAdmin
        .from('workspace_members')
        .select('id')
        .eq('workspace_id', workspace_id)
        .eq('email', cleanEmail)
        .maybeSingle();
      if (memByEmail?.id) {
        existingMember = memByEmail;
      }
    }

    const memberPayload: any = {
      workspace_id,
      email: cleanEmail,
      name: name.trim(),
      phone: phone || null,
      primary_role: primary_role || 'FREELANCER',
      roles: Array.isArray(roles) ? roles : [primary_role || 'FREELANCER'],
      member_types: cleanMemberTypes,
      primary_type: cleanPrimaryType,
      avatar_url: avatar_url || null,
      default_daily_rate: numDailyRate,
      default_currency: cleanCurrency,
      payout_frequency: cleanFrequency,
      status: 'ACTIVE',
      role: 'member',
      updated_at: new Date().toISOString(),
    };

    if (invitedUserId) {
      memberPayload.user_id = invitedUserId;
    }

    let savedMember: any = null;

    if (existingMember?.id) {
      const { data: updated, error: updateErr } = await supabaseAdmin
        .from('workspace_members')
        .update(memberPayload)
        .eq('id', existingMember.id)
        .select()
        .single();
      if (updateErr) throw new Error(updateErr.message);
      savedMember = updated || { ...memberPayload, id: existingMember.id };
    } else {
      if (explicitId) {
        memberPayload.id = explicitId;
      }
      const { data: inserted, error: insertErr } = await supabaseAdmin
        .from('workspace_members')
        .insert([memberPayload])
        .select()
        .single();
      if (insertErr) throw new Error(insertErr.message);
      savedMember = inserted;
    }

    const targetMemberId = savedMember?.id || existingMember?.id || explicitId;

    // 2.5 Ensure identical record in fw_team_members scoped by studio workspace_id
    if (targetMemberId) {
      const { error: fwTmErr } = await supabaseAdmin
        .from('fw_team_members')
        .upsert({
          id: targetMemberId,
          user_id: workspace_id,
          name: name.trim(),
          primary_role: primary_role || 'FREELANCER',
          roles: Array.isArray(roles) ? roles : [primary_role || 'FREELANCER'],
          phone_number: phone || null,
          email: cleanEmail,
          avatar_url: avatar_url || null,
          default_daily_rate: numDailyRate,
          default_currency: cleanCurrency,
          payout_frequency: cleanFrequency,
          is_active: true,
          primary_type: memberPayload.primary_type,
          member_types: memberPayload.member_types,
        }, { onConflict: 'id' });
      if (fwTmErr) {
        console.error('[workspace_members POST] fw_team_members upsert failed:', fwTmErr.message);
        throw new Error(fwTmErr.message);
      }

      try {
        await supabaseAdmin
          .from('workspace_team_member_rates')
          .upsert({
            workspace_id: workspace_id,
            team_member_id: targetMemberId,
            default_daily_rate: numDailyRate,
            payout_frequency: cleanFrequency,
            currency: cleanCurrency,
            updated_at: new Date().toISOString()
          }, { onConflict: 'workspace_id,team_member_id' });
      } catch (_) {}
    }

    // 3. Upsert into member_permissions table - strictly default to NONE (No Access)
    if (targetMemberId) {
      try {
        const p = permissions || {};
        const cleanTeamAccess = p.team_manager_access && !['ASSIGNED_ONLY_VIEW', 'NONE', 'HIDDEN', 'FALSE'].includes(String(p.team_manager_access).toUpperCase())
          ? p.team_manager_access
          : 'NONE';
        const cleanPostAccess = p.post_production_access && !['ASSIGNED_ONLY', 'NONE', 'HIDDEN', 'FALSE'].includes(String(p.post_production_access).toUpperCase())
          ? p.post_production_access
          : 'NONE';

        const clientsAccess = p.clients_access && p.clients_access !== 'NONE' ? p.clients_access : 'NONE';
        const clientModules = Array.isArray(p.client_modules_access) && p.client_modules_access.length > 0 
          ? p.client_modules_access 
          : ['overview', 'quotations', 'events', 'moodboard', 'tasks', 'post_production', 'finance'];

        const permPayload: any = {
          member_id: targetMemberId,
          workspace_id,
          leads_access: p.leads_access && p.leads_access !== 'NONE' ? p.leads_access : 'NONE',
          team_manager_access: cleanTeamAccess,
          quotations_access: p.quotations_access && p.quotations_access !== 'NONE' ? p.quotations_access : 'NONE',
          post_production_access: cleanPostAccess,
          finance_access: p.finance_access && p.finance_access !== 'NONE' ? p.finance_access : 'NONE',
          updated_at: new Date().toISOString(),
        };

        const { data: existingPerm } = await supabaseAdmin
          .from('member_permissions')
          .select('id')
          .eq('member_id', targetMemberId)
          .maybeSingle();

        if (existingPerm?.id) {
          await supabaseAdmin
            .from('member_permissions')
            .update(permPayload)
            .eq('id', existingPerm.id);
        } else {
          await supabaseAdmin
            .from('member_permissions')
            .insert([permPayload]);
        }

        // 3.1 Upsert into dedicated studio_member_permissions table (with partner_access_code metadata fallback)
        try {
          const extraJson = JSON.stringify({
            clients_access: clientsAccess,
            client_modules_access: clientModules,
          });

          // Try with direct columns
          const smpPayload: any = {
            owner_id: workspace_id,
            member_id: targetMemberId,
            leads_access: permPayload.leads_access,
            team_manager_access: permPayload.team_manager_access,
            quotations_access: permPayload.quotations_access,
            post_production_access: permPayload.post_production_access,
            finance_access: permPayload.finance_access,
            clients_access: clientsAccess,
            client_modules_access: clientModules,
            partner_access_code: extraJson,
            updated_at: new Date().toISOString(),
          };

          const { error: smpErr } = await supabaseAdmin
            .from('studio_member_permissions')
            .upsert(smpPayload, { onConflict: 'owner_id,member_id' });

          if (smpErr) {
            // Fallback without direct columns
            delete smpPayload.clients_access;
            delete smpPayload.client_modules_access;
            await supabaseAdmin
              .from('studio_member_permissions')
              .upsert(smpPayload, { onConflict: 'owner_id,member_id' });
          }
        } catch (smpErr) {
          console.warn('[studio_member_permissions update notice]:', smpErr);
        }
      } catch (permErr) {
        console.warn('[member_permissions update notice]:', permErr);
      }
    }

    const resolvedSaved = savedMember || {
      id: targetMemberId,
      workspace_id,
      email: cleanEmail,
      name: name.trim(),
      primary_role: primary_role || 'FREELANCER',
      roles: Array.isArray(roles) ? roles : [primary_role || 'FREELANCER'],
      member_types: cleanMemberTypes,
      primary_type: cleanPrimaryType,
      status: 'ACTIVE',
    };

    return NextResponse.json({
      success: true,
      member: resolvedSaved,
      savedMember: resolvedSaved,
      message: 'Workspace partner registered successfully.',
    });
  } catch (err: any) {
    console.error('[workspace_members POST Exception]:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to save team member' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    const token = authHeader?.replace('Bearer ', '');
    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get('workspace_id');
    const memberId = searchParams.get('member_id') || searchParams.get('id');

    if (!token || !workspaceId || !memberId) {
      return NextResponse.json({ error: 'Missing token, workspace_id, or member_id' }, { status: 400 });
    }

    const auth = await verifyMetaAuth(req, workspaceId);
    if (!auth.authorized) {
      return auth.errorResponse || NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const scopedWsId = auth.workspaceId || workspaceId;

    // 1. Unassign member from all shoot assignments (scoped to workspace)
    try {
      await supabaseAdmin
        .from('fw_assignments')
        .update({ assigned_member_id: null })
        .eq('assigned_member_id', memberId)
        .eq('user_id', scopedWsId);
    } catch (_) {}

    // 2. Cascade delete member permissions
    try {
      await supabaseAdmin
        .from('member_permissions')
        .delete()
        .eq('member_id', memberId)
        .eq('workspace_id', scopedWsId);
    } catch (_) {}

    // 3. Cascade delete workspace member rates
    try {
      await supabaseAdmin
        .from('workspace_team_member_rates')
        .delete()
        .eq('team_member_id', memberId)
        .eq('workspace_id', scopedWsId);
    } catch (_) {}

    // 4. Cascade delete finances & payouts
    try {
      await supabaseAdmin
        .from('crew_assignments_finance')
        .delete()
        .eq('team_member_id', memberId)
        .eq('workspace_id', scopedWsId);
    } catch (_) {}

    try {
      await supabaseAdmin
        .from('team_event_payouts')
        .delete()
        .eq('member_id', memberId)
        .or(`user_id.eq.${scopedWsId},workspace_id.eq.${scopedWsId}`);
    } catch (_) {}

    // 5. Delete from workspace_members
    try {
      await supabaseAdmin
        .from('workspace_members')
        .delete()
        .eq('id', memberId)
        .eq('workspace_id', scopedWsId);
    } catch (_) {}

    // 6. Delete from fw_team_members
    try {
      await supabaseAdmin
        .from('fw_team_members')
        .delete()
        .eq('id', memberId)
        .eq('user_id', scopedWsId);
    } catch (_) {}

    try {
      invalidateWorkspaceCache(scopedWsId);
    } catch (_) {}

    return NextResponse.json({
      success: true,
      message: 'Team member removed completely across all modules.',
    });
  } catch (err: any) {
    console.error('[workspace_members DELETE Exception]:', err);
    return NextResponse.json({ error: err?.message || 'Failed to delete member' }, { status: 500 });
  }
}
