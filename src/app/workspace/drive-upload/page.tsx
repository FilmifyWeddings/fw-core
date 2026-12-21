'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, Folder, FolderPlus, UploadCloud, Share2, Copy, Check,
  Trash2, RefreshCw, ChevronRight, ChevronLeft, LayoutGrid, List,
  Lock, ShieldCheck, ExternalLink, X, Pause, Play, RotateCcw,
  CheckCircle2, AlertCircle, Link2, Film, Image as ImageIcon,
  Music, FileText, File as FileIcon, FolderOpen, Loader2, Search, Eye,
} from 'lucide-react';
import { useBhamstra } from '@/lib/context/BhamstraContext';
import { GoogleDriveLogo } from '@/components/storage/GoogleDriveLogo';
import AirExplorerDualPane from '@/components/storage/AirExplorerDualPane';
import { openGoogleDriveFolderMultiPicker } from '@/lib/gallery/googlePickerClient';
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
  isPinned?: boolean;
}

interface FolderRealStats {
  loading: boolean;
  totalFolders?: number;
  totalFiles?: number;
  totalSizeFormatted?: string;
  totalSizeBytes?: number;
}

interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  thumbnailLink?: string | null;
  webViewLink?: string;
  previewUrl?: string;
  sizeBytes: number;
  modifiedTime?: string;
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

const PERM_OPTIONS: { id: SharePermission; label: string; desc: string }[] = [
  { id: 'upload', label: 'Upload Only (Recommended)', desc: 'Freelancer can view, create folders & upload. Cannot delete.' },
  { id: 'view', label: 'View Only', desc: 'Client/editor can only preview & download files.' },
  { id: 'full', label: 'Full Access', desc: 'Can view, upload, create folders & delete files.' },
];

export default function StudioDriveUploadHubPage() {
  const { workspaceId, userId } = useBhamstra();
  const effectiveWs = workspaceId && workspaceId !== 'all' ? workspaceId : userId || '';

  const [accounts, setAccounts] = useState<DriveAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [justConnectedEmail, setJustConnectedEmail] = useState<string | null>(null);

  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string; name: string }[]>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [currentFolderId, setCurrentFolderId] = useState('root');
  const [currentFolderName, setCurrentFolderName] = useState('My Drive');
  const [folders, setFolders] = useState<DriveFolderItem[]>([]);
  const [files, setFiles] = useState<DriveFileItem[]>([]);
  const [folderStatsMap, setFolderStatsMap] = useState<Record<string, FolderRealStats>>({});
  const [loadingItems, setLoadingItems] = useState(false);
  const [driveError, setDriveError] = useState<{ message: string; needsReconnect: boolean } | null>(null);
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [explorerMode, setExplorerMode] = useState<'dual' | 'single'>('dual');
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);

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

  // Preview Lightbox
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  // Toast
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Resumable Upload Queue
  const [tasks, setTasks] = useState<ResumableUploadTask[]>([]);
  const [concurrency, setConcurrency] = useState<number>(DEFAULT_UPLOAD_CONCURRENCY);
  const abortMapRef = useRef<Map<string, AbortController>>(new Map());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const statsRequestTokenRef = useRef(0);

  const showToast = useCallback((type: 'ok' | 'err', msg: string) => {
    setToast({ type, msg });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 4200);
  }, []);

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId) || null;

  const loadAccounts = useCallback(async (preferEmail?: string | null) => {
    if (!effectiveWs) return;
    setLoadingAccounts(true);
    try {
      const res = await fetch(`/api/storage/google/accounts?workspace_id=${encodeURIComponent(effectiveWs)}`, { cache: 'no-store' });
      const json = await res.json();
      const list: DriveAccount[] = json.accounts || [];
      setAccounts(list);
      if (preferEmail) {
        const match = list.find((a) => a.account_email.toLowerCase() === preferEmail.toLowerCase());
        if (match) {
          setSelectedAccountId(match.id);
          setBreadcrumbs([{ id: 'root', name: 'My Drive' }]);
          setCurrentFolderId('root');
          setCurrentFolderName('My Drive');
          return;
        }
      }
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

  // Real-time subfolder count, file count & size loader (batched concurrency 4)
  const fetchRealStatsForFolders = useCallback(async (acctId: string, folderList: DriveFolderItem[]) => {
    if (!acctId || !folderList.length) return;
    const reqToken = ++statsRequestTokenRef.current;

    // Initialize loading flags only for folders without cached stats yet
    setFolderStatsMap((prev) => {
      const next = { ...prev };
      for (const f of folderList) {
        if (!next[f.id]) {
          next[f.id] = { loading: true };
        }
      }
      return next;
    });

    const queue = [...folderList];
    const worker = async () => {
      while (queue.length > 0) {
        if (statsRequestTokenRef.current !== reqToken) return;
        const folder = queue.shift();
        if (!folder) return;
        try {
          const qs = new URLSearchParams({
            account_id: acctId,
            workspace_id: effectiveWs,
            folder_id: folder.id,
            check_folder_size: 'true',
          });
          const res = await fetch(`/api/storage/google/folders?${qs.toString()}`, { cache: 'no-store' });
          const json = await res.json();
          if (statsRequestTokenRef.current !== reqToken) return;
          if (res.ok && json.success) {
            setFolderStatsMap((prev) => ({
              ...prev,
              [folder.id]: {
                loading: false,
                totalFolders: Number(json.total_folders || 0),
                totalFiles: Number(json.total_files || 0),
                totalSizeBytes: Number(json.total_size_bytes || 0),
                totalSizeFormatted: json.total_size_formatted || '0 MB',
              },
            }));
          } else {
            setFolderStatsMap((prev) => ({ ...prev, [folder.id]: { loading: false } }));
          }
        } catch {
          if (statsRequestTokenRef.current !== reqToken) return;
          setFolderStatsMap((prev) => ({ ...prev, [folder.id]: { loading: false } }));
        }
      }
    };

    await Promise.all([worker(), worker(), worker(), worker()]);
  }, [effectiveWs]);

  const loadFolderContents = useCallback(async (acctId: string, parentId: string, q?: string) => {
    if (!acctId) return;
    setLoadingItems(true);
    setDriveError(null);
    try {
      const qs = new URLSearchParams({
        account_id: acctId,
        workspace_id: effectiveWs,
        parent_id: parentId,
      });
      if (q?.trim()) qs.set('search', q.trim());

      const [driveRes, pinnedRes] = await Promise.all([
        fetch(`/api/storage/google/folders?${qs.toString()}`, { cache: 'no-store' }),
        parentId === 'root' && !q?.trim()
          ? fetch(`/api/storage/google/pinned-folders?workspace_id=${encodeURIComponent(effectiveWs)}&account_id=${encodeURIComponent(acctId)}`, { cache: 'no-store' })
          : Promise.resolve(null),
      ]);

      const json = await driveRes.json();
      if (!driveRes.ok || !json.success) {
        const errMsg = String(json.error || 'Could not load Drive folders');
        const needsReconnect = /insufficient|scope|invalid_grant|unauthorized|expired|401/i.test(errMsg) || driveRes.status === 401 || driveRes.status === 403;
        setDriveError({ message: errMsg, needsReconnect });
        setFolders([]);
        setFiles([]);
        showToast('err', errMsg);
        return;
      }

      let mergedFolders: DriveFolderItem[] = Array.isArray(json.folders) ? [...json.folders] : [];

      if (pinnedRes && pinnedRes.ok) {
        const pinnedJson = await pinnedRes.json().catch(() => ({ folders: [] }));
        const pinnedList: { id: string; name: string }[] = Array.isArray(pinnedJson.folders) ? pinnedJson.folders : [];
        const existingIds = new Set(mergedFolders.map((f) => f.id));
        for (const pf of pinnedList) {
          if (!pf?.id || existingIds.has(pf.id)) continue;
          existingIds.add(pf.id);
          mergedFolders.unshift({
            id: pf.id,
            name: pf.name,
            webViewLink: `https://drive.google.com/drive/folders/${pf.id}`,
            isPinned: true,
          });
        }
      }

      setFolders(mergedFolders);
      setFiles(Array.isArray(json.files) ? json.files : []);

      // Fetch real-time subfolder count, file count & size immediately for every folder
      if (mergedFolders.length > 0) {
        fetchRealStatsForFolders(acctId, mergedFolders);
      }
    } catch (err: any) {
      showToast('err', err?.message || 'Error loading folder');
    } finally {
      setLoadingItems(false);
    }
  }, [effectiveWs, showToast, fetchRealStatsForFolders]);

  // Detect ?connected=true&email=... right after Google OAuth finishes
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    const connected = sp.get('connected');
    const email = sp.get('email');
    const err = sp.get('error');

    if (connected === 'true') {
      const decodedEmail = email ? decodeURIComponent(email) : 'Google Drive';
      setJustConnectedEmail(decodedEmail);
      showToast('ok', `${decodedEmail} connected successfully!`);
      if (effectiveWs) loadAccounts(decodedEmail);
      // Clean URL query params so reload doesn't repeat the toast
      const cleanUrl = window.location.pathname;
      window.history.replaceState({}, '', cleanUrl);
    } else if (err) {
      showToast('err', `Drive connection issue: ${err}`);
      window.history.replaceState({}, '', window.location.pathname);
    }

    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.type === 'GOOGLE_DRIVE_CONNECTED') {
        const msgEmail = ev.data.email ? decodeURIComponent(ev.data.email) : 'Google Drive';
        setJustConnectedEmail(msgEmail);
        showToast('ok', `${msgEmail} connected successfully!`);
        loadAccounts(msgEmail);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [effectiveWs, loadAccounts, showToast]);

  useEffect(() => {
    loadAccounts();
    loadShareLinks();
  }, [loadAccounts, loadShareLinks]);

  useEffect(() => {
    if (selectedAccountId) {
      loadFolderContents(selectedAccountId, currentFolderId);
    }
  }, [selectedAccountId, currentFolderId, loadFolderContents]);

  // Multi-select Google Picker — persists selected folders permanently inside My Drive
  const handleOpenPicker = async () => {
    if (!selectedAccountId) {
      showToast('err', 'Please connect a Google Drive account first');
      return;
    }
    try {
      const pickedList = await openGoogleDriveFolderMultiPicker(selectedAccountId);
      if (pickedList.length > 0) {
        const saveRes = await fetch('/api/storage/google/pinned-folders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            workspace_id: effectiveWs,
            account_id: selectedAccountId,
            folders: pickedList,
          }),
        });
        if (saveRes.ok) {
          showToast('ok', `Added ${pickedList.length} folder${pickedList.length > 1 ? 's' : ''} to My Drive!`);
        }
        // Jump to root so user sees all added folders immediately (or open if just 1 folder)
        if (currentFolderId !== 'root') {
          setBreadcrumbs([{ id: 'root', name: 'My Drive' }]);
          setCurrentFolderId('root');
          setCurrentFolderName('My Drive');
        } else {
          loadFolderContents(selectedAccountId, 'root');
        }
      }
    } catch (err: any) {
      showToast('err', err?.message || 'Google Picker failed');
    }
  };

  const handleUnpinFolder = async (folderId: string) => {
    if (!selectedAccountId || !effectiveWs) return;
    await fetch(
      `/api/storage/google/pinned-folders?workspace_id=${encodeURIComponent(effectiveWs)}&account_id=${encodeURIComponent(selectedAccountId)}&folder_id=${encodeURIComponent(folderId)}`,
      { method: 'DELETE' }
    );
    setFolders((prev) => prev.filter((f) => f.id !== folderId));
    showToast('ok', 'Folder unpinned from My Drive view (still safe in Google Drive)');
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
    const targetFolder = currentFolderId;
    runParallelQueue(newTasks, concurrency, (t) => startOwnerUpload(t, targetFolder));
  };

  const handleUploadFromDualPane = useCallback(
    (rawFiles: File[], targetAccountId: string, targetFolderId: string) => {
      if (!rawFiles || rawFiles.length === 0 || !targetAccountId) return;
      const newTasks: ResumableUploadTask[] = rawFiles.map((file) => ({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        file,
        status: 'queued',
        uploadedBytes: 0,
        totalBytes: file.size,
        speedBps: 0,
      }));
      setTasks((prev) => [...newTasks, ...prev]);
      runParallelQueue(newTasks, concurrency, async (task) => {
        const controller = new AbortController();
        abortMapRef.current.set(task.id, controller);
        updateTask(task.id, { status: 'uploading', error: undefined });
        try {
          await runResumableDriveUpload({
            file: task.file,
            signal: controller.signal,
            initSession: async (f) => {
              const res = await fetch('/api/storage/google/folder-actions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  action: 'init_upload',
                  account_id: targetAccountId,
                  parent_id: targetFolderId || 'root',
                  file_name: f.name,
                  mime_type: f.type || 'application/octet-stream',
                  file_size: f.size,
                }),
              });
              const json = await res.json().catch(() => ({}));
              if (!res.ok || !json.sessionUrl) {
                throw new Error(json.error || 'Could not start resumable upload');
              }
              return { sessionUrl: json.sessionUrl };
            },
            onProgress: ({ uploadedBytes, speedBps }) => {
              updateTask(task.id, { uploadedBytes, speedBps });
            },
          });
          updateTask(task.id, { status: 'completed', uploadedBytes: task.totalBytes, speedBps: 0 });
        } catch (err: any) {
          if (err?.name === 'AbortError') {
            updateTask(task.id, { status: 'paused', speedBps: 0 });
          } else {
            updateTask(task.id, { status: 'error', speedBps: 0, error: err?.message || 'Upload failed' });
          }
        } finally {
          abortMapRef.current.delete(task.id);
        }
      });
    },
    [concurrency, updateTask]
  );

  const handleDisconnectAccount = useCallback(
    async (acct: DriveAccount) => {
      if (!confirm(`Disconnect Google Drive account (${acct.account_email})?`)) return;
      setDisconnectingId(acct.id);
      try {
        const res = await fetch(
          `/api/storage/google/accounts?id=${encodeURIComponent(acct.id)}&workspace_id=${encodeURIComponent(effectiveWs)}`,
          { method: 'DELETE' }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) {
          showToast('err', json.error || 'Failed to disconnect account');
          return;
        }
        setAccounts((prev) => {
          const remaining = prev.filter((a) => a.id !== acct.id);
          if (selectedAccountId === acct.id) {
            setSelectedAccountId(remaining[0]?.id || '');
            setBreadcrumbs([{ id: 'root', name: 'My Drive' }]);
            setCurrentFolderId('root');
            setCurrentFolderName('My Drive');
          }
          return remaining;
        });
        showToast('ok', `Disconnected ${acct.account_email}`);
      } catch (err: any) {
        showToast('err', err?.message || 'Failed to disconnect account');
      } finally {
        setDisconnectingId(null);
      }
    },
    [effectiveWs, selectedAccountId, showToast]
  );

  // Keyboard nav for preview lightbox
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

  const renderFileIcon = (mime: string, size = 'w-6 h-6') => {
    if (mime?.startsWith('image/')) return <ImageIcon className={`${size} text-amber-600`} />;
    if (mime?.startsWith('video/')) return <Film className={`${size} text-rose-500`} />;
    if (mime?.startsWith('audio/')) return <Music className={`${size} text-indigo-500`} />;
    if (mime?.includes('pdf') || mime?.includes('doc')) return <FileText className={`${size} text-sky-600`} />;
    return <FileIcon className={`${size} text-slate-400`} />;
  };

  const renderFolderStatsLine = (folderId: string) => {
    const st = folderStatsMap[folderId];
    if (!st || st.loading) {
      return (
        <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
          <Loader2 className="w-2.5 h-2.5 animate-spin text-amber-500" />
          Calculating...
        </span>
      );
    }
    if (st.totalFolders === undefined && st.totalFiles === undefined) {
      return <span className="text-[10px] text-slate-400">Open folder</span>;
    }
    const fCount = st.totalFolders ?? 0;
    const fileCount = st.totalFiles ?? 0;
    return (
      <span className="text-[10px] text-slate-500 font-medium truncate">
        {fCount} {fCount === 1 ? 'folder' : 'folders'} • {fileCount} {fileCount === 1 ? 'file' : 'files'} • <strong className="text-slate-700">{st.totalSizeFormatted || '0 MB'}</strong>
      </span>
    );
  };

  const navigateFolder = (f: DriveFolderItem) => {
    setBreadcrumbs((prev) => [...prev, { id: f.id, name: f.name }]);
    setCurrentFolderId(f.id);
    setCurrentFolderName(f.name);
    setSearch('');
  };

  const navigateBreadcrumb = (idx: number) => {
    const target = breadcrumbs[idx];
    if (!target) return;
    setBreadcrumbs((prev) => prev.slice(0, idx + 1));
    setCurrentFolderId(target.id);
    setCurrentFolderName(target.name);
    setSearch('');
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
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-2xl shadow-lg text-xs font-bold border flex items-center gap-2 ${
            toast.type === 'ok'
              ? 'bg-emerald-600 text-white border-emerald-700'
              : 'bg-rose-600 text-white border-rose-700'
          }`}
        >
          {toast.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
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

          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            <div className="inline-flex bg-white border border-[#EBE6DB] rounded-xl p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={() => setExplorerMode('dual')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                  explorerMode === 'dual' ? 'bg-amber-100 text-amber-900' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Dual Explorer
              </button>
              <button
                type="button"
                onClick={() => setExplorerMode('single')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                  explorerMode === 'single' ? 'bg-amber-100 text-amber-900' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Single View
              </button>
            </div>
            <a
              href={`/api/storage/google/auth?workspace_id=${encodeURIComponent(effectiveWs)}&return_url=${encodeURIComponent('/workspace/drive-upload')}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-800 text-xs font-bold transition shadow-2xs whitespace-nowrap"
            >
              <GoogleDriveLogo className="w-3.5 h-3.5" />
              Connect Drive
            </a>
            {selectedAccountId && (
              <>
                <button
                  type="button"
                  onClick={handleOpenPicker}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-800 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
                  Add Folders
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewFolder(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-800 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-amber-600" />
                  New Folder
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-800 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                >
                  <UploadCloud className="w-3.5 h-3.5 text-amber-600" />
                  Upload
                </button>
                <button
                  type="button"
                  onClick={() => setShareModalTarget({ id: currentFolderId, name: currentFolderName })}
                  disabled={currentFolderId === 'root'}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-45 text-white text-xs font-black shadow-sm shadow-amber-600/20 transition cursor-pointer whitespace-nowrap"
                  title={currentFolderId === 'root' ? 'Open or create a folder to share' : 'Share this folder'}
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Share Link
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-5 space-y-6">
        {/* Instant Connected Tick Banner right on this page */}
        {justConnectedEmail && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 shadow-2xs">
            <div className="flex items-center gap-2.5 text-xs text-emerald-900 font-bold">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>
                Google Drive connected: <strong>{justConnectedEmail}</strong> — Ready to browse, add folders & share upload links!
              </span>
            </div>
            <button
              type="button"
              onClick={() => setJustConnectedEmail(null)}
              className="p-1 rounded-lg hover:bg-emerald-100 text-emerald-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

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
              const usedNum = acct.used_storage_bytes ? acct.used_storage_bytes / 1024 ** 3 : 0;
              const totalNum = acct.total_storage_bytes ? acct.total_storage_bytes / 1024 ** 3 : 0;
              const quotaLabel = totalNum > 0 && usedNum <= totalNum
                ? `${usedNum.toFixed(1)} GB / ${totalNum.toFixed(0)} GB`
                : `${usedNum.toFixed(1)} GB used`;
              return (
                <div
                  key={acct.id}
                  onClick={() => {
                    setSelectedAccountId(acct.id);
                    setBreadcrumbs([{ id: 'root', name: 'My Drive' }]);
                    setCurrentFolderId('root');
                    setCurrentFolderName('My Drive');
                    setSearch('');
                  }}
                  className={`flex items-center gap-3 px-4 py-2.5 rounded-2xl border transition cursor-pointer group ${
                    active
                      ? 'bg-white border-amber-400 shadow-sm ring-2 ring-amber-100'
                      : 'bg-white/70 border-[#EBE6DB] hover:bg-white'
                  }`}
                >
                  <GoogleDriveLogo className="w-5 h-5 shrink-0" />
                  <div className="text-left">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-900">{acct.account_email}</span>
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-black">
                        <Check className="w-2.5 h-2.5" /> Connected
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500">{quotaLabel}</div>
                  </div>
                  <button
                    type="button"
                    disabled={disconnectingId === acct.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDisconnectAccount(acct);
                    }}
                    title={`Disconnect ${acct.account_email}`}
                    className="ml-1 p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    {disconnectingId === acct.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <X className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Active Owner Uploads */}
        {tasks.length > 0 && (
          <div className="bg-white border border-[#EBE6DB] rounded-2xl overflow-hidden shadow-2xs">
            <div className="px-4 py-2.5 bg-[#FCFBF8] border-b border-[#F0ECE2] flex items-center justify-between gap-2">
              <span className="text-xs font-black text-slate-900 flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 text-amber-600 animate-spin" />
                Resumable Upload Queue ({tasks.filter((t) => t.status === 'completed').length}/{tasks.length})
                {tasks.reduce((s, t) => s + (t.status === 'uploading' ? (t.speedBps || 0) : 0), 0) > 0
                  ? ` • ${formatSpeed(tasks.reduce((s, t) => s + (t.status === 'uploading' ? (t.speedBps || 0) : 0), 0))} total`
                  : ''}
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={concurrency}
                  onChange={(e) => setConcurrency(Number(e.target.value))}
                  className="text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full outline-none cursor-pointer"
                >
                  <option value={3}>3x Safe</option>
                  <option value={6}>6x Turbo</option>
                  <option value={8}>8x Max</option>
                </select>
                <button type="button" onClick={() => setTasks([])} className="text-[11px] font-bold text-slate-500 cursor-pointer">
                  Clear
                </button>
              </div>
            </div>
            <div className="divide-y divide-[#F0ECE2] max-h-64 overflow-y-auto">
              {(() => {
                // Group files belonging to the same folder (webkitRelativePath contains '/')
                // into a single Folder operation row; loose files remain individual rows.
                const folderGroups = new Map<string, ResumableUploadTask[]>();
                const looseTasks: ResumableUploadTask[] = [];
                tasks.forEach((t) => {
                  const rel = String((t.file as any)?.webkitRelativePath || '').trim();
                  if (rel && rel.includes('/')) {
                    const topFolder = rel.split('/')[0].trim();
                    if (topFolder) {
                      const arr = folderGroups.get(topFolder) || [];
                      arr.push(t);
                      folderGroups.set(topFolder, arr);
                      return;
                    }
                  }
                  looseTasks.push(t);
                });

                const folderRows = Array.from(folderGroups.entries()).map(([folderName, items]) => {
                  const totalBytes = items.reduce((s, x) => s + (x.totalBytes || 0), 0);
                  const uploadedBytes = items.reduce((s, x) => s + (x.uploadedBytes || 0), 0);
                  const doneCount = items.filter((x) => x.status === 'completed').length;
                  const errCount = items.filter((x) => x.status === 'error').length;
                  const activeSpeed = items.reduce((s, x) => s + (x.status === 'uploading' ? (x.speedBps || 0) : 0), 0);
                  const isUploading = items.some((x) => x.status === 'uploading');
                  const allDone = doneCount === items.length;
                  const pct = totalBytes > 0 ? Math.min(100, Math.round((uploadedBytes / totalBytes) * 100)) : 100;

                  return (
                    <div key={`folder_op_${folderName}`} className="px-4 py-2.5 flex items-center gap-3 bg-[#FCFBF8]">
                      <div className="w-8 h-8 rounded-xl bg-amber-100 border border-amber-200 flex items-center justify-center shrink-0">
                        <Folder className="w-4 h-4 text-amber-700 fill-amber-200" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between text-xs font-black text-slate-900">
                          <span className="truncate">{folderName} ({doneCount}/{items.length} files)</span>
                          <span>{pct}%</span>
                        </div>
                        <div className="h-1.5 bg-[#F0ECE2] rounded-full overflow-hidden mt-1">
                          <div
                            className={`h-full rounded-full ${allDone ? 'bg-emerald-500' : errCount > 0 && !isUploading ? 'bg-rose-500' : 'bg-amber-600'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          Folder • {formatBytesCompact(uploadedBytes)} / {formatBytesCompact(totalBytes)}
                          {isUploading && activeSpeed > 0 ? ` • ${formatSpeed(activeSpeed)} • ${formatEta(totalBytes - uploadedBytes, activeSpeed)}` : ''}
                          {errCount > 0 ? ` • ${errCount} failed` : ''}
                        </div>
                      </div>
                      {allDone && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />}
                      {errCount > 0 && !isUploading && <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />}
                    </div>
                  );
                });

                const fileRows = looseTasks.map((t) => {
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
                });

                return [...folderRows, ...fileRows];
              })()}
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

        {/* Dual-Pane Air Explorer Mode (Left: This PC / Drive, Right: Google Drive / Share Link) */}
        {explorerMode === 'dual' && (
          <AirExplorerDualPane
            accounts={accounts}
            workspaceId={effectiveWs}
            defaultRightAccountId={selectedAccountId}
            onUploadLocalFiles={handleUploadFromDualPane}
            onToast={showToast}
          />
        )}

        {/* Drive Folder Explorer (Single View) */}
        {explorerMode === 'single' && selectedAccountId && (
          <section className="space-y-4">
            {/* Toolbar: Breadcrumbs | Search + Reload + Folder Grid/List Switch */}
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
                  className="p-2 rounded-xl bg-white border border-[#EBE6DB] text-slate-600 hover:bg-amber-50 cursor-pointer transition"
                  title="Reload folder & recalculate stats"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingItems ? 'animate-spin' : ''}`} />
                </button>
                <div className="inline-flex bg-white border border-[#EBE6DB] rounded-xl p-0.5 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                      viewMode === 'grid' ? 'bg-amber-100 text-amber-800' : 'text-slate-500 hover:text-slate-800'
                    }`}
                    title="Folder / Grid View"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Grid</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                      viewMode === 'list' ? 'bg-amber-100 text-amber-800' : 'text-slate-500 hover:text-slate-800'
                    }`}
                    title="List View"
                  >
                    <List className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">List</span>
                  </button>
                </div>
              </div>
            </div>

            {driveError ? (
              <div className="bg-rose-50 border border-rose-200 rounded-3xl p-8 text-center">
                <AlertCircle className="w-10 h-10 text-rose-500 mx-auto mb-2.5" />
                <div className="text-sm font-black text-rose-900">
                  {driveError.needsReconnect
                    ? 'This Google Drive Account Needs Reconnection'
                    : 'Could Not Load Google Drive Folders'}
                </div>
                <p className="text-xs text-rose-700 mt-1 max-w-lg mx-auto">{driveError.message}</p>
                {driveError.needsReconnect && (
                  <a
                    href={`/api/storage/google/auth?workspace_id=${encodeURIComponent(effectiveWs)}&return_url=${encodeURIComponent('/workspace/drive-upload')}${selectedAccount?.account_email ? `&login_hint=${encodeURIComponent(selectedAccount.account_email)}` : ''}`}
                    className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-sm"
                  >
                    <GoogleDriveLogo className="w-4 h-4 bg-white rounded-sm p-0.5" />
                    Reconnect {selectedAccount?.account_email || 'Account'} Now
                  </a>
                )}
              </div>
            ) : loadingItems ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-24 rounded-2xl bg-white border border-[#EBE6DB] animate-pulse" />
                ))}
              </div>
            ) : folders.length === 0 && files.length === 0 ? (
              <div className="bg-white border-2 border-dashed border-[#E2DAC8] rounded-3xl p-10 text-center">
                <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto mb-3">
                  <FolderOpen className="w-6 h-6 text-amber-600" />
                </div>
                <div className="text-sm font-black text-slate-900">
                  {currentFolderId === 'root'
                    ? 'Select Existing Folders from Google Drive'
                    : 'This folder is empty'}
                </div>
                <p className="text-xs text-slate-500 mt-1.5 max-w-md mx-auto">
                  {currentFolderId === 'root'
                    ? 'For security (no Google "unsafe" warning), newly connected accounts only show folders you pick or create in StudioCore. Click below to pick one or multiple existing folders — they will stay saved in My Drive permanently!'
                    : 'Upload files directly or create a subfolder inside here.'}
                </p>
                <div className="flex items-center justify-center gap-2 mt-4 flex-wrap">
                  {currentFolderId === 'root' && (
                    <button
                      type="button"
                      onClick={handleOpenPicker}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer shadow-sm"
                    >
                      <GoogleDriveLogo className="w-4 h-4 bg-white rounded-sm p-0.5" />
                      Add Folders from Google Drive
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowNewFolder(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white hover:bg-amber-50 border border-[#EBE6DB] text-slate-800 text-xs font-bold cursor-pointer"
                  >
                    <FolderPlus className="w-4 h-4 text-amber-600" /> New Folder
                  </button>
                  {currentFolderId !== 'root' && (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer"
                    >
                      <UploadCloud className="w-4 h-4" /> Upload Files
                    </button>
                  )}
                </div>
              </div>
            ) : viewMode === 'grid' ? (
              <div className="space-y-6">
                {/* Folders Grid with Real-time Stats */}
                {folders.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-2.5">
                      <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">
                        Folders ({folders.length})
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                      {folders.map((folder) => (
                        <div
                          key={folder.id}
                          className="group bg-white hover:bg-[#FFFDF8] border border-[#EBE6DB] hover:border-amber-300 rounded-2xl p-3.5 flex flex-col gap-2.5 transition shadow-2xs"
                        >
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              onClick={() => navigateFolder(folder)}
                              className="flex items-start gap-3 flex-1 min-w-0 text-left cursor-pointer"
                            >
                              <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200/70 flex items-center justify-center shrink-0">
                                <Folder className="w-5 h-5 text-amber-600 fill-amber-100" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold text-slate-900 truncate" title={folder.name}>
                                  {folder.name}
                                </div>
                                <div className="mt-1">{renderFolderStatsLine(folder.id)}</div>
                              </div>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => setShareModalTarget({ id: folder.id, name: folder.name })}
                                className="p-2 rounded-xl bg-amber-50 hover:bg-amber-600 text-amber-700 hover:text-white border border-amber-200/80 transition cursor-pointer"
                                title="Share Upload Link"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                              </button>
                              {folder.isPinned && (
                                <button
                                  type="button"
                                  onClick={() => handleUnpinFolder(folder.id)}
                                  className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-rose-500 cursor-pointer"
                                  title="Unpin from view"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Files Grid with Preview */}
                {files.length > 0 && (
                  <div>
                    <div className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2.5">
                      Files ({files.length})
                    </div>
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
                            {file.thumbnailLink ? (
                              <img src={file.thumbnailLink} alt={file.name} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                            ) : (
                              renderFileIcon(file.mimeType)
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
                              <div className="text-[11px] font-bold text-slate-800 truncate" title={file.name}>{file.name}</div>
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
                  </div>
                )}
              </div>
            ) : (
              /* Google Drive List View Table */
              <div className="bg-white border border-[#EBE6DB] rounded-2xl overflow-hidden shadow-2xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#FCFBF8] border-b border-[#F0ECE2] text-[10px] font-black uppercase tracking-wider text-slate-400">
                        <th className="py-2.5 px-4">Name</th>
                        <th className="py-2.5 px-3 hidden sm:table-cell">Subfolders</th>
                        <th className="py-2.5 px-3 hidden sm:table-cell">Files</th>
                        <th className="py-2.5 px-3">Size</th>
                        <th className="py-2.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0ECE2]">
                      {folders.map((folder) => {
                        const st = folderStatsMap[folder.id];
                        return (
                          <tr key={folder.id} className="hover:bg-[#FCFBF8] transition">
                            <td className="py-2.5 px-4">
                              <button
                                type="button"
                                onClick={() => navigateFolder(folder)}
                                className="flex items-center gap-2.5 text-left cursor-pointer group"
                              >
                                <Folder className="w-4 h-4 text-amber-600 fill-amber-100 shrink-0" />
                                <span className="text-xs font-bold text-slate-900 group-hover:text-amber-700 truncate max-w-[260px]">
                                  {folder.name}
                                </span>
                              </button>
                            </td>
                            <td className="py-2.5 px-3 text-xs text-slate-600 hidden sm:table-cell">
                              {!st || st.loading ? <Loader2 className="w-3 h-3 animate-spin text-amber-500" /> : (st.totalFolders ?? '—')}
                            </td>
                            <td className="py-2.5 px-3 text-xs text-slate-600 hidden sm:table-cell">
                              {!st || st.loading ? <Loader2 className="w-3 h-3 animate-spin text-amber-500" /> : (st.totalFiles ?? '—')}
                            </td>
                            <td className="py-2.5 px-3 text-xs font-semibold text-slate-700">
                              {!st || st.loading ? <Loader2 className="w-3 h-3 animate-spin text-amber-500" /> : (st.totalSizeFormatted || '0 MB')}
                            </td>
                            <td className="py-2.5 px-4 text-right">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setShareModalTarget({ id: folder.id, name: folder.name })}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-600 text-amber-700 hover:text-white border border-amber-200/80 text-[10px] font-bold transition cursor-pointer"
                                >
                                  <Share2 className="w-3 h-3" /> Share
                                </button>
                                {folder.isPinned && (
                                  <button
                                    type="button"
                                    onClick={() => handleUnpinFolder(folder.id)}
                                    className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-rose-500 cursor-pointer"
                                    title="Unpin"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {files.map((file, idx) => (
                        <tr key={file.id} className="hover:bg-[#FCFBF8] transition">
                          <td className="py-2.5 px-4">
                            <button
                              type="button"
                              onClick={() => setPreviewIndex(idx)}
                              className="flex items-center gap-2.5 text-left cursor-pointer group"
                            >
                              {renderFileIcon(file.mimeType, 'w-4 h-4')}
                              <span className="text-xs font-medium text-slate-800 group-hover:text-amber-700 truncate max-w-[260px]">
                                {file.name}
                              </span>
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-xs text-slate-400 hidden sm:table-cell">—</td>
                          <td className="py-2.5 px-3 text-xs text-slate-400 hidden sm:table-cell">1</td>
                          <td className="py-2.5 px-3 text-xs text-slate-600">{formatBytesCompact(file.sizeBytes)}</td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setPreviewIndex(idx)}
                                className="p-1.5 rounded-lg hover:bg-amber-50 text-slate-500 hover:text-amber-700 cursor-pointer"
                                title="Preview"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              {file.webViewLink && (
                                <a href={file.webViewLink} target="_blank" rel="noreferrer" className="p-1.5 rounded-lg hover:bg-amber-50 text-slate-500">
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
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

      {/* In-Page Preview Lightbox */}
      {activePreviewFile && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex flex-col">
          <div className="flex items-center justify-between px-4 sm:px-6 py-3 text-white border-b border-white/10">
            <div className="min-w-0">
              <div className="text-sm font-bold truncate">{activePreviewFile.name}</div>
              <div className="text-[11px] text-white/60">{formatBytesCompact(activePreviewFile.sizeBytes)}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {activePreviewFile.webViewLink && (
                <a
                  href={activePreviewFile.webViewLink}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open in Drive
                </a>
              )}
              <button type="button" onClick={() => setPreviewIndex(null)} className="p-2 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer">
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
            <iframe
              src={activePreviewFile.previewUrl || `https://drive.google.com/file/d/${activePreviewFile.id}/preview`}
              title={activePreviewFile.name}
              allow="autoplay; fullscreen"
              className="w-full max-w-5xl h-[80vh] rounded-2xl bg-black border border-white/10"
            />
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
