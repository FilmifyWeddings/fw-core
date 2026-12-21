import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const isLocalRedirectUri = (uri: string) =>
  /^http:\/\/127\.0\.0\.1:\d+\/?$/.test(uri) || /^http:\/\/localhost:\d+\/?$/.test(uri);

/**
 * Secure server-side OAuth code exchange broker for StudioCore Drive Explorer desktop app.
 * Keeps GOOGLE_DESKTOP_CLIENT_SECRET strictly on the VPS — zero secrets inside the .exe!
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const code = String(body?.code || '').trim();
    const redirectUri = String(body?.redirectUri || '').trim();

    if (!code || !redirectUri) {
      return NextResponse.json({ ok: false, error: 'code and redirectUri are required' }, { status: 400 });
    }
    if (!isLocalRedirectUri(redirectUri)) {
      return NextResponse.json({ ok: false, error: 'Only loopback desktop redirect URIs are permitted' }, { status: 400 });
    }

    const clientId = (process.env.GOOGLE_DESKTOP_CLIENT_ID || '').trim();
    const clientSecret = (process.env.GOOGLE_DESKTOP_CLIENT_SECRET || '').trim();
    if (!clientId || !clientSecret) {
      return NextResponse.json({ ok: false, error: 'Desktop OAuth broker not configured on server' }, { status: 500 });
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const data = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !data.access_token) {
      return NextResponse.json(
        { ok: false, error: data.error_description || data.error || 'Token exchange failed' },
        { status: tokenRes.status || 400 }
      );
    }

    const expiry = new Date(Date.now() + Number(data.expires_in || 3599) * 1000).toISOString();
    return NextResponse.json({
      ok: true,
      access_token: data.access_token,
      refresh_token: data.refresh_token || '',
      token_type: data.token_type || 'Bearer',
      expires_in: Number(data.expires_in || 3599),
      expiry,
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Exchange error' }, { status: 500 });
  }
}
