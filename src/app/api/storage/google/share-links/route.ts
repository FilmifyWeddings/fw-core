import { NextRequest, NextResponse } from 'next/server';
import {
  listDriveUploadLinks,
  createDriveUploadLink,
  updateDriveUploadLink,
  deleteDriveUploadLink,
  type DriveSharePermission,
} from '@/lib/drive-upload-links';

export const dynamic = 'force-dynamic';

const VALID_PERMISSIONS: DriveSharePermission[] = ['view', 'upload', 'full'];

const isValidUUID = (val?: string | null) =>
  Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get('workspace_id');
    const folderId = searchParams.get('folder_id');

    if (!isValidUUID(workspaceId)) {
      return NextResponse.json({ success: true, links: [] });
    }

    let links = await listDriveUploadLinks(workspaceId!);
    if (folderId) {
      links = links.filter((l) => l.folder_id === folderId);
    }

    return NextResponse.json({ success: true, links });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load links' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { workspace_id, account_id, account_email, folder_id, folder_name, permission, label, expires_at } = body || {};

    if (!isValidUUID(workspace_id)) {
      return NextResponse.json({ success: false, error: 'Valid workspace_id is required' }, { status: 400 });
    }
    if (!account_id || !folder_id) {
      return NextResponse.json({ success: false, error: 'account_id and folder_id are required' }, { status: 400 });
    }

    const perm: DriveSharePermission = VALID_PERMISSIONS.includes(permission) ? permission : 'upload';

    const link = await createDriveUploadLink({
      workspace_id,
      account_id,
      account_email,
      folder_id,
      folder_name: folder_name || 'Shared Folder',
      permission: perm,
      label,
      expires_at: expires_at || null,
    });

    return NextResponse.json({ success: true, link });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to create share link' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const { workspace_id, id, permission, label, is_active, expires_at } = body || {};

    if (!isValidUUID(workspace_id) || !id) {
      return NextResponse.json({ success: false, error: 'workspace_id and link id are required' }, { status: 400 });
    }

    const patch: Record<string, any> = {};
    if (permission !== undefined && VALID_PERMISSIONS.includes(permission)) patch.permission = permission;
    if (label !== undefined) patch.label = typeof label === 'string' ? label.trim() || undefined : undefined;
    if (typeof is_active === 'boolean') patch.is_active = is_active;
    if (expires_at !== undefined) patch.expires_at = expires_at || null;

    const updated = await updateDriveUploadLink(workspace_id, id, patch);
    if (!updated) {
      return NextResponse.json({ success: false, error: 'Share link not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true, link: updated });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to update share link' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const workspaceId = searchParams.get('workspace_id');
    const id = searchParams.get('id');

    if (!isValidUUID(workspaceId) || !id) {
      return NextResponse.json({ success: false, error: 'workspace_id and id are required' }, { status: 400 });
    }

    const removed = await deleteDriveUploadLink(workspaceId!, id);
    if (!removed) {
      return NextResponse.json({ success: false, error: 'Share link not found' }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to delete share link' }, { status: 500 });
  }
}
