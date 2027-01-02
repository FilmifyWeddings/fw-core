import { supabaseAdmin } from '@/lib/supabase';

export interface GalleryWatermarkConfig {
  watermarkEnabled?: boolean;
  watermarkType?: 'text' | 'image';
  watermarkText?: string;
  watermarkImageUrl?: string;
  watermarkPosition?:
    | 'top-left' | 'top-center' | 'top-right'
    | 'middle-left' | 'middle-center' | 'middle-right'
    | 'bottom-left' | 'bottom-center' | 'bottom-right';
  watermarkSize?: number;    // 10 - 80 (%)
  watermarkOpacity?: number; // 10 - 100 (%)
}

// Lightweight in-memory caches (60s gallery config, 5m logo buffer)
const galleryWmCache = new Map<string, { ts: number; cfg: GalleryWatermarkConfig | null }>();
const logoBufCache = new Map<string, { ts: number; buf: Buffer }>();

export async function getGalleryWatermarkConfig(galleryId?: string | null): Promise<GalleryWatermarkConfig | null> {
  if (!galleryId) return null;
  const cached = galleryWmCache.get(galleryId);
  if (cached && Date.now() - cached.ts < 60_000) return cached.cfg;

  try {
    const { data, error } = await supabaseAdmin
      .from('event_galleries')
      .select('raw_payload')
      .eq('id', galleryId)
      .maybeSingle();

    if (error) {
      console.warn('[getGalleryWatermarkConfig] DB error:', error.message);
      return null;
    }

    const design = (data?.raw_payload as any)?.design;
    const cfg: GalleryWatermarkConfig | null = design?.watermarkEnabled
      ? {
          watermarkEnabled: true,
          watermarkType: design.watermarkType === 'image' ? 'image' : 'text',
          watermarkText: String(design.watermarkText || ''),
          watermarkImageUrl: String(design.watermarkImageUrl || ''),
          watermarkPosition: design.watermarkPosition || 'bottom-right',
          watermarkSize: Number(design.watermarkSize) || 24,
          watermarkOpacity: Number(design.watermarkOpacity) || 55,
        }
      : null;

    galleryWmCache.set(galleryId, { ts: Date.now(), cfg });
    return cfg;
  } catch {
    return null;
  }
}

async function fetchLogoBuffer(url: string): Promise<Buffer | null> {
  if (!url) return null;
  if (url.startsWith('data:')) {
    const b64 = url.split(',')[1];
    return b64 ? Buffer.from(b64, 'base64') : null;
  }
  const cached = logoBufCache.get(url);
  if (cached && Date.now() - cached.ts < 5 * 60_000) return cached.buf;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct && !ct.startsWith('image/')) return null;
    const ab = await res.arrayBuffer();
    const buf = Buffer.from(ab);
    if (logoBufCache.size >= 30) {
      const oldestKey = logoBufCache.keys().next().value;
      if (oldestKey) logoBufCache.delete(oldestKey);
    }
    logoBufCache.set(url, { ts: Date.now(), buf });
    return buf;
  } catch {
    return null;
  }
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function computeCoords(
  pos: string,
  baseW: number,
  baseH: number,
  wmW: number,
  wmH: number
): { left: number; top: number } {
  const padX = Math.max(16, Math.round(baseW * 0.03));
  const padY = Math.max(16, Math.round(baseH * 0.03));

  let left = baseW - wmW - padX;
  if (pos.includes('left')) left = padX;
  else if (pos.endsWith('center')) left = Math.round((baseW - wmW) / 2);

  let top = baseH - wmH - padY;
  if (pos.startsWith('top')) top = padY;
  else if (pos.startsWith('middle')) top = Math.round((baseH - wmH) / 2);

  return {
    left: Math.max(0, Math.min(baseW - wmW, left)),
    top: Math.max(0, Math.min(baseH - wmH, top)),
  };
}

/**
 * Applies text or PNG image watermark onto a full-resolution photo buffer using sharp.
 * Preserves full original resolution & high quality (mozjpeg quality 96).
 */
export async function applyWatermarkToBuffer(
  imageBuffer: Buffer,
  cfg: GalleryWatermarkConfig | null
): Promise<Buffer> {
  if (!cfg || !cfg.watermarkEnabled) return imageBuffer;

  try {
    const sharp = (await import('sharp')).default;
    const baseImg = sharp(imageBuffer).rotate();
    const meta = await baseImg.metadata();
    const isRotated = (meta.orientation || 1) >= 5;
    const rawW = meta.width || 1600;
    const rawH = meta.height || 1067;
    const baseW = isRotated ? rawH : rawW;
    const baseH = isRotated ? rawW : rawH;

    const sizePct = Math.min(80, Math.max(10, Number(cfg.watermarkSize) || 24));
    const opacity = Math.min(1, Math.max(0.1, (Number(cfg.watermarkOpacity) || 55) / 100));
    const pos = cfg.watermarkPosition || 'bottom-right';

    let overlayBuf: Buffer | null = null;
    let wmW = 0;
    let wmH = 0;

    if (cfg.watermarkType === 'image' && cfg.watermarkImageUrl) {
      const rawLogo = await fetchLogoBuffer(cfg.watermarkImageUrl);
      if (rawLogo) {
        const targetW = Math.max(48, Math.round((baseW * sizePct) / 100));
        const maxH = Math.max(48, Math.round(baseH * 0.8));
        const resized = await sharp(rawLogo)
          .resize({ width: targetW, height: maxH, fit: 'inside', withoutEnlargement: false })
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });

        // Multiply alpha channel by opacity cleanly
        const pixels = Buffer.from(resized.data);
        for (let i = 3; i < pixels.length; i += 4) {
          pixels[i] = Math.round(pixels[i] * opacity);
        }
        overlayBuf = await sharp(pixels, {
          raw: {
            width: resized.info.width,
            height: resized.info.height,
            channels: 4,
          },
        })
          .png()
          .toBuffer();
        wmW = resized.info.width;
        wmH = resized.info.height;
      }
    } else if (cfg.watermarkText && cfg.watermarkText.trim()) {
      const text = escapeXml(cfg.watermarkText.trim());
      const fontSize = Math.max(18, Math.round((baseW * (sizePct * 0.16)) / 100));
      wmW = Math.min(baseW - 32, Math.max(120, Math.round(text.length * fontSize * 0.62) + 28));
      wmH = Math.round(fontSize * 1.7);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${wmW}" height="${wmH}">
        <style>
          .wm { font-family: Georgia, Arial, sans-serif; font-size: ${fontSize}px; font-weight: 700; fill: #FFFFFF; fill-opacity: ${opacity.toFixed(2)}; }
          .sh { font-family: Georgia, Arial, sans-serif; font-size: ${fontSize}px; font-weight: 700; fill: #000000; fill-opacity: ${(opacity * 0.45).toFixed(2)}; }
        </style>
        <text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle" class="sh" dx="2" dy="2">${text}</text>
        <text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle" class="wm">${text}</text>
      </svg>`;
      overlayBuf = Buffer.from(svg);
    }

    if (!overlayBuf || wmW === 0 || wmH === 0) return imageBuffer;

    const { left, top } = computeCoords(pos, baseW, baseH, wmW, wmH);
    return await baseImg
      .composite([{ input: overlayBuf, left, top }])
      .jpeg({ quality: 96, chromaSubsampling: '4:4:4', mozjpeg: true })
      .toBuffer();
  } catch (err) {
    console.warn('[applyWatermark] failed, serving original:', err);
    return imageBuffer;
  }
}
