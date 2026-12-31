'use client';

import React, { useRef, useState } from 'react';
import { Upload, X, Eye, Loader2, Image as ImageIcon } from 'lucide-react';
import { supabase } from '@/lib/supabase';

export interface PaymentProofUploaderProps {
  value: string[];
  onChange: (urls: string[]) => void;
  maxImages?: number;
  folder?: string;
  label?: string;
  disabled?: boolean;
}

/**
 * Ultra-lightweight client-side WebP compressor for payment proof screenshots.
 * Keeps dates, amounts, and UTR text sharp/readable while shrinking multi-MB
 * phone screenshots down to ~20–40 KB before uploading to Backblaze B2.
 */
async function compressProofImage(file: File): Promise<{ file: File; originalBytes: number; compressedBytes: number }> {
  const originalBytes = file.size;
  return new Promise((resolve) => {
    const img = new window.Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = async () => {
      URL.revokeObjectURL(objUrl);
      let maxDim = 960; // sharp enough for small receipt dates & UTR numbers
      let quality = 0.62;
      let bestBlob: Blob | null = null;

      for (let attempt = 0; attempt < 6; attempt++) {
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
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        const blob = await new Promise<Blob | null>((res) =>
          canvas.toBlob((b) => res(b), 'image/webp', quality)
        );
        if (blob) {
          bestBlob = blob;
          if (blob.size <= 35 * 1024) break;
        }
        quality = Math.max(0.26, quality - 0.1);
        maxDim = Math.max(480, Math.round(maxDim * 0.82));
      }

      if (!bestBlob) {
        return resolve({ file, originalBytes, compressedBytes: originalBytes });
      }
      const out = new File([bestBlob], `proof_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.webp`, {
        type: 'image/webp',
      });
      resolve({ file: out, originalBytes, compressedBytes: out.size });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      resolve({ file, originalBytes, compressedBytes: originalBytes });
    };
    img.src = objUrl;
  });
}

function formatKb(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function PaymentProofUploader({
  value,
  onChange,
  maxImages = 5,
  folder = 'payment-proofs',
  label = 'Payment Proof / Photo (Optional)',
  disabled = false,
}: PaymentProofUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [statusNote, setStatusNote] = useState<string>('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const remaining = Math.max(0, maxImages - value.length);

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files || []).filter((f) => f.type.startsWith('image/'));
    e.target.value = '';
    if (picked.length === 0 || remaining === 0) return;

    const toUpload = picked.slice(0, remaining);
    setIsUploading(true);
    setStatusNote('');

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;

      const uploadedUrls: string[] = [];
      let totalOrig = 0;
      let totalComp = 0;

      for (const rawFile of toUpload) {
        const { file: compressed, originalBytes, compressedBytes } = await compressProofImage(rawFile);
        totalOrig += originalBytes;
        totalComp += compressedBytes;

        const formData = new FormData();
        formData.append('file', compressed);
        formData.append('folder', folder);

        let url: string | null = null;
        try {
          const res = await fetch('/api/upload/moodboard', {
            method: 'POST',
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
            body: formData,
          });
          if (res.ok) {
            const json = await res.json();
            if (json?.url) url = json.url;
          }
        } catch {}

        // Safe fallback preview only if B2 upload fails temporarily
        if (!url) {
          url = await new Promise<string | null>((res) => {
            const reader = new FileReader();
            reader.onload = () => res(typeof reader.result === 'string' ? reader.result : null);
            reader.onerror = () => res(null);
            reader.readAsDataURL(compressed);
          });
        }

        if (url) uploadedUrls.push(url);
      }

      if (uploadedUrls.length > 0) {
        onChange([...value, ...uploadedUrls].slice(0, maxImages));
        setStatusNote('');
      } else {
        setStatusNote('Upload failed. Please try again.');
      }
    } finally {
      setIsUploading(false);
    }
  };

  const handleRemove = async (idx: number) => {
    const removedUrl = value[idx];
    const next = value.filter((_, i) => i !== idx);
    onChange(next);
    if (next.length === 0) setStatusNote('');

    if (removedUrl && !removedUrl.startsWith('data:')) {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        await fetch('/api/upload/moodboard', {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ url: removedUrl }),
        });
      } catch (err) {
        console.warn('[PaymentProofUploader] Failed to delete proof from B2:', err);
      }
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[10px] font-black uppercase text-stone-500 tracking-wider flex items-center gap-1">
          <ImageIcon className="w-3 h-3 text-amber-600" />
          <span>{label}</span>
        </label>
        <span className="text-[10px] font-bold text-stone-400">
          {value.length}/{maxImages}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {value.map((url, idx) => (
          <div
            key={`${idx}-${url.slice(-16)}`}
            className="relative group w-14 h-14 rounded-xl overflow-hidden border border-stone-200 bg-stone-50 shrink-0"
          >
            <img src={url} alt={`Proof ${idx + 1}`} className="w-full h-full object-cover" />
            <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition flex items-center justify-center gap-1">
              <button
                type="button"
                title="View"
                onClick={() => setPreviewUrl(url)}
                className="w-5 h-5 rounded-md bg-white/90 text-slate-800 flex items-center justify-center cursor-pointer"
              >
                <Eye className="w-3 h-3" />
              </button>
              {!disabled && (
                <button
                  type="button"
                  title="Remove"
                  onClick={() => handleRemove(idx)}
                  className="w-5 h-5 rounded-md bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        ))}

        {!disabled && remaining > 0 && (
          <button
            type="button"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
            className="h-14 px-3 rounded-xl border border-dashed border-amber-300 bg-amber-50/50 hover:bg-amber-50 text-amber-800 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition disabled:opacity-60"
          >
            {isUploading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>{isUploading ? 'Uploading...' : value.length === 0 ? 'Upload Photo' : 'Add More'}</span>
          </button>
        )}

        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleFiles}
        />
      </div>

      {statusNote && (
        <p className="text-[10px] font-semibold text-rose-600">{statusNote}</p>
      )}

      {previewUrl && (
        <div
          className="fixed inset-0 z-[100050] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPreviewUrl(null)}
        >
          <div className="relative max-w-2xl max-h-[85vh] bg-white rounded-2xl p-2 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setPreviewUrl(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white text-slate-800 shadow-lg flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img src={previewUrl} alt="Payment proof preview" className="max-w-full max-h-[80vh] rounded-xl object-contain" />
          </div>
        </div>
      )}
    </div>
  );
}
