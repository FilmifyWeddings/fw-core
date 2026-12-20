'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'next/navigation';
import {
  Folder, FolderPlus, UploadCloud, File as FileIcon, Image as ImageIcon,
  Film, Music, FileText, Download, Trash2, Eye, Grid, List, ChevronRight,
  Search, RefreshCw, X, ChevronLeft, Pause, Play, RotateCcw, CheckCircle2,
  AlertCircle, ShieldCheck, Lock, HardDrive, ExternalLink, Loader2,
} from 'lucide-react';
import { GoogleDriveLogo } from '@/components/storage/GoogleDriveLogo';
import {
  runResumableDriveUpload,
  runParallelQueue,
  DEFAULT_UPLOAD_CONCURRENCY,
  formatBytesCompact,
  formatSpeed,
  formatEta,
  type ResumableUploadTask,
} from '@/lib/gallery/resumableDriveUpload';

type SharePermission = 'view' | 'upload' | 'full';

interface PortalLinkInfo {
  folder_id: string;
  folder_name: string;
  permission: SharePermission;
  label?: string | null;
  expires_at?: string | null;
  studio_name: string;
}

interface DriveFolderItem {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  modifiedTime?: string;
  isImage: boolean;
  isVideo: boolean;
  isAudio: boolean;
  thumbnailUrl?: string | null;
  previewUrl?: string | null;
  downloadUrl: string;
  webViewLink?: string;
}

export default function PublicDriveUploadPortalPage() {
  const params = useParams<{ token: string }>();
  const token = String(params?.token || '');

  const [linkInfo, setLinkInfo] = useState<PortalLinkInfo | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string; name: string }[]>([]);
  const [currentFolderId, setCurrentFolderId] = useState<string>('');
  const [folders, setFolders] = useState<DriveFolderItem[]>([]);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [isDragging, setIsDragging] = useState(false);

  // New Folder Modal
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  // Preview Lightbox
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  // Upload Queue
  const [tasks, setTasks] = useState<ResumableUploadTask[]>([]);
  const [concurrency, setConcurrency] = useState<number>(DEFAULT_UPLOAD_CONCURRENCY);
  const abortMapRef = useRef<Map<string, AbortController>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const activeFolderRef = useRef<string>('');
  activeFolderRef.current = currentFolderId;

  const canUploadFiles = linkInfo?.permission === 'upload' || linkInfo?.permission === 'full';
  const canDeleteFiles = linkInfo?.permission === 'full';

  const loadFolder = useCallback(async (folderId?: string, queryText?: string) => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (folderId) qs.set('folder_id', folderId);
      if (queryText?.trim()) qs.set('search', queryText.trim());
      const res = await fetch(`/api/drive-upload/${encodeURIComponent(token)}?${qs.toString()}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setError(json.error || 'Could not open this shared Google Drive folder.');
        setLoading(false);
        return;
      }

      setLinkInfo(json.link);
      setCurrentFolderId(json.currentFolderId);
      setFolders(json.folders || []);
      setFiles(json.files || []);
      setBreadcrumbs((prev) =>
        prev.length === 0 ? [{ id: json.link.folder_id, name: json.link.folder_name }] : prev
      );
    } catch (err: any) {
      setError(err?.message || 'Network error while loading folder.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadFolder();
  }, [loadFolder]);

  const navigateToFolder = (folder: DriveFolderItem) => {
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
    setSearch('');
    loadFolder(folder.id);
  };

  const navigateToBreadcrumb = (index: number) => {
    const target = breadcrumbs[index];
    if (!target) return;
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
    setSearch('');
    loadFolder(target.id);
  };

  const updateTask = useCallback((taskId: string, patch: Partial<ResumableUploadTask>) => {
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t)));
  }, []);

  const startSingleUpload = useCallback(async (task: ResumableUploadTask, targetFolderId: string) => {
    const existingCtrl = abortMapRef.current.get(task.id);
    if (existingCtrl) existingCtrl.abort();
    const ctrl = new AbortController();
    abortMapRef.current.set(task.id, ctrl);

    try {
      await runResumableDriveUpload({
        scopeKey: `pub_${token}`,
        folderId: targetFolderId,
        file: task.file,
        existingSessionUrl: task.sessionUrl,
        signal: ctrl.signal,
        initSession: async () => {
          const res = await fetch(`/api/drive-upload/${encodeURIComponent(token)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'init_upload',
              parent_id: targetFolderId,
              file_name: task.file.name,
              mime_type: task.file.type || 'application/octet-stream',
              file_size: task.file.size,
            }),
          });
          const json = await res.json();
          if (!res.ok || !json.success || !json.sessionUrl) {
            throw new Error(json.error || 'Could not start upload session');
          }
          return json.sessionUrl as string;
        },
        onUpdate: (patch) => updateTask(task.id, patch),
      });

      // Refresh folder view as soon as a file finishes
      loadFolder(activeFolderRef.current || targetFolderId, search);
    } catch (err: any) {
      if (err?.aborted || ctrl.signal.aborted) {
        updateTask(task.id, { status: 'paused', speedBps: 0 });
      } else {
        updateTask(task.id, { status: 'error', speedBps: 0, error: err?.message || 'Upload failed' });
      }
    } finally {
      abortMapRef.current.delete(task.id);
    }
  }, [token, updateTask, loadFolder, search]);

  const enqueueFiles = useCallback((fileList: FileList | File[]) => {
    if (!canUploadFiles || !currentFolderId) return;
    const arr = Array.from(fileList).filter((f) => f && f.name);
    if (arr.length === 0) return;

    const newTasks: ResumableUploadTask[] = arr.map((file) => ({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      file,
      status: 'queued',
      uploadedBytes: 0,
      totalBytes: file.size,
      speedBps: 0,
    }));

    setTasks((prev) => [...newTasks, ...prev]);
    const targetFolder = currentFolderId;

    // Air Explorer-style parallel streams (default 6x Turbo; selectable 3x / 6x / 8x)
    runParallelQueue(newTasks, concurrency, (task) => startSingleUpload(task, targetFolder));
  }, [canUploadFiles, currentFolderId, startSingleUpload, concurrency]);

  const pauseTask = (taskId: string) => {
    const ctrl = abortMapRef.current.get(taskId);
    if (ctrl) ctrl.abort();
    updateTask(taskId, { status: 'paused', speedBps: 0 });
  };

  const resumeTask = (task: ResumableUploadTask) => {
    startSingleUpload(task, currentFolderId || linkInfo?.folder_id || '');
  };

  const removeTask = (taskId: string) => {
    const ctrl = abortMapRef.current.get(taskId);
    if (ctrl) ctrl.abort();
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim() || !currentFolderId) return;
    setCreatingFolder(true);
    try {
      const res = await fetch(`/api/drive-upload/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_folder',
          parent_id: currentFolderId,
          folder_name: newFolderName.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        alert(json.error || 'Could not create folder');
      } else {
        setNewFolderName('');
        setShowNewFolder(false);
        loadFolder(currentFolderId);
      }
    } catch (err: any) {
      alert(err?.message || 'Error creating folder');
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleDeleteFile = async (file: DriveFileItem) => {
    if (!canDeleteFiles) return;
    if (!confirm(`Delete "${file.name}" from Google Drive?`)) return;
    try {
      const res = await fetch(
        `/api/drive-upload/${encodeURIComponent(token)}?file_id=${encodeURIComponent(file.id)}`,
        { method: 'DELETE' }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        alert(json.error || 'Delete failed');
        return;
      }
      setFiles((prev) => prev.filter((f) => f.id !== file.id));
    } catch (err: any) {
      alert(err?.message || 'Delete failed');
    }
  };

  // Keyboard navigation for preview lightbox
  useEffect(() => {
    if (previewIndex === null) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPreviewIndex(null);
      if (ev.key === 'ArrowRight') setPreviewIndex((i) => (i === null ? null : (i + 1) % files.length));
      if (ev.key === 'ArrowLeft') setPreviewIndex((i) => (i === null ? null : (i - 1 + files.length) % files.length));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewIndex, files.length]);

  const activePreviewFile = previewIndex !== null ? files[previewIndex] : null;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const uploadingCount = tasks.filter((t) => t.status === 'uploading' || t.status === 'initializing' || t.status === 'queued').length;
  const totalSpeedBps = tasks.reduce((sum, t) => sum + (t.status === 'uploading' ? (t.speedBps || 0) : 0), 0);

  const permBadge = linkInfo?.permission === 'full'
    ? { label: 'Full Access (Upload + Delete)', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: ShieldCheck }
    : linkInfo?.permission === 'upload'
    ? { label: 'Upload Enabled • No Delete', cls: 'bg-amber-50 text-amber-700 border-amber-200', icon: UploadCloud }
    : { label: 'View Only', cls: 'bg-slate-100 text-slate-600 border-slate-200', icon: Lock };

  const PermIcon = permBadge.icon;

  const renderFileIcon = (mime: string, size = 'w-6 h-6') => {
    if (mime.startsWith('image/')) return <ImageIcon className={`${size} text-amber-600`} />;
    if (mime.startsWith('video/')) return <Film className={`${size} text-rose-500`} />;
    if (mime.startsWith('audio/')) return <Music className={`${size} text-indigo-500`} />;
    if (mime.includes('pdf') || mime.includes('document') || mime.includes('text')) return <FileText className={`${size} text-sky-600`} />;
    return <FileIcon className={`${size} text-slate-400`} />;
  };

  if (error && !linkInfo) {
    return (
      <div className="min-h-screen bg-[#FAF8F3] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-[#EBE6DB] rounded-3xl p-8 text-center shadow-sm">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto mb-4">
            <GoogleDriveLogo className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-black text-slate-900">Link Unavailable</h1>
          <p className="text-sm text-slate-500 mt-2">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-[#FAF8F3] text-slate-900"
      onDragOver={(e) => {
        if (!canUploadFiles) return;
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDragging(false);
      }}
      onDrop={(e) => {
        if (!canUploadFiles) return;
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer?.files?.length) enqueueFiles(e.dataTransfer.files);
      }}
    >
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) enqueueFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as any)}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) enqueueFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Drag Overlay */}
      {isDragging && canUploadFiles && (
        <div className="fixed inset-0 z-50 bg-amber-600/15 backdrop-blur-[2px] border-4 border-dashed border-amber-500 flex items-center justify-center pointer-events-none">
          <div className="bg-white rounded-3xl px-8 py-6 shadow-xl border border-amber-200 text-center">
            <UploadCloud className="w-12 h-12 text-amber-600 mx-auto mb-2" />
            <div className="text-lg font-black text-slate-900">Drop files to upload straight to Studio Drive</div>
            <div className="text-xs text-slate-500 mt-1">Resumable upload • 0 MB used from your Google account</div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#FAF8F3]/90 backdrop-blur-md border-b border-[#EBE6DB]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-white border border-[#EBE6DB] shadow-xs flex items-center justify-center shrink-0">
              <GoogleDriveLogo className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-black text-slate-900 truncate">
                  {linkInfo?.folder_name || 'Loading folder...'}
                </h1>
                {linkInfo && (
                  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${permBadge.cls}`}>
                    <PermIcon className="w-3 h-3" />
                    {permBadge.label}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 font-medium truncate">
                {linkInfo?.studio_name || 'StudioCore'} • Direct Studio Drive Upload
                {linkInfo?.label ? ` • ${linkInfo.label}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {canUploadFiles && (
              <>
                <button
                  type="button"
                  onClick={() => setShowNewFolder(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4 text-amber-600" />
                  New Folder
                </button>
                <button
                  type="button"
                  onClick={() => folderInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  <Folder className="w-4 h-4 text-amber-600" />
                  Upload Folder
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black shadow-sm shadow-amber-600/20 transition cursor-pointer"
                >
                  <UploadCloud className="w-4 h-4" />
                  Upload Files
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => loadFolder(currentFolderId, search)}
              className="p-2 rounded-xl bg-white hover:bg-slate-50 border border-[#EBE6DB] text-slate-600 transition cursor-pointer"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Zero-quota trust banner for upload links */}
        {canUploadFiles && (
          <div className="bg-white border border-[#EBE6DB] rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
            <div className="flex items-center gap-2.5 text-xs text-slate-600">
              <HardDrive className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Files upload <strong>directly to {linkInfo?.studio_name}&apos;s Google Drive</strong> — uses <strong>0 MB</strong> of your storage. If internet drops, resume from the exact byte!
              </span>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
              <select
                value={concurrency}
                onChange={(e) => setConcurrency(Number(e.target.value))}
                className="text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-2.5 py-1 rounded-full outline-none cursor-pointer"
                title="Parallel upload speed"
              >
                <option value={3}>3x Safe</option>
                <option value={6}>6x Turbo</option>
                <option value={8}>8x Max Speed</option>
              </select>
              <span className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full">
                Resumable 16 MB
              </span>
            </div>
          </div>
        )}

        {/* Active Upload Queue */}
        {tasks.length > 0 && (
          <div className="bg-white border border-[#EBE6DB] rounded-2xl shadow-sm overflow-hidden">
            <div className="px-4 py-3 border-b border-[#F0ECE2] bg-[#FCFBF8] flex items-center justify-between">
              <div className="flex items-center gap-2">
                {uploadingCount > 0 ? (
                  <Loader2 className="w-4 h-4 text-amber-600 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                )}
                <span className="text-xs font-black text-slate-900">
                  Uploads ({completedCount}/{tasks.length} completed)
                  {totalSpeedBps > 0 ? ` • ${formatSpeed(totalSpeedBps)} total` : ''}
                </span>
              </div>
              {uploadingCount === 0 && (
                <button
                  type="button"
                  onClick={() => setTasks([])}
                  className="text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Clear list
                </button>
              )}
            </div>
            <div className="divide-y divide-[#F0ECE2] max-h-72 overflow-y-auto">
              {tasks.map((task) => {
                const pct = task.totalBytes > 0 ? Math.min(100, Math.round((task.uploadedBytes / task.totalBytes) * 100)) : 100;
                const remaining = Math.max(0, task.totalBytes - task.uploadedBytes);
                return (
                  <div key={task.id} className="px-4 py-3 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#FAF8F3] border border-[#EBE6DB] flex items-center justify-center shrink-0">
                      {renderFileIcon(task.file.type || '', 'w-4 h-4')}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 truncate">{task.file.name}</span>
                        <span className="text-[11px] font-bold text-slate-600 shrink-0">{pct}%</span>
                      </div>
                      <div className="h-1.5 bg-[#F0ECE2] rounded-full overflow-hidden mt-1.5">
                        <div
                          className={`h-full rounded-full transition-all duration-200 ${
                            task.status === 'completed'
                              ? 'bg-emerald-500'
                              : task.status === 'error'
                              ? 'bg-rose-500'
                              : task.status === 'paused'
                              ? 'bg-amber-400'
                              : 'bg-amber-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1 text-[10px] text-slate-500 font-medium">
                        <span className="truncate">
                          {formatBytesCompact(task.uploadedBytes)} / {formatBytesCompact(task.totalBytes)}
                          {task.resumedFromBytes && task.resumedFromBytes > 0 && task.status !== 'completed'
                            ? ` • Resumed from ${formatBytesCompact(task.resumedFromBytes)}`
                            : ''}
                          {task.status === 'uploading' && task.speedBps > 0
                            ? ` • ${formatSpeed(task.speedBps)} • ${formatEta(remaining, task.speedBps)}`
                            : ''}
                          {task.status === 'paused' ? ' • Paused (progress saved)' : ''}
                          {task.status === 'completed' ? ' • Saved to Studio Drive' : ''}
                          {task.status === 'error' ? ` • ${task.error}` : ''}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {(task.status === 'uploading' || task.status === 'initializing') && (
                        <button
                          type="button"
                          onClick={() => pauseTask(task.id)}
                          className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
                          title="Pause"
                        >
                          <Pause className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {(task.status === 'paused' || task.status === 'error') && (
                        <button
                          type="button"
                          onClick={() => resumeTask(task)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-700 text-[10px] font-bold cursor-pointer"
                          title="Resume from saved byte"
                        >
                          {task.status === 'error' ? <RotateCcw className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                          Resume
                        </button>
                      )}
                      {task.status === 'completed' && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                      {task.status === 'error' && <AlertCircle className="w-4 h-4 text-rose-500" />}
                      {task.status !== 'uploading' && (
                        <button
                          type="button"
                          onClick={() => removeTask(task.id)}
                          className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer"
                          title="Dismiss"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Toolbar: Breadcrumbs + Search + View Switch */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <nav className="flex items-center gap-1 flex-wrap text-xs font-bold text-slate-600">
            {breadcrumbs.map((bc, idx) => (
              <React.Fragment key={bc.id}>
                {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
                <button
                  type="button"
                  onClick={() => navigateToBreadcrumb(idx)}
                  className={`px-2 py-1 rounded-lg transition cursor-pointer ${
                    idx === breadcrumbs.length - 1
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : 'hover:bg-white text-slate-600'
                  }`}
                >
                  {bc.name}
                </button>
              </React.Fragment>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <div className="relative flex-1 md:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') loadFolder(currentFolderId, search);
                }}
                placeholder="Search in folder..."
                className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white border border-[#EBE6DB] text-xs outline-none focus:border-amber-400"
              />
            </div>
            <div className="inline-flex bg-white border border-[#EBE6DB] rounded-xl p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'grid' ? 'bg-amber-100 text-amber-800' : 'text-slate-500'}`}
                title="Grid view"
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'list' ? 'bg-amber-100 text-amber-800' : 'text-slate-500'}`}
                title="List view"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Folder Dropzone CTA when empty or quick upload */}
        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="h-40 rounded-2xl bg-white border border-[#EBE6DB] animate-pulse" />
            ))}
          </div>
        ) : folders.length === 0 && files.length === 0 ? (
          <div className="bg-white border-2 border-dashed border-[#E2DAC8] rounded-3xl p-12 text-center">
            <UploadCloud className="w-12 h-12 text-amber-500 mx-auto mb-3" />
            <h2 className="text-base font-black text-slate-900">This folder is empty</h2>
            <p className="text-xs text-slate-500 mt-1">
              {canUploadFiles
                ? 'Drag & drop raw photos, 4K videos, or entire folders right here.'
                : 'No files have been uploaded to this folder yet.'}
            </p>
            {canUploadFiles && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer"
              >
                <UploadCloud className="w-4 h-4" />
                Select Files to Upload
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Subfolders */}
            {folders.length > 0 && (
              <div>
                <div className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2.5">
                  Folders ({folders.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                  {folders.map((folder) => (
                    <div
                      key={folder.id}
                      onClick={() => navigateToFolder(folder)}
                      className="group bg-white hover:bg-[#FFFDF8] border border-[#EBE6DB] hover:border-amber-300 rounded-2xl p-3.5 flex items-center gap-3 cursor-pointer transition shadow-2xs"
                    >
                      <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/70 flex items-center justify-center shrink-0">
                        <Folder className="w-5 h-5 text-amber-600 fill-amber-100" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-slate-900 truncate">{folder.name}</div>
                        <div className="text-[10px] text-slate-400 mt-0.5">Open folder</div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-amber-600 transition" />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Files */}
            {files.length > 0 && (
              <div>
                <div className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2.5">
                  Files ({files.length})
                </div>
                {viewMode === 'grid' ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                    {files.map((file, idx) => (
                      <div
                        key={file.id}
                        className="group bg-white border border-[#EBE6DB] hover:border-amber-300 rounded-2xl overflow-hidden shadow-2xs transition flex flex-col"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewIndex(idx)}
                          className="relative aspect-[4/3] bg-[#F5F1E8] flex items-center justify-center overflow-hidden cursor-pointer w-full"
                        >
                          {file.thumbnailUrl ? (
                            <img
                              src={file.thumbnailUrl}
                              alt={file.name}
                              loading="lazy"
                              className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                            />
                          ) : (
                            renderFileIcon(file.mimeType, 'w-8 h-8')
                          )}
                          {file.isVideo && (
                            <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-bold flex items-center gap-1">
                              <Film className="w-3 h-3" /> Video
                            </span>
                          )}
                          <span className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/20 transition flex items-center justify-center">
                            <span className="opacity-0 group-hover:opacity-100 transition bg-white/95 rounded-full p-2 shadow-sm">
                              <Eye className="w-4 h-4 text-slate-800" />
                            </span>
                          </span>
                        </button>
                        <div className="p-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-slate-800 truncate" title={file.name}>
                              {file.name}
                            </div>
                            <div className="text-[10px] text-slate-400">{formatBytesCompact(file.sizeBytes)}</div>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <a
                              href={file.downloadUrl}
                              className="p-1.5 rounded-lg hover:bg-amber-50 text-slate-500 hover:text-amber-700"
                              title="Download"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                            {canDeleteFiles && (
                              <button
                                type="button"
                                onClick={() => handleDeleteFile(file)}
                                className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer"
                                title="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="bg-white border border-[#EBE6DB] rounded-2xl overflow-hidden divide-y divide-[#F0ECE2]">
                    {files.map((file, idx) => (
                      <div key={file.id} className="px-4 py-2.5 flex items-center gap-3 hover:bg-[#FCFBF8]">
                        <button
                          type="button"
                          onClick={() => setPreviewIndex(idx)}
                          className="w-10 h-10 rounded-xl bg-[#F5F1E8] overflow-hidden flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          {file.thumbnailUrl ? (
                            <img src={file.thumbnailUrl} alt={file.name} loading="lazy" className="w-full h-full object-cover" />
                          ) : (
                            renderFileIcon(file.mimeType, 'w-4 h-4')
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewIndex(idx)}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="text-xs font-bold text-slate-900 truncate">{file.name}</div>
                          <div className="text-[10px] text-slate-400">
                            {formatBytesCompact(file.sizeBytes)}
                            {file.modifiedTime ? ` • ${new Date(file.modifiedTime).toLocaleDateString()}` : ''}
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewIndex(idx)}
                            className="p-1.5 rounded-lg hover:bg-amber-50 text-slate-500 hover:text-amber-700 cursor-pointer"
                            title="Preview"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <a
                            href={file.downloadUrl}
                            className="p-1.5 rounded-lg hover:bg-amber-50 text-slate-500 hover:text-amber-700"
                            title="Download"
                          >
                            <Download className="w-4 h-4" />
                          </a>
                          {canDeleteFiles && (
                            <button
                              type="button"
                              onClick={() => handleDeleteFile(file)}
                              className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer"
                              title="Delete"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* New Folder Modal */}
      {showNewFolder && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleCreateFolder} className="bg-white border border-[#EBE6DB] rounded-3xl p-6 w-full max-w-sm shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-black text-slate-900">Create New Folder</h2>
              <button type="button" onClick={() => setShowNewFolder(false)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="e.g. Haldi Raw Photos"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#EBE6DB] text-sm outline-none focus:border-amber-500"
            />
            <div className="flex items-center justify-end gap-2 mt-4">
              <button
                type="button"
                onClick={() => setShowNewFolder(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingFolder || !newFolderName.trim()}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                {creatingFolder ? 'Creating...' : 'Create Folder'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Fast Preview Lightbox */}
      {activePreviewFile && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex flex-col">
          <div className="flex items-center justify-between px-4 sm:px-6 py-3 text-white border-b border-white/10">
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">{activePreviewFile.name}</div>
              <div className="text-[11px] text-white/60">{formatBytesCompact(activePreviewFile.sizeBytes)}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <a
                href={activePreviewFile.downloadUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold"
              >
                <Download className="w-4 h-4" /> Download
              </a>
              {activePreviewFile.webViewLink && (
                <a
                  href={activePreviewFile.webViewLink}
                  target="_blank"
                  rel="noreferrer"
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/20"
                  title="Open in Drive"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              )}
              <button
                type="button"
                onClick={() => setPreviewIndex(null)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 relative flex items-center justify-center p-4 overflow-hidden">
            {files.length > 1 && (
              <button
                type="button"
                onClick={() => setPreviewIndex((i) => (i === null ? null : (i - 1 + files.length) % files.length))}
                className="absolute left-3 sm:left-5 z-10 p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            {activePreviewFile.isImage && activePreviewFile.previewUrl ? (
              <img
                src={activePreviewFile.previewUrl}
                alt={activePreviewFile.name}
                className="max-h-full max-w-full object-contain rounded-xl shadow-2xl"
              />
            ) : activePreviewFile.isVideo && activePreviewFile.previewUrl ? (
              <iframe
                src={activePreviewFile.previewUrl}
                title={activePreviewFile.name}
                allow="autoplay; fullscreen"
                className="w-full max-w-5xl aspect-video rounded-2xl bg-black border border-white/10"
              />
            ) : (
              <div className="bg-white/10 rounded-3xl p-8 text-center text-white max-w-sm">
                <div className="mx-auto mb-3 flex justify-center">{renderFileIcon(activePreviewFile.mimeType, 'w-12 h-12')}</div>
                <div className="text-sm font-bold">{activePreviewFile.name}</div>
                <a
                  href={activePreviewFile.downloadUrl}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-xs font-black"
                >
                  <Download className="w-4 h-4" /> Download File
                </a>
              </div>
            )}

            {files.length > 1 && (
              <button
                type="button"
                onClick={() => setPreviewIndex((i) => (i === null ? null : (i + 1) % files.length))}
                className="absolute right-3 sm:right-5 z-10 p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
