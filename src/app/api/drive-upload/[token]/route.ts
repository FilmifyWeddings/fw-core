import { NextRequest, NextResponse } from 'next/server';
import { resolveDriveAccessToken } from '@/lib/gallery/googleDriveGallery';
import {
  findDriveUploadLinkByToken,
  isLinkExpired,
  canUpload,
  canDelete,
} from '@/lib/drive-upload-links';

export const dynamic = 'force-dynamic';

/**
 * Ensures requestedFolderId is either rootFolderId or a direct/indirect child of it
 * so a public share link can never browse outside the shared Drive folder.
 */
async function isFolderInsideRoot(
  accessToken: string,
  targetFolderId: string,
  rootFolderId: string,
  maxDepth = 8
): Promise<boolean> {
  if (targetFolderId === rootFolderId) return true;
  let currentId = targetFolderId;
  for (let i = 0; i < maxDepth; i++) {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(currentId)}?fields=id,parents,trashed`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return false;
    const data = await res.json();
    if (data?.trashed) return false;
    const parents: string[] = Array.isArray(data?.parents) ? data.parents : [];
    if (parents.includes(rootFolderId)) return true;
    if (!parents[0]) return false;
    currentId = parents[0];
  }
  return false;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const found = await findDriveUploadLinkByToken(token);
    if (!found) {
      return NextResponse.json({ success: false, error: 'This upload link does not exist or has been removed.' }, { status: 404 });
    }
    const { link, studioName } = found;
    if (!link.is_active) {
      return NextResponse.json({ success: false, error: 'This upload link has been paused or revoked by the studio.' }, { status: 403 });
    }
    if (isLinkExpired(link)) {
      return NextResponse.json({ success: false, error: 'This upload link has expired.' }, { status: 410 });
    }

    const accessToken = await resolveDriveAccessToken(link.account_id);
    if (!accessToken) {
      return NextResponse.json(
        { success: false, error: 'Studio Google Drive connection needs to be refreshed by the studio owner.' },
        { status: 503 }
      );
    }

    const { searchParams } = new URL(req.url);
    const requestedFolderId = searchParams.get('folder_id') || link.folder_id;
    const pageToken = searchParams.get('page_token') || '';
    const search = (searchParams.get('search') || '').trim();

    if (requestedFolderId !== link.folder_id) {
      const allowed = await isFolderInsideRoot(accessToken, requestedFolderId, link.folder_id);
      if (!allowed) {
        return NextResponse.json({ success: false, error: 'Folder is outside the shared link boundary.' }, { status: 403 });
      }
    }

    let q = `'${requestedFolderId}' in parents and trashed = false`;
    if (search) {
      const escaped = search.replace(/'/g, "\\'");
      q += ` and name contains '${escaped}'`;
    }

    const params = new URLSearchParams({
      q,
      pageSize: '100',
      fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime,createdTime,thumbnailLink,webViewLink,iconLink)',
      orderBy: 'folder,name',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const listRes = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
    });

    const listData = await listRes.json().catch(() => ({}));
    if (!listRes.ok) {
      return NextResponse.json(
        { success: false, error: listData?.error?.message || 'Could not load folder contents from Google Drive' },
        { status: listRes.status }
      );
    }

    const rawFiles: any[] = Array.isArray(listData.files) ? listData.files : [];
    const folders = rawFiles
      .filter((f) => f.mimeType === 'application/vnd.google-apps.folder')
      .map((f) => ({
        id: f.id,
        name: f.name,
        mimeType: f.mimeType,
        modifiedTime: f.modifiedTime || f.createdTime,
        webViewLink: f.webViewLink,
      }));

    const files = rawFiles
      .filter((f) => f.mimeType !== 'application/vnd.google-apps.folder')
      .map((f) => {
        const mime = String(f.mimeType || '');
        const isImage = mime.startsWith('image/');
        const isVideo = mime.startsWith('video/');
        const isAudio = mime.startsWith('audio/');
        return {
          id: f.id,
          name: f.name,
          mimeType: mime,
          sizeBytes: Number(f.size || 0),
          modifiedTime: f.modifiedTime || f.createdTime,
          isImage,
          isVideo,
          isAudio,
          thumbnailUrl: (isImage || isVideo)
            ? `/api/drive-upload/${encodeURIComponent(token)}/preview?file_id=${encodeURIComponent(f.id)}&size=thumb`
            : null,
          previewUrl: isImage
            ? `/api/drive-upload/${encodeURIComponent(token)}/preview?file_id=${encodeURIComponent(f.id)}&size=preview`
            : isVideo
            ? `https://drive.google.com/file/d/${encodeURIComponent(f.id)}/preview`
            : null,
          downloadUrl: `/api/drive-upload/${encodeURIComponent(token)}/preview?file_id=${encodeURIComponent(f.id)}&download=1&name=${encodeURIComponent(f.name)}`,
          webViewLink: f.webViewLink,
        };
      });

    return NextResponse.json({
      success: true,
      link: {
        folder_id: link.folder_id,
        folder_name: link.folder_name,
        permission: link.permission,
        label: link.label || null,
        expires_at: link.expires_at || null,
        studio_name: studioName,
      },
      currentFolderId: requestedFolderId,
      folders,
      files,
      nextPageToken: listData.nextPageToken || null,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Unexpected error' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const found = await findDriveUploadLinkByToken(token);
    if (!found) {
      return NextResponse.json({ success: false, error: 'Invalid upload link' }, { status: 404 });
    }
    const { link } = found;
    if (!link.is_active || isLinkExpired(link)) {
      return NextResponse.json({ success: false, error: 'This upload link is inactive or expired.' }, { status: 403 });
    }
    if (!canUpload(link.permission)) {
      return NextResponse.json({ success: false, error: 'This link is View Only. Uploads are not permitted.' }, { status: 403 });
    }

    const accessToken = await resolveDriveAccessToken(link.account_id);
    if (!accessToken) {
      return NextResponse.json({ success: false, error: 'Studio Google Drive session unavailable.' }, { status: 503 });
    }

    const body = await req.json();
    const { action, parent_id, folder_name, file_name, mime_type, file_size } = body || {};
    const targetParentId = parent_id || link.folder_id;

    if (targetParentId !== link.folder_id) {
      const allowed = await isFolderInsideRoot(accessToken, targetParentId, link.folder_id);
      if (!allowed) {
        return NextResponse.json({ success: false, error: 'Target folder is outside the shared folder.' }, { status: 403 });
      }
    }

    if (action === 'create_folder') {
      const cleanName = String(folder_name || '').trim();
      if (!cleanName) {
        return NextResponse.json({ success: false, error: 'Folder name is required.' }, { status: 400 });
      }

      const createRes = await fetch(
        'https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,modifiedTime,webViewLink',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: cleanName,
            mimeType: 'application/vnd.google-apps.folder',
            parents: [targetParentId],
          }),
        }
      );

      const folder = await createRes.json().catch(() => ({}));
      if (!createRes.ok) {
        return NextResponse.json(
          { success: false, error: folder?.error?.message || 'Failed to create folder' },
          { status: createRes.status }
        );
      }

      return NextResponse.json({ success: true, folder });
    }

    if (action === 'init_upload') {
      const cleanName = String(file_name || '').trim();
      if (!cleanName) {
        return NextResponse.json({ success: false, error: 'file_name is required' }, { status: 400 });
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
          body: JSON.stringify({
            name: cleanName,
            parents: [targetParentId],
          }),
        }
      );

      if (!initRes.ok) {
        const errText = await initRes.text().catch(() => '');
        return NextResponse.json(
          { success: false, error: `Google Drive upload init failed (${initRes.status}): ${errText.slice(0, 180)}` },
          { status: initRes.status }
        );
      }

      const sessionUrl = initRes.headers.get('location');
      if (!sessionUrl) {
        return NextResponse.json({ success: false, error: 'Google Drive did not return a resumable upload URL' }, { status: 502 });
      }

      return NextResponse.json({ success: true, sessionUrl, fileName: cleanName });
    }

    return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Upload action failed' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const found = await findDriveUploadLinkByToken(token);
    if (!found) {
      return NextResponse.json({ success: false, error: 'Invalid upload link' }, { status: 404 });
    }
    const { link } = found;
    if (!link.is_active || isLinkExpired(link)) {
      return NextResponse.json({ success: false, error: 'This link is inactive or expired.' }, { status: 403 });
    }
    if (!canDelete(link.permission)) {
      return NextResponse.json({ success: false, error: 'Delete permission is not enabled for this link.' }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const fileId = searchParams.get('file_id');
    if (!fileId) {
      return NextResponse.json({ success: false, error: 'file_id is required' }, { status: 400 });
    }

    const accessToken = await resolveDriveAccessToken(link.account_id);
    if (!accessToken) {
      return NextResponse.json({ success: false, error: 'Studio Google Drive session unavailable.' }, { status: 503 });
    }

    const allowed = await isFolderInsideRoot(accessToken, fileId, link.folder_id);
    if (!allowed || fileId === link.folder_id) {
      return NextResponse.json({ success: false, error: 'Cannot delete items outside the shared folder.' }, { status: 403 });
    }

    const delRes = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!delRes.ok && delRes.status !== 204) {
      const errData = await delRes.json().catch(() => ({}));
      return NextResponse.json(
        { success: false, error: errData?.error?.message || 'Failed to delete item' },
        { status: delRes.status }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Delete failed' }, { status: 500 });
  }
}
