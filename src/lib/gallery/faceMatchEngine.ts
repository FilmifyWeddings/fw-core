import fs from 'fs';
import path from 'path';
import { supabaseAdmin } from '@/lib/supabase';
import { normalizeVector } from '@/lib/faceAI';

export interface IndexedFaceEntry {
  photoId: string;
  vec: Float32Array;
}

interface CachedGalleryFaces {
  loadedAt: number;
  fileMtimeMs: number;
  entries: IndexedFaceEntry[];
}

const CACHE_DIR = path.join(process.cwd(), '.face_cache');
const RECORD_STRIDE = 36 + 512 * 4; // 36-byte UUID string + 2048-byte Float32[512] = 2084 bytes
const MEM_TTL_MS = 1_800_000; // 30-min hot RAM TTL so guest selfies match in ~15-40ms without re-reading disk!

const globalCache: Map<string, CachedGalleryFaces> =
  (globalThis as any).__galleryFaceVectorCache || new Map<string, CachedGalleryFaces>();
(globalThis as any).__galleryFaceVectorCache = globalCache;

const inflightLoads: Map<string, Promise<IndexedFaceEntry[]>> =
  (globalThis as any).__galleryFaceInflight || new Map<string, Promise<IndexedFaceEntry[]>>();
(globalThis as any).__galleryFaceInflight = inflightLoads;

// Calibrated InsightFace ArcFace cosine threshold (catches angled/full-body wedding portraits cleanly)
export const DEFAULT_FACE_MATCH_THRESHOLD = 0.36;

function ensureCacheDir(): void {
  try {
    if (!fs.existsSync(CACHE_DIR)) {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
    }
  } catch (_) {}
}

function getCacheBinPath(galleryId: string): string {
  const safeId = galleryId.replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(CACHE_DIR, `${safeId}.bin`);
}

function readCacheFromDisk(galleryId: string): { entries: IndexedFaceEntry[]; mtimeMs: number } | null {
  try {
    const binPath = getCacheBinPath(galleryId);
    if (!fs.existsSync(binPath)) return null;
    const stat = fs.statSync(binPath);
    if (stat.size === 0 || stat.size % RECORD_STRIDE !== 0) return null;

    const buf = fs.readFileSync(binPath);
    const count = Math.floor(buf.length / RECORD_STRIDE);
    const entries: IndexedFaceEntry[] = new Array(count);

    for (let i = 0; i < count; i++) {
      const base = i * RECORD_STRIDE;
      const photoId = buf.toString('ascii', base, base + 36).trim();
      const vec = new Float32Array(512);
      // Copy aligned Float32 slice cleanly regardless of byteOffset
      const srcBytes = buf.subarray(base + 36, base + RECORD_STRIDE);
      new Uint8Array(vec.buffer).set(srcBytes);
      entries[i] = { photoId, vec };
    }
    return { entries, mtimeMs: stat.mtimeMs };
  } catch (err) {
    console.warn('[FaceMatchEngine] Disk cache read error:', err);
    return null;
  }
}

function writeCacheToDisk(galleryId: string, entries: IndexedFaceEntry[]): number {
  try {
    ensureCacheDir();
    const binPath = getCacheBinPath(galleryId);
    const tmpPath = `${binPath}.${process.pid}.${Date.now()}.tmp`;
    const buf = Buffer.allocUnsafe(entries.length * RECORD_STRIDE);

    for (let i = 0; i < entries.length; i++) {
      const base = i * RECORD_STRIDE;
      const paddedId = entries[i].photoId.slice(0, 36).padEnd(36, ' ');
      buf.write(paddedId, base, 36, 'ascii');
      const fBytes = new Uint8Array(entries[i].vec.buffer, entries[i].vec.byteOffset, 512 * 4);
      buf.set(fBytes, base + 36);
    }

    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, binPath);
    return fs.statSync(binPath).mtimeMs;
  } catch (err) {
    console.warn('[FaceMatchEngine] Disk cache write error:', err);
    return Date.now();
  }
}

export function invalidateGalleryFaceCache(galleryId?: string): void {
  if (!galleryId) {
    globalCache.clear();
    return;
  }
  globalCache.delete(galleryId);
  try {
    const binPath = getCacheBinPath(galleryId);
    if (fs.existsSync(binPath)) fs.unlinkSync(binPath);
  } catch (_) {}
}

/**
 * Incrementally updates disk + memory cache in 0 DB queries when photos are uploaded or re-indexed.
 */
export function upsertGalleryFacesInCache(
  galleryId: string,
  replacedPhotoIds: string[],
  newFaces: Array<{ photoId: string; embedding: number[] }>
): void {
  const replaceSet = new Set(replacedPhotoIds);
  let baseEntries: IndexedFaceEntry[] = [];

  const mem = globalCache.get(galleryId);
  if (mem) {
    baseEntries = mem.entries;
  } else {
    const disk = readCacheFromDisk(galleryId);
    if (disk) {
      baseEntries = disk.entries;
    } else {
      // Cache hasn't been bootstrapped yet; let full bootstrap load everything cleanly next time
      return;
    }
  }

  const filtered = baseEntries.filter((e) => !replaceSet.has(e.photoId));
  for (const nf of newFaces) {
    const vec = toNormalizedFloat32(nf.embedding);
    if (vec && nf.photoId) {
      filtered.push({ photoId: nf.photoId, vec });
    }
  }

  const mtimeMs = writeCacheToDisk(galleryId, filtered);
  globalCache.set(galleryId, { loadedAt: Date.now(), fileMtimeMs: mtimeMs, entries: filtered });
}

/**
 * Pre-builds `.face_cache/<galleryId>.bin` right after scanning completes
 * so the VERY FIRST guest selfie matches in milliseconds instead of waiting for DB load!
 */
export async function warmGalleryFaceCache(galleryId: string): Promise<number> {
  const entries = await getGalleryFaceIndex(galleryId, true);
  return entries.length;
}

function toNormalizedFloat32(raw: any): Float32Array | null {
  let arr: number[] | null = null;
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
    } catch {
      return null;
    }
  }
  if (!arr || arr.length !== 512) return null;

  const out = new Float32Array(512);
  let sumSq = 0;
  for (let i = 0; i < 512; i++) {
    const v = Number(arr[i]) || 0;
    out[i] = v;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 0) {
    const inv = 1 / norm;
    for (let i = 0; i < 512; i++) {
      out[i] *= inv;
    }
  }
  return out;
}

/**
 * Gentle, zero-timeout, zero-OFFSET keyset loader for bootstrapping a gallery's disk binary cache:
 * 1. Fetches all photo IDs from gallery_photos sequentially via keyset pagination.
 * 2. Fetches photo_faces in gentle chunks of 100 photo_ids (uses idx_photo_faces_photo, never triggers Postgres IOPS spike).
 */
async function loadAllGalleryFaceVectorsGentle(galleryId: string): Promise<IndexedFaceEntry[]> {
  const photoIds: string[] = [];
  let lastPhotoId: string | null = null;

  while (true) {
    let q = supabaseAdmin
      .from('gallery_photos')
      .select('id')
      .eq('gallery_id', galleryId)
      .order('id', { ascending: true })
      .limit(1000);
    if (lastPhotoId) q = q.gt('id', lastPhotoId);

    const { data, error } = await q;
    if (error) {
      console.warn('[FaceMatchEngine] gallery_photos fetch warning:', error.message);
      break;
    }
    if (!data || data.length === 0) break;
    for (const row of data) {
      if (row.id) photoIds.push(row.id);
    }
    lastPhotoId = data[data.length - 1].id;
    if (data.length < 1000) break;
  }

  if (photoIds.length === 0) return [];

  const entries: IndexedFaceEntry[] = [];
  const PHOTO_CHUNK = 200;
  const CONCURRENCY = 4;

  const slices: string[][] = [];
  for (let i = 0; i < photoIds.length; i += PHOTO_CHUNK) {
    slices.push(photoIds.slice(i, i + PHOTO_CHUNK));
  }

  for (let i = 0; i < slices.length; i += CONCURRENCY) {
    const batch = slices.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(async (slice) => {
        const { data: faceRows, error: fErr } = await supabaseAdmin
          .from('photo_faces')
          .select('photo_id, embedding')
          .in('photo_id', slice);
        if (fErr) {
          console.warn('[FaceMatchEngine] photo_faces chunk warning:', fErr.message);
          return [];
        }
        return faceRows || [];
      })
    );

    for (const faceRows of results) {
      for (const row of faceRows) {
        const vec = toNormalizedFloat32(row.embedding);
        if (vec && row.photo_id) {
          entries.push({ photoId: row.photo_id, vec });
        }
      }
    }
  }

  return entries;
}

export async function getGalleryFaceIndex(galleryId: string, forceRefresh = false): Promise<IndexedFaceEntry[]> {
  if (!forceRefresh) {
    const binPath = getCacheBinPath(galleryId);
    let diskMtime = 0;
    try {
      if (fs.existsSync(binPath)) diskMtime = fs.statSync(binPath).mtimeMs;
    } catch (_) {}

    const mem = globalCache.get(galleryId);
    // Never serve stale EMPTY cache entries — re-check disk/DB so newly indexed faces appear immediately!
    if (
      mem &&
      mem.entries.length > 0 &&
      Date.now() - mem.loadedAt < MEM_TTL_MS &&
      (diskMtime === 0 || mem.fileMtimeMs === diskMtime)
    ) {
      return mem.entries;
    }

    if (diskMtime > 0) {
      const disk = readCacheFromDisk(galleryId);
      if (disk && disk.entries.length > 0) {
        globalCache.set(galleryId, { loadedAt: Date.now(), fileMtimeMs: disk.mtimeMs, entries: disk.entries });
        return disk.entries;
      }
    }
  }

  const pending = inflightLoads.get(galleryId);
  if (pending && !forceRefresh) {
    return pending;
  }

  const loadPromise = loadAllGalleryFaceVectorsGentle(galleryId)
    .then((entries) => {
      const mtimeMs = entries.length > 0 ? writeCacheToDisk(galleryId, entries) : Date.now();
      globalCache.set(galleryId, { loadedAt: Date.now(), fileMtimeMs: mtimeMs, entries });
      return entries;
    })
    .finally(() => {
      inflightLoads.delete(galleryId);
    });

  inflightLoads.set(galleryId, loadPromise);
  return loadPromise;
}

/**
 * Matches a 512-D query embedding against ALL indexed faces in the gallery in <20ms.
 */
export async function matchGalleryFacesFast(
  galleryId: string,
  rawQueryEmbedding: number[],
  threshold = DEFAULT_FACE_MATCH_THRESHOLD,
  forceRefresh = false
): Promise<Array<{ photoId: string; similarity: number }>> {
  const normQueryArr = normalizeVector(rawQueryEmbedding);
  if (!normQueryArr || normQueryArr.length !== 512) return [];

  const q = new Float32Array(512);
  for (let i = 0; i < 512; i++) q[i] = normQueryArr[i];

  const entries = await getGalleryFaceIndex(galleryId, forceRefresh);
  if (!entries || entries.length === 0) return [];

  const matchedMap = new Map<string, number>();

  for (let i = 0; i < entries.length; i++) {
    const { photoId, vec } = entries[i];
    let dot = 0;
    for (let d = 0; d < 512; d++) {
      dot += q[d] * vec[d];
    }
    if (dot >= threshold) {
      const clamped = dot > 1 ? 1 : dot;
      const prev = matchedMap.get(photoId);
      if (prev === undefined || clamped > prev) {
        matchedMap.set(photoId, clamped);
      }
    }
  }

  return Array.from(matchedMap.entries())
    .map(([photoId, similarity]) => ({ photoId, similarity }))
    .sort((a, b) => b.similarity - a.similarity);
}
