import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getStoppedWorkflowIds } from '@/lib/workflow-stop-guard';

export const runtime = 'nodejs';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get('workspace_id') || searchParams.get('tenant_id') || '';
    const workflowFilter = (searchParams.get('workflow_id') || '').trim();
    const search = (searchParams.get('search') || '').trim().toLowerCase();

    if (!workspaceId) {
      return NextResponse.json({ success: false, error: 'workspace_id is required' }, { status: 400 });
    }

    // 1. Fetch all workflows, stopped workflow logs, and leads for this workspace in parallel
    const [wfRes, stoppedLogsRes, leadsRes] = await Promise.all([
      supabaseAdmin
        .from('whatsapp_custom_workflows')
        .select('id, workflow_name, status, target_group_id')
        .eq('tenant_id', workspaceId)
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('whatsapp_workflow_logs')
        .select('id, lead_id, workflow_id, status, error_message, updated_at')
        .eq('tenant_id', workspaceId)
        .or('error_message.eq.STOPPED,status.eq.stopped')
        .order('updated_at', { ascending: false })
        .limit(2000),
      supabaseAdmin
        .from('leads')
        .select('id, name, phone, mobile, whatsapp_group_id, raw_payload, updated_at')
        .eq('workspace_id', workspaceId)
        .order('updated_at', { ascending: false })
        .limit(3000),
    ]);

    const workflows = wfRes.data || [];
    const wfNameById = new Map<string, string>(
      workflows.map((w: any) => [w.id, w.workflow_name || 'Unnamed Workflow'])
    );
    const leads = leadsRes.data || [];
    const leadById = new Map<string, any>(leads.map((l: any) => [l.id, l]));

    // 2. Collect unique (leadId :: workflowId) stopped entries from BOTH lead.raw_payload AND whatsapp_workflow_logs
    const entriesMap = new Map<
      string,
      {
        leadId: string;
        name: string;
        phone: string;
        workflowId: string;
        workflowName: string;
        stoppedAt: string | null;
        source: 'lead_flag' | 'workflow_log';
      }
    >();

    for (const lead of leads) {
      const rp = lead.raw_payload || {};
      const stoppedIds = getStoppedWorkflowIds(rp);
      const phone = lead.phone || lead.mobile || rp.phone || rp.mobile || '';
      const name = lead.name || rp.name || rp.client_name || 'Unnamed Contact';

      for (const wfId of stoppedIds) {
        const meta = rp.stopped_workflows?.[wfId];
        const key = `${lead.id}::${wfId}`;
        entriesMap.set(key, {
          leadId: lead.id,
          name,
          phone,
          workflowId: wfId,
          workflowName: meta?.workflow_name || wfNameById.get(wfId) || 'Workflow',
          stoppedAt: meta?.stopped_at || rp.followup_stopped_at || lead.updated_at || null,
          source: 'lead_flag',
        });
      }

      // Legacy global stop with no specific stopped_workflow_ids
      if (stoppedIds.length === 0 && (rp.stop_all_workflows === true || rp.stop_followup === true || rp.workflow_status === 'stopped')) {
        const key = `${lead.id}::ALL`;
        entriesMap.set(key, {
          leadId: lead.id,
          name,
          phone,
          workflowId: 'ALL',
          workflowName: 'All Workflows (Global Stop)',
          stoppedAt: rp.followup_stopped_at || lead.updated_at || null,
          source: 'lead_flag',
        });
      }
    }

    for (const log of stoppedLogsRes.data || []) {
      if (!log.lead_id || !log.workflow_id) continue;
      const key = `${log.lead_id}::${log.workflow_id}`;
      if (entriesMap.has(key)) continue;
      const lead = leadById.get(log.lead_id);
      if (!lead) continue;
      const rp = lead.raw_payload || {};
      // Skip if explicitly resumed later (workflow_status === 'active' and not in stopped_workflow_ids)
      const stoppedIds = getStoppedWorkflowIds(rp);
      if (rp.workflow_status === 'active' && !stoppedIds.includes(log.workflow_id)) continue;

      entriesMap.set(key, {
        leadId: lead.id,
        name: lead.name || rp.name || 'Unnamed Contact',
        phone: lead.phone || lead.mobile || rp.phone || '',
        workflowId: log.workflow_id,
        workflowName: wfNameById.get(log.workflow_id) || 'Workflow',
        stoppedAt: log.updated_at || null,
        source: 'workflow_log',
      });
    }

    let items = Array.from(entriesMap.values());

    // Apply workflow filter
    if (workflowFilter && workflowFilter !== 'all') {
      items = items.filter((item) => item.workflowId === workflowFilter);
    }

    // Apply search filter
    if (search) {
      items = items.filter(
        (item) =>
          item.name.toLowerCase().includes(search) ||
          item.phone.toLowerCase().includes(search) ||
          item.workflowName.toLowerCase().includes(search)
      );
    }

    // Sort newest stopped first
    items.sort((a, b) => {
      const ta = a.stoppedAt ? new Date(a.stoppedAt).getTime() : 0;
      const tb = b.stoppedAt ? new Date(b.stoppedAt).getTime() : 0;
      return tb - ta;
    });

    const uniqueContacts = new Set(items.map((i) => i.leadId)).size;
    const uniqueWorkflows = new Set(items.map((i) => i.workflowId)).size;

    return NextResponse.json({
      success: true,
      items,
      workflows: workflows.map((w: any) => ({
        id: w.id,
        workflow_name: w.workflow_name || 'Unnamed Workflow',
        status: w.status || 'Active',
      })),
      summary: {
        totalStoppedEntries: items.length,
        uniqueStoppedContacts: uniqueContacts,
        workflowsAffected: uniqueWorkflows,
      },
    });
  } catch (err: any) {
    console.error('[GET /api/workflows/stopped error]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
