import crypto from 'crypto';
import { supabaseAdmin } from '@/lib/supabase';

export type DriveSharePermission = 'view' | 'upload' | 'full';

export interface DriveUploadLink {
  id: string;
  token: string;
  workspace_id: string;
  account_id: string;
  account_email?: string;
  folder_id: string;
  folder_name: string;
  permission: DriveSharePermission;
  label?: string;
  is_active: boolean;
  expires_at?: string | null;
  created_at: string;
  updated_at: string;
}

const isValidUUID = (val?: string | null) =>
  Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

export function generateShareToken(): string {
  return crypto.randomBytes(18).toString('base64url');
}

export function isLinkExpired(link: Pick<DriveUploadLink, 'expires_at'>): boolean {
  if (!link.expires_at) return false;
  const ts = new Date(link.expires_at).getTime();
  if (!Number.isFinite(ts)) return false;
  return Date.now() > ts;
}

export function canUpload(permission: DriveSharePermission): boolean {
  return permission === 'upload' || permission === 'full';
}

export function canDelete(permission: DriveSharePermission): boolean {
  return permission === 'full';
}

async function readWorkspaceConfig(workspaceId: string): Promise<{ rowExists: boolean; config: Record<string, any> }> {
  const { data } = await supabaseAdmin
    .from('workspace_settings')
    .select('config')
    .eq('workspace_id', workspaceId)
    .maybeSingle();

  if (!data) {
    return { rowExists: false, config: {} };
  }
  const cfg = data.config && typeof data.config === 'object' ? (data.config as Record<string, any>) : {};
  return { rowExists: true, config: cfg };
}

async function writeWorkspaceDriveLinks(workspaceId: string, links: DriveUploadLink[]): Promise<void> {
  const { rowExists, config } = await readWorkspaceConfig(workspaceId);
  const nextConfig = {
    ...config,
    drive_upload_links: links,
  };

  if (rowExists) {
    const { error } = await supabaseAdmin
      .from('workspace_settings')
      .update({
        config: nextConfig,
        updated_at: new Date().toISOString(),
      })
      .eq('workspace_id', workspaceId);
    if (error) throw error;
  } else {
    const { error } = await supabaseAdmin
      .from('workspace_settings')
      .insert([{
        workspace_id: workspaceId,
        config: nextConfig,
        updated_at: new Date().toISOString(),
      }]);
    if (error) throw error;
  }
}

export async function listDriveUploadLinks(workspaceId: string): Promise<DriveUploadLink[]> {
  if (!isValidUUID(workspaceId)) return [];
  const { config } = await readWorkspaceConfig(workspaceId);
  const raw = config.drive_upload_links;
  if (!Array.isArray(raw)) return [];
  return raw as DriveUploadLink[];
}

export async function findDriveUploadLinkByToken(token: string): Promise<{
  link: DriveUploadLink;
  studioName: string;
} | null> {
  if (!token || token.length < 10) return null;

  // Query workspace_settings rows that have drive_upload_links stored in config
  const { data: rows, error } = await supabaseAdmin
    .from('workspace_settings')
    .select('workspace_id, config')
    .not('config', 'is', null);

  if (error || !Array.isArray(rows)) return null;

  for (const row of rows) {
    const cfg = row.config && typeof row.config === 'object' ? (row.config as Record<string, any>) : null;
    const links = Array.isArray(cfg?.drive_upload_links) ? (cfg!.drive_upload_links as DriveUploadLink[]) : [];
    const match = links.find((l) => l && l.token === token);
    if (match) {
      let studioName = 'StudioCore';
      const { data: ws } = await supabaseAdmin
        .from('workspaces')
        .select('name')
        .eq('id', row.workspace_id)
        .maybeSingle();
      if (ws?.name) studioName = ws.name;
      else if (typeof cfg?.studio_name === 'string' && cfg.studio_name.trim()) studioName = cfg.studio_name.trim();
      return { link: { ...match, workspace_id: row.workspace_id }, studioName };
    }
  }

  return null;
}

export async function createDriveUploadLink(params: {
  workspace_id: string;
  account_id: string;
  account_email?: string;
  folder_id: string;
  folder_name: string;
  permission: DriveSharePermission;
  label?: string;
  expires_at?: string | null;
}): Promise<DriveUploadLink> {
  const existing = await listDriveUploadLinks(params.workspace_id);
  const now = new Date().toISOString();
  const newLink: DriveUploadLink = {
    id: crypto.randomUUID(),
    token: generateShareToken(),
    workspace_id: params.workspace_id,
    account_id: params.account_id,
    account_email: params.account_email,
    folder_id: params.folder_id,
    folder_name: params.folder_name || 'Shared Folder',
    permission: params.permission,
    label: params.label?.trim() || undefined,
    is_active: true,
    expires_at: params.expires_at || null,
    created_at: now,
    updated_at: now,
  };

  await writeWorkspaceDriveLinks(params.workspace_id, [newLink, ...existing]);
  return newLink;
}

export async function updateDriveUploadLink(
  workspaceId: string,
  linkId: string,
  patch: Partial<Pick<DriveUploadLink, 'permission' | 'label' | 'is_active' | 'expires_at'>>
): Promise<DriveUploadLink | null> {
  const existing = await listDriveUploadLinks(workspaceId);
  const idx = existing.findIndex((l) => l.id === linkId);
  if (idx === -1) return null;

  const updated: DriveUploadLink = {
    ...existing[idx],
    ...patch,
    updated_at: new Date().toISOString(),
  };
  const next = [...existing];
  next[idx] = updated;
  await writeWorkspaceDriveLinks(workspaceId, next);
  return updated;
}

export async function deleteDriveUploadLink(workspaceId: string, linkId: string): Promise<boolean> {
  const existing = await listDriveUploadLinks(workspaceId);
  const next = existing.filter((l) => l.id !== linkId);
  if (next.length === existing.length) return false;
  await writeWorkspaceDriveLinks(workspaceId, next);
  return true;
}

export function formatDriveBytes(bytes?: number | string | null): string {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  if (gb < 1024) return `${gb.toFixed(2)} GB`;
  return `${(gb / 1024).toFixed(2)} TB`;
}
