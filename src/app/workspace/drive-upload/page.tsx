'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, Folder, FolderPlus, UploadCloud, Share2, Copy, Check,
  Trash2, RefreshCw, ChevronRight, Grid, List, Eye, Download,
  Lock, ShieldCheck, ExternalLink, X, Pause, Play, RotateCcw,
  CheckCircle2, AlertCircle, Link2, Film, Image as ImageIcon,
  Music, FileText, File as FileIcon, FolderOpen, Loader2, Search,
} from 'lucide-react';
import { useBhamstra } from '@/lib/context/BhamstraContext';
import { GoogleDriveLogo } from '@/components/storage/GoogleDriveLogo';
import { openGoogleDriveFolderPicker } from '@/lib/gallery/googlePickerClient';
import {
  runResumableDriveUpload,
  formatBytesCompact,
  formatSpeed,
  formatEta,
  type ResumableUploadTask,
} from '@/lib/gallery/resumableDriveUpload';

type SharePermission = 'view' | 'upload' | 'full';

interface DriveAccount {
  id: string;
  account_email: string;
  account_label?: string;
  total_storage_bytes?: number;
  used_storage_bytes?: number;
}

interface DriveFolderItem {
  id: string;
  name: string;
  webViewLink?: string;
  modifiedTime?: string;
}

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  thumbnailLink?: string | null;
  webViewLink?: string;
  previewUrl?: string;
  sizeBytes: number;
  isImage?: boolean;
  isVideo?: boolean;
  isAudio?: boolean;
}

interface ShareLinkItem {
  id: string;
  token: string;
  account_id: string;
  account_email?: string;
  folder_id: string;
  folder_name: string;
  permission: SharePermission;
  label?: string;
  is_active: boolean;
  expires_at?: string | null;
  created_at: string;
}

const PERM_OPTIONS: { id: SharePermission; label: string; desc: string; badge: string }[] = [
  { id: 'upload', label: 'Upload Only (Recommended)', desc: 'Freelancer can view, create folders & upload. Cannot delete.', badge: 'bg-amber-50 text-amber-800 border-amber-200' },
  { id: 'view', label: 'View Only', desc: 'Client/editor can only preview & download files.', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
  { id: 'full', label: 'Full Access', desc: 'Can view, upload, create folders & delete files.', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
];

export default function StudioDriveUploadHubPage() {
  const { workspaceId, userId } = useBhamstra();
  const effectiveWs = workspaceId && workspaceId !== 'all' ? workspaceId : userId || '';

  const [accounts, setAccounts] = useState<DriveAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [loadingAccounts, setLoadingAccounts] = useState(true);

  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string; name: string }[]>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [currentFolderId, setCurrentFolderId] = useState('root');
  const [currentFolderName, setCurrentFolderName] = useState('My Drive');
  const [folders, setFolders] = useState<DriveFolderItem[]>([]);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  // Share Links
  const [shareLinks, setShareLinks] = useState<ShareLinkItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [shareModalTarget, setShareModalTarget] = useState<{ id: string; name: string } | null>(null);
  const [newPerm, setNewPerm] = useState<SharePermission>('upload');
  const [newLabel, setNewLabel] = useState('');
  const [newExpiry, setNewExpiry] = useState<'never' | '24h' | '7d' | '30d'>('never');
  const [creatingLink, setCreatingLink] = useState(false);

  // New Folder Modal
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  // Toast
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Resumable Upload Queue
  const [tasks, setTasks] = useState<ResumableUploadTask[]>([]);
  const abortMapRef = useRef<Map<string, AbortController>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((type: 'ok' | 'err', msg: string) => {
    setToast({ type, msg });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 3800);
  }, []);

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId) || null;

  const loadAccounts = useCallback(async () => {
    if (!effectiveWs) return;
    setLoadingAccounts(true);
    try {
      const res = await fetch(`/api/storage/google/accounts?workspace_id=${encodeURIComponent(effectiveWs)}`, { cache: 'no-store' });
      const json = await res.json();
      const list: DriveAccount[] = json.accounts || [];
      setAccounts(list);
      if (list.length > 0 && !selectedAccountId) {
        setSelectedAccountId(list[0].id);
      }
    } catch {
      // ignore
    } finally {
      setLoadingAccounts(false);
    }
  }, [effectiveWs, selectedAccountId]);

  const loadShareLinks = useCallback(async () => {
    if (!effectiveWs) return;
    try {
      const res = await fetch(`/api/storage/google/share-links?workspace_id=${encodeURIComponent(effectiveWs)}`, { cache: 'no-store' });
      const json = await res.json();
      if (json.success) setShareLinks(json.links || []);
    } catch {
      // ignore
    }
  }, [effectiveWs]);

  const loadFolderContents = useCallback(async (acctId: string, folderId: string, q?: string) => {
    if (!acctId) return;
    setLoadingItems(true);
    try {
      const qs = new URLSearchParams({
        account_id: acctId,
        workspace_id: effectiveWs,
        folder_id: folderId,
      });
      if (q?.trim()) qs.set('search', q.trim());
      const res = await fetch(`/api/storage/google/folders?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showToast('err', json.error || 'Could not load Drive folders');
        return;
      }
      setFolders(json.folders || []);
      setFiles(json.files || []);
    } catch (err: any) {
      showToast('err', err?.message || 'Error loading folder');
    } finally {
      setLoadingItems(false);
    }
  }, [effectiveWs, showToast]);

  useEffect(() => {
    loadAccounts();
    loadShareLinks();
  }, [loadAccounts, loadShareLinks]);

  useEffect(() => {
    if (selectedAccountId) {
      loadFolderContents(selectedAccountId, currentFolderId);
    }
  }, [selectedAccountId, currentFolderId, loadFolderContents]);

  const handleOpenPicker = async () => {
    if (!selectedAccountId) {
      showToast('err', 'Please connect a Google Drive account first');
      return;
    }
    try {
      const picked = await openGoogleDriveFolderPicker(selectedAccountId);
      if (picked) {
        setBreadcrumbs([
          { id: 'root', name: 'My Drive' },
          { id: picked.id, name: picked.name },
        ]);
        setCurrentFolderId(picked.id);
        setCurrentFolderName(picked.name);
        setShareModalTarget({ id: picked.id, name: picked.name });
      }
    } catch (err: any) {
      showToast('err', err?.message || 'Google Picker failed');
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim() || !selectedAccountId) return;
    setCreatingFolder(true);
    try {
      const res = await fetch('/api/storage/google/folder-actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_folder',
          account_id: selectedAccountId,
          parent_id: currentFolderId,
          folder_name: newFolderName.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showToast('err', json.error || 'Could not create folder');
        return;
      }
      showToast('ok', `Folder "${newFolderName.trim()}" created`);
      setNewFolderName('');
      setShowNewFolder(false);
      loadFolderContents(selectedAccountId, currentFolderId);
    } catch (err: any) {
      showToast('err', err?.message || 'Folder creation failed');
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleCreateShareLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareModalTarget || !selectedAccountId || !effectiveWs) return;
    setCreatingLink(true);
    try {
      let expires_at: string | null = null;
      if (newExpiry === '24h') expires_at = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      if (newExpiry === '7d') expires_at = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
      if (newExpiry === '30d') expires_at = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();

      const res = await fetch('/api/storage/google/share-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspace_id: effectiveWs,
          account_id: selectedAccountId,
          account_email: selectedAccount?.account_email,
          folder_id: shareModalTarget.id,
          folder_name: shareModalTarget.name,
          permission: newPerm,
          label: newLabel.trim() || undefined,
          expires_at,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        showToast('err', json.error || 'Could not create upload link');
        return;
      }
      setShareLinks((prev) => [json.link, ...prev]);
      const fullUrl = `${window.location.origin}/drive-upload/${json.link.token}`;
      await navigator.clipboard.writeText(fullUrl).catch(() => {});
      setCopiedId(json.link.id);
      setTimeout(() => setCopiedId(null), 2000);
      setNewLabel('');
      setShareModalTarget(null);
      showToast('ok', 'Shareable upload link created & copied!');
    } catch (err: any) {
      showToast('err', err?.message || 'Failed to create link');
    } finally {
      setCreatingLink(false);
    }
  };

  const handleCopyLink = async (link: ShareLinkItem) => {
    const url = `${window.location.origin}/drive-upload/${link.token}`;
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopiedId(link.id);
    showToast('ok', 'Link copied to clipboard');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleUpdateLink = async (link: ShareLinkItem, patch: Partial<ShareLinkItem>) => {
    const res = await fetch('/api/storage/google/share-links', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspace_id: effectiveWs, id: link.id, ...patch }),
    });
    const json = await res.json();
    if (json.success && json.link) {
      setShareLinks((prev) => prev.map((l) => (l.id === link.id ? json.link : l)));
      showToast('ok', 'Link updated');
    }
  };

  const handleDeleteLink = async (id: string) => {
    if (!confirm('Revoke and delete this share link? Anyone with it will lose access immediately.')) return;
    const res = await fetch(
      `/api/storage/google/share-links?workspace_id=${encodeURIComponent(effectiveWs)}&id=${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
    const json = await res.json();
    if (json.success) {
      setShareLinks((prev) => prev.filter((l) => l.id !== id));
      showToast('ok', 'Share link revoked');
    }
  };

  const updateTask = useCallback((taskId: string, patch: Partial<ResumableUploadTask>) => {
    setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t)));
  }, []);

  const startOwnerUpload = useCallback(async (task: ResumableUploadTask, folderId: string) => {
    if (!selectedAccountId) return;
    const ctrl = new AbortController();
    abortMapRef.current.set(task.id, ctrl);
    try {
      await runResumableDriveUpload({
        scopeKey: `owner_${selectedAccountId}`,
        folderId,
        file: task.file,
        existingSessionUrl: task.sessionUrl,
        signal: ctrl.signal,
        initSession: async () => {
          const res = await fetch('/api/storage/google/folder-actions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'init_upload',
              account_id: selectedAccountId,
              parent_id: folderId,
              file_name: task.file.name,
              mime_type: task.file.type || 'application/octet-stream',
              file_size: task.file.size,
            }),
          });
          const json = await res.json();
          if (!res.ok || !json.success || !json.sessionUrl) {
            throw new Error(json.error || 'Could not start resumable upload');
          }
          return json.sessionUrl;
        },
        onUpdate: (patch) => updateTask(task.id, patch),
      });
      loadFolderContents(selectedAccountId, currentFolderId);
    } catch (err: any) {
      if (err?.aborted || ctrl.signal.aborted) {
        updateTask(task.id, { status: 'paused', speedBps: 0 });
      } else {
        updateTask(task.id, { status: 'error', speedBps: 0, error: err?.message || 'Upload failed' });
      }
    } finally {
      abortMapRef.current.delete(task.id);
    }
  }, [selectedAccountId, currentFolderId, updateTask, loadFolderContents]);

  const enqueueOwnerFiles = (list: FileList | null) => {
    if (!list || list.length === 0 || !selectedAccountId) return;
    const newTasks: ResumableUploadTask[] = Array.from(list).map((file) => ({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      file,
      status: 'queued',
      uploadedBytes: 0,
      totalBytes: file.size,
      speedBps: 0,
    }));
    setTasks((prev) => [...newTasks, ...prev]);
    newTasks.forEach((t) => startOwnerUpload(t, currentFolderId));
  };

  const renderFileIcon = (mime: string, size = 'w-6 h-6') => {
    if (mime?.startsWith('image/')) return <ImageIcon className={`${size} text-amber-600`} />;
    if (mime?.startsWith('video/')) return <Film className={`${size} text-rose-500`} />;
    if (mime?.startsWith('audio/')) return <Music className={`${size} text-indigo-500`} />;
    if (mime?.includes('pdf') || mime?.includes('doc')) return <FileText className={`${size} text-sky-600`} />;
    return <FileIcon className={`${size} text-slate-400`} />;
  };

  const navigateFolder = (f: DriveFolderItem) => {
    setBreadcrumbs((prev) => [...prev, { id: f.id, name: f.name }]);
    setCurrentFolderId(f.id);
    setCurrentFolderName(f.name);
  };

  const navigateBreadcrumb = (idx: number) => {
    const target = breadcrumbs[idx];
    if (!target) return;
    setBreadcrumbs((prev) => prev.slice(0, idx + 1));
    setCurrentFolderId(target.id);
    setCurrentFolderName(target.name);
  };

  return (
    <div className="min-h-screen bg-[#FAF8F3] text-slate-900 pb-16">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          enqueueOwnerFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-2xl shadow-lg text-xs font-bold border ${
            toast.type === 'ok'
              ? 'bg-emerald-600 text-white border-emerald-700'
              : 'bg-rose-600 text-white border-rose-700'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Header */}
      <div className="border-b border-[#EBE6DB] bg-[#FAF8F3]/90 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/workspace/storage"
              className="p-2 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-600 transition"
              title="Back to Storage Hub"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="w-11 h-11 rounded-2xl bg-white border border-[#EBE6DB] flex items-center justify-center shadow-xs shrink-0">
              <GoogleDriveLogo className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                StudioCore Drive Upload
              </h1>
              <p className="text-xs text-slate-500 font-medium">
                Direct-to-Studio Google Drive • Shareable Freelancer Links • Resumable Chunk Uploads
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <a
              href={`/api/storage/google/auth?workspace_id=${encodeURIComponent(effectiveWs)}&return_url=${encodeURIComponent('/workspace/drive-upload')}`}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-800 text-xs font-bold transition shadow-2xs"
            >
              <GoogleDriveLogo className="w-4 h-4" />
              Connect Drive
            </a>
            {selectedAccountId && (
              <>
                <button
                  type="button"
                  onClick={handleOpenPicker}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-800 text-xs font-bold transition cursor-pointer"
                >
                  <FolderOpen className="w-4 h-4 text-amber-600" />
                  Pick Folder
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewFolder(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-800 text-xs font-bold transition cursor-pointer"
                >
                  <FolderPlus className="w-4 h-4 text-amber-600" />
                  New Folder
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-800 text-xs font-bold transition cursor-pointer"
                >
                  <UploadCloud className="w-4 h-4 text-amber-600" />
                  Upload
                </button>
                <button
                  type="button"
                  onClick={() => setShareModalTarget({ id: currentFolderId, name: currentFolderName })}
                  disabled={currentFolderId === 'root'}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-45 text-white text-xs font-black shadow-sm shadow-amber-600/20 transition cursor-pointer"
                  title={currentFolderId === 'root' ? 'Open or create a folder to share' : 'Share this folder'}
                >
                  <Share2 className="w-4 h-4" />
                  Share Upload Link
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-5 space-y-6">
        {/* Account Selector */}
        {loadingAccounts ? (
          <div className="h-20 rounded-2xl bg-white border border-[#EBE6DB] animate-pulse" />
        ) : accounts.length === 0 ? (
          <div className="bg-white border border-[#EBE6DB] rounded-3xl p-10 text-center shadow-2xs">
            <div className="w-16 h-16 rounded-2xl bg-[#FAF8F3] border border-[#EBE6DB] flex items-center justify-center mx-auto mb-4">
              <GoogleDriveLogo className="w-9 h-9" />
            </div>
            <h2 className="text-lg font-black text-slate-900">Connect Your Studio Google Drive</h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto mt-1.5">
              Connect your 2 TB / 10 TB Google Drive once. Create project folders and share upload links with freelancers so every photo & video lands straight inside your Drive (0 MB used from theirs!).
            </p>
            <a
              href={`/api/storage/google/auth?workspace_id=${encodeURIComponent(effectiveWs)}&return_url=${encodeURIComponent('/workspace/drive-upload')}`}
              className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black shadow-sm"
            >
              <GoogleDriveLogo className="w-4 h-4 bg-white rounded-sm p-0.5" />
              Connect Google Drive Account
            </a>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2.5">
            {accounts.map((acct) => {
              const active = acct.id === selectedAccountId;
              const usedGb = acct.used_storage_bytes ? (acct.used_storage_bytes / 1024 ** 3).toFixed(1) : '0';
              const totalGb = acct.total_storage_bytes ? (acct.total_storage_bytes / 1024 ** 3).toFixed(0) : '—';
              return (
                <button
                  key={acct.id}
                  type="button"
                  onClick={() => {
                    setSelectedAccountId(acct.id);
                    setBreadcrumbs([{ id: 'root', name: 'My Drive' }]);
                    setCurrentFolderId('root');
                    setCurrentFolderName('My Drive');
                  }}
                  className={`flex items-center gap-3 px-4 py-2.5 rounded-2xl border transition cursor-pointer ${
                    active
                      ? 'bg-white border-amber-400 shadow-sm ring-2 ring-amber-100'
                      : 'bg-white/70 border-[#EBE6DB] hover:bg-white'
                  }`}
                >
                  <GoogleDriveLogo className="w-5 h-5 shrink-0" />
                  <div className="text-left">
                    <div className="text-xs font-bold text-slate-900">{acct.account_email}</div>
                    <div className="text-[10px] text-slate-500">{usedGb} GB / {totalGb} GB</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Active Owner Uploads */}
        {tasks.length > 0 && (
          <div className="bg-white border border-[#EBE6DB] rounded-2xl overflow-hidden shadow-2xs">
            <div className="px-4 py-2.5 bg-[#FCFBF8] border-b border-[#F0ECE2] flex items-center justify-between">
              <span className="text-xs font-black text-slate-900 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 text-amber-600 animate-spin" />
                Resumable Upload Queue ({tasks.filter((t) => t.status === 'completed').length}/{tasks.length})
              </span>
              <button type="button" onClick={() => setTasks([])} className="text-[11px] font-bold text-slate-500 cursor-pointer">
                Clear
              </button>
            </div>
            <div className="divide-y divide-[#F0ECE2] max-h-56 overflow-y-auto">
              {tasks.map((t) => {
                const pct = t.totalBytes > 0 ? Math.min(100, Math.round((t.uploadedBytes / t.totalBytes) * 100)) : 100;
                return (
                  <div key={t.id} className="px-4 py-2.5 flex items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between text-xs font-bold">
                        <span className="truncate">{t.file.name}</span>
                        <span>{pct}%</span>
                      </div>
                      <div className="h-1.5 bg-[#F0ECE2] rounded-full overflow-hidden mt-1">
                        <div
                          className={`h-full rounded-full ${t.status === 'completed' ? 'bg-emerald-500' : t.status === 'error' ? 'bg-rose-500' : 'bg-amber-600'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        {formatBytesCompact(t.uploadedBytes)} / {formatBytesCompact(t.totalBytes)}
                        {t.status === 'uploading' && t.speedBps > 0 ? ` • ${formatSpeed(t.speedBps)} • ${formatEta(t.totalBytes - t.uploadedBytes, t.speedBps)}` : ''}
                        {t.status === 'error' ? ` • ${t.error}` : ''}
                      </div>
                    </div>
                    {t.status === 'uploading' && (
                      <button type="button" onClick={() => abortMapRef.current.get(t.id)?.abort()} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                        <Pause className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {(t.status === 'paused' || t.status === 'error') && (
                      <button type="button" onClick={() => startOwnerUpload(t, currentFolderId)} className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-bold cursor-pointer">
                        {t.status === 'error' ? <RotateCcw className="w-3 h-3 inline mr-1" /> : <Play className="w-3 h-3 inline mr-1" />}
                        Resume
                      </button>
                    )}
                    {t.status === 'completed' && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
                    {t.status === 'error' && <AlertCircle className="w-4 h-4 text-rose-500" />}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Active Share Links Manager */}
        {shareLinks.length > 0 && (
          <section className="bg-white border border-[#EBE6DB] rounded-3xl p-4 sm:p-5 shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-amber-600" />
                <h2 className="text-sm font-black text-slate-900">Active Share & Upload Links ({shareLinks.length})</h2>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {shareLinks.map((link) => (
                <div key={link.id} className="border border-[#EBE6DB] bg-[#FCFBF8] rounded-2xl p-3.5 flex flex-col gap-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-slate-900 truncate flex items-center gap-1.5">
                        <Folder className="w-3.5 h-3.5 text-amber-600 fill-amber-100 shrink-0" />
                        {link.folder_name}
                      </div>
                      {link.label && <div className="text-[11px] text-slate-500 truncate mt-0.5">{link.label}</div>}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUpdateLink(link, { is_active: !link.is_active })}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold border cursor-pointer shrink-0 ${
                        link.is_active
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border-slate-200'
                      }`}
                    >
                      {link.is_active ? 'Active' : 'Paused'}
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <select
                      value={link.permission}
                      onChange={(e) => handleUpdateLink(link, { permission: e.target.value as SharePermission })}
                      className="text-[11px] font-bold bg-white border border-[#EBE6DB] rounded-lg px-2 py-1 text-slate-700 outline-none focus:border-amber-400"
                    >
                      <option value="upload">Upload Only (No Delete)</option>
                      <option value="view">View Only</option>
                      <option value="full">Full Access (+ Delete)</option>
                    </select>
                    {link.expires_at && (
                      <span className="text-[10px] text-slate-400 font-medium">
                        Exp: {new Date(link.expires_at).toLocaleDateString()}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 pt-1 border-t border-[#F0ECE2]">
                    <button
                      type="button"
                      onClick={() => handleCopyLink(link)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      {copiedId === link.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedId === link.id ? 'Copied!' : 'Copy Link'}
                    </button>
                    <Link
                      href={`/drive-upload/${link.token}`}
                      target="_blank"
                      className="p-1.5 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-600"
                      title="Open upload portal"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => handleDeleteLink(link.id)}
                      className="p-1.5 rounded-xl bg-white hover:bg-rose-50 border border-[#EBE6DB] text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Revoke link"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Drive Folder Explorer */}
        {selectedAccountId && (
          <section className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <nav className="flex items-center gap-1 flex-wrap text-xs font-bold text-slate-600">
                {breadcrumbs.map((bc, idx) => (
                  <React.Fragment key={bc.id}>
                    {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
                    <button
                      type="button"
                      onClick={() => navigateBreadcrumb(idx)}
                      className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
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
                      if (e.key === 'Enter') loadFolderContents(selectedAccountId, currentFolderId, search);
                    }}
                    placeholder="Search folders or files..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-white border border-[#EBE6DB] text-xs outline-none focus:border-amber-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => loadFolderContents(selectedAccountId, currentFolderId, search)}
                  className="p-2 rounded-xl bg-white border border-[#EBE6DB] text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingItems ? 'animate-spin' : ''}`} />
                </button>
                <div className="inline-flex bg-white border border-[#EBE6DB] rounded-xl p-0.5">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'grid' ? 'bg-amber-100 text-amber-800' : 'text-slate-500'}`}
                  >
                    <Grid className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'list' ? 'bg-amber-100 text-amber-800' : 'text-slate-500'}`}
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {loadingItems ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-20 rounded-2xl bg-white border border-[#EBE6DB] animate-pulse" />
                ))}
              </div>
            ) : folders.length === 0 && files.length === 0 ? (
              <div className="bg-white border-2 border-dashed border-[#E2DAC8] rounded-3xl p-10 text-center">
                <Folder className="w-10 h-10 text-amber-400 mx-auto mb-2" />
                <div className="text-sm font-black text-slate-900">No folders created here yet</div>
                <p className="text-xs text-slate-500 mt-1">
                  Create a new folder or use <strong>Pick Folder</strong> to select an existing Google Drive folder and generate a freelancer upload link.
                </p>
                <div className="flex items-center justify-center gap-2 mt-4">
                  <button
                    type="button"
                    onClick={() => setShowNewFolder(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer"
                  >
                    <FolderPlus className="w-4 h-4" /> New Folder
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenPicker}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-[#EBE6DB] text-slate-800 text-xs font-bold cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4 text-amber-600" /> Pick Folder
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-6">
                {folders.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                    {folders.map((folder) => (
                      <div
                        key={folder.id}
                        className="group bg-white hover:bg-[#FFFDF8] border border-[#EBE6DB] hover:border-amber-300 rounded-2xl p-3.5 flex items-center gap-3 transition shadow-2xs"
                      >
                        <button
                          type="button"
                          onClick={() => navigateFolder(folder)}
                          className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/70 flex items-center justify-center shrink-0">
                            <Folder className="w-5 h-5 text-amber-600 fill-amber-100" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 truncate">{folder.name}</div>
                            <div className="text-[10px] text-slate-400">Click to open</div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShareModalTarget({ id: folder.id, name: folder.name })}
                          className="p-2 rounded-xl bg-amber-50 hover:bg-amber-600 text-amber-700 hover:text-white border border-amber-200/80 transition cursor-pointer shrink-0"
                          title="Generate Upload / Share Link"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {files.length > 0 && (
                  viewMode === 'grid' ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                      {files.map((file) => (
                        <div key={file.id} className="bg-white border border-[#EBE6DB] rounded-2xl overflow-hidden shadow-2xs">
                          <div className="aspect-[4/3] bg-[#F5F1E8] flex items-center justify-center overflow-hidden">
                            {file.thumbnailLink ? (
                              <img src={file.thumbnailLink} alt={file.name} loading="lazy" className="w-full h-full object-cover" />
                            ) : (
                              renderFileIcon(file.mimeType)
                            )}
                          </div>
                          <div className="p-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold text-slate-800 truncate">{file.name}</div>
                              <div className="text-[10px] text-slate-400">{formatBytesCompact(file.sizeBytes)}</div>
                            </div>
                            {file.webViewLink && (
                              <a href={file.webViewLink} target="_blank" rel="noreferrer" className="p-1 rounded-lg hover:bg-amber-50 text-slate-500">
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="bg-white border border-[#EBE6DB] rounded-2xl divide-y divide-[#F0ECE2] overflow-hidden">
                      {files.map((file) => (
                        <div key={file.id} className="px-4 py-2.5 flex items-center gap-3">
                          {renderFileIcon(file.mimeType, 'w-4 h-4')}
                          <div className="flex-1 min-w-0 text-xs font-bold text-slate-900 truncate">{file.name}</div>
                          <div className="text-[11px] text-slate-400">{formatBytesCompact(file.sizeBytes)}</div>
                          {file.webViewLink && (
                            <a href={file.webViewLink} target="_blank" rel="noreferrer" className="p-1.5 rounded-lg hover:bg-amber-50 text-slate-500">
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  )
                )}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Create New Folder Modal */}
      {showNewFolder && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleCreateFolder} className="bg-white border border-[#EBE6DB] rounded-3xl p-6 w-full max-w-sm shadow-xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-black text-slate-900">Create New Drive Folder</h2>
              <button type="button" onClick={() => setShowNewFolder(false)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mb-3">Inside: <strong>{currentFolderName}</strong></p>
            <input
              type="text"
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="e.g. Rohan & Priya Wedding RAW"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#EBE6DB] text-sm outline-none focus:border-amber-500"
            />
            <div className="flex justify-end gap-2 mt-4">
              <button type="button" onClick={() => setShowNewFolder(false)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 cursor-pointer">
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

      {/* Share / Upload Link Modal */}
      {shareModalTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <form onSubmit={handleCreateShareLink} className="bg-white border border-[#EBE6DB] rounded-3xl p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center">
                  <GoogleDriveLogo className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900">Share Upload Link</h2>
                  <p className="text-xs text-slate-500 truncate">{shareModalTarget.name}</p>
                </div>
              </div>
              <button type="button" onClick={() => setShareModalTarget(null)} className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-black uppercase tracking-wider text-slate-500">Permission Level</label>
              {PERM_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setNewPerm(opt.id)}
                  className={`w-full text-left p-3 rounded-2xl border transition cursor-pointer ${
                    newPerm === opt.id
                      ? 'bg-amber-50/70 border-amber-400 ring-1 ring-amber-200'
                      : 'bg-white border-[#EBE6DB] hover:bg-[#FCFBF8]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-slate-900">{opt.label}</span>
                    {opt.id === 'view' ? <Lock className="w-3.5 h-3.5 text-slate-400" /> : opt.id === 'full' ? <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> : <UploadCloud className="w-3.5 h-3.5 text-amber-600" />}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-slate-600">Label (optional)</label>
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="e.g. Rahul Editor"
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-[#EBE6DB] text-xs outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600">Expiry</label>
                <select
                  value={newExpiry}
                  onChange={(e) => setNewExpiry(e.target.value as any)}
                  className="mt-1 w-full px-3 py-2 rounded-xl border border-[#EBE6DB] text-xs outline-none bg-white focus:border-amber-500"
                >
                  <option value="never">Never expires</option>
                  <option value="24h">24 Hours</option>
                  <option value="7d">7 Days</option>
                  <option value="30d">30 Days</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShareModalTarget(null)} className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingLink}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                {creatingLink ? 'Creating...' : 'Create & Copy Link'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
