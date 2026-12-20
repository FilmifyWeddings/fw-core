'use client';

export type UploadTaskStatus = 'queued' | 'initializing' | 'uploading' | 'paused' | 'completed' | 'error';

export interface ResumableUploadTask {
  id: string;
  file: File;
  status: UploadTaskStatus;
  uploadedBytes: number;
  totalBytes: number;
  speedBps: number;
  sessionUrl?: string;
  error?: string;
  resumedFromBytes?: number;
}

// 16 MB chunk size for large videos (exact multiple of 256 KB required by Google Drive Resumable Upload API)
const CHUNK_SIZE = 16 * 1024 * 1024;
// Single-shot direct PUT threshold: photos/small files upload in 1 request with zero extra probe overhead
const SINGLE_SHOT_THRESHOLD = 16 * 1024 * 1024;
export const DEFAULT_UPLOAD_CONCURRENCY = 6;
const SESSION_TTL_MS = 6 * 24 * 60 * 60 * 1000; // Drive resumable sessions last ~7 days

interface StoredSession {
  sessionUrl: string;
  uploadedBytes: number;
  updatedAt: number;
}

function getStorageKey(scopeKey: string, folderId: string, file: File): string {
  return `sc_drive_res_${scopeKey}_${folderId}_${file.name}_${file.size}_${file.lastModified}`;
}

export function loadStoredSession(scopeKey: string, folderId: string, file: File): StoredSession | null {
  try {
    const raw = localStorage.getItem(getStorageKey(scopeKey, folderId, file));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (!parsed?.sessionUrl || Date.now() - (parsed.updatedAt || 0) > SESSION_TTL_MS) {
      localStorage.removeItem(getStorageKey(scopeKey, folderId, file));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredSession(scopeKey: string, folderId: string, file: File, sessionUrl: string, uploadedBytes: number): void {
  try {
    localStorage.setItem(
      getStorageKey(scopeKey, folderId, file),
      JSON.stringify({ sessionUrl, uploadedBytes, updatedAt: Date.now() } satisfies StoredSession)
    );
  } catch {
    // ignore storage quota errors
  }
}

export function clearStoredSession(scopeKey: string, folderId: string, file: File): void {
  try {
    localStorage.removeItem(getStorageKey(scopeKey, folderId, file));
  } catch {
    // ignore
  }
}

function parseRangeLastByte(rangeHeader: string | null): number {
  if (!rangeHeader) return -1;
  const match = rangeHeader.match(/bytes=0-(\d+)/i);
  return match?.[1] ? Number(match[1]) : -1;
}

/**
 * Probes Google Drive for the exact byte offset already persisted for a resumable session.
 */
async function probeUploadedOffset(sessionUrl: string, totalBytes: number): Promise<
  { state: 'complete' } | { state: 'resume'; offset: number } | { state: 'expired' }
> {
  const res = await fetch(sessionUrl, {
    method: 'PUT',
    headers: {
      'Content-Range': `bytes */${totalBytes}`,
    },
  });

  if (res.status === 200 || res.status === 201) {
    return { state: 'complete' };
  }
  if (res.status === 308) {
    const lastByte = parseRangeLastByte(res.headers.get('Range') || res.headers.get('range'));
    return { state: 'resume', offset: lastByte >= 0 ? lastByte + 1 : 0 };
  }
  if (res.status === 404 || res.status === 410) {
    return { state: 'expired' };
  }
  // Treat unexpected transient status as offset 0 retry
  return { state: 'resume', offset: 0 };
}

function uploadChunkWithProgress(params: {
  sessionUrl: string;
  chunk: Blob;
  start: number;
  end: number;
  totalBytes: number;
  signal: AbortSignal;
  onChunkProgress: (loadedInChunk: number) => void;
}): Promise<{ status: number; rangeHeader: string | null }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', params.sessionUrl, true);
    xhr.setRequestHeader('Content-Range', `bytes ${params.start}-${params.end}/${params.totalBytes}`);

    const onAbort = () => xhr.abort();
    params.signal.addEventListener('abort', onAbort, { once: true });

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        params.onChunkProgress(ev.loaded);
      }
    };

    xhr.onload = () => {
      params.signal.removeEventListener('abort', onAbort);
      resolve({
        status: xhr.status,
        rangeHeader: xhr.getResponseHeader('Range'),
      });
    };

    xhr.onerror = () => {
      params.signal.removeEventListener('abort', onAbort);
      reject(new Error('Network interrupted during upload'));
    };

    xhr.onabort = () => {
      params.signal.removeEventListener('abort', onAbort);
      const err = new Error('UPLOAD_ABORTED');
      (err as any).aborted = true;
      reject(err);
    };

    xhr.send(params.chunk);
  });
}

export async function runResumableDriveUpload(params: {
  scopeKey: string;
  folderId: string;
  file: File;
  existingSessionUrl?: string;
  initSession: () => Promise<string>;
  signal: AbortSignal;
  onUpdate: (patch: Partial<ResumableUploadTask>) => void;
}): Promise<void> {
  const { scopeKey, folderId, file, initSession, signal, onUpdate } = params;
  const totalBytes = file.size;

  let sessionUrl = params.existingSessionUrl || loadStoredSession(scopeKey, folderId, file)?.sessionUrl || '';
  let offset = 0;

  if (sessionUrl) {
    onUpdate({ status: 'initializing', sessionUrl, error: undefined });
    try {
      const probe = await probeUploadedOffset(sessionUrl, totalBytes);
      if (probe.state === 'complete') {
        clearStoredSession(scopeKey, folderId, file);
        onUpdate({ status: 'completed', uploadedBytes: totalBytes, speedBps: 0, error: undefined });
        return;
      }
      if (probe.state === 'expired') {
        clearStoredSession(scopeKey, folderId, file);
        sessionUrl = '';
      } else {
        offset = probe.offset;
        if (offset > 0) {
          onUpdate({ uploadedBytes: offset, resumedFromBytes: offset });
        }
      }
    } catch {
      // If probe fails due to brief network hiccup, try fresh init only if we don't have a session
    }
  }

  if (!sessionUrl) {
    onUpdate({ status: 'initializing', error: undefined });
    sessionUrl = await initSession();
    saveStoredSession(scopeKey, folderId, file, sessionUrl, 0);
    onUpdate({ sessionUrl });
  }

  // Handle 0-byte files cleanly
  if (totalBytes === 0) {
    const emptyRes = await fetch(sessionUrl, {
      method: 'PUT',
      headers: { 'Content-Range': 'bytes */0' },
      signal,
    });
    if (emptyRes.ok) {
      clearStoredSession(scopeKey, folderId, file);
      onUpdate({ status: 'completed', uploadedBytes: 0, speedBps: 0 });
      return;
    }
    throw new Error(`Empty file upload failed (${emptyRes.status})`);
  }

  onUpdate({ status: 'uploading', error: undefined });

  let sampleStartTime = Date.now();
  let sampleStartBytes = offset;
  let retries = 0;

  while (offset < totalBytes) {
    if (signal.aborted) {
      const err = new Error('UPLOAD_ABORTED');
      (err as any).aborted = true;
      throw err;
    }

    const end = Math.min(offset + CHUNK_SIZE, totalBytes) - 1;
    const chunk = file.slice(offset, end + 1);

    try {
      const result = await uploadChunkWithProgress({
        sessionUrl,
        chunk,
        start: offset,
        end,
        totalBytes,
        signal,
        onChunkProgress: (loadedInChunk) => {
          const currentUploaded = Math.min(offset + loadedInChunk, totalBytes);
          const elapsedSec = Math.max(0.25, (Date.now() - sampleStartTime) / 1000);
          const speedBps = Math.max(0, (currentUploaded - sampleStartBytes) / elapsedSec);
          onUpdate({ uploadedBytes: currentUploaded, speedBps });
        },
      });

      if (result.status === 200 || result.status === 201) {
        clearStoredSession(scopeKey, folderId, file);
        onUpdate({ status: 'completed', uploadedBytes: totalBytes, speedBps: 0, error: undefined });
        return;
      }

      if (result.status === 308) {
        retries = 0;
        const lastByte = parseRangeLastByte(result.rangeHeader);
        offset = lastByte >= 0 ? lastByte + 1 : end + 1;
        saveStoredSession(scopeKey, folderId, file, sessionUrl, offset);
        if (Date.now() - sampleStartTime > 4000) {
          sampleStartTime = Date.now();
          sampleStartBytes = offset;
        }
        onUpdate({ uploadedBytes: offset });
        continue;
      }

      if (result.status === 404 || result.status === 410) {
        // Session expired mid-upload; restart with a fresh session URL once
        clearStoredSession(scopeKey, folderId, file);
        sessionUrl = await initSession();
        offset = 0;
        saveStoredSession(scopeKey, folderId, file, sessionUrl, 0);
        onUpdate({ sessionUrl, uploadedBytes: 0, resumedFromBytes: 0 });
        continue;
      }

      throw new Error(`Google Drive returned status ${result.status}`);
    } catch (err: any) {
      if (err?.aborted || signal.aborted) {
        saveStoredSession(scopeKey, folderId, file, sessionUrl, offset);
        throw err;
      }

      retries += 1;
      if (retries > 4) {
        saveStoredSession(scopeKey, folderId, file, sessionUrl, offset);
        throw new Error(err?.message || 'Upload paused after repeated network errors. Tap Resume to continue.');
      }

      // Exponential backoff then probe exact byte offset before retrying
      await new Promise((r) => setTimeout(r, 1200 * retries));
      try {
        const probe = await probeUploadedOffset(sessionUrl, totalBytes);
        if (probe.state === 'complete') {
          clearStoredSession(scopeKey, folderId, file);
          onUpdate({ status: 'completed', uploadedBytes: totalBytes, speedBps: 0, error: undefined });
          return;
        }
        if (probe.state === 'resume') {
          offset = probe.offset;
          saveStoredSession(scopeKey, folderId, file, sessionUrl, offset);
          onUpdate({ uploadedBytes: offset });
        }
      } catch {
        // Keep current offset and try next loop iteration
      }
    }
  }

  clearStoredSession(scopeKey, folderId, file);
  onUpdate({ status: 'completed', uploadedBytes: totalBytes, speedBps: 0, error: undefined });
}

export function formatSpeed(bps: number): string {
  if (!bps || bps <= 0) return '';
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(0)} KB/s`;
  return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function formatBytesCompact(bytes?: number | null): string {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${n} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function formatEta(remainingBytes: number, speedBps: number): string {
  if (!speedBps || speedBps <= 1024 || remainingBytes <= 0) return '';
  const secs = Math.ceil(remainingBytes / speedBps);
  if (secs < 60) return `${secs}s left`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return `${mins}m ${rem}s left`;
}

/**
 * Runs a batch of upload tasks in parallel (Air Explorer style) with configurable concurrency (e.g. 3, 6, or 8 streams).
 */
export async function runParallelQueue<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  const limit = Math.max(1, Math.min(10, Math.floor(concurrency || DEFAULT_UPLOAD_CONCURRENCY)));
  let nextIndex = 0;
  const runWorker = async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      const item = items[idx];
      if (item !== undefined) {
        await worker(item);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => runWorker()));
}

export { SINGLE_SHOT_THRESHOLD };
