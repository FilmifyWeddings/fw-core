import { NextRequest, NextResponse } from 'next/server';
import { getFaceIndexJobStatus, startBackgroundFaceIndex } from '@/lib/gallery/faceIndexWorker';

export const dynamic = 'force-dynamic';

const isValidUuid = (val: any): boolean =>
  Boolean(val && typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim()));

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const galleryId = searchParams.get('gallery_id') || '';
  if (!isValidUuid(galleryId)) {
    return NextResponse.json({ success: false, error: 'Valid gallery_id is required' }, { status: 400 });
  }

  const job = getFaceIndexJobStatus(galleryId);
  return NextResponse.json({ success: true, job });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const galleryId = body.galleryId || body.gallery_id || '';
    const force = Boolean(body.force);

    if (!isValidUuid(galleryId)) {
      return NextResponse.json({ success: false, error: 'Valid galleryId is required' }, { status: 400 });
    }

    const job = startBackgroundFaceIndex(galleryId, { forceFullRescan: force });
    return NextResponse.json({ success: true, job });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to start background Face AI scan' },
      { status: 500 }
    );
  }
}
