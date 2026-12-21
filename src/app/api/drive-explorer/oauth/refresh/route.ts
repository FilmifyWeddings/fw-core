import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Secure server-side token refresh broker for StudioCore Drive Explorer desktop app.
 * Allows installed .exe copies to stay signed in forever without ever shipping client_secret!
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const refreshToken = String(body?.refresh_token || '').trim();
    if (!refreshToken) {
      return NextResponse.json({ ok: false, error: 'refresh_token is required' }, { status: 400 });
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
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
      }),
    });

    const data = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !data.access_token) {
      return NextResponse.json(
        { ok: false, error: data.error_description || data.error || 'Token refresh failed' },
        { status: tokenRes.status || 400 }
      );
    }

    const expiry = new Date(Date.now() + Number(data.expires_in || 3599) * 1000).toISOString();
    return NextResponse.json({
      ok: true,
      access_token: data.access_token,
      token_type: data.token_type || 'Bearer',
      expires_in: Number(data.expires_in || 3599),
      expiry,
    });
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err?.message || 'Refresh error' }, { status: 500 });
  }
}
