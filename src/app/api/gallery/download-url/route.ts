import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function buildSafeJpgName(filename: string): string {
  let safeFilename = filename.replace(/["\r\n]/g, '').trim() || 'photo.jpg';
  if (/\.[a-z0-9]{2,5}$/i.test(safeFilename)) {
    safeFilename = safeFilename.replace(/\.[a-z0-9]{2,5}$/i, '.jpg');
  } else {
    safeFilename = `${safeFilename}.jpg`;
  }
  return safeFilename;
}

function cleanStorageKey(rawKey: string): string {
  let cleanKey = rawKey.trim();
  if (cleanKey.includes('key=')) {
    const match = cleanKey.match(/[?&]key=([^&]+)/);
    if (match) {
      cleanKey = decodeURIComponent(match[1]);
    }
  }
  return cleanKey.replace(/^\/+/, '');
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    // Prefer previewKey (Web-Sharp Only), gracefully falling back to key or legacy originalKey
    const rawKey = searchParams.get('previewKey') || searchParams.get('key') || searchParams.get('originalKey');
    const filename = searchParams.get('name') || searchParams.get('filename') || 'photo.jpg';
    const galleryId = searchParams.get('gallery_id') || searchParams.get('galleryId') || '';

    if (!rawKey) {
      return NextResponse.json({ success: false, error: 'Key is required' }, { status: 400 });
    }

    const cleanKey = cleanStorageKey(rawKey);
    const safeFilename = buildSafeJpgName(filename);
    const gidParam = galleryId ? `&gallery_id=${encodeURIComponent(galleryId)}` : '';

    // Direct high-speed JPG streaming download URL (High resolution, 95% quality, full sharpness)
    const downloadUrl = `/api/gallery/image?key=${encodeURIComponent(cleanKey)}&download=1&format=jpg&name=${encodeURIComponent(safeFilename)}${gidParam}`;
    return NextResponse.json({ success: true, downloadUrl });
  } catch (err: any) {
    console.error('Error generating download URL (GET):', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { originalKey, previewKey, key, name, filename, gallery_id, galleryId } = body;

    // Prefer previewKey (Web-Sharp Only pipeline), falling back gracefully
    const rawKey = previewKey || key || originalKey;
    const downloadName = name || filename || 'photo.jpg';
    const resolvedGalleryId = gallery_id || galleryId || '';

    if (!rawKey) {
      return NextResponse.json({ success: false, error: 'Key is required' }, { status: 400 });
    }

    const cleanKey = cleanStorageKey(rawKey);
    const safeFilename = buildSafeJpgName(downloadName);
    const gidParam = resolvedGalleryId ? `&gallery_id=${encodeURIComponent(resolvedGalleryId)}` : '';

    // Direct high-speed JPG streaming download URL
    const downloadUrl = `/api/gallery/image?key=${encodeURIComponent(cleanKey)}&download=1&format=jpg&name=${encodeURIComponent(safeFilename)}${gidParam}`;
    return NextResponse.json({ success: true, downloadUrl });
  } catch (err: any) {
    console.error('Error generating download URL (POST):', err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
