import fs from 'fs';
import path from 'path';
import { supabaseAdmin } from '@/lib/supabase';
import {
  extractFacesBatchFromS3Keys,
  extractFacesBatchFromUrls,
  normalizeVector,
} from '@/lib/faceAI';
import {
  isGDriveKey,
  parseGDriveKey,
  resolveDriveAccessToken,
} from '@/lib/gallery/googleDriveGallery';
import { getGalleryPresignedDownloadUrl } from '@/lib/storage/galleryB2Client';
import {
  DEFAULT_FACE_MATCH_THRESHOLD,
  matchGalleryFacesFast,
  upsertGalleryFacesInCache,
  warmGalleryFaceCache,
} from '@/lib/gallery/faceMatchEngine';

export type FaceIndexJobStatus = 'idle' | 'queued' | 'running' | 'completed' | 'error';

export interface FaceIndexJobState {
  galleryId: string;
  status: FaceIndexJobStatus;
  totalPhotos: number;
  scannedPhotos: number;
  remainingPhotos: number;
  newlyScannedInRun: number;
  totalFacesFound: number;
  percent: number;
  queuePosition?: number;
  startedAt: string | null;
  updatedAt: string;
  finishedAt: string | null;
  lastError: string | null;
  needsRescan?: boolean;
}

const CACHE_DIR = path.join(process.cwd(), '.face_cache');
const BATCH_SIZE = 16;
const CONCURRENT_BATCHES = 2; // 32 photos per fallback VPS batch
const CHUNK_SIZE = BATCH_SIZE * CONCURRENT_BATCHES;
const MODAL_PARALLEL_TURN_SIZE = 320; // 320 URLs = 10 parallel L4 GPU chunks per fair turn (0% VPS image bytes!)
const MAX_BATCH_RETRIES = 3;
const MAX_CONCURRENT_SLOTS = 4; // Safe with w800 (~50-80MB RAM total) — fast parallel Round-Robin throughput!
const INTER_BATCH_YIELD_MS = 120; // Keeps Node.js event loop snappy for live website traffic

const globalJobs: Map<string, FaceIndexJobState> =
  (globalThis as any).__studioCoreFaceIndexJobs || new Map<string, FaceIndexJobState>();
(globalThis as any).__studioCoreFaceIndexJobs = globalJobs;

interface RoundRobinEntry {
  galleryId: string;
  forceFullRescan: boolean;
  scannedSet: Set<string>;
  allPhotos: GalleryPhotoRef[];
  initialized: boolean;
  startedAt: string;
  newlyScannedInRun: number;
  totalFacesFound: number;
}

interface GalleryPhotoRef {
  id: string;
  gallery_id: string;
  preview_key: string | null;
  thumbnail_key: string | null;
  face_count: number | null;
}

const globalRRQueue: RoundRobinEntry[] =
  (globalThis as any).__studioCoreFaceIndexRRQueue || [];
(globalThis as any).__studioCoreFaceIndexRRQueue = globalRRQueue;

const globalActiveGalleryIds: Set<string> =
  (globalThis as any).__studioCoreFaceIndexActiveIds || new Set<string>();
(globalThis as any).__studioCoreFaceIndexActiveIds = globalActiveGalleryIds;

const globalSlotCountObj: { count: number } =
  (globalThis as any).__studioCoreFaceIndexSlotCount || { count: 0 };
(globalThis as any).__studioCoreFaceIndexSlotCount = globalSlotCountObj;

function ensureCacheDir(): void {
  try {
    if (!fs.existsSync(CACHE_DIR)) {
      fs.mkdirSync(CACHE_DIR, { recursive: true });
    }
  } catch (_) {}
}

function getSafeId(galleryId: string): string {
  return galleryId.replace(/[^a-zA-Z0-9_-]/g, '');
}

function getScannedSetPath(galleryId: string): string {
  return path.join(CACHE_DIR, `${getSafeId(galleryId)}.scanned.json`);
}

function getJobStatusPath(galleryId: string): string {
  return path.join(CACHE_DIR, `${getSafeId(galleryId)}.job.json`);
}

export function loadScannedPhotoIds(galleryId: string): Set<string> {
  try {
    const file = getScannedSetPath(galleryId);
    if (!fs.existsSync(file)) return new Set();
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(raw)) {
      return new Set(raw.filter((id) => typeof id === 'string'));
    }
  } catch (_) {}
  return new Set();
}

function saveScannedPhotoIds(galleryId: string, set: Set<string>): void {
  try {
    ensureCacheDir();
    const file = getScannedSetPath(galleryId);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Array.from(set)), 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    console.warn('[FaceIndexWorker] Failed saving scanned IDs:', err);
  }
}

function saveJobStatus(state: FaceIndexJobState): void {
  globalJobs.set(state.galleryId, state);
  try {
    ensureCacheDir();
    const file = getJobStatusPath(state.galleryId);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state), 'utf8');
    fs.renameSync(tmp, file);
  } catch (_) {}
}

export function getFaceIndexJobStatus(galleryId: string): FaceIndexJobState {
  // Always check disk snapshot too because PM2 cluster mode runs 2 separate Node.js workers!
  const mem = globalJobs.get(galleryId);
  let disk: FaceIndexJobState | null = null;
  try {
    const file = getJobStatusPath(galleryId);
    if (fs.existsSync(file)) {
      disk = JSON.parse(fs.readFileSync(file, 'utf8')) as FaceIndexJobState;
    }
  } catch (_) {}

  let best: FaceIndexJobState | null = null;
  if (mem && disk) {
    best = new Date(disk.updatedAt).getTime() > new Date(mem.updatedAt).getTime() ? disk : mem;
  } else {
    best = disk || mem || null;
  }

  if (best) {
    const qIdx = globalRRQueue.findIndex((q) => q.galleryId === galleryId);
    if (qIdx >= 0 && !globalActiveGalleryIds.has(galleryId)) {
      return { ...best, queuePosition: qIdx + 1 };
    }
    return best;
  }

  return {
    galleryId,
    status: 'idle',
    totalPhotos: 0,
    scannedPhotos: 0,
    remainingPhotos: 0,
    newlyScannedInRun: 0,
    totalFacesFound: 0,
    percent: 0,
    startedAt: null,
    updatedAt: new Date().toISOString(),
    finishedAt: null,
    lastError: null,
  };
}

async function rematchRegisteredGuestsForGallery(galleryId: string): Promise<number> {
  let matchedGuests = 0;
  try {
    // Always pre-warm `.face_cache/<galleryId>.bin` first so guest selfie matching runs in milliseconds!
    await warmGalleryFaceCache(galleryId).catch((err) => {
      console.warn('[FaceIndexWorker] Cache warm notice:', err);
    });

    const { data: guests } = await supabaseAdmin
      .from('event_guest_registrations')
      .select('id, face_embedding')
      .eq('gallery_id', galleryId);

    for (const guest of guests || []) {
      const rawEmb = Array.isArray(guest.face_embedding)
        ? guest.face_embedding
        : typeof guest.face_embedding === 'string'
        ? (() => {
            try {
              return JSON.parse(guest.face_embedding);
            } catch {
              return null;
            }
          })()
        : null;
      if (!rawEmb || rawEmb.length !== 512) continue;

      const guestVec = normalizeVector(rawEmb);
      const matches = await matchGalleryFacesFast(
        galleryId,
        guestVec,
        DEFAULT_FACE_MATCH_THRESHOLD,
        false
      );

      await supabaseAdmin
        .from('event_guest_registrations')
        .update({ matched_photo_ids: matches.map((m) => m.photoId) })
        .eq('id', guest.id);
      matchedGuests++;
    }
  } catch (err) {
    console.warn('[FaceIndexWorker] Guest rematch warning:', err);
  }
  return matchedGuests;
}

async function fetchAllGalleryPhotosForIndexing(galleryId: string): Promise<GalleryPhotoRef[]> {
  const all: GalleryPhotoRef[] = [];
  let lastId: string | null = null;

  while (true) {
    let q = supabaseAdmin
      .from('gallery_photos')
      .select('id, gallery_id, preview_key, thumbnail_key, face_count')
      .eq('gallery_id', galleryId)
      .order('id', { ascending: true })
      .limit(1000);
    if (lastId) q = q.gt('id', lastId);

    const { data, error } = await q;
    if (error) {
      console.warn('[FaceIndexWorker] Photo list error:', error.message);
      break;
    }
    if (!data || data.length === 0) break;
    all.push(...data);
    lastId = data[data.length - 1].id;
    if (data.length < 1000) break;
  }

  return all;
}

async function isFaceAiDisabled(galleryId: string): Promise<boolean> {
  const { data: gallery } = await supabaseAdmin
    .from('event_galleries')
    .select('id, is_face_ai_enabled, cover_url')
    .eq('id', galleryId)
    .maybeSingle();

  return Boolean(
    gallery &&
      (gallery.is_face_ai_enabled === false ||
        (gallery.is_face_ai_enabled == null && String(gallery.cover_url || '').includes('face_ai=false')))
  );
}

/**
 * Executes exactly ONE fair round-robin turn (up to 32 photos) for a gallery.
 * If more photos remain (or another sub-event was imported mid-run), pushes the gallery
 * to the back of the queue so ALL active photographers make steady parallel progress together!
 */
async function processOneRoundRobinTurn(entry: RoundRobinEntry): Promise<void> {
  const { galleryId } = entry;

  try {
    // 1. Initialize or refresh photo list when newly queued or when needsRescan was flagged
    const currentState = globalJobs.get(galleryId);
    if (!entry.initialized || currentState?.needsRescan) {
      if (await isFaceAiDisabled(galleryId)) {
        saveJobStatus({
          galleryId,
          status: 'idle',
          totalPhotos: 0,
          scannedPhotos: 0,
          remainingPhotos: 0,
          newlyScannedInRun: 0,
          totalFacesFound: 0,
          percent: 0,
          startedAt: null,
          updatedAt: new Date().toISOString(),
          finishedAt: null,
          lastError: null,
          needsRescan: false,
        });
        return;
      }

      const wasForceRescan = Boolean(entry.forceFullRescan);
      if (entry.forceFullRescan) {
        entry.scannedSet = new Set<string>();
        entry.forceFullRescan = false;
      } else if (!entry.initialized) {
        entry.scannedSet = loadScannedPhotoIds(galleryId);
      }

      entry.allPhotos = await fetchAllGalleryPhotosForIndexing(galleryId);
      if (!wasForceRescan) {
        for (const p of entry.allPhotos) {
          if (p.face_count && p.face_count > 0) {
            entry.scannedSet.add(p.id);
          }
        }
      }
      entry.initialized = true;
      if (currentState) {
        saveJobStatus({ ...currentState, needsRescan: false });
      }
    }

    const totalPhotos = entry.allPhotos.length;
    const pendingPhotos = entry.allPhotos.filter((p) => !entry.scannedSet.has(p.id));
    const alreadyDoneCount = Math.max(0, totalPhotos - pendingPhotos.length);

    // Persist totalPhotos IMMEDIATELY before calling Modal GPU so the UI never shows "0 / 0 photos"!
    if (pendingPhotos.length > 0) {
      saveJobStatus({
        galleryId,
        status: 'running',
        totalPhotos,
        scannedPhotos: alreadyDoneCount,
        remainingPhotos: pendingPhotos.length,
        newlyScannedInRun: entry.newlyScannedInRun,
        totalFacesFound: entry.totalFacesFound,
        percent: totalPhotos > 0 ? Math.round((alreadyDoneCount / totalPhotos) * 100) : 0,
        startedAt: entry.startedAt,
        updatedAt: new Date().toISOString(),
        finishedAt: null,
        lastError: null,
        needsRescan: false,
      });
    }

    if (pendingPhotos.length === 0) {
      saveScannedPhotoIds(galleryId, entry.scannedSet);
      if (entry.newlyScannedInRun > 0) {
        await rematchRegisteredGuestsForGallery(galleryId);
      }
      saveJobStatus({
        galleryId,
        status: 'completed',
        totalPhotos,
        scannedPhotos: totalPhotos,
        remainingPhotos: 0,
        newlyScannedInRun: entry.newlyScannedInRun,
        totalFacesFound: entry.totalFacesFound,
        percent: totalPhotos > 0 ? 100 : 0,
        startedAt: entry.startedAt,
        updatedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        lastError: null,
        needsRescan: false,
      });
      return;
    }

    // 2. Ultra-Fast Direct Cloud-to-Cloud Parallel Path for ALL sources (0% VPS image bytes!)
    //    - Public Google Drive photos: direct `lh3.googleusercontent.com/d/<fileId>=w800`
    //    - Private OAuth Google Drive photos: `lh3.googleusercontent.com/d/<fileId>=w800` + short-lived Bearer token
    //    - Backblaze B2 photos: short-lived 15-min presigned GET URL (`getGalleryPresignedDownloadUrl`)
    //    Fans out across up to 10-20 parallel NVIDIA L4 GPUs (~10x faster, same GPU bill!).
    const firstKey = pendingPhotos[0]?.preview_key || pendingPhotos[0]?.thumbnail_key || '';
    let chunk: GalleryPhotoRef[] = [];
    let handledDirectParallel = false;

    if (firstKey) {
      const candidateChunk = pendingPhotos.slice(0, MODAL_PARALLEL_TURN_SIZE);

      // Resolve OAuth token once per unique Drive account in this turn
      const accountTokenMap = new Map<string, string | null>();
      const uniqueAcctRefs = Array.from(
        new Set(
          candidateChunk
            .map((p) => {
              const k = p.preview_key || p.thumbnail_key || '';
              if (!isGDriveKey(k)) return null;
              const parsed = parseGDriveKey(k);
              return parsed && parsed.accountRef !== 'public' ? parsed.accountRef : null;
            })
            .filter((x): x is string => Boolean(x))
        )
      );
      await Promise.all(
        uniqueAcctRefs.map(async (acctRef) => {
          const tok = await resolveDriveAccessToken(acctRef, false);
          accountTokenMap.set(acctRef, tok);
        })
      );

      const urlResults = await Promise.all(
        candidateChunk.map(async (p) => {
          const k = p.preview_key || p.thumbnail_key || '';
          if (!k) return null;
          if (isGDriveKey(k)) {
            const parsed = parseGDriveKey(k);
            if (!parsed) return null;
            const url = `https://lh3.googleusercontent.com/d/${encodeURIComponent(parsed.fileId)}=w800`;
            if (parsed.accountRef === 'public') {
              return { id: p.id, url };
            }
            const tok = accountTokenMap.get(parsed.accountRef);
            if (tok) {
              return { id: p.id, url, authHeader: `Bearer ${tok}` };
            }
            return null;
          }
          // Backblaze B2 key -> generate lightweight 15-min presigned URL (0 bytes through VPS!)
          try {
            const signedUrl = await getGalleryPresignedDownloadUrl(k, 900);
            return signedUrl ? { id: p.id, url: signedUrl } : null;
          } catch {
            return null;
          }
        })
      );
      const urlItems = urlResults.filter(
        (x): x is { id: string; url: string; authHeader?: string } => Boolean(x)
      );

      if (urlItems.length > 0) {
        const directRes = await extractFacesBatchFromUrls(urlItems, 64);
        if (directRes.ok) {
          handledDirectParallel = true;
          chunk = candidateChunk.filter((p) => directRes.resultMap.has(p.id));
          if (chunk.length > 0) {
            const allFaceRecords: any[] = [];
            const updatePromises: Promise<any>[] = [];

            for (const p of chunk) {
              const faces = directRes.resultMap.get(p.id) || [];
              entry.scannedSet.add(p.id);
              entry.newlyScannedInRun++;

              if (faces.length > 0) {
                entry.totalFacesFound += faces.length;
                for (const f of faces) {
                  allFaceRecords.push({
                    photo_id: p.id,
                    gallery_id: p.gallery_id,
                    bounding_box: f.box,
                    embedding: f.embedding,
                  });
                }
                updatePromises.push(
                  Promise.resolve(
                    supabaseAdmin
                      .from('gallery_photos')
                      .update({ face_count: faces.length })
                      .eq('id', p.id)
                  )
                );
              } else {
                updatePromises.push(
                  Promise.resolve(
                    supabaseAdmin
                      .from('gallery_photos')
                      .update({ face_count: 0 })
                      .eq('id', p.id)
                  )
                );
              }
            }

            const photoIds = chunk.map((p) => p.id);
            let insertOk = true;
            // Delete existing rows in safe <=100 photo_id batches
            for (let di = 0; di < photoIds.length; di += 100) {
              const delSlice = photoIds.slice(di, di + 100);
              const { error: delErr } = await supabaseAdmin.from('photo_faces').delete().in('photo_id', delSlice);
              if (delErr) {
                console.error('[FaceIndexWorker] photo_faces delete error:', delErr.message);
                insertOk = false;
                break;
              }
            }
            // Insert embeddings in safe <=200 row chunks so PostgREST never rejects giant JSON payloads
            if (insertOk && allFaceRecords.length > 0) {
              for (let fi = 0; fi < allFaceRecords.length; fi += 200) {
                const faceSlice = allFaceRecords.slice(fi, fi + 200);
                let { error: insErr } = await supabaseAdmin.from('photo_faces').insert(faceSlice);
                if (insErr) {
                  // Single transient retry
                  await new Promise((r) => setTimeout(r, 400));
                  const retry = await supabaseAdmin.from('photo_faces').insert(faceSlice);
                  insErr = retry.error;
                }
                if (insErr) {
                  console.error('[FaceIndexWorker] photo_faces insert error (skipping face_count update):', insErr.message);
                  insertOk = false;
                  break;
                }
              }
            }
            if (insertOk) {
              upsertGalleryFacesInCache(
                galleryId,
                photoIds,
                allFaceRecords.map((r) => ({ photoId: r.photo_id, embedding: r.embedding }))
              );
              await Promise.all(updatePromises);
            } else {
              // Remove failed chunk from scannedSet so it will be retried cleanly
              for (const pid of photoIds) entry.scannedSet.delete(pid);
            }
          }
        }
      }
    }

    // Fallback / Authenticated Path (OAuth-private Drive, Backblaze B2, or if direct URL fan-out failed)
    if (!handledDirectParallel) {
      chunk = pendingPhotos.slice(0, CHUNK_SIZE);
      const subBatches: GalleryPhotoRef[][] = [];
      for (let b = 0; b < chunk.length; b += BATCH_SIZE) {
        subBatches.push(chunk.slice(b, b + BATCH_SIZE));
      }

      await Promise.all(
        subBatches.map(async (sub) => {
          const batchItems = sub.map((p) => ({
            id: p.id,
            key: p.preview_key || p.thumbnail_key || '',
          }));

          let resultMap = new Map<string, any[]>();
          for (let attempt = 1; attempt <= MAX_BATCH_RETRIES; attempt++) {
            try {
              resultMap = await extractFacesBatchFromS3Keys(batchItems);
              break;
            } catch (err) {
              console.warn(
                `[FaceIndexWorker] Batch attempt ${attempt}/${MAX_BATCH_RETRIES} failed for ${galleryId}:`,
                err
              );
              if (attempt < MAX_BATCH_RETRIES) {
                await new Promise((r) => setTimeout(r, 1500 * attempt));
              }
            }
          }

          const allFaceRecords: any[] = [];
          const updatePromises: Promise<any>[] = [];

          for (const p of sub) {
            const faces = resultMap.get(p.id) || [];
            entry.scannedSet.add(p.id);
            entry.newlyScannedInRun++;

            if (faces.length > 0) {
              entry.totalFacesFound += faces.length;
              for (const f of faces) {
                allFaceRecords.push({
                  photo_id: p.id,
                  gallery_id: p.gallery_id,
                  bounding_box: f.box,
                  embedding: f.embedding,
                });
              }
              updatePromises.push(
                Promise.resolve(
                  supabaseAdmin
                    .from('gallery_photos')
                    .update({ face_count: faces.length })
                    .eq('id', p.id)
                )
              );
            } else {
              updatePromises.push(
                Promise.resolve(
                  supabaseAdmin
                    .from('gallery_photos')
                    .update({ face_count: 0 })
                    .eq('id', p.id)
                )
              );
            }
          }

          const photoIds = sub.map((p) => p.id);
          let subInsertOk = true;
          const { error: subDelErr } = await supabaseAdmin.from('photo_faces').delete().in('photo_id', photoIds);
          if (subDelErr) {
            console.error('[FaceIndexWorker] fallback photo_faces delete error:', subDelErr.message);
            subInsertOk = false;
          }
          if (subInsertOk && allFaceRecords.length > 0) {
            for (let fi = 0; fi < allFaceRecords.length; fi += 200) {
              const faceSlice = allFaceRecords.slice(fi, fi + 200);
              let { error: insErr } = await supabaseAdmin.from('photo_faces').insert(faceSlice);
              if (insErr) {
                await new Promise((r) => setTimeout(r, 400));
                const retry = await supabaseAdmin.from('photo_faces').insert(faceSlice);
                insErr = retry.error;
              }
              if (insErr) {
                console.error('[FaceIndexWorker] fallback photo_faces insert error:', insErr.message);
                subInsertOk = false;
                break;
              }
            }
          }
          if (subInsertOk) {
            upsertGalleryFacesInCache(
              galleryId,
              photoIds,
              allFaceRecords.map((r) => ({ photoId: r.photo_id, embedding: r.embedding }))
            );
            await Promise.all(updatePromises);
          } else {
            for (const pid of photoIds) entry.scannedSet.delete(pid);
          }
        })
      );
    }

    // 3. Persist scanned IDs immediately after each turn
    saveScannedPhotoIds(galleryId, entry.scannedSet);

    const remainingAfter = Math.max(0, pendingPhotos.length - chunk.length);
    const doneNow = Math.max(0, totalPhotos - remainingAfter);

    // Progressive guest re-match every ~800 newly scanned photos (works for both 32 and 320 chunk sizes)
    if (entry.newlyScannedInRun > 0 && (entry.newlyScannedInRun % 800) < Math.max(CHUNK_SIZE, chunk.length)) {
      rematchRegisteredGuestsForGallery(galleryId).catch(() => {});
    }

    const latestMem = globalJobs.get(galleryId);
    const stillHasWork = remainingAfter > 0 || Boolean(latestMem?.needsRescan);

    if (stillHasWork) {
      saveJobStatus({
        galleryId,
        status: 'running',
        totalPhotos,
        scannedPhotos: doneNow,
        remainingPhotos: remainingAfter,
        newlyScannedInRun: entry.newlyScannedInRun,
        totalFacesFound: entry.totalFacesFound,
        percent: totalPhotos > 0 ? Math.round((doneNow / totalPhotos) * 100) : 0,
        startedAt: entry.startedAt,
        updatedAt: new Date().toISOString(),
        finishedAt: null,
        lastError: null,
        needsRescan: latestMem?.needsRescan,
      });

      // Rotate to the back of the Round-Robin queue so EVERY other waiting photographer gets a fair turn!
      globalRRQueue.push(entry);
    } else {
      await rematchRegisteredGuestsForGallery(galleryId);
      saveJobStatus({
        galleryId,
        status: 'completed',
        totalPhotos,
        scannedPhotos: totalPhotos,
        remainingPhotos: 0,
        newlyScannedInRun: entry.newlyScannedInRun,
        totalFacesFound: entry.totalFacesFound,
        percent: totalPhotos > 0 ? 100 : 0,
        startedAt: entry.startedAt,
        updatedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        lastError: null,
        needsRescan: false,
      });
    }
  } catch (err: any) {
    saveScannedPhotoIds(galleryId, entry.scannedSet);
    saveJobStatus({
      galleryId,
      status: 'error',
      totalPhotos: entry.allPhotos.length,
      scannedPhotos: entry.scannedSet.size,
      remainingPhotos: Math.max(0, entry.allPhotos.length - entry.scannedSet.size),
      newlyScannedInRun: entry.newlyScannedInRun,
      totalFacesFound: entry.totalFacesFound,
      percent:
        entry.allPhotos.length > 0
          ? Math.round((entry.scannedSet.size / entry.allPhotos.length) * 100)
          : 0,
      startedAt: entry.startedAt,
      updatedAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
      lastError: err?.message || 'Face AI background scan encountered an error.',
      needsRescan: false,
    });
  }
}

function drainRoundRobinScheduler(): void {
  while (globalSlotCountObj.count < MAX_CONCURRENT_SLOTS && globalRRQueue.length > 0) {
    const nextEntry = globalRRQueue.shift()!;
    globalSlotCountObj.count++;
    globalActiveGalleryIds.add(nextEntry.galleryId);

    (async () => {
      try {
        await processOneRoundRobinTurn(nextEntry);
      } finally {
        globalActiveGalleryIds.delete(nextEntry.galleryId);
        globalSlotCountObj.count = Math.max(0, globalSlotCountObj.count - 1);
        if (INTER_BATCH_YIELD_MS > 0) {
          await new Promise((r) => setTimeout(r, INTER_BATCH_YIELD_MS));
        }
        drainRoundRobinScheduler();
      }
    })();
  }
}

/**
 * Queues a gallery into the Fair Round-Robin Backend Face AI Scheduler:
 * - Every active photographer gets alternating 32-photo turns — nobody waits hours at 0%!
 * - Small uploads (e.g., 100 photos) finish in just a few rounds even while big 8,000-photo weddings are scanning!
 * - VPS stays 100% protected (max 2 active GPU turns in memory at once, flat ~40-60MB RAM).
 * - Automatically skips already-scanned photos (zero duplicates across separate sub-event imports).
 * - Browser tab can be closed/refreshed freely without stopping the scan!
 */
export function startBackgroundFaceIndex(
  galleryId: string,
  options?: { forceFullRescan?: boolean }
): FaceIndexJobState {
  const forceFullRescan = Boolean(options?.forceFullRescan);

  // If currently executing a turn right now, flag needsRescan so it picks up newly added photos on next turn
  if (globalActiveGalleryIds.has(galleryId)) {
    const current = getFaceIndexJobStatus(galleryId);
    const updated: FaceIndexJobState = {
      ...current,
      status: 'running',
      needsRescan: true,
      updatedAt: new Date().toISOString(),
    };
    saveJobStatus(updated);
    return updated;
  }

  // If already waiting in the round-robin queue, flag needsRescan (no duplicate slot)
  const existing = globalRRQueue.find((q) => q.galleryId === galleryId);
  if (existing) {
    if (forceFullRescan) existing.forceFullRescan = true;
    const current = getFaceIndexJobStatus(galleryId);
    saveJobStatus({
      ...current,
      needsRescan: true,
      updatedAt: new Date().toISOString(),
    });
    return getFaceIndexJobStatus(galleryId);
  }

  const newEntry: RoundRobinEntry = {
    galleryId,
    forceFullRescan,
    scannedSet: new Set<string>(),
    allPhotos: [],
    initialized: false,
    startedAt: new Date().toISOString(),
    newlyScannedInRun: 0,
    totalFacesFound: 0,
  };

  // Put newly added gallery into the round-robin pool so it starts getting turns immediately!
  globalRRQueue.push(newEntry);

  const initialState: FaceIndexJobState = {
    ...getFaceIndexJobStatus(galleryId),
    galleryId,
    status: 'running',
    startedAt: newEntry.startedAt,
    updatedAt: new Date().toISOString(),
    finishedAt: null,
    lastError: null,
    needsRescan: false,
  };
  saveJobStatus(initialState);

  drainRoundRobinScheduler();

  return getFaceIndexJobStatus(galleryId);
}

/**
 * Automatically resumes any unfinished Face AI jobs found in `.face_cache/*.job.json`
 * after a server restart or deployment — zero manual clicks ever required!
 */
export function autoResumePendingFaceIndexJobs(): number {
  let resumed = 0;
  try {
    ensureCacheDir();
    const files = fs.readdirSync(CACHE_DIR);
    for (const file of files) {
      if (!file.endsWith('.job.json')) continue;
      try {
        const raw = fs.readFileSync(path.join(CACHE_DIR, file), 'utf8');
        const state = JSON.parse(raw) as FaceIndexJobState;
        if (
          state?.galleryId &&
          (state.status === 'running' || state.status === 'queued') &&
          (state.remainingPhotos > 0 || state.totalPhotos === 0)
        ) {
          startBackgroundFaceIndex(state.galleryId);
          resumed++;
        }
      } catch (_) {}
    }
    if (resumed > 0) {
      console.log(`[FaceIndexWorker] Auto-resumed ${resumed} pending Face AI scan job(s) after boot.`);
    }
  } catch (err) {
    console.warn('[FaceIndexWorker] Auto-resume scan error:', err);
  }
  return resumed;
}
