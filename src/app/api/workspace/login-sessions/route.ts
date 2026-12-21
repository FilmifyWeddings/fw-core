import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { resolveRequestUser } from '@/lib/auth/admin-guard';

export const dynamic = 'force-dynamic';

const isUuid = (val?: string | null): boolean =>
  Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim()));

function parseUserAgent(uaRaw: string) {
  const ua = uaRaw || '';
  const lower = ua.toLowerCase();

  let os = 'Unknown OS';
  let deviceType: 'desktop' | 'mobile' | 'tablet' = 'desktop';

  if (/iphone/i.test(ua)) {
    os = 'iPhone (iOS)';
    deviceType = 'mobile';
  } else if (/ipad/i.test(ua)) {
    os = 'iPad (iPadOS)';
    deviceType = 'tablet';
  } else if (/android/i.test(ua)) {
    const modelMatch = ua.match(/;\s*([^;)]+)\s*Build\//i);
    os = modelMatch?.[1]?.trim() ? `Android (${modelMatch[1].trim()})` : 'Android';
    deviceType = /mobile/i.test(ua) ? 'mobile' : 'tablet';
  } else if (/windows nt 10/i.test(ua)) {
    os = 'Windows 10/11';
  } else if (/windows/i.test(ua)) {
    os = 'Windows';
  } else if (/mac os x/i.test(ua)) {
    os = 'macOS';
  } else if (/cros/i.test(ua)) {
    os = 'ChromeOS';
  } else if (/linux/i.test(ua)) {
    os = 'Linux';
  }

  let browser = 'Browser';
  if (/edg\//i.test(ua)) {
    browser = 'Edge';
  } else if (/opr\/|opera/i.test(ua)) {
    browser = 'Opera';
  } else if (/crios\//i.test(ua)) {
    browser = 'Chrome (iOS)';
  } else if (/fxios\//i.test(ua)) {
    browser = 'Firefox (iOS)';
  } else if (/chrome\//i.test(ua) && !/edg\//i.test(ua)) {
    browser = lower.includes('mobile') ? 'Mobile Chrome' : 'Chrome';
  } else if (/safari\//i.test(ua) && !/chrome\//i.test(ua)) {
    browser = deviceType === 'mobile' ? 'Mobile Safari' : 'Safari';
  } else if (/firefox\//i.test(ua)) {
    browser = 'Firefox';
  }

  return {
    browser,
    os,
    deviceType,
    deviceName: `${browser} on ${os}`,
  };
}

function resolveRequestMeta(req: NextRequest) {
  const cfIp = req.headers.get('cf-connecting-ip');
  const forwarded = req.headers.get('x-forwarded-for');
  const realIp = req.headers.get('x-real-ip');
  const rawIp = cfIp || (forwarded ? forwarded.split(',')[0].trim() : '') || realIp || '';

  const city = req.headers.get('cf-ipcity') || req.headers.get('x-vercel-ip-city') || '';
  const region = req.headers.get('cf-region') || req.headers.get('x-vercel-ip-country-region') || '';
  const country = req.headers.get('cf-ipcountry') || req.headers.get('x-vercel-ip-country') || '';

  const locParts = [city, region, country].map((p) => p.trim()).filter((p) => p && p !== 'XX');
  const location = locParts.length > 0 ? locParts.join(', ') : (rawIp === '127.0.0.1' || rawIp === '::1' ? 'Localhost (This PC)' : '');

  return {
    ip: rawIp || null,
    location: location || null,
  };
}

/**
 * GET /api/workspace/login-sessions?device_id=...
 * Lists all active & recently logged-out devices for the authenticated user.
 */
export async function GET(req: NextRequest) {
  try {
    const { userId } = await resolveRequestUser(req);
    if (!userId || !isUuid(userId)) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const currentDeviceId = req.nextUrl.searchParams.get('device_id') || '';

    const { data, error } = await supabaseAdmin
      .from('user_login_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('last_active_at', { ascending: false })
      .limit(50);

    if (error) {
      if (error.message?.includes('does not exist') || error.code === '42P01') {
        return NextResponse.json({
          success: true,
          migrationRequired: true,
          sessions: [],
        });
      }
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    const sessions = (data || []).map((row: any) => ({
      ...row,
      is_current: Boolean(currentDeviceId && row.device_id === currentDeviceId),
    }));

    return NextResponse.json({
      success: true,
      migrationRequired: false,
      sessions,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}

/**
 * POST /api/workspace/login-sessions
 * Heartbeat & device registration. Checks if this device was remotely revoked/logged out.
 */
export async function POST(req: NextRequest) {
  try {
    const { userId } = await resolveRequestUser(req);
    if (!userId || !isUuid(userId)) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const deviceId = String(body?.device_id || '').trim().slice(0, 128);
    const workspaceId = isUuid(body?.workspace_id) ? body.workspace_id : null;
    const isNewLogin = body?.is_new_login === true;
    if (!deviceId) {
      return NextResponse.json({ success: false, error: 'device_id is required' }, { status: 400 });
    }

    const ua = req.headers.get('user-agent') || '';
    const parsed = parseUserAgent(ua);
    const meta = resolveRequestMeta(req);
    const now = new Date().toISOString();

    // Check existing session for revocation status first
    const { data: existing, error: selErr } = await supabaseAdmin
      .from('user_login_sessions')
      .select('id, is_revoked, revoked_at')
      .eq('user_id', userId)
      .eq('device_id', deviceId)
      .maybeSingle();

    if (selErr) {
      if (selErr.message?.includes('does not exist') || selErr.code === '42P01') {
        return NextResponse.json({ success: true, migrationRequired: true, revoked: false });
      }
      return NextResponse.json({ success: false, error: selErr.message }, { status: 500 });
    }

    // Only kick out active heartbeats — a genuine fresh login is always allowed to re-register!
    if (existing?.is_revoked && !isNewLogin) {
      return NextResponse.json({
        success: true,
        revoked: true,
        revoked_at: existing.revoked_at,
      });
    }

    if (existing?.id) {
      await supabaseAdmin
        .from('user_login_sessions')
        .update({
          workspace_id: workspaceId,
          device_name: parsed.deviceName,
          device_type: parsed.deviceType,
          browser: parsed.browser,
          os: parsed.os,
          ip_address: meta.ip,
          location: meta.location,
          user_agent: ua.slice(0, 500),
          last_active_at: now,
          ...(isNewLogin && existing.is_revoked
            ? { is_revoked: false, revoked_at: null, created_at: now }
            : {}),
        })
        .eq('id', existing.id);
    } else {
      await supabaseAdmin.from('user_login_sessions').insert([
        {
          user_id: userId,
          workspace_id: workspaceId,
          device_id: deviceId,
          device_name: parsed.deviceName,
          device_type: parsed.deviceType,
          browser: parsed.browser,
          os: parsed.os,
          ip_address: meta.ip,
          location: meta.location,
          user_agent: ua.slice(0, 500),
          is_revoked: false,
          created_at: now,
          last_active_at: now,
        },
      ]);
    }

    return NextResponse.json({ success: true, revoked: false });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}

/**
 * DELETE /api/workspace/login-sessions?session_id=... OR ?revoke_others=1&current_device_id=...
 * Remotely logs out one device or ALL other devices.
 */
export async function DELETE(req: NextRequest) {
  try {
    const { userId } = await resolveRequestUser(req);
    if (!userId || !isUuid(userId)) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const sessionId = req.nextUrl.searchParams.get('session_id');
    const revokeOthers = req.nextUrl.searchParams.get('revoke_others') === '1';
    const currentDeviceId = req.nextUrl.searchParams.get('current_device_id') || '';
    const now = new Date().toISOString();

    if (revokeOthers) {
      let query = supabaseAdmin
        .from('user_login_sessions')
        .update({ is_revoked: true, revoked_at: now })
        .eq('user_id', userId)
        .eq('is_revoked', false);

      if (currentDeviceId) {
        query = query.neq('device_id', currentDeviceId);
      }

      const { error } = await query;
      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }

      return NextResponse.json({ success: true, revokedAllOthers: true });
    }

    if (!sessionId || !isUuid(sessionId)) {
      return NextResponse.json({ success: false, error: 'Valid session_id is required' }, { status: 400 });
    }

    const { error } = await supabaseAdmin
      .from('user_login_sessions')
      .update({ is_revoked: true, revoked_at: now })
      .eq('id', sessionId)
      .eq('user_id', userId);

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, revokedSessionId: sessionId });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Server error' }, { status: 500 });
  }
}
