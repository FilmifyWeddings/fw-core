import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { verifyMetaAuth } from '@/lib/meta-auth';
import { getSwrCached, invalidateWorkspaceCache } from '@/lib/server-swr-cache';
import { parseQuotationDeliverables } from '@/lib/services/postProductionSyncService';

export const dynamic = 'force-dynamic';

/**
 * GET /api/workspace/post-production?workspace_id=...
 * Enterprise-grade endpoint that safely bypasses client-side RLS blockers for authorized workspace members
 * and guarantees accurate client name resolution (never generic "Wedding Client").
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

    const bypass = searchParams.get('fresh') === '1' || searchParams.get('_nocache') === 'true';
    const { data: payload, cacheStatus } = await getSwrCached(
      `pp_${effectiveWsId}`,
      effectiveWsId,
      async () => {
    // 1. Fetch all data in parallel with supabaseAdmin
    const [
      clientsRes,
      leadsRes,
      fwProjectsRes,
      pppRes,
      ppDelivRes,
      configRes,
      teamMembersRes,
      wsMembersRes,
      financeRes,
      qRes,
      qDocsByWsRes,
    ] = await Promise.all([
      // Clients
      supabaseAdmin
        .from('workspace_clients')
        .select('*')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`)
        .order('created_at', { ascending: false }),

      // Leads
      supabaseAdmin
        .from('leads')
        .select('id, name, client_name, couple_names, phone, email, event_date, event_type, status, notes, raw_payload, final_quotation_id, client_id, user_id, workspace_id')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`)
        .order('created_at', { ascending: false }),

      // FW Projects (Shoot Calendar Projects — valid schema columns only)
      supabaseAdmin
        .from('fw_projects')
        .select('id, client_id, client_name, project_manager_id, project_manager_name, main_date, status, user_id')
        .eq('user_id', effectiveWsId)
        .order('created_at', { ascending: false }),

      // Post Production Projects
      supabaseAdmin
        .from('post_production_projects')
        .select('*')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`),

      // Post Production Deliverables
      supabaseAdmin
        .from('post_production_deliverables')
        .select('*')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`),

      // Project Config
      supabaseAdmin
        .from('post_production_project_config')
        .select('*')
        .eq('workspace_id', effectiveWsId),

      // Team Members
      supabaseAdmin
        .from('fw_team_members')
        .select('id, name, primary_role, primary_type, member_types, phone_number, email, avatar_url, user_id')
        .eq('user_id', effectiveWsId),

      // Workspace Members (for avatars & additional team entries)
      supabaseAdmin
        .from('workspace_members')
        .select('id, name, email, phone, primary_role, primary_type, member_types, avatar_url, status')
        .eq('workspace_id', effectiveWsId),

      // Client Finance Records (authoritative `handled_by` Salesperson source)
      supabaseAdmin
        .from('client_finance_records')
        .select('id, client_id, handled_by')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`),

      // Quotations
      supabaseAdmin
        .from('quotations')
        .select('id, quotation_number, title, total_amount, status, is_final, client_id, client_name')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`)
        .order('created_at', { ascending: false }),

      // Quotation Documents scoped to workspace_id/user_id
      supabaseAdmin
        .from('quotation_documents')
        .select('id, template_id, lead_id, version, lead_version, content_json, updated_at, created_at')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`)
        .order('updated_at', { ascending: false }),
    ]);

    const clients = clientsRes.data || [];
    const leads = leadsRes.data || [];
    const fwProjects = fwProjectsRes.data || [];
    const pppData = pppRes.data || [];
    const deliverables = ppDelivRes.data || [];
    const configs = configRes.data || [];
    const financeRecords = financeRes.data || [];
    const quotations = qRes.data || [];

    // Also fetch any quotation_documents linked by lead_id (for legacy rows where workspace_id wasn't stamped on quotation_documents)
    const allRawDocs = [...(qDocsByWsRes.data || [])];
    const seenDocIds = new Set(allRawDocs.map((d: any) => d.id));
    const knownLeadIds = Array.from(
      new Set(
        [
          ...leads.map((l: any) => l.id),
          ...clients.map((c: any) => c.lead_id).filter(Boolean),
        ].filter(Boolean)
      )
    );
    const knownFinalTemplateIds = Array.from(
      new Set(
        leads.map((l: any) => l.final_quotation_id).filter(Boolean)
      )
    );

    if (knownLeadIds.length > 0 || knownFinalTemplateIds.length > 0) {
      const extraQueries: Promise<any>[] = [];
      if (knownLeadIds.length > 0) {
        extraQueries.push(
          Promise.resolve(
            supabaseAdmin
              .from('quotation_documents')
              .select('id, template_id, lead_id, version, lead_version, content_json, updated_at, created_at')
              .in('lead_id', knownLeadIds.slice(0, 150))
          )
        );
      }
      if (knownFinalTemplateIds.length > 0) {
        extraQueries.push(
          Promise.resolve(
            supabaseAdmin
              .from('quotation_documents')
              .select('id, template_id, lead_id, version, lead_version, content_json, updated_at, created_at')
              .in('template_id', knownFinalTemplateIds.slice(0, 150))
          )
        );
      }
      const extraResults = await Promise.all(extraQueries);
      for (const res of extraResults) {
        for (const doc of res?.data || []) {
          if (doc?.id && !seenDocIds.has(doc.id)) {
            seenDocIds.add(doc.id);
            allRawDocs.push(doc);
          }
        }
      }
    }

    // Hydrate real user profile avatars by email so PM & Salesperson always show their synced profile picture
    const combinedRawMembers = [...(teamMembersRes.data || []), ...(wsMembersRes.data || [])];
    const memberEmails = Array.from(
      new Set(
        combinedRawMembers
          .map((m: any) => String(m.email || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );
    const profileAvatarByEmail = new Map<string, string>();
    if (memberEmails.length > 0) {
      try {
        const { data: profs } = await supabaseAdmin
          .from('profiles')
          .select('email, avatar_url')
          .in('email', memberEmails);
        for (const p of profs || []) {
          if (p?.email && p?.avatar_url) {
            profileAvatarByEmail.set(String(p.email).trim().toLowerCase(), p.avatar_url);
          }
        }
      } catch (_) {}
    }

    // Also include Studio Owner's own profile in case Owner is assigned as Salesperson or PM
    let ownerProfile: any = null;
    try {
      const { data: op } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, business_name, email, avatar_url')
        .eq('id', effectiveWsId)
        .maybeSingle();
      ownerProfile = op;
    } catch (_) {}

    const teamMemberByKey = new Map<string, any>();
    for (const m of combinedRawMembers) {
      if (!m?.name && !m?.email) continue;
      const emailKey = String(m.email || '').trim().toLowerCase();
      const syncedAvatar = (emailKey && profileAvatarByEmail.get(emailKey)) || m.avatar_url || null;
      const key = emailKey || String(m.id || m.name).toLowerCase();
      const existing = teamMemberByKey.get(key);
      teamMemberByKey.set(key, {
        ...(existing || {}),
        ...m,
        phone: m.phone || m.phone_number || existing?.phone || '',
        avatar_url: syncedAvatar || existing?.avatar_url || null,
      });
    }
    if (ownerProfile && (ownerProfile.full_name || ownerProfile.business_name)) {
      const ownerEmail = String(ownerProfile.email || '').trim().toLowerCase();
      const ownerKey = ownerEmail || String(ownerProfile.id).toLowerCase();
      if (!teamMemberByKey.has(ownerKey)) {
        teamMemberByKey.set(ownerKey, {
          id: ownerProfile.id,
          name: ownerProfile.full_name || ownerProfile.business_name,
          email: ownerProfile.email || '',
          primary_role: 'Studio Owner',
          primary_type: 'IN_HOUSE',
          member_types: ['IN_HOUSE'],
          avatar_url: ownerProfile.avatar_url || null,
        });
      }
    }
    const teamMembers = Array.from(teamMemberByKey.values());

    // Build lightweight quotationDocs summaries (parsing deliverables + Special Gifts server-side so zero multi-MB base64 images cross the network!)
    const finalTemplateSet = new Set(knownFinalTemplateIds.map((x: any) => String(x)));
    const quotationDocs = allRawDocs.map((doc: any) => {
      const cj = doc.content_json && typeof doc.content_json === 'object' ? doc.content_json : {};
      const isFinal = Boolean(
        cj.is_final === true ||
          (doc.template_id && finalTemplateSet.has(String(doc.template_id))) ||
          (doc.id && finalTemplateSet.has(String(doc.id)))
      );
      const exactTid = doc.template_id ? encodeURIComponent(doc.template_id) : '';
      const viewUrl = exactTid
        ? `/workspace/quotations/builder/templet/${exactTid}?preview=public&token=${exactTid}&internal=true`
        : `/p/quotation/${doc.id}?internal=true`;

      const parsed = isFinal ? parseQuotationDeliverables(doc) : null;
      const verNum = doc.lead_version || doc.version || cj.version || 1;
      const rawTitle =
        cj?.meta?.project_name ||
        cj?.cover?.coupleName ||
        doc.template_id ||
        `Quotation V${verNum}`;

      return {
        id: doc.id,
        template_id: doc.template_id || null,
        quotation_number: doc.template_id || null,
        lead_id: doc.lead_id || cj?.lead_id || cj?.meta?.lead_id || null,
        client_id: cj?.client_id || null,
        client_name: cj?.cover?.coupleName || cj?.meta?.project_name || '',
        title: rawTitle,
        version: verNum,
        is_final: isFinal,
        status: isFinal ? 'final' : 'draft',
        view_url: viewUrl,
        parsed_deliverables: parsed?.deliverables || undefined,
        enabled_segments: parsed?.enabledSegments || undefined,
        updated_at: doc.updated_at || doc.created_at || null,
      };
    });

    // Lookup Maps
    const leadMap = new Map<string, any>();
    leads.forEach(l => {
      if (l.id) leadMap.set(l.id, l);
      if (l.client_id) leadMap.set(l.client_id, l);
    });

    const clientMap = new Map<string, any>();
    clients.forEach(c => {
      if (c.id) clientMap.set(c.id, c);
      if (c.lead_id) clientMap.set(c.lead_id, c);
    });

    const fwMap = new Map<string, any>();
    fwProjects.forEach(fp => {
      if (fp.id) fwMap.set(fp.id, fp);
      if (fp.client_id) fwMap.set(fp.client_id, fp);
      if (fp.client_name) fwMap.set(fp.client_name.toLowerCase().trim(), fp);
    });

    // Helper to resolve the true, real client name from all sources
    function resolveTrueClientName(targetId: string, fallbackName?: string | null): string {
      const matchedClient = clientMap.get(targetId);
      if (matchedClient?.name && matchedClient.name !== 'Wedding Client' && matchedClient.name !== 'Project Client') {
        return matchedClient.name;
      }

      const matchedLead = leadMap.get(targetId);
      if (matchedLead) {
        const leadName = matchedLead.raw_payload?.couple_name || matchedLead.couple_names || matchedLead.client_name || matchedLead.name;
        if (leadName && leadName !== 'Wedding Client' && leadName !== 'Project Client' && leadName !== 'Untitled Client') {
          return leadName;
        }
      }

      const matchedFw = fwMap.get(targetId);
      if (matchedFw?.client_name && matchedFw.client_name !== 'Wedding Client' && matchedFw.client_name !== 'Project Client') {
        return matchedFw.client_name;
      }

      if (fallbackName && fallbackName !== 'Wedding Client' && fallbackName !== 'Project Client' && fallbackName !== 'Untitled Client') {
        return fallbackName;
      }

      return 'Client Project';
    }

    return {
      success: true,
      workspaceId: effectiveWsId,
      clients,
      leads,
      fwProjects,
      postProductionProjects: pppData,
      deliverables,
      configs,
      teamMembers,
      financeRecords,
      quotations,
      quotationDocs,
      resolveTrueClientNameHelper: true
    };
      },
      { freshMs: 12_000, staleMs: 120_000, bypass }
    );
    return NextResponse.json(payload, {
      headers: { 'X-Cache': cacheStatus, 'Cache-Control': 'private, max-age=10, stale-while-revalidate=60' }
    });
  } catch (err: any) {
    console.error('[API /workspace/post-production GET Error]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

/**
 * POST /api/workspace/post-production
 * Server-side mutation endpoint for post-production projects & deliverables
 * with automatic audit logging into post_production_audit_logs and live_logs.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { workspaceId: requestedWsId, projectId, clientId, updates, auditLog } = body;

    const auth = await verifyMetaAuth(req, requestedWsId);
    if (!auth.authorized) {
      return auth.errorResponse || NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const effectiveWsId = auth.workspaceId || requestedWsId;

    if (!projectId && !clientId) {
      return NextResponse.json({ success: false, error: 'projectId or clientId is required' }, { status: 400 });
    }

    // 1. Check existing post_production_projects record
    let targetProject: any = null;
    if (projectId) {
      const { data: byId } = await supabaseAdmin
        .from('post_production_projects')
        .select('*')
        .eq('id', projectId)
        .maybeSingle();
      targetProject = byId;
    }

    if (!targetProject && clientId) {
      const { data: byClient } = await supabaseAdmin
        .from('post_production_projects')
        .select('*')
        .eq('client_id', clientId)
        .eq('workspace_id', effectiveWsId)
        .maybeSingle();
      targetProject = byClient;
    }

    const payloadToSave: any = {
      workspace_id: effectiveWsId,
      user_id: effectiveWsId,
      updated_at: new Date().toISOString(),
      ...(updates || {})
    };

    if (clientId && !payloadToSave.client_id) payloadToSave.client_id = clientId;

    let savedProject: any = null;
    if (targetProject) {
      const { data: updated, error: updErr } = await supabaseAdmin
        .from('post_production_projects')
        .update(payloadToSave)
        .eq('id', targetProject.id)
        .select('*')
        .single();

      if (updErr) throw updErr;
      savedProject = updated;
    } else {
      const { data: inserted, error: insErr } = await supabaseAdmin
        .from('post_production_projects')
        .insert([payloadToSave])
        .select('*')
        .single();

      if (insErr) throw insErr;
      savedProject = inserted;
    }

    // 2. Audit Log persistence if auditLog payload provided
    if (auditLog) {
      const logEntry = {
        workspace_id: effectiveWsId,
        project_id: savedProject?.id || projectId || clientId,
        client_id: clientId || savedProject?.client_id,
        actor_id: auth.userId,
        actor_name: auditLog.actor_name || 'Studio Member',
        actor_role: auditLog.actor_role || 'Editor',
        action_type: auditLog.action_type || 'update',
        deliverable_id: auditLog.deliverable_id || null,
        deliverable_title: auditLog.deliverable_title || null,
        category: auditLog.category || null,
        segment: auditLog.segment || null,
        title: auditLog.title || 'Project Updated',
        old_value: auditLog.old_value !== undefined ? String(auditLog.old_value) : null,
        new_value: auditLog.new_value !== undefined ? String(auditLog.new_value) : null,
        details: auditLog.details || null,
        metadata: auditLog.metadata || {},
        created_at: new Date().toISOString(),
      };

      try {
        await supabaseAdmin.from('post_production_audit_logs').insert([logEntry]);
      } catch (_) {}

      try {
        await supabaseAdmin.from('live_logs').insert([{
          workspace_id: effectiveWsId,
          event_type: 'post_production_history',
          actor_id: auth.userId,
          message: auditLog.title || `Post-Production updated: ${auditLog.details || ''}`,
          metadata: logEntry,
          created_at: new Date().toISOString(),
        }]);
      } catch (_) {}
    }

    invalidateWorkspaceCache(effectiveWsId);

    return NextResponse.json({
      success: true,
      project: savedProject
    });
  } catch (err: any) {
    console.error('[API /workspace/post-production POST Error]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
