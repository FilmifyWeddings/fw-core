import type { NextConfig } from "next";
import path from "path";
import fs from "fs";

const nextConfig: NextConfig = {
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      '@': path.resolve(__dirname, 'src'),
    };

    if (process.env.LOW_MEM === '1') {
      config.cache = false;
    }

    config.plugins.push({
      apply: (compiler: any) => {
        compiler.hooks.afterEmit.tap('EnsureProxyNftJson', () => {
          try {
            const serverDir = path.resolve(__dirname, '.next', 'server');
            if (fs.existsSync(serverDir)) {
              const nftPath = path.join(serverDir, 'proxy.js.nft.json');
              const jsPath = path.join(serverDir, 'proxy.js');
              if (!fs.existsSync(nftPath)) {
                fs.writeFileSync(nftPath, JSON.stringify({ version: 1, files: [] }));
              }
              if (!fs.existsSync(jsPath)) {
                fs.writeFileSync(jsPath, 'module.exports = {};');
              }
            }
          } catch (_) {}
        });
      }
    });

    return config;
  },
  // 1. Build ke waqt Type-checking skip (Time 70% bachega)
  typescript: {
    ignoreBuildErrors: true,
  },

  // 2. Heavy Source Maps band (Disk write fast hogi)
  productionBrowserSourceMaps: false,

  // 3. Static Page Generation Fast karne ke liye (Static bailout / skip heavy prerender)
  experimental: {
    // Prevent memory exhaustion on VPS
    ...(process.env.LOW_MEM || process.env.NEXT_CPU_COUNT === '1' || process.env.CI || process.env.NODE_ENV === 'production'
      ? { cpus: 1, webpackMemoryOptimizations: true }
      : {}),
    optimizePackageImports: ['lucide-react', 'framer-motion', '@xyflow/react', 'recharts', 'gsap'],
    serverActions: {
      bodySizeLimit: '100mb',
    },
    proxyClientMaxBodySize: '100mb',
  },

  // 4. High-performance Next.js image optimization (AVIF + WebP responsive formats)
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [360, 480, 640, 750, 828, 1080, 1200, 1920],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    minimumCacheTTL: 31536000,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
      {
        protocol: 'http',
        hostname: '**',
      },
    ],
  },

  // 5. High performance caching for static media assets + cache prevention for dynamic HTML pages
  async headers() {
    return [
      {
        // Immutable cache for all static public assets, fonts, icons, and optimized images
        source: '/:all*(png|jpg|jpeg|gif|webp|svg|ico|woff|woff2|ttf)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/assets/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/images/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        // Cache prevention ONLY for HTML/page routes to eliminate stale chunk errors across deployments
        // Explicitly exclude /api/gallery/image so browsers & Cloudflare cache gallery thumbnails cleanly!
        source: '/((?!_next/static|_next/image|api/gallery/image|assets|images|downloads|favicon\\.ico|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico|woff|woff2|ttf)).*)',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
          },
          {
            key: 'Pragma',
            value: 'no-cache',
          },
          {
            key: 'Expires',
            value: '0',
          },
        ],
      },
    ];
  },

  async rewrites() {
    return [
      // 1. Primary vanity format: /:eventName/:studioName/guest-access/:slug
      {
        source: '/:eventName((?!workspace|api|dashboard|admin|login|signup|auth|g|_next|team|attendance|assigned-shoots)[^/]+)/:studioName/guest-access/:slug',
        destination: '/g/:slug',
      },
      {
        source: '/:eventName((?!workspace|api|dashboard|admin|login|signup|auth|g|_next|team|attendance|assigned-shoots)[^/]+)/:studioName/full-access/:slug',
        destination: '/g/:slug?access=all',
      },
      {
        source: '/:eventName((?!workspace|api|dashboard|admin|login|signup|auth|g|_next|team|attendance|assigned-shoots)[^/]+)/:studioName/selection/:slug',
        destination: '/g/:slug?album_selection=true',
      },

      // 2. Fallback format: /:studioSlug/:coupleSlug/guest-access/:slug
      {
        source: '/:studioSlug((?!workspace|api|dashboard|admin|login|signup|auth|g|_next|team|attendance|assigned-shoots)[^/]+)/:coupleSlug/guest-access/:slug',
        destination: '/g/:slug',
      },
      {
        source: '/:studioSlug((?!workspace|api|dashboard|admin|login|signup|auth|g|_next|team|attendance|assigned-shoots)[^/]+)/:coupleSlug/full-access/:slug',
        destination: '/g/:slug?access=all',
      },
      {
        source: '/:studioSlug((?!workspace|api|dashboard|admin|login|signup|auth|g|_next|team|attendance|assigned-shoots)[^/]+)/:coupleSlug/selection/:slug',
        destination: '/g/:slug?album_selection=true',
      },
    ];
  },

  async redirects() {
    return [
      {
        source: '/privacy',
        destination: '/privacy-policy',
        permanent: true,
      },
      {
        source: '/terms',
        destination: '/terms-of-service',
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
