'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';

function forceCacheBustReload(forceManual = false) {
  if (typeof window === 'undefined') return;
  try {
    if (forceManual) {
      sessionStorage.removeItem('sc_error_reload_count');
      sessionStorage.removeItem('sc_chunk_reload_count');
      sessionStorage.removeItem('sc_ws_error_reload_count');
    }
    if ((window as any).__scForceCacheBustReload) {
      const triggered = (window as any).__scForceCacheBustReload(forceManual);
      if (triggered || !forceManual) return;
    }
    const now = Date.now();
    if ('caches' in window && window.caches?.keys) {
      window.caches.keys().then((keys) => keys.forEach((k) => window.caches.delete(k))).catch(() => {});
    }
    const u = new URL(window.location.href);
    u.searchParams.delete('fresh');
    u.searchParams.set('_cb', String(now));
    window.location.replace(u.toString());
  } catch (_) {
    window.location.reload();
  }
}

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const isStaleBundleError = Boolean(
    error?.name === 'ChunkLoadError' ||
    (error?.message && /(?:is not defined|Loading chunk|Loading CSS chunk|ChunkLoadError|dynamically imported module|module factory)/i.test(error.message))
  );

  useEffect(() => {
    console.error('[Root App Error Caught by Boundary]:', error);
    if (isStaleBundleError && typeof window !== 'undefined') {
      try {
        const lastReload = Number(sessionStorage.getItem('sc_error_reload_at') || 0);
        const count = Number(sessionStorage.getItem('sc_error_reload_count') || 0);
        if (count < 2 && Date.now() - lastReload > 10000) {
          sessionStorage.setItem('sc_error_reload_at', String(Date.now()));
          sessionStorage.setItem('sc_error_reload_count', String(count + 1));
          forceCacheBustReload(false);
        }
      } catch (_) {}
    }
  }, [error, isStaleBundleError]);

  return (
    <div className="min-h-[80vh] w-full flex items-center justify-center p-6 bg-[#FAF9F6] font-sans">
      <div className="max-w-md w-full bg-white rounded-3xl p-8 border border-zinc-200 shadow-xl text-center space-y-6">
        <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200/60 flex items-center justify-center mx-auto shadow-xs">
          <AlertTriangle className="w-7 h-7" />
        </div>

        <div className="space-y-2">
          <h2 className="text-xl font-black text-zinc-900 tracking-tight">Something went wrong</h2>
          <p className="text-xs text-zinc-500 font-medium leading-relaxed">
            {isStaleBundleError
              ? 'A newer version of StudioCore was deployed. Reloading to load the latest files.'
              : 'An unexpected interface error occurred while loading this page.'}
          </p>
        </div>

        {error?.message && (
          <div className="bg-zinc-50 rounded-2xl p-3 border border-zinc-200/80 text-[11px] font-mono text-zinc-600 break-words select-all max-h-24 overflow-y-auto">
            {error.message}
          </div>
        )}

        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            onClick={() => (isStaleBundleError ? forceCacheBustReload(true) : reset())}
            className="px-5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold transition flex items-center gap-2 shadow-xs cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>

          <Link
            href="/"
            className="px-5 py-2.5 rounded-xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 text-xs font-bold transition flex items-center gap-2 cursor-pointer"
          >
            <Home className="w-3.5 h-3.5 text-zinc-500" />
            <span>Go to Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
