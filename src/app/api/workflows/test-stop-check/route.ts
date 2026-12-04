import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { checkWorkflowStopGuard } from '@/lib/workflow-stop-guard';

export const runtime = 'nodejs';

/**
 * Safe Dry-Run Verification Endpoint:
 * Lets the user instantly test whether a specific (leadId, workflowId) is BLOCKED by the
 * real pre-flight stop guard — AND checks other workflows in the workspace to confirm
 * non-stopped workflows remain ALLOWED — WITHOUT sending any actual WhatsApp message!
 */
export async function POST(req: NextRequest) {
  try {
    const { leadId, workflowId, workspaceId } = await req.json();

    if (!leadId) {
      return NextResponse.json({ success: false, error: 'leadId is required' }, { status: 400 });
    }

    const { data: lead } = await supabaseAdmin
      .from('leads')
      .select('id, name, phone, workspace_id')
      .eq('id', leadId)
      .maybeSingle();

    const effectiveWs = workspaceId || lead?.workspace_id || null;

    const targetCheck = await checkWorkflowStopGuard(supabaseAdmin, {
      leadId,
      workflowId: workflowId && workflowId !== 'ALL' ? workflowId : undefined,
      phone: lead?.phone || undefined,
      workspaceId: effectiveWs,
    });

    // Also test up to 5 other active workflows in the workspace to prove per-workflow isolation!
    const otherChecks: Array<{ workflowId: string; workflowName: string; blocked: boolean; reason?: string }> = [];
    if (effectiveWs) {
      const { data: otherWfs } = await supabaseAdmin
        .from('whatsapp_custom_workflows')
        .select('id, workflow_name, status')
        .eq('tenant_id', effectiveWs)
        .eq('status', 'Active')
        .limit(6);

      for (const wf of otherWfs || []) {
        if (workflowId && wf.id === workflowId) continue;
        const c = await checkWorkflowStopGuard(supabaseAdmin, {
          leadId,
          workflowId: wf.id,
          phone: lead?.phone || undefined,
          workspaceId: effectiveWs,
        });
        otherChecks.push({
          workflowId: wf.id,
          workflowName: wf.workflow_name || 'Workflow',
          blocked: c.blocked,
          reason: c.reason,
        });
      }
    }

    return NextResponse.json({
      success: true,
      leadName: lead?.name || 'Contact',
      phone: lead?.phone || '',
      targetWorkflowId: workflowId || 'ALL',
      blocked: targetCheck.blocked,
      reason: targetCheck.reason || (targetCheck.blocked ? 'Stopped' : 'Active — messages will send normally'),
      otherWorkflows: otherChecks,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
