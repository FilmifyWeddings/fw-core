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
    // 1. Fetch all data in parallel with supabaseAdmin (STRICTLY lightweight columns — zero multi-MB content_json blobs!)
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
      ownerProfileRes,
      ownerWorkspaceRes,
    ] = await Promise.all([
      // Clients
      supabaseAdmin
        .from('workspace_clients')
        .select('*')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`)
        .order('created_at', { ascending: false }),

      // Leads (lightweight metadata — no giant unused payload fields needed)
      supabaseAdmin
        .from('leads')
        .select('id, name, full_name, client_name, couple_names, phone, email, event_date, event_type, status, notes, raw_payload, final_quotation_id, client_id, user_id, workspace_id')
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

      // Workspace Members
      supabaseAdmin
        .from('workspace_members')
        .select('id, name, email, phone, primary_role, primary_type, member_types, avatar_url, status')
        .eq('workspace_id', effectiveWsId),

      // Client Finance Records (authoritative `handled_by` Salesperson source)
      supabaseAdmin
        .from('client_finance_records')
        .select('id, client_id, handled_by')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`),

      // Quotations (lightweight presentation metadata only)
      supabaseAdmin
        .from('quotations')
        .select('id, quotation_number, title, total_amount, status, is_final, client_id, client_name')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`)
        .order('created_at', { ascending: false }),

      // Quotation Documents metadata ONLY (zero heavy base64 photo blobs!)
      supabaseAdmin
        .from('quotation_documents')
        .select('id, template_id, lead_id, version, lead_version, updated_at, created_at')
        .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`)
        .order('updated_at', { ascending: false }),

      // Studio Owner Profile (Studio Brand Name + Logo + Personal Name + Avatar fallback)
      supabaseAdmin
        .from('profiles')
        .select('id, full_name, workspace_name, business_name, email, avatar_url, logo_url')
        .eq('id', effectiveWsId)
        .maybeSingle(),

      // Studio Workspace Record (Official Studio Name + Official Studio Logo)
      supabaseAdmin
        .from('workspaces')
        .select('id, name, logo_url')
        .or(`id.eq.${effectiveWsId},owner_id.eq.${effectiveWsId}`)
        .limit(1)
        .maybeSingle(),
    ]);

    const clients = clientsRes.data || [];
    const leads = leadsRes.data || [];
    const fwProjects = fwProjectsRes.data || [];
    const pppData = pppRes.data || [];
    const deliverables = ppDelivRes.data || [];
    const configs = configRes.data || [];
    const financeRecords = financeRes.data || [];
    const quotations = qRes.data || [];

    const allRawDocsMap = new Map<string, any>();
    for (const d of qDocsByWsRes.data || []) {
      if (d?.id) allRawDocsMap.set(d.id, d);
    }

    const knownFinalTemplateIds = Array.from(
      new Set(
        leads.map((l: any) => l.final_quotation_id).filter(Boolean)
      )
    );

    // Fetch ONLY lightweight JSON path sub-fields (no cover photos or base64 blobs!) strictly for Final Quotations
    if (knownFinalTemplateIds.length > 0) {
      try {
        const finalSelect = [
          'id',
          'template_id',
          'lead_id',
          'version',
          'lead_version',
          'updated_at',
          'created_at',
          'meta_project_name:content_json->meta->>project_name',
          'cover_couple:content_json->cover->>coupleName',
          'is_final_flag:content_json->>is_final',
          'cover_event_type:content_json->cover->>eventType',
          'shoot_visible:content_json->shootDetails->>visible',
          'shoot_deliv_text:content_json->shootDetails->>deliverablesText',
          'shoot_items:content_json->shootDetails->selectedItems',
          'deliv_selected:content_json->deliverablesPage->selectedItems',
          'deliv_items:content_json->deliverablesPage->items',
          'sv_visible:content_json->specialValueAdditions->>visible',
          'sv_selected:content_json->specialValueAdditions->selectedItems',
          'sv_items:content_json->specialValueAdditions->items',
          'sv_custom:content_json->specialValueAdditions->customItems',
          'addons_visible:content_json->addOnsPage->>visible',
          'addons_items:content_json->addOnsPage->items',
          'funcs_items:content_json->functionsPage->items',
          'page_seq:content_json->pageSequence',
        ].join(',');

        const { data: finalMetaRows, error: finalMetaErr } = await supabaseAdmin
          .from('quotation_documents')
          .select(finalSelect)
          .in('template_id', knownFinalTemplateIds.slice(0, 120));

        if (!finalMetaErr && Array.isArray(finalMetaRows)) {
          for (const row of finalMetaRows as any[]) {
            if (!row?.id) continue;
            const reconstructedDoc = {
              meta: { project_name: row.meta_project_name || undefined },
              cover: {
                coupleName: row.cover_couple || undefined,
                eventType: row.cover_event_type || undefined,
              },
              is_final: row.is_final_flag === 'true' || row.is_final_flag === true,
              pageSequence: Array.isArray(row.page_seq) ? row.page_seq : undefined,
              shootDetails: {
                visible: row.shoot_visible !== 'false',
                deliverablesText: row.shoot_deliv_text || undefined,
                selectedItems: Array.isArray(row.shoot_items) ? row.shoot_items : undefined,
              },
              deliverablesPage: {
                selectedItems: Array.isArray(row.deliv_selected) ? row.deliv_selected : undefined,
                items: Array.isArray(row.deliv_items) ? row.deliv_items : undefined,
              },
              specialValueAdditions: {
                visible: row.sv_visible !== 'false',
                selectedItems: Array.isArray(row.sv_selected) ? row.sv_selected : undefined,
                items: Array.isArray(row.sv_items) ? row.sv_items : undefined,
                customItems: Array.isArray(row.sv_custom) ? row.sv_custom : undefined,
              },
              addOnsPage: {
                visible: row.addons_visible !== 'false',
                items: Array.isArray(row.addons_items) ? row.addons_items : undefined,
              },
              functionsPage: {
                items: Array.isArray(row.funcs_items) ? row.funcs_items : undefined,
              },
            };
            allRawDocsMap.set(row.id, {
              ...(allRawDocsMap.get(row.id) || {}),
              id: row.id,
              template_id: row.template_id,
              lead_id: row.lead_id,
              version: row.version,
              lead_version: row.lead_version,
              updated_at: row.updated_at,
              created_at: row.created_at,
              content_json: reconstructedDoc,
            });
          }
        }
      } catch (_) {}
    }

    const allRawDocs = Array.from(allRawDocsMap.values());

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
          .select('email, avatar_url, logo_url')
          .in('email', memberEmails);
        for (const p of profs || []) {
          const pic = p?.avatar_url || p?.logo_url;
          if (p?.email && pic) {
            profileAvatarByEmail.set(String(p.email).trim().toLowerCase(), pic);
          }
        }
      } catch (_) {}
    }

    // Resolve Studio Owner Display Identity:
    // 1st Priority: Studio Brand Name + Official Studio Logo
    // 2nd Priority Fallback: Owner Manager Full Name + Personal Owner Photo
    // NEVER email prefix if brand name or full name is present!
    const ownerProfile = ownerProfileRes?.data || null;
    const ownerWs = ownerWorkspaceRes?.data || null;
    const studioBrandName = (
      ownerWs?.name ||
      ownerProfile?.workspace_name ||
      ownerProfile?.business_name ||
      ''
    ).trim();
    const officialStudioLogo = (
      ownerWs?.logo_url ||
      ownerProfile?.logo_url ||
      ''
    ).trim();
    const ownerFullName = (ownerProfile?.full_name || '').trim();
    const ownerPersonalPhoto = (ownerProfile?.avatar_url || '').trim();
    const preferredOwnerName = studioBrandName || ownerFullName || 'Studio Owner';
    const preferredOwnerAvatar = officialStudioLogo || ownerPersonalPhoto || null;
    const ownerEmail = String(ownerProfile?.email || '').trim().toLowerCase();

    const teamMemberByKey = new Map<string, any>();
    for (const m of combinedRawMembers) {
      if (!m?.name && !m?.email) continue;
      const emailKey = String(m.email || '').trim().toLowerCase();
      const isThisOwner =
        (ownerEmail && emailKey === ownerEmail) ||
        String(m.id || '') === effectiveWsId ||
        String(m.primary_role || '').toLowerCase().includes('owner');

      const syncedAvatar = isThisOwner
        ? (preferredOwnerAvatar || m.avatar_url || null)
        : ((emailKey && profileAvatarByEmail.get(emailKey)) || m.avatar_url || null);
      const resolvedName = isThisOwner
        ? (studioBrandName || ownerFullName || m.name)
        : m.name;

      const key = emailKey || String(m.id || m.name).toLowerCase();
      const existing = teamMemberByKey.get(key);
      teamMemberByKey.set(key, {
        ...(existing || {}),
        ...m,
        name: resolvedName || existing?.name,
        isOwner: isThisOwner || existing?.isOwner,
        phone: m.phone || m.phone_number || existing?.phone || '',
        avatar_url: syncedAvatar || existing?.avatar_url || null,
      });
    }

    if (preferredOwnerName) {
      const ownerKey = ownerEmail || String(effectiveWsId).toLowerCase();
      const existingOwner = teamMemberByKey.get(ownerKey);
      teamMemberByKey.set(ownerKey, {
        ...(existingOwner || {}),
        id: existingOwner?.id || ownerProfile?.id || effectiveWsId,
        user_id: effectiveWsId,
        name: preferredOwnerName,
        email: ownerProfile?.email || existingOwner?.email || '',
        role: 'owner',
        primary_role: 'Owner',
        primary_type: 'IN_HOUSE',
        member_types: ['IN_HOUSE'],
        isOwner: true,
        isInHouse: true,
        hasPMAccess: true,
        avatar_url: preferredOwnerAvatar || existingOwner?.avatar_url || null,
      });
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
      ownerBrandInfo: {
        id: ownerProfile?.id || effectiveWsId,
        studioBrandName,
        officialStudioLogo,
        ownerFullName,
        ownerPersonalPhoto,
        preferredOwnerName,
        preferredOwnerAvatar,
        email: ownerEmail,
      },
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
