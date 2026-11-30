import { createClient } from '@supabase/supabase-js';
import { createBrowserClient } from '@supabase/ssr';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder-url.supabase.co';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || 'placeholder-service-key';

// Helper to completely purge corrupted auth cookies across domains and paths
export function clearAllSupabaseAuthCookies() {
  if (typeof document === 'undefined') return;
  try {
    const raw = document.cookie;
    if (!raw) return;
    const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
    const rootDomain = hostname.startsWith('www.') ? hostname.substring(4) : hostname;
    const domains = [undefined, hostname, `.${hostname}`, `.${rootDomain}`].filter(Boolean);
    const paths = ['/', '/workspace', '/dashboard', '/api'];

    raw.split(';').forEach((cookieStr) => {
      const trimmed = cookieStr.trim();
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx !== -1) {
        const name = trimmed.substring(0, eqIdx).trim();
        if (name.includes('auth-token') || name.startsWith('sb-') || name.includes('-token')) {
          paths.forEach((p) => {
            domains.forEach((d) => {
              const dPart = d ? `; domain=${d}` : '';
              document.cookie = `${name}=; path=${p}${dPart}; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`;
            });
          });
        }
      }
    });
  } catch (_) {}
}

// Resilient fetch wrapper with 18s per-attempt timeout and automatic retry on transient 522/502-504/network glitches (GET/HEAD)
const customResilientFetch = async (url: RequestInfo | URL, options: RequestInit = {}): Promise<Response> => {
  const method = (options.method || 'GET').toUpperCase();
  const isIdempotent = method === 'GET' || method === 'HEAD';
  const maxAttempts = isIdempotent ? 3 : 1;

  let lastError: any = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 18000);
    const originalSignal = options.signal;
    const onAbort = () => controller.abort();
    if (originalSignal) {
      if (originalSignal.aborted) {
        clearTimeout(timeoutId);
        throw new DOMException('Aborted', 'AbortError');
      }
      originalSignal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      clearTimeout(timeoutId);
      if (originalSignal) originalSignal.removeEventListener('abort', onAbort);

      // Retry transient Cloudflare/Supabase gateway errors on idempotent reads
      if (isIdempotent && attempt < maxAttempts && [502, 503, 504, 520, 521, 522, 523, 524].includes(res.status)) {
        await new Promise((r) => setTimeout(r, 600 * attempt));
        continue;
      }
      return res;
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (originalSignal) originalSignal.removeEventListener('abort', onAbort);
      lastError = err;
      if (originalSignal?.aborted) throw err;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 600 * attempt));
        continue;
      }
      throw err;
    }
  }
  throw lastError || new Error('Database request failed');
};

// Standard client for client-side or scoped user actions with native @supabase/ssr cookie sync
export const supabase = typeof window !== 'undefined'
  ? createBrowserClient(supabaseUrl, supabaseAnonKey, {
      isSingleton: true,
      global: {
        fetch: customResilientFetch,
      },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      cookieOptions: {
        path: '/',
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        maxAge: 60 * 60 * 24 * 365, // 365 days persistent session (prevents mobile/iOS session cookie wipe)
      },
    })
  : createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        fetch: customResilientFetch,
      },
    });

// Admin client for backend operations (webhooks, cron tasks) that bypass RLS
export const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    storageKey: 'sb-admin-auth-token',
  },
  global: {
    fetch: customResilientFetch,
  },
});
