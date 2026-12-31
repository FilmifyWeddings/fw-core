import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SidebarLayout } from "@/components/sidebar-layout";
import { Suspense } from "react";
import { VersionGuard } from "@/components/VersionGuard";
import { AuthRedirectGuard } from "@/components/AuthRedirectGuard";
import { LoginSessionTracker } from "@/components/settings/LoginSessionTracker";
import { WorkspaceProvider } from "@/lib/context/BhamstraContext";
import { QueryProvider } from "@/providers/QueryProvider";
import { WorkspaceDataProvider } from "@/context/WorkspaceDataContext";
import { RouteProgressBar } from "@/components/ui/RouteProgressBar";

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export const metadata: Metadata = {
  metadataBase: new URL('https://studiocore.in'),
  title: {
    default: 'Studio Core - Operating System & CRM for Creative Studios',
    template: '%s | Studio Core',
  },
  description: 'Comprehensive business operating system and CRM for photography studios, cinematographers, and event management professionals. Manage leads, quotations, and team operations.',
  alternates: {
    canonical: 'https://studiocore.in',
  },
  openGraph: {
    title: 'Studio Core - Operating System & CRM for Creative Studios',
    description: 'Comprehensive business operating system and CRM for photography studios, cinematographers, and event management professionals.',
    url: 'https://studiocore.in',
    siteName: 'Studio Core',
    type: 'website',
  },
  other: {
    fast2sms: 'Hy9cjH1qDSJsW6QZlSv4d2ketD4hGR0Y',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en-IN"
      className="antialiased"
      suppressHydrationWarning
    >
      <head>
        <meta name="fast2sms" content="Hy9cjH1qDSJsW6QZlSv4d2ketD4hGR0Y" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* Core UI & Landing Serif Fonts - Non-blocking Asynchronous Render */}
        <link 
          rel="preload"
          as="style"
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,600;1,400&family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600;700&family=Josefin+Sans:ital,wght@0,300;0,400;0,600;0,700;1,400&family=Outfit:wght@400;500;600;700&family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400&family=Roboto:wght@400;500;700;900&display=swap" 
        />
        <link 
          rel="stylesheet" 
          href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,600;1,400&family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600;700&family=Josefin+Sans:ital,wght@0,300;0,400;0,600;0,700;1,400&family=Outfit:wght@400;500;600;700&family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400&family=Roboto:wght@400;500;700;900&display=swap" 
        />
        <noscript>
          <link 
            rel="stylesheet" 
            href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,600;1,400&family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600;700&family=Josefin+Sans:ital,wght@0,300;0,400;0,600;0,700;1,400&family=Outfit:wght@400;500;600;700&family=Plus+Jakarta+Sans:ital,wght@0,400;0,500;0,600;0,700;0,800;1,400&family=Roboto:wght@400;500;700;900&display=swap" 
          />
        </noscript>
        {/* Decorative Quotation Fonts - Truly Non-Blocking Asynchronous Loading */}
        <link 
          rel="stylesheet"
          media="print"
          id="sc-decorative-fonts"
          href="https://fonts.googleapis.com/css2?family=Alex+Brush&family=Baskervville:ital@0;1&family=Bellefair&family=Bodoni+Moda:ital,opsz,wght@0,6..96,400..900;1,6..96,400..900&family=Castoro+Titling&family=Caveat:wght@400;500;600;700&family=Cinzel+Decorative:wght@400;700;900&family=Cinzel:wght@400;600;700;800;900&family=Cormorant+Upright:wght@300;400;500;600;700&family=DM+Serif+Display:ital@0;1&family=Ephesis&family=Fraunces:ital,opsz,wght@0,9..144,300..900;1,9..144,300..900&family=Great+Vibes&family=Italiana&family=Josefin+Sans:ital,wght@0,300;0,400;0,600;1,400&family=Marcellus&family=Montserrat:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&family=Playfair+Display:ital,wght@0,400;0,600;0,700;1,400&family=Prata&family=Syne:wght@400;500;600;700;800&family=Tenor+Sans&family=Urbanist:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&display=swap"
        />
        <script dangerouslySetInnerHTML={{ __html: "try{var f=document.getElementById('sc-decorative-fonts');if(f){f.addEventListener('load',function(){f.media='all';});setTimeout(function(){f.media='all';},1500);}}catch(_){}" }} />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  function safeGet(k) {
                    try { return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage.getItem(k) : null; } catch(_) { return null; }
                  }
                  function safeSet(k, v) {
                    try { if (typeof window !== 'undefined' && window.sessionStorage) window.sessionStorage.setItem(k, v); } catch(_) {}
                  }

                  // 0. Clean up extension-injected attributes (bis_skin_checked) before React hydration to eliminate hydration mismatch errors
                  try {
                    if (typeof document !== 'undefined') {
                      var els = document.querySelectorAll('[bis_skin_checked]');
                      for (var i = 0; i < els.length; i++) {
                        els[i].removeAttribute('bis_skin_checked');
                      }
                    }
                  } catch (_) {}

                  // 0.5 Clean temporary cache-bust query params after successful boot & reset auto-heal counter after 8s stability
                  try {
                    if (typeof window !== 'undefined' && window.location && window.location.search) {
                      var urlObj = new URL(window.location.href);
                      if (urlObj.searchParams.has('_cb') || urlObj.searchParams.has('fresh')) {
                        urlObj.searchParams.delete('_cb');
                        urlObj.searchParams.delete('fresh');
                        var cleanHref = urlObj.pathname + (urlObj.searchParams.toString() ? '?' + urlObj.searchParams.toString() : '') + urlObj.hash;
                        if (window.history && window.history.replaceState) {
                          window.history.replaceState({}, '', cleanHref);
                        }
                      }
                    }
                    setTimeout(function() {
                      safeSet('sc_chunk_reload_count', '0');
                      safeSet('sc_error_reload_count', '0');
                    }, 8000);
                  } catch (_) {}

                  // Cache-busting hard reload helper: bypasses browser (memory cache)/(disk cache) & stale RSC caches
                  window.__scForceCacheBustReload = function(forceManual, targetPath) {
                    try {
                      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                        return false;
                      }
                      var lastReload = safeGet('sc_chunk_reload');
                      var reloadCount = parseInt(safeGet('sc_chunk_reload_count') || '0', 10);
                      var now = Date.now();
                      if (!forceManual && (reloadCount >= 2 || (lastReload && (now - parseInt(lastReload, 10)) <= 8000))) {
                        return false;
                      }
                      safeSet('sc_chunk_reload', String(now));
                      safeSet('sc_chunk_reload_count', String(forceManual ? 0 : reloadCount + 1));
                      if (window.caches && window.caches.keys) {
                        window.caches.keys().then(function(keys) {
                          for (var k = 0; k < keys.length; k++) window.caches.delete(keys[k]);
                        }).catch(function(){});
                      }
                      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
                        navigator.serviceWorker.getRegistrations().then(function(regs) {
                          for (var r = 0; r < regs.length; r++) regs[r].unregister();
                        }).catch(function(){});
                      }
                      var baseOrigin = (window.location && window.location.origin && window.location.origin !== 'null')
                        ? window.location.origin
                        : 'https://studiocore.in';
                      var u = new URL(targetPath || window.location.href, baseOrigin);
                      u.searchParams.delete('fresh');
                      u.searchParams.set('_cb', String(now));
                      // Always use full absolute URL for iOS Chrome / WKWebView compatibility
                      window.location.replace(u.toString());
                      return true;
                    } catch (_) {
                      window.location.reload();
                      return true;
                    }
                  };

                  // 1. Suppress runtime errors from third-party browser extensions (e.g. Urban VPN, ad-blockers)
                  window.addEventListener('error', function(e) {
                    try {
                      var src = (e && (e.filename || (e.error && e.error.stack))) || '';
                      var msg = (e && e.message) || '';
                      if (
                        src.indexOf('chrome-extension://') !== -1 ||
                        src.indexOf('moz-extension://') !== -1 ||
                        msg.indexOf('M_ID') !== -1 ||
                        msg.indexOf('bis_skin_checked') !== -1
                      ) {
                        e.stopImmediatePropagation();
                        e.preventDefault();
                        return true;
                      }

                      // Production Chunk load error & deployment mismatch auto-recovery
                      var target = e.target || e.srcElement;
                      var isAsset = target && (target.tagName === 'SCRIPT' || target.tagName === 'LINK');
                      var assetSrc = (target && (target.src || target.href)) || '';
                      if (
                        (isAsset && assetSrc.indexOf('/_next/static/') !== -1) ||
                        msg.indexOf('ChunkLoadError') !== -1 ||
                        msg.indexOf('Loading chunk') !== -1 ||
                        msg.indexOf('Loading CSS chunk') !== -1
                      ) {
                        if (window.__scForceCacheBustReload) window.__scForceCacheBustReload(false);
                      }
                    } catch (_) {}
                  }, true);

                  window.addEventListener('unhandledrejection', function(e) {
                    try {
                      var reason = (e && (e.reason && (e.reason.stack || e.reason.message))) || '';
                      if (
                        reason.indexOf('chrome-extension://') !== -1 ||
                        reason.indexOf('moz-extension://') !== -1 ||
                        reason.indexOf('M_ID') !== -1
                      ) {
                        e.stopImmediatePropagation();
                        e.preventDefault();
                        return true;
                      }

                      // Production Chunk load error recovery
                      var msg = (e.reason && (e.reason.message || e.reason.name || '')) || '';
                      if (
                        msg.indexOf('ChunkLoadError') !== -1 ||
                        msg.indexOf('Loading chunk') !== -1 ||
                        msg.indexOf('Loading CSS chunk') !== -1 ||
                        msg.indexOf('dynamically imported module') !== -1 ||
                        msg.indexOf('module factory is not available') !== -1
                      ) {
                        if (window.__scForceCacheBustReload) window.__scForceCacheBustReload(false);
                      }
                    } catch (_) {}
                  }, true);

                  // 2. Suppress false-positive hydration warnings caused by browser extensions injecting bis_skin_checked into DOM
                  var origConsoleError = console.error;
                  console.error = function() {
                    var args = Array.prototype.slice.call(arguments);
                    var fullText = args.map(function(a) {
                      return (typeof a === 'string' ? a : (a && a.message) || '');
                    }).join(' ');
                    if (
                      fullText.indexOf('bis_skin_checked') !== -1 ||
                      fullText.indexOf('chrome-extension://') !== -1 ||
                      fullText.indexOf("Cannot read properties of undefined (reading 'M_ID')") !== -1
                    ) {
                      return;
                    }
                    return origConsoleError.apply(console, args);
                  };

                  var origConsoleWarn = console.warn;
                  console.warn = function() {
                    var args = Array.prototype.slice.call(arguments);
                    var fullText = args.map(function(a) {
                      return (typeof a === 'string' ? a : (a && a.message) || '');
                    }).join(' ');
                    if (
                      fullText.indexOf('bis_skin_checked') !== -1 ||
                      fullText.indexOf('chrome-extension://') !== -1
                    ) {
                      return;
                    }
                    return origConsoleWarn.apply(console, args);
                  };

                  // 3. Clean legacy v1 auth token if present
                  try {
                    if (typeof document !== 'undefined' && document.cookie && document.cookie.indexOf('supabase.auth.token') !== -1) {
                      document.cookie = 'supabase.auth.token=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax';
                    }
                  } catch (_) {}
} catch(e){}
              })();
            `,
          }}
        />
      </head>
      <body className="bg-zinc-50 dark:bg-[#070708] text-zinc-900 dark:text-white transition-colors duration-200" suppressHydrationWarning>
        <Suspense fallback={null}>
          <RouteProgressBar />
        </Suspense>
        <AuthRedirectGuard />
        <LoginSessionTracker />
        <QueryProvider>
        <WorkspaceProvider>
          <WorkspaceDataProvider>
            <Suspense fallback={<div className="min-h-screen w-full bg-zinc-50 dark:bg-[#070708] flex flex-col items-center justify-center gap-3 p-6 text-center"><div className="w-8 h-8 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" /><p className="text-xs font-bold text-zinc-400">Loading StudioCore...</p></div>}>
              {process.env.NODE_ENV === 'production' ? (
                <VersionGuard>
                  <SidebarLayout>{children}</SidebarLayout>
                </VersionGuard>
              ) : (
                <SidebarLayout>{children}</SidebarLayout>
              )}
            </Suspense>
          </WorkspaceDataProvider>
        </WorkspaceProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
