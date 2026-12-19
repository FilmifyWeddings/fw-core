import { NextRequest, NextResponse } from 'next/server';
import { resolveDriveAccessToken } from '@/lib/gallery/googleDriveGallery';
import { findDriveUploadLinkByToken, isLinkExpired } from '@/lib/drive-upload-links';

export const dynamic = 'force-dynamic';

const thumbUrlCache = new Map<string, { url: string; ts: number }>();

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const { searchParams } = new URL(req.url);
    const fileId = searchParams.get('file_id');
    const size = searchParams.get('size') === 'preview' ? 'preview' : 'thumb';
    const isDownload = searchParams.get('download') === '1';
    const downloadName = searchParams.get('name') || 'file';

    if (!fileId) {
      return NextResponse.json({ error: 'file_id required' }, { status: 400 });
    }

    const found = await findDriveUploadLinkByToken(token);
    if (!found || !found.link.is_active || isLinkExpired(found.link)) {
      return NextResponse.json({ error: 'Link inactive or expired' }, { status: 403 });
    }

    const accessToken = await resolveDriveAccessToken(found.link.account_id);
    if (!accessToken) {
      return NextResponse.json({ error: 'Drive token unavailable' }, { status: 503 });
    }

    if (isDownload) {
      const mediaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!mediaRes.ok) {
        return NextResponse.json({ error: 'Download failed' }, { status: mediaRes.status });
      }
      const safeFilename = downloadName.replace(/["\r\n]/g, '_');
      return new NextResponse(mediaRes.body, {
        status: 200,
        headers: {
          'Content-Type': mediaRes.headers.get('content-type') || 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${safeFilename}"`,
          'Cache-Control': 'private, max-age=300',
        },
      });
    }

    // Check hot thumbnailLink cache first for ultra-fast grid loads
    const cacheKey = `${fileId}`;
    let thumbUrl = thumbUrlCache.get(cacheKey);
    if (!thumbUrl || Date.now() - thumbUrl.ts > 10 * 60 * 1000) {
      const metaRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=thumbnailLink,mimeType`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (metaRes.ok) {
        const meta = await metaRes.json();
        if (meta?.thumbnailLink) {
          thumbUrl = { url: meta.thumbnailLink, ts: Date.now() };
          thumbUrlCache.set(cacheKey, thumbUrl);
        }
      }
    }

    if (thumbUrl?.url) {
      const targetDim = size === 'preview' ? '=w1600' : '=w480';
      const sizedUrl = thumbUrl.url.replace(/=s\d+.*$|=w\d+.*$/, targetDim);
      const imgRes = await fetch(sizedUrl);
      if (imgRes.ok) {
        const buf = await imgRes.arrayBuffer();
        return new NextResponse(buf, {
          status: 200,
          headers: {
            'Content-Type': imgRes.headers.get('content-type') || 'image/jpeg',
            'Cache-Control': 'private, max-age=3600, stale-while-revalidate=86400',
          },
        });
      }
    }

    // Fallback to direct media stream for images without generated thumbnailLink yet
    const directRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!directRes.ok) {
      return NextResponse.json({ error: 'Preview unavailable' }, { status: 404 });
    }
    return new NextResponse(directRes.body, {
      status: 200,
      headers: {
        'Content-Type': directRes.headers.get('content-type') || 'image/jpeg',
        'Cache-Control': 'private, max-age=1800',
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Preview error' }, { status: 500 });
  }
}
