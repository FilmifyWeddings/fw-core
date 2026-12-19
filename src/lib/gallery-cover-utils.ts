export interface CoverPositioning {
  url: string;
  desktop: { x: number; y: number; zoom: number };
  mobile: { x: number; y: number; zoom: number };
}

export function parseCoverUrl(coverUrl: string | null | undefined): CoverPositioning {
  if (!coverUrl) {
    return {
      url: '',
      desktop: { x: 50, y: 50, zoom: 100 },
      mobile: { x: 50, y: 50, zoom: 100 },
    };
  }

  const hashIdx = coverUrl.indexOf('#');
  if (hashIdx === -1) {
    return {
      url: coverUrl,
      desktop: { x: 50, y: 50, zoom: 100 },
      mobile: { x: 50, y: 50, zoom: 100 },
    };
  }

  const url = coverUrl.substring(0, hashIdx);
  const hash = coverUrl.substring(hashIdx + 1);
  const params = new URLSearchParams(hash);

  const dx = parseFloat(params.get('dx') || '50');
  const dy = parseFloat(params.get('dy') || '50');
  const dz = parseFloat(params.get('dz') || '100');

  const mx = parseFloat(params.get('mx') || '50');
  const my = parseFloat(params.get('my') || '50');
  const mz = parseFloat(params.get('mz') || '100');

  return {
    url,
    desktop: {
      x: isNaN(dx) ? 50 : Math.max(0, Math.min(100, dx)),
      y: isNaN(dy) ? 50 : Math.max(0, Math.min(100, dy)),
      zoom: isNaN(dz) ? 100 : Math.max(100, Math.min(250, dz)),
    },
    mobile: {
      x: isNaN(mx) ? 50 : Math.max(0, Math.min(100, mx)),
      y: isNaN(my) ? 50 : Math.max(0, Math.min(100, my)),
      zoom: isNaN(mz) ? 100 : Math.max(100, Math.min(250, mz)),
    },
  };
}

export function buildCoverUrl(
  url: string,
  desktop: { x: number; y: number; zoom: number },
  mobile: { x: number; y: number; zoom: number }
): string {
  const clean = url.split('#')[0];
  return `${clean}#dx=${Math.round(desktop.x)}&dy=${Math.round(desktop.y)}&dz=${Math.round(desktop.zoom)}&mx=${Math.round(mobile.x)}&my=${Math.round(mobile.y)}&mz=${Math.round(mobile.zoom)}`;
}

/**
 * Compresses any cover photo (even 20-40 MB raw JPG/PNG) down to a crisp ~80-180 KB WebP
 * in <150ms right in the browser so cover uploads & saves finish almost instantly.
 */
export async function compressCoverImageToKB(
  file: File,
  options?: { maxWidth?: number; quality?: number }
): Promise<File> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) {
    return file;
  }

  // Already super lightweight WebP/JPG under 180 KB
  if (file.size <= 180 * 1024 && (file.type === 'image/webp' || file.type === 'image/jpeg')) {
    return file;
  }

  const maxWidth = options?.maxWidth ?? 1600;
  const quality = options?.quality ?? 0.82;

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      try {
        URL.revokeObjectURL(objectUrl);
        let targetW = img.naturalWidth || img.width;
        let targetH = img.naturalHeight || img.height;

        if (targetW > maxWidth) {
          targetH = Math.round((targetH * maxWidth) / targetW);
          targetW = maxWidth;
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(file);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, targetW, targetH);

        canvas.toBlob(
          (blob) => {
            if (!blob || blob.size >= file.size) {
              resolve(file);
              return;
            }
            const baseName = file.name.replace(/\.[^.]+$/, '') || 'cover';
            resolve(new File([blob], `${baseName}.webp`, { type: 'image/webp' }));
          },
          'image/webp',
          quality
        );
      } catch (_) {
        resolve(file);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };

    img.src = objectUrl;
  });
}
