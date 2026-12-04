import type { SupabaseClient } from '@supabase/supabase-js';

export interface StoppedWorkflowEntry {
  workflow_id: string;
  workflow_name: string;
  stopped_at: string;
}

/**
 * Pure helper: returns the normalized list of stopped workflow IDs for a lead's raw_payload.
 */
export function getStoppedWorkflowIds(rawPayload: any): string[] {
  const ids = new Set<string>();
  if (!rawPayload || typeof rawPayload !== 'object') return [];
  if (Array.isArray(rawPayload.stopped_workflow_ids)) {
    for (const id of rawPayload.stopped_workflow_ids) {
      const s = String(id || '').trim();
      if (s) ids.add(s);
    }
  }
  if (rawPayload.stopped_workflows && typeof rawPayload.stopped_workflows === 'object') {
    for (const key of Object.keys(rawPayload.stopped_workflows)) {
      const s = String(key || '').trim();
      if (s) ids.add(s);
    }
  }
  return Array.from(ids);
}

/**
 * Pure helper: returns true if a specific workflowId (or global flow when workflowId is absent)
 * is stopped on the given lead raw_payload.
 *
 * CRITICAL PER-WORKFLOW ISOLATION:
 * - If `stopped_workflow_ids` has entries (per-workflow stops), ONLY workflows inside that list
 *   are blocked — other active workflows on the same lead continue running normally!
 * - Legacy global stop (`stop_followup === true` or `workflow_status === 'stopped'`) blocks
 *   only when `stopped_workflow_ids` is empty (meaning user triggered a global "Stop All").
 */
export function isWorkflowIdStoppedInPayload(rawPayload: any, workflowId?: string | null): boolean {
  if (!rawPayload || typeof rawPayload !== 'object') return false;
  const stoppedIds = getStoppedWorkflowIds(rawPayload);

  if (workflowId) {
    if (stoppedIds.includes(workflowId)) return true;
    // If lead has explicit per-workflow stops ONLY (and not a global stop-all flag), allow non-stopped workflows!
    if (rawPayload.stop_all_workflows === true) return true;
    if (stoppedIds.length === 0 && (rawPayload.stop_followup === true || rawPayload.workflow_status === 'stopped')) {
      return true;
    }
    return false;
  }

  // No workflowId provided: block only if globally stopped
  return (
    rawPayload.stop_all_workflows === true ||
    rawPayload.stop_followup === true ||
    rawPayload.workflow_status === 'stopped'
  );
}

/**
 * Authoritative Pre-Flight Stop Check for ALL WhatsApp dispatchers (Next.js queue-processor,
 * baileys-serverless, and test endpoint).
 *
 * Resolves `lead_id` and `workflow_id` from `whatsapp_workflow_logs` when missing in queue payload!
 */
export async function checkWorkflowStopGuard(
  supabaseAdmin: SupabaseClient,
  params: {
    workflowLogId?: string | null;
    leadId?: string | null;
    workflowId?: string | null;
    phone?: string | null;
    workspaceId?: string | null;
  }
): Promise<{ blocked: boolean; reason?: string; resolvedLeadId?: string; resolvedWorkflowId?: string }> {
  let effectiveLeadId = params.leadId || undefined;
  let effectiveWorkflowId = params.workflowId || undefined;

  // 1. Check whatsapp_workflow_logs & resolve lead_id / workflow_id even if queue payload omitted them
  if (params.workflowLogId) {
    const { data: wfLog, error: wfLogErr } = await supabaseAdmin
      .from('whatsapp_workflow_logs')
      .select('id, lead_id, workflow_id, status, error_message')
      .eq('id', params.workflowLogId)
      .maybeSingle();

    if (!wfLogErr) {
      if (!wfLog) {
        return { blocked: true, reason: 'Workflow log deleted' };
      }
      if (!effectiveLeadId && wfLog.lead_id) effectiveLeadId = wfLog.lead_id;
      if (!effectiveWorkflowId && wfLog.workflow_id) effectiveWorkflowId = wfLog.workflow_id;

      if (['sent', 'delivered', 'read'].includes(wfLog.status)) {
        return {
          blocked: true,
          reason: `Workflow log already ${wfLog.status}`,
          resolvedLeadId: effectiveLeadId,
          resolvedWorkflowId: effectiveWorkflowId,
        };
      }
      if (
        wfLog.status === 'stopped' ||
        wfLog.status === 'cancelled' ||
        wfLog.error_message === 'STOPPED' ||
        wfLog.error_message === 'Cancelled by user stop action.'
      ) {
        return {
          blocked: true,
          reason: 'Workflow step is marked STOPPED',
          resolvedLeadId: effectiveLeadId,
          resolvedWorkflowId: effectiveWorkflowId,
        };
      }
    }
  }

  // 2. Check parent workflow status
  if (effectiveWorkflowId) {
    const { data: wfObj } = await supabaseAdmin
      .from('whatsapp_custom_workflows')
      .select('id, status')
      .eq('id', effectiveWorkflowId)
      .maybeSingle();
    if (wfObj && ['inactive', 'stopped', 'paused'].includes(String(wfObj.status || '').toLowerCase())) {
      return {
        blocked: true,
        reason: `Parent workflow is ${wfObj.status}`,
        resolvedLeadId: effectiveLeadId,
        resolvedWorkflowId: effectiveWorkflowId,
      };
    }
  }

  // 3. Check target lead per-workflow stop state
  if (effectiveLeadId) {
    const { data: leadRow, error: leadErr } = await supabaseAdmin
      .from('leads')
      .select('id, phone, raw_payload')
      .eq('id', effectiveLeadId)
      .maybeSingle();

    if (!leadErr && !leadRow) {
      return {
        blocked: true,
        reason: 'Lead was deleted from CRM',
        resolvedLeadId: effectiveLeadId,
        resolvedWorkflowId: effectiveWorkflowId,
      };
    }

    if (leadRow && isWorkflowIdStoppedInPayload(leadRow.raw_payload, effectiveWorkflowId)) {
      return {
        blocked: true,
        reason: effectiveWorkflowId
          ? `Workflow ${effectiveWorkflowId} is STOPPED for this lead`
          : 'All workflows are STOPPED for this lead',
        resolvedLeadId: effectiveLeadId,
        resolvedWorkflowId: effectiveWorkflowId,
      };
    }

    if (effectiveWorkflowId) {
      // Check workflow_executions STOPPED status
      try {
        const { data: execRow } = await supabaseAdmin
          .from('workflow_executions')
          .select('id, status')
          .eq('lead_id', effectiveLeadId)
          .eq('workflow_id', effectiveWorkflowId)
          .maybeSingle();
        if (execRow && String(execRow.status || '').toUpperCase() === 'STOPPED') {
          return {
            blocked: true,
            reason: `Workflow execution ${effectiveWorkflowId} is STOPPED`,
            resolvedLeadId: effectiveLeadId,
            resolvedWorkflowId: effectiveWorkflowId,
          };
        }
      } catch (_) {}
    }
  }

  // 4. Phone-level per-workflow stop check (protects against duplicate lead rows for the same contact!)
  const cleanDigits = String(params.phone || '').replace(/@.*/, '').replace(/\D/g, '');
  const last10 = cleanDigits.slice(-10);
  if (last10.length === 10 && effectiveWorkflowId) {
    try {
      let phoneQuery = supabaseAdmin
        .from('leads')
        .select('id, raw_payload')
        .ilike('phone', `%${last10}%`)
        .limit(10);
      if (params.workspaceId) {
        phoneQuery = phoneQuery.eq('workspace_id', params.workspaceId);
      }
      const { data: matchingLeads } = await phoneQuery;
      for (const ml of matchingLeads || []) {
        if (isWorkflowIdStoppedInPayload(ml.raw_payload, effectiveWorkflowId)) {
          return {
            blocked: true,
            reason: `Contact phone (${last10}) has workflow ${effectiveWorkflowId} STOPPED`,
            resolvedLeadId: effectiveLeadId || ml.id,
            resolvedWorkflowId: effectiveWorkflowId,
          };
        }
      }
    } catch (_) {}
  }

  return {
    blocked: false,
    resolvedLeadId: effectiveLeadId,
    resolvedWorkflowId: effectiveWorkflowId,
  };
}
