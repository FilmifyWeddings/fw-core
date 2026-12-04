import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getStoppedWorkflowIds } from '@/lib/workflow-stop-guard';

export async function POST(req: NextRequest) {
  try {
    const { leadId, workflowId, workflowName: providedWorkflowName, workspaceId } = await req.json();

    if (!leadId) {
      return NextResponse.json({ error: 'Missing required parameter: leadId' }, { status: 400 });
    }

    const tenantId = workspaceId || req.nextUrl.searchParams.get('workspace_id');
    const now = new Date().toISOString();

    // 1. Fetch lead details & workflow name (if stopping a specific workflow)
    const [{ data: leadData }, { data: wfData }] = await Promise.all([
      supabaseAdmin
        .from('leads')
        .select('id, name, phone, mobile, raw_payload, workspace_id, user_id, whatsapp_group_id')
        .eq('id', leadId)
        .maybeSingle(),
      workflowId
        ? supabaseAdmin
            .from('whatsapp_custom_workflows')
            .select('id, workflow_name')
            .eq('id', workflowId)
            .maybeSingle()
        : Promise.resolve({ data: null } as any),
    ]);

    const effectiveTenant = tenantId || leadData?.workspace_id || leadData?.user_id;
    const rawPhone = leadData?.phone || leadData?.mobile || leadData?.raw_payload?.phone || leadData?.raw_payload?.mobile || '';
    const cleanDigits = String(rawPhone).replace(/\D/g, '');
    const last10Phone = cleanDigits.slice(-10);
    const resolvedWorkflowName = wfData?.workflow_name || providedWorkflowName || (workflowId ? 'Follow-up Workflow' : 'All Workflows');

    // 2. Persist PER-WORKFLOW stop state on lead.raw_payload (additive & non-destructive!)
    // CRITICAL: When stopping a specific workflowId, DO NOT overwrite whatsapp_group_id or set global
    // stop_followup=true so other active workflows on the same contact continue running unaffected!
    if (leadData) {
      const existingPayload = (leadData.raw_payload && typeof leadData.raw_payload === 'object')
        ? { ...leadData.raw_payload }
        : {};
      const existingStoppedMap = (existingPayload.stopped_workflows && typeof existingPayload.stopped_workflows === 'object')
        ? { ...existingPayload.stopped_workflows }
        : {};
      const stoppedIdsSet = new Set<string>(getStoppedWorkflowIds(existingPayload));

      if (workflowId) {
        stoppedIdsSet.add(workflowId);
        existingStoppedMap[workflowId] = {
          workflow_id: workflowId,
          workflow_name: resolvedWorkflowName,
          stopped_at: now,
        };
        const updatedPayload: Record<string, any> = {
          ...existingPayload,
          stopped_workflows: existingStoppedMap,
          stopped_workflow_ids: Array.from(stoppedIdsSet),
          followup_stopped_at: now,
        };
        // Clear any legacy global stop flag so per-workflow isolation takes precedence
        if (updatedPayload.stop_all_workflows !== true) {
          updatedPayload.stop_followup = false;
          if (updatedPayload.workflow_status === 'stopped') {
            updatedPayload.workflow_status = 'partial_stopped';
          }
        }
        await supabaseAdmin
          .from('leads')
          .update({
            raw_payload: updatedPayload,
            updated_at: now,
          })
          .eq('id', leadId);
      } else {
        // Global Stop All Workflows for this lead
        await supabaseAdmin
          .from('leads')
          .update({
            raw_payload: {
              ...existingPayload,
              stop_all_workflows: true,
              stop_followup: true,
              workflow_status: 'stopped',
              skip_auto_trigger: true,
              followup_stopped_at: now,
            },
            updated_at: now,
          })
          .eq('id', leadId);
      }
    }

    // 3. Fetch all pending/active workflow logs for this lead (scoped strictly to workflowId when provided!)
    let logsQuery = supabaseAdmin
      .from('whatsapp_workflow_logs')
      .select('id, step_index, workflow_id, status')
      .eq('lead_id', leadId)
      .in('status', ['pending', 'queued', 'scheduled', 'processing', 'retrying']);

    if (workflowId) {
      logsQuery = logsQuery.eq('workflow_id', workflowId);
    }

    const { data: logs } = await logsQuery;
    const stoppedLogIds = new Set((logs || []).map((l: any) => l.id));

    // Also collect ALL log IDs for (leadId, workflowId) — even if already pending/failed — so queue purge catches 100% of them
    let allMatchingLogsQuery = supabaseAdmin
      .from('whatsapp_workflow_logs')
      .select('id')
      .eq('lead_id', leadId);
    if (workflowId) {
      allMatchingLogsQuery = allMatchingLogsQuery.eq('workflow_id', workflowId);
    }
    const { data: allMatchingLogs } = await allMatchingLogsQuery;
    for (const l of allMatchingLogs || []) {
      stoppedLogIds.add(l.id);
    }

    // 4. Mark whatsapp_workflow_logs as STOPPED using Postgres CHECK-constraint-safe status='failed' + error_message='STOPPED'
    // (CRITICAL ROOT CAUSE FIX: status='stopped' was silently rejected by DB CHECK constraint!)
    let logsUpdateQuery = supabaseAdmin
      .from('whatsapp_workflow_logs')
      .update({
        status: 'failed',
        error_message: 'STOPPED',
        updated_at: now,
      })
      .eq('lead_id', leadId)
      .in('status', ['pending', 'queued', 'scheduled', 'processing', 'retrying']);

    if (workflowId) {
      logsUpdateQuery = logsUpdateQuery.eq('workflow_id', workflowId);
    }
    const { error: logUpdErr } = await logsUpdateQuery;
    if (logUpdErr) {
      console.error('[stop API] whatsapp_workflow_logs update error:', logUpdErr.message);
    }

    // 5. Mark workflow_executions & workflow_execution_steps as STOPPED (scoped to workflowId when provided)
    try {
      let weq = supabaseAdmin
        .from('workflow_executions')
        .update({ status: 'STOPPED', updated_at: now })
        .eq('lead_id', leadId);
      if (workflowId) weq = weq.eq('workflow_id', workflowId);
      await weq;

      let wesq = supabaseAdmin
        .from('workflow_execution_steps')
        .update({ status: 'STOPPED', error_message: 'STOPPED', updated_at: now })
        .eq('lead_id', leadId)
        .in('status', ['PENDING', 'pending', 'running', 'SCHEDULED', 'scheduled']);
      if (workflowId) wesq = wesq.eq('workflow_id', workflowId);
      await wesq;
    } catch (_) {}

    // 6. Mark workflow_runs as cancelled (ONLY when workflowId is provided or global stop)
    try {
      if (workflowId) {
        await supabaseAdmin
          .from('workflow_runs')
          .update({ status: 'cancelled', updated_at: now })
          .eq('workflow_id', workflowId)
          .eq('lead_id', leadId)
          .in('status', ['running', 'pending', 'scheduled']);
      }
    } catch (_) {}

    // 7. Mark any pending whatsapp_automation_logs as stopped (global stop only)
    if (!workflowId) {
      try {
        await supabaseAdmin
          .from('whatsapp_automation_logs')
          .update({ status: 'stopped', updated_at: now })
          .eq('lead_id', leadId)
          .eq('status', 'pending');
      } catch (_) {}
    }

    // 8. CANCEL / PURGE matching pending/processing actions in baileys_action_queue
    // CRITICAL PER-WORKFLOW ISOLATION:
    // - If workflowId IS provided: cancel ONLY queue items belonging to THAT workflow (via stoppedLogIds OR payload.workflowId === workflowId)!
    //   NEVER cancel queue items belonging to other active workflows for the same lead!
    // - If workflowId is NOT provided: cancel all pending items for this lead/phone.
    let cancelledQueueCount = 0;
    try {
      const queueItems: any[] = [];
      for (let from = 0; ; from += 1000) {
        const { data: page } = await supabaseAdmin
          .from('baileys_action_queue')
          .select('id, payload')
          .in('status', ['pending', 'processing'])
          .range(from, from + 999);
        if (!page || page.length === 0) break;
        queueItems.push(...page);
        if (page.length < 1000) break;
      }

      const queueIdsToCancel: string[] = [];

      for (const item of queueItems) {
        const payload = item.payload || {};
        const itemWfLogId = payload.workflowLogId || payload.logId;
        const itemWfId = payload.workflowId || payload.workflow_id;
        const matchesLog = Boolean(itemWfLogId && stoppedLogIds.has(itemWfLogId));
        const matchesLead =
          payload.leadId === leadId ||
          payload.lead_id === leadId ||
          payload.variables?.id === leadId ||
          payload.variables?.lead_id === leadId;

        let matchesPhone = false;
        if (cleanDigits && cleanDigits.length >= 8) {
          const toStr = String(payload.to || payload.recipient || payload.phone || '');
          if (toStr.includes(cleanDigits) || (last10Phone.length >= 8 && toStr.includes(last10Phone))) {
            matchesPhone = true;
          }
        }

        if (workflowId) {
          const matchesThisWorkflow = Boolean(itemWfId && itemWfId === workflowId);
          if (matchesLog || (matchesThisWorkflow && (matchesLead || matchesPhone))) {
            queueIdsToCancel.push(item.id);
          }
        } else {
          if (matchesLog || matchesLead || matchesPhone) {
            queueIdsToCancel.push(item.id);
          }
        }
      }

      if (queueIdsToCancel.length > 0) {
        cancelledQueueCount = queueIdsToCancel.length;
        const { error: cancelErr } = await supabaseAdmin
          .from('baileys_action_queue')
          .update({
            status: 'cancelled',
            error_message: `STOPPED: ${resolvedWorkflowName}`,
            processed_at: now,
          })
          .in('id', queueIdsToCancel);

        if (cancelErr) {
          console.warn('[stop API] Update to cancelled rejected by DB constraint; deleting queue items:', cancelErr.message);
          await supabaseAdmin
            .from('baileys_action_queue')
            .delete()
            .in('id', queueIdsToCancel);
        }
      }
    } catch (qErr) {
      console.warn('[stop API] baileys_action_queue purge notice:', qErr);
    }

    // 9. Audit log in live_logs
    try {
      await supabaseAdmin.from('live_logs').insert({
        workspace_id: effectiveTenant,
        lead_id: leadId,
        event_type: 'workflow_stopped',
        message: `⛔ Workflow "${resolvedWorkflowName}" stopped for ${leadData?.name || cleanDigits || leadId}. Cancelled ${logs?.length || 0} scheduled step(s) and ${cancelledQueueCount} queued message(s).`,
        metadata: {
          workflow_id: workflowId || null,
          workflow_name: resolvedWorkflowName,
          phone: cleanDigits,
          stopped_steps: logs?.length || 0,
          cancelled_queue_actions: cancelledQueueCount,
          stopped_at: now,
        },
      });
    } catch (_) {}

    return NextResponse.json({
      success: true,
      workflowId: workflowId || null,
      workflowName: resolvedWorkflowName,
      stoppedSteps: logs?.length || 0,
      cancelledQueueActions: cancelledQueueCount,
      message: `⛔ "${resolvedWorkflowName}" stopped. Cancelled ${logs?.length || 0} pending step(s) and purged ${cancelledQueueCount} queued message(s).`,
    });
  } catch (err: any) {
    console.error('[stop API error]:', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
