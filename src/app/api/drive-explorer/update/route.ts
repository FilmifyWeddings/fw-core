import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

export const dynamic = 'force-dynamic';

const UPDATE_DIR = '/var/www/drive-explorer-updates';
const ALLOWED_FILES = new Set(['server.js', 'public/index.html', 'assets/studiocore.ico']);

export async function GET(req: NextRequest) {
  try {
    const fileParam = req.nextUrl.searchParams.get('file')?.trim();

    if (fileParam) {
      if (!ALLOWED_FILES.has(fileParam)) {
        return NextResponse.json({ ok: false, error: 'File not allowed' }, { status: 400 });
      }
      const fullPath = path.join(UPDATE_DIR, fileParam);
      if (!fs.existsSync(fullPath)) {
        return NextResponse.json({ ok: false, error: 'Update file not found' }, { status: 404 });
      }
      const content = fs.readFileSync(fullPath);
      const ext = path.extname(fileParam).toLowerCase();
      const contentType =
        ext === '.html' ? 'text/html; charset=utf-8'
        : ext === '.js' ? 'application/javascript; charset=utf-8'
        : ext === '.ico' ? 'image/x-icon'
        : 'application/octet-stream';

      return new NextResponse(content, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      });
    }

    const manifestPath = path.join(UPDATE_DIR, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      return NextResponse.json({ ok: false, error: 'Update manifest not published yet' }, { status: 404 });
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return NextResponse.json({ ok: true, ...manifest }, {
      headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' },
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Update endpoint error' }, { status: 500 });
  }
}
