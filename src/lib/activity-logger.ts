import { supabaseAdmin } from './supabase';

export interface ActivityLogEntry {
  workspace_id: string;
  user_id?: string;
  user_name?: string;
  user_email?: string;
  user_role?: string;
  member_id?: string;
  module: 'LEADS' | 'TEAM_MANAGER' | 'QUOTATIONS' | 'FINANCE' | 'TEAM' | 'SETTINGS' | 'ATTENDANCE';
  action: string;
  description: string;
  details?: Record<string, any>;
  created_at?: string;
}

/**
 * Strips heavy/oversized fields from log details so every row stays ultra-compact (~200-400 bytes in Supabase).
 */
function compactLogDetails(details?: Record<string, any>, memberId?: string): Record<string, any> {
  const out: Record<string, any> = {};
  if (memberId) out.member_id = String(memberId);
  if (!details || typeof details !== 'object') return out;
  for (const [k, v] of Object.entries(details)) {
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'string') out[k] = v.slice(0, 180);
    else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

/**
 * Log a workspace activity with compact audit metadata (Timestamp, Member, Action, Details).
 * Resilient multi-tier persistence (SQL Table + Settings Fallback).
 */
export async function logWorkspaceActivity(entry: ActivityLogEntry): Promise<void> {
  try {
    const timestamp = entry.created_at || new Date().toISOString();
    const compactDetails = compactLogDetails(entry.details, entry.member_id || entry.details?.member_id);
    const payload = {
      workspace_id: entry.workspace_id,
      user_id: entry.user_id || null,
      user_name: (entry.user_name || 'Studio Member').slice(0, 80),
      user_email: (entry.user_email || '').slice(0, 100),
      user_role: (entry.user_role || 'MEMBER').slice(0, 32),
      module: entry.module,
      action: String(entry.action || 'UPDATED').slice(0, 60),
      description: String(entry.description || '').slice(0, 260),
      details: compactDetails,
      created_at: timestamp,
    };

    // Tier 1: Try inserting into workspace_activity_logs table
    try {
      const { error: logErr } = await supabaseAdmin
        .from('workspace_activity_logs')
        .insert([payload]);

      if (!logErr) return;
    } catch (_) {}

    // Tier 2: Graceful compact fallback into workspace_settings recent_activity array (capped at 200 entries)
    try {
      const { data: wsSetting } = await supabaseAdmin
        .from('workspace_settings')
        .select('config')
        .eq('workspace_id', entry.workspace_id)
        .maybeSingle();

      const currentConfig = wsSetting?.config || {};
      const recentLogs = Array.isArray(currentConfig.recent_activity_logs)
        ? currentConfig.recent_activity_logs
        : [];

      const updatedLogs = [
        { ...payload, id: 'log_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7) },
        ...recentLogs,
      ].slice(0, 200);

      await supabaseAdmin
        .from('workspace_settings')
        .upsert(
          {
            workspace_id: entry.workspace_id,
            config: {
              ...currentConfig,
              recent_activity_logs: updatedLogs,
            },
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'workspace_id' }
        );
    } catch (fallbackErr) {
      console.warn('[logWorkspaceActivity Fallback Notice]:', fallbackErr);
    }
  } catch (err) {
    console.error('[logWorkspaceActivity Error]:', err);
  }
}
