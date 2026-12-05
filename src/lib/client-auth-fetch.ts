import { supabase } from '@/lib/supabase';

let memAccessToken = '';
let memAccessTokenExpMs = 0;

function parseJwtExpMs(jwt: string): number {
  try {
    const parts = jwt.split('.');
    if (parts.length !== 3) return 0;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = typeof atob === 'function'
      ? atob(base64)
      : Buffer.from(base64, 'base64').toString('utf-8');
    const payload = JSON.parse(json);
    return typeof payload?.exp === 'number' ? payload.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

export async function getFastAccessToken(forceRefresh = false): Promise<string | undefined> {
  const now = Date.now();
  if (!forceRefresh && memAccessToken && memAccessTokenExpMs > now + 60_000) {
    return memAccessToken;
  }
  try {
    let token: string | undefined;
    if (forceRefresh) {
      const { data } = await supabase.auth.refreshSession();
      token = data.session?.access_token;
    } else {
      const { data } = await supabase.auth.getSession();
      token = data.session?.access_token;
      if (!token) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        token = refreshed.session?.access_token;
      }
    }
    if (token) {
      memAccessToken = token;
      memAccessTokenExpMs = parseJwtExpMs(token) || (now + 5 * 60_000);
    }
    return token;
  } catch {
    return undefined;
  }
}

/**
 * Authenticated fetch wrapper for client components.
 * Attaches the current Supabase JWT Bearer token + cookies, retries once after
 * refreshing the session on HTTP 401, and throws structured errors on failure.
 */
export async function authFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const buildHeaders = async (forceRefresh = false): Promise<Headers> => {
    const headers = new Headers(init.headers || {});
    if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
      headers.set('Content-Type', 'application/json');
    }
    const token = await getFastAccessToken(forceRefresh);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return headers;
  };

  let res = await fetch(url, {
    ...init,
    credentials: 'include',
    headers: await buildHeaders(false),
  });

  if (res.status === 401) {
    res = await fetch(url, {
      ...init,
      credentials: 'include',
      headers: await buildHeaders(true),
    });
  }

  return res;
}

export async function authFetchJson<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await authFetch(url, init);
  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`Invalid JSON response (${res.status}) from ${url}`);
  }
  if (!res.ok || json?.success === false) {
    throw new Error(json?.error || json?.message || `Request failed with status ${res.status}`);
  }
  return json as T;
}
