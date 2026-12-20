import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export interface PinnedDriveFolder {
  id: string;
  name: string;
  account_id: string;
  added_at: string;
}

const isValidUUID = (val?: string | null) =>
  Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

async function readConfig(workspaceId: string): Promise<{ rowExists: boolean; config: Record<string, any> }> {
  const { data } = await supabaseAdmin
    .from('workspace_settings')
    .select('config')
    .eq('workspace_id', workspaceId)
    .maybeSingle();

  if (!data) return { rowExists: false, config: {} };
  const cfg = data.config && typeof data.config === 'object' ? (data.config as Record<string, any>) : {};
  return { rowExists: true, config: cfg };
}

async function writeConfig(workspaceId: string, rowExists: boolean, nextConfig: Record<string, any>) {
  if (rowExists) {
    const { error } = await supabaseAdmin
      .from('workspace_settings')
      .update({ config: nextConfig, updated_at: new Date().toISOString() })
      .eq('workspace_id', workspaceId);
    if (error) throw error;
  } else {
    const { error } = await supabaseAdmin
      .from('workspace_settings')
      .insert([{ workspace_id: workspaceId, config: nextConfig, updated_at: new Date().toISOString() }]);
    if (error) throw error;
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get('workspace_id');
    const accountId = searchParams.get('account_id');

    if (!isValidUUID(workspaceId)) {
      return NextResponse.json({ success: true, folders: [] });
    }

    const { config } = await readConfig(workspaceId!);
    const map = (config.drive_pinned_folders && typeof config.drive_pinned_folders === 'object')
      ? (config.drive_pinned_folders as Record<string, PinnedDriveFolder[]>)
      : {};

    const folders = accountId ? (Array.isArray(map[accountId]) ? map[accountId] : []) : Object.values(map).flat();
    return NextResponse.json({ success: true, folders });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load pinned folders' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { workspace_id, account_id, folders } = body || {};

    if (!isValidUUID(workspace_id) || !account_id || !Array.isArray(folders)) {
      return NextResponse.json({ success: false, error: 'workspace_id, account_id and folders[] are required' }, { status: 400 });
    }

    const { rowExists, config } = await readConfig(workspace_id);
    const map: Record<string, PinnedDriveFolder[]> =
      config.drive_pinned_folders && typeof config.drive_pinned_folders === 'object'
        ? { ...(config.drive_pinned_folders as Record<string, PinnedDriveFolder[]>) }
        : {};

    const existing = Array.isArray(map[account_id]) ? [...map[account_id]] : [];
    const seen = new Set(existing.map((f) => f.id));
    const now = new Date().toISOString();

    for (const f of folders) {
      if (!f?.id || seen.has(f.id)) continue;
      seen.add(f.id);
      existing.unshift({
        id: String(f.id),
        name: String(f.name || 'Drive Folder'),
        account_id,
        added_at: now,
      });
    }

    map[account_id] = existing;
    await writeConfig(workspace_id, rowExists, { ...config, drive_pinned_folders: map });
    return NextResponse.json({ success: true, folders: existing });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to save pinned folders' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get('workspace_id');
    const accountId = searchParams.get('account_id');
    const folderId = searchParams.get('folder_id');

    if (!isValidUUID(workspaceId) || !accountId || !folderId) {
      return NextResponse.json({ success: false, error: 'workspace_id, account_id, folder_id required' }, { status: 400 });
    }

    const { rowExists, config } = await readConfig(workspaceId!);
    const map: Record<string, PinnedDriveFolder[]> =
      config.drive_pinned_folders && typeof config.drive_pinned_folders === 'object'
        ? { ...(config.drive_pinned_folders as Record<string, PinnedDriveFolder[]>) }
        : {};

    const existing = Array.isArray(map[accountId]) ? map[accountId] : [];
    map[accountId] = existing.filter((f) => f.id !== folderId);
    await writeConfig(workspaceId!, rowExists, { ...config, drive_pinned_folders: map });
    return NextResponse.json({ success: true, folders: map[accountId] });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to remove pinned folder' }, { status: 500 });
  }
}
