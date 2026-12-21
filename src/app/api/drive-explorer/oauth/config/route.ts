import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Returns ONLY the public Desktop OAuth Client ID (never the client secret!).
 * The client secret stays strictly locked inside VPS environment variables.
 */
export async function GET() {
  const clientId = (process.env.GOOGLE_DESKTOP_CLIENT_ID || '').trim();
  if (!clientId) {
    return NextResponse.json(
      { ok: false, error: 'GOOGLE_DESKTOP_CLIENT_ID is not configured on the server.' },
      { status: 500 }
    );
  }
  return NextResponse.json({ ok: true, clientId });
}
