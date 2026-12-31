'use client';

import React, { useRef, useState } from 'react';
import { Type, Image as ImageIcon, Upload, Trash2, Loader2, Shield } from 'lucide-react';
import { supabase } from '@/lib/supabase';

export type WatermarkPosition =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'middle-left'
  | 'middle-center'
  | 'middle-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right';

export interface WatermarkSettingsValue {
  enabled: boolean;
  type: 'text' | 'image';
  text: string;
  imageUrl: string;
  position: WatermarkPosition;
  size: number;     // 10 - 100
  opacity: number;  // 10 - 100
}

interface WatermarkSettingsPanelProps {
  value: WatermarkSettingsValue;
  onChange: (next: WatermarkSettingsValue) => void;
  previewImageUrl?: string | null;
  studioName?: string;
}

const POSITIONS: { id: WatermarkPosition; label: string; row: number; col: number }[] = [
  { id: 'top-left', label: 'Top Left', row: 0, col: 0 },
  { id: 'top-center', label: 'Top Center', row: 0, col: 1 },
  { id: 'top-right', label: 'Top Right', row: 0, col: 2 },
  { id: 'middle-left', label: 'Middle Left', row: 1, col: 0 },
  { id: 'middle-center', label: 'Center', row: 1, col: 1 },
  { id: 'middle-right', label: 'Middle Right', row: 1, col: 2 },
  { id: 'bottom-left', label: 'Bottom Left', row: 2, col: 0 },
  { id: 'bottom-center', label: 'Bottom Center', row: 2, col: 1 },
  { id: 'bottom-right', label: 'Bottom Right', row: 2, col: 2 },
];

function getOverlayAlignmentClasses(pos: WatermarkPosition): string {
  switch (pos) {
    case 'top-left': return 'items-start justify-start';
    case 'top-center': return 'items-start justify-center';
    case 'top-right': return 'items-start justify-end';
    case 'middle-left': return 'items-center justify-start';
    case 'middle-center': return 'items-center justify-center';
    case 'middle-right': return 'items-center justify-end';
    case 'bottom-left': return 'items-end justify-start';
    case 'bottom-center': return 'items-end justify-center';
    case 'bottom-right':
    default:
      return 'items-end justify-end';
  }
}

/**
 * Compress any PNG watermark logo into a crisp transparent WebP/PNG (<= 60 KB)
 * so uploads stay tiny in KB without losing logo transparency.
 */
async function compressWatermarkLogo(file: File): Promise<File> {
  return new Promise((resolve) => {
    const img = new window.Image();
    const url = URL.createObjectURL(file);
    img.onload = async () => {
      URL.revokeObjectURL(url);
      let maxDim = 512;
      let quality = 0.85;
      let bestBlob: Blob | null = null;

      for (let i = 0; i < 4; i++) {
        let w = img.width;
        let h = img.height;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.clearRect(0, 0, w, h); // preserve PNG transparency
        ctx.drawImage(img, 0, 0, w, h);
        const blob = await new Promise<Blob | null>((res) =>
          canvas.toBlob((b) => res(b), 'image/webp', quality)
        );
        if (blob) {
          bestBlob = blob;
          if (blob.size <= 55 * 1024) break;
        }
        quality = Math.max(0.5, quality - 0.12);
        maxDim = Math.max(256, Math.round(maxDim * 0.78));
      }

      if (!bestBlob) return resolve(file);
      resolve(new File([bestBlob], `wm_${Date.now()}.webp`, { type: 'image/webp' }));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

export default function WatermarkSettingsPanel({
  value,
  onChange,
  previewImageUrl,
  studioName = 'Filmify Weddings',
}: WatermarkSettingsPanelProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const patch = (partial: Partial<WatermarkSettingsValue>) => {
    onChange({ ...value, ...partial });
  };

  const deleteFromB2 = async (url?: string) => {
    if (!url || url.startsWith('data:')) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      await fetch('/api/upload/moodboard', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ url }),
      });
    } catch {}
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const oldUrl = value.imageUrl;
      const compressed = await compressWatermarkLogo(file);
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;

      const formData = new FormData();
      formData.append('file', compressed);
      formData.append('folder', 'gallery-watermarks');

      let uploadedUrl: string | null = null;
      const res = await fetch('/api/upload/moodboard', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: formData,
      });
      if (res.ok) {
        const json = await res.json();
        if (json?.url) uploadedUrl = json.url;
      }

      if (!uploadedUrl) {
        uploadedUrl = await new Promise<string | null>((res) => {
          const reader = new FileReader();
          reader.onload = () => res(typeof reader.result === 'string' ? reader.result : null);
          reader.onerror = () => res(null);
          reader.readAsDataURL(compressed);
        });
      }

      if (uploadedUrl) {
        patch({ type: 'image', imageUrl: uploadedUrl });
        if (oldUrl && oldUrl !== uploadedUrl) {
          deleteFromB2(oldUrl);
        }
      }
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveLogo = () => {
    const oldUrl = value.imageUrl;
    patch({ imageUrl: '' });
    deleteFromB2(oldUrl);
  };

  const sizePct = Math.min(100, Math.max(10, Number(value.size) || 24));
  const opacityVal = Math.min(100, Math.max(10, Number(value.opacity) || 60)) / 100;

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-[#FAF9F5] border border-[#E7E2D8] space-y-4">
      {/* Header + Master Toggle */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-amber-600" />
            <span className="text-xs font-bold text-zinc-900">Image Watermark</span>
          </div>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Applied automatically on all downloaded photos of this event.
          </p>
        </div>

        <button
          type="button"
          onClick={() => patch({ enabled: !value.enabled })}
          className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 ${
            value.enabled ? 'bg-amber-500' : 'bg-zinc-200'
          }`}
        >
          <span
            className={`w-4 h-4 rounded-full bg-white absolute top-1 transition-transform ${
              value.enabled ? 'left-6' : 'left-1'
            }`}
          />
        </button>
      </div>

      {value.enabled && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-[#E7E2D8]">
          {/* Left: Controls */}
          <div className="space-y-4">
            {/* Watermark Mode Selector */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-white border border-[#E7E2D8]">
              <button
                type="button"
                onClick={() => patch({ type: 'text' })}
                className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  value.type === 'text'
                    ? 'bg-amber-500 text-white shadow-2xs'
                    : 'text-zinc-600 hover:bg-zinc-50'
                }`}
              >
                <Type className="w-3.5 h-3.5" />
                <span>Text</span>
              </button>
              <button
                type="button"
                onClick={() => patch({ type: 'image' })}
                className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  value.type === 'image'
                    ? 'bg-amber-500 text-white shadow-2xs'
                    : 'text-zinc-600 hover:bg-zinc-50'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Image (PNG)</span>
              </button>
            </div>

            {/* Mode Content */}
            {value.type === 'text' ? (
              <div>
                <label className="block text-[11px] font-bold text-zinc-700 mb-1">Watermark Text</label>
                <input
                  type="text"
                  value={value.text}
                  onChange={(e) => patch({ text: e.target.value })}
                  placeholder={`© ${studioName}`}
                  className="w-full px-3 py-2 bg-white rounded-xl border border-[#E7E2D8] text-xs font-semibold text-zinc-900 focus:outline-hidden focus:border-amber-500"
                />
              </div>
            ) : (
              <div className="space-y-2">
                <label className="block text-[11px] font-bold text-zinc-700">Watermark PNG Logo</label>
                {value.imageUrl ? (
                  <div className="flex items-center gap-3 p-2.5 rounded-xl bg-white border border-[#E7E2D8]">
                    <div className="w-14 h-14 rounded-lg bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#fff_0%_50%)_0_0/12px_12px] border border-zinc-200 flex items-center justify-center p-1 shrink-0">
                      <img src={value.imageUrl} alt="Watermark" className="max-w-full max-h-full object-contain" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-zinc-800 truncate">Logo uploaded</p>
                      <div className="flex items-center gap-3 mt-1">
                        <button
                          type="button"
                          onClick={() => fileRef.current?.click()}
                          className="text-[11px] font-bold text-amber-700 hover:underline cursor-pointer"
                        >
                          Replace
                        </button>
                        <button
                          type="button"
                          onClick={handleRemoveLogo}
                          className="text-[11px] font-bold text-rose-600 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" /> Remove
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileRef.current?.click()}
                    className="w-full py-4 px-3 rounded-xl border-2 border-dashed border-amber-300 bg-white hover:bg-amber-50/50 text-xs font-bold text-amber-800 flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-60"
                  >
                    {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    <span>{uploading ? 'Uploading...' : 'Upload PNG Logo'}</span>
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/webp,image/*"
                  className="hidden"
                  onChange={handleUploadLogo}
                />
              </div>
            )}

            {/* Size Slider */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-zinc-700">Size</span>
                <span className="font-mono font-bold text-amber-700">{sizePct}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={80}
                value={sizePct}
                onChange={(e) => patch({ size: Number(e.target.value) })}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            {/* Opacity Slider */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-zinc-700">Opacity</span>
                <span className="font-mono font-bold text-amber-700">{Math.round(opacityVal * 100)}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                value={Math.round(opacityVal * 100)}
                onChange={(e) => patch({ opacity: Number(e.target.value) })}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>
          </div>

          {/* Right: Live Preview with 9-Dot Position Selector */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-zinc-700">Live Preview (Click any dot to place)</span>
              <span className="text-[10px] font-semibold text-zinc-500">
                {POSITIONS.find((p) => p.id === value.position)?.label || 'Bottom Right'}
              </span>
            </div>

            <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden border border-[#E7E2D8] bg-zinc-900 select-none shadow-sm">
              {previewImageUrl ? (
                <img
                  src={previewImageUrl}
                  alt="Watermark Preview"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-stone-700 via-stone-800 to-stone-900" />
              )}

              {/* Subtle dim so dots remain visible */}
              <div className="absolute inset-0 bg-black/15 pointer-events-none" />

              {/* Rendered Watermark Overlay */}
              <div className={`absolute inset-0 p-3 flex pointer-events-none ${getOverlayAlignmentClasses(value.position)}`}>
                <div
                  style={{
                    opacity: opacityVal,
                    maxWidth: `${sizePct}%`,
                  }}
                  className="transition-all duration-150"
                >
                  {value.type === 'image' && value.imageUrl ? (
                    <img
                      src={value.imageUrl}
                      alt="WM"
                      style={{ width: `${Math.max(40, sizePct * 3.2)}px`, maxWidth: '100%' }}
                      className="object-contain drop-shadow"
                    />
                  ) : (
                    <span
                      style={{ fontSize: `${Math.max(10, Math.round(sizePct * 0.42))}px` }}
                      className="font-bold text-white tracking-wide whitespace-nowrap drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]"
                    >
                      {value.text || `© ${studioName}`}
                    </span>
                  )}
                </div>
              </div>

              {/* 9-Dot Position Grid (Top 3, Middle 3, Bottom 3) */}
              <div className="absolute inset-0 p-3 grid grid-cols-3 grid-rows-3">
                {POSITIONS.map((p) => {
                  const active = value.position === p.id;
                  const justify = p.col === 0 ? 'justify-self-start' : p.col === 1 ? 'justify-self-center' : 'justify-self-end';
                  const align = p.row === 0 ? 'self-start' : p.row === 1 ? 'self-center' : 'self-end';
                  return (
                    <button
                      key={p.id}
                      type="button"
                      title={p.label}
                      onClick={() => patch({ position: p.id })}
                      className={`${justify} ${align} w-5 h-5 rounded-full flex items-center justify-center transition cursor-pointer ${
                        active
                          ? 'bg-amber-500 ring-2 ring-white shadow-md scale-110'
                          : 'bg-white/40 hover:bg-white/80 ring-1 ring-black/20'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-white' : 'bg-zinc-900/60'}`} />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
