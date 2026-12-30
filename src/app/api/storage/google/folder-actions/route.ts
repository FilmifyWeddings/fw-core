import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { resolveDriveAccessToken } from '@/lib/gallery/googleDriveGallery';
import { resolveRequestUser } from '@/lib/auth/admin-guard';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const { userId, isSuperAdmin } = await resolveRequestUser(req);
    if (!userId || userId === 'demo_user') {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { action, account_id, parent_id, folder_name, file_name, mime_type, file_size } = body || {};

    if (!account_id) {
      return NextResponse.json({ success: false, error: 'account_id is required' }, { status: 400 });
    }

    const { data: acctRow } = await supabaseAdmin
      .from('storage_drive_accounts')
      .select('workspace_id')
      .eq('id', account_id)
      .maybeSingle();

    if (!acctRow) {
      return NextResponse.json({ success: false, error: 'Drive account not found' }, { status: 404 });
    }

    if (!isSuperAdmin && acctRow.workspace_id && acctRow.workspace_id !== userId) {
      const { data: membership } = await supabaseAdmin
        .from('workspace_members')
        .select('workspace_id')
        .eq('workspace_id', acctRow.workspace_id)
        .eq('user_id', userId)
        .maybeSingle();
      if (!membership) {
        return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
      }
    }

    const accessToken = await resolveDriveAccessToken(account_id);
    if (!accessToken) {
      return NextResponse.json(
        { success: false, error: 'Google Drive session expired. Please reconnect your Drive account.' },
        { status: 401 }
      );
    }

    if (action === 'create_folder') {
      const cleanName = String(folder_name || '').trim();
      if (!cleanName) {
        return NextResponse.json({ success: false, error: 'Folder name is required' }, { status: 400 });
      }

      const metadata: Record<string, any> = {
        name: cleanName,
        mimeType: 'application/vnd.google-apps.folder',
      };
      if (parent_id && parent_id !== 'root') {
        metadata.parents = [parent_id];
      }

      const createRes = await fetch(
        'https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,webViewLink,createdTime,modifiedTime',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(metadata),
        }
      );

      const createData = await createRes.json().catch(() => ({}));
      if (!createRes.ok) {
        return NextResponse.json(
          { success: false, error: createData?.error?.message || 'Failed to create folder in Google Drive' },
          { status: createRes.status }
        );
      }

      return NextResponse.json({ success: true, folder: createData });
    }

    if (action === 'init_upload') {
      const cleanName = String(file_name || '').trim();
      if (!cleanName) {
        return NextResponse.json({ success: false, error: 'file_name is required' }, { status: 400 });
      }

      const metadata: Record<string, any> = { name: cleanName };
      if (parent_id && parent_id !== 'root') {
        metadata.parents = [parent_id];
      }

      const origin = req.headers.get('origin') || req.nextUrl.origin;
      const initHeaders: Record<string, string> = {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mime_type || 'application/octet-stream',
      };
      if (file_size !== undefined && Number(file_size) >= 0) {
        initHeaders['X-Upload-Content-Length'] = String(Number(file_size));
      }
      if (origin) {
        initHeaders['Origin'] = origin;
      }

      const initRes = await fetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,modifiedTime,webViewLink',
        {
          method: 'POST',
          headers: initHeaders,
          body: JSON.stringify(metadata),
        }
      );

      if (!initRes.ok) {
        const errText = await initRes.text().catch(() => '');
        return NextResponse.json(
          { success: false, error: `Drive resumable session failed (${initRes.status}): ${errText.slice(0, 200)}` },
          { status: initRes.status }
        );
      }

      const sessionUrl = initRes.headers.get('location');
      if (!sessionUrl) {
        return NextResponse.json({ success: false, error: 'Missing Google Drive upload session URL' }, { status: 502 });
      }

      return NextResponse.json({ success: true, sessionUrl, fileName: cleanName });
    }

    if (action === 'copy_file') {
      const sourceFileId = String(body?.file_id || '').trim();
      const targetName = String(file_name || '').trim();
      if (!sourceFileId) {
        return NextResponse.json({ success: false, error: 'file_id is required to copy' }, { status: 400 });
      }

      const metadata: Record<string, any> = {};
      if (targetName) metadata.name = targetName;
      if (parent_id && parent_id !== 'root') {
        metadata.parents = [parent_id];
      }

      const copyRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(sourceFileId)}/copy?supportsAllDrives=true&fields=id,name,mimeType,size,modifiedTime,webViewLink`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(metadata),
        }
      );

      const copyData = await copyRes.json().catch(() => ({}));
      if (!copyRes.ok) {
        return NextResponse.json(
          { success: false, error: copyData?.error?.message || `Failed to copy file (${copyRes.status})` },
          { status: copyRes.status }
        );
      }

      return NextResponse.json({ success: true, file: copyData });
    }

    return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Drive action failed' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const accountId = searchParams.get('account_id');
    const fileId = searchParams.get('file_id');

    if (!accountId || !fileId) {
      return NextResponse.json({ success: false, error: 'account_id and file_id are required' }, { status: 400 });
    }

    const accessToken = await resolveDriveAccessToken(accountId);
    if (!accessToken) {
      return NextResponse.json({ success: false, error: 'Google Drive session expired.' }, { status: 401 });
    }

    const delRes = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!delRes.ok && delRes.status !== 204) {
      const errData = await delRes.json().catch(() => ({}));
      return NextResponse.json(
        { success: false, error: errData?.error?.message || 'Failed to delete item from Drive' },
        { status: delRes.status }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to delete item' }, { status: 500 });
  }
}
