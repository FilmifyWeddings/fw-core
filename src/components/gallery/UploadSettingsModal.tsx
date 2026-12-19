'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Upload,
  X,
  Check,
  CheckCircle2,
  Info,
  Folder,
  ChevronRight,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  HardDrive,
  ExternalLink,
  Layers,
  Plus,
} from 'lucide-react';
import { openGoogleDriveFolderPicker } from '@/lib/gallery/googlePickerClient';

export type QualityLevel = 30 | 50 | 100;
export type UploadSourceTab = 'local' | 'gdrive' | 'gdrive_link';

export interface UploadSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  galleryId?: string;
  workspaceId?: string;
  initialSourceTab?: UploadSourceTab;
  collections: Array<{ id: string; name: string }>;
  targetCollection: string;
  setTargetCollection: (colId: string) => void;
  files: File[];
  onSelectFiles: (files: File[]) => void;
  onClearFiles: () => void;
  onStartUpload: (options?: { qualityLevel?: QualityLevel; includeOriginals?: boolean }) => void;
  onDriveImportSuccess?: (result: {
    importedCount: number;
    folderName: string;
    faceAiQueued: number;
    elapsedMs: number;
  }) => void;
  isDesktopEngineActive?: boolean;
  duplicateFiles?: File[];
  showDuplicatePrompt?: boolean;
  onSkipDuplicates?: () => void;
  onUploadAllAnyway?: () => void;
}

interface DriveAccount {
  id: string;
  account_email: string;
  account_label?: string;
}

interface DriveFolderItem {
  id: string;
  name: string;
  filesCount?: number;
  foldersCount?: number;
  formattedSize?: string;
}

interface FolderInspection {
  folderId: string;
  folderName: string;
  totalPhotos: number;
  subfolders: Array<{ id: string; name: string }>;
  sampleThumbs: string[];
  elapsedMs: number;
}

function GoogleDriveLogo({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 87.3 78" xmlns="http://www.w3.org/2000/svg">
      <path
        d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z"
        fill="#0066da"
      />
      <path
        d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z"
        fill="#00ac47"
      />
      <path
        d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z"
        fill="#ea4335"
      />
      <path
        d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z"
        fill="#00832d"
      />
      <path
        d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z"
        fill="#2684fc"
      />
      <path
        d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z"
        fill="#ffba00"
      />
    </svg>
  );
}

export function UploadSettingsModal({
  isOpen,
  onClose,
  galleryId,
  workspaceId,
  initialSourceTab = 'local',
  collections,
  targetCollection,
  setTargetCollection,
  files,
  onSelectFiles,
  onClearFiles,
  onStartUpload,
  onDriveImportSuccess,
  duplicateFiles = [],
  showDuplicatePrompt = false,
  onSkipDuplicates,
  onUploadAllAnyway,
}: UploadSettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileCount = files.length;

  const [sourceTab, setSourceTab] = useState<UploadSourceTab>(initialSourceTab);

  // Connected Google Drive Explorer State
  const [driveAccounts, setDriveAccounts] = useState<DriveAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [loadingAccounts, setLoadingAccounts] = useState(false);

  const [currentFolderId, setCurrentFolderId] = useState<string>('root');
  const [breadcrumbs, setBreadcrumbs] = useState<Array<{ id: string; name: string }>>([
    { id: 'root', name: 'My Drive' },
  ]);
  const [driveFolders, setDriveFolders] = useState<DriveFolderItem[]>([]);
  const [currentFolderImageCount, setCurrentFolderImageCount] = useState<number>(0);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [folderSearch, setFolderSearch] = useState('');
  const [selectedDriveFolder, setSelectedDriveFolder] = useState<{ id: string; name: string } | null>(null);

  // Public Link Mode State
  const [publicLinkInput, setPublicLinkInput] = useState('');
  const [inspectingLink, setInspectingLink] = useState(false);
  const [inspection, setInspection] = useState<FolderInspection | null>(null);

  // Shared Drive Import Options & Status
  const [includeSubfolders, setIncludeSubfolders] = useState(true);
  const [mapSubfoldersToAlbums, setMapSubfoldersToAlbums] = useState(true);
  const [isImportingDrive, setIsImportingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [driveSuccessMsg, setDriveSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && initialSourceTab) {
      setSourceTab(initialSourceTab);
    }
  }, [isOpen, initialSourceTab]);

  // Load connected Google Drive accounts when Google Drive tab opens
  useEffect(() => {
    if (!isOpen || sourceTab !== 'gdrive' || !workspaceId) return;
    let cancelled = false;
    setLoadingAccounts(true);
    setDriveError(null);

    fetch(`/api/storage/google/accounts?workspace_id=${encodeURIComponent(workspaceId)}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const list: DriveAccount[] = d?.accounts || [];
        setDriveAccounts(list);
        if (list.length > 0 && !selectedAccountId) {
          setSelectedAccountId(list[0].id);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingAccounts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, sourceTab, workspaceId]);

  // Browse folders inside selected Google Drive account
  const loadDriveDirectory = async (acctId: string, parentId: string, search = '') => {
    if (!acctId) return;
    setLoadingFolders(true);
    setDriveError(null);
    try {
      const params = new URLSearchParams({
        account_id: acctId,
        parent_id: parentId,
      });
      if (workspaceId) params.set('workspace_id', workspaceId);
      if (search.trim()) params.set('search', search.trim());

      const res = await fetch(`/api/storage/google/folders?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Unable to load Google Drive folders');
      }
      setDriveFolders(data.folders || []);
      const imgFiles = (data.files || []).filter((f: any) => f.isImage);
      setCurrentFolderImageCount(imgFiles.length);
    } catch (err: any) {
      setDriveError(err?.message || 'Failed to browse Google Drive');
    } finally {
      setLoadingFolders(false);
    }
  };

  useEffect(() => {
    if (!isOpen || sourceTab !== 'gdrive' || !selectedAccountId) return;
    loadDriveDirectory(selectedAccountId, currentFolderId, folderSearch);
  }, [isOpen, sourceTab, selectedAccountId, currentFolderId]);

  if (!isOpen) return null;

  const handleSubmitLocal = () => {
    if (files.length === 0) return;
    onStartUpload({
      qualityLevel: 100,
      includeOriginals: false,
    });
  };

  const handleConnectGoogleDrive = () => {
    const returnPath = galleryId
      ? `/workspace/gallery/${galleryId}?open_gdrive=1`
      : window.location.pathname + '?open_gdrive=1';
    const wsQuery = workspaceId ? `workspace_id=${encodeURIComponent(workspaceId)}&` : '';
    window.location.href = `/api/storage/google/auth?${wsQuery}return_url=${encodeURIComponent(returnPath)}`;
  };

  const handleOpenGooglePicker = async () => {
    if (!selectedAccountId) {
      setDriveError('Please connect a Google Drive account first.');
      return;
    }
    setDriveError(null);
    setDriveSuccessMsg(null);
    try {
      const picked = await openGoogleDriveFolderPicker(selectedAccountId);
      if (!picked) return;
      setSelectedDriveFolder({ id: picked.id, name: picked.name });
      await handleImportFromDrive('oauth', { id: picked.id, name: picked.name });
    } catch (err: any) {
      setDriveError(err?.message || 'Unable to open Google Drive Picker.');
    }
  };

  const handleOpenDriveSubfolder = (folder: DriveFolderItem) => {
    setCurrentFolderId(folder.id);
    setSelectedDriveFolder({ id: folder.id, name: folder.name });
    setBreadcrumbs((prev) => {
      const existingIdx = prev.findIndex((b) => b.id === folder.id);
      if (existingIdx >= 0) return prev.slice(0, existingIdx + 1);
      return [...prev, { id: folder.id, name: folder.name }];
    });
  };

  const handleBreadcrumbClick = (crumbId: string, idx: number) => {
    setCurrentFolderId(crumbId);
    setBreadcrumbs((prev) => prev.slice(0, idx + 1));
    if (crumbId === 'root') {
      setSelectedDriveFolder(null);
    } else {
      setSelectedDriveFolder({ id: crumbId, name: breadcrumbs[idx]?.name || 'Folder' });
    }
  };

  const handleInspectLink = async (rawUrl?: string) => {
    const urlToTest = (rawUrl ?? publicLinkInput).trim();
    if (!urlToTest) {
      setDriveError('Please paste a Google Drive folder link first.');
      return;
    }
    setInspectingLink(true);
    setDriveError(null);
    setDriveSuccessMsg(null);
    setInspection(null);

    try {
      const params = new URLSearchParams({
        url: urlToTest,
        include_subfolders: String(includeSubfolders),
      });
      if (selectedAccountId) params.set('account_id', selectedAccountId);

      const res = await fetch(`/api/gallery/gdrive?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          data.error || 'Could not read folder. Ensure folder sharing is set to "Anyone with the link".'
        );
      }
      setInspection(data);
    } catch (err: any) {
      setDriveError(err?.message || 'Unable to verify Google Drive folder link.');
    } finally {
      setInspectingLink(false);
    }
  };

  const handleImportFromDrive = async (mode: 'oauth' | 'link', explicitFolder?: { id: string; name: string }) => {
    if (!galleryId) {
      setDriveError('Gallery ID missing. Please reload the page.');
      return;
    }

    const targetFolderId =
      mode === 'oauth'
        ? explicitFolder?.id || selectedDriveFolder?.id || (currentFolderId !== 'root' ? currentFolderId : '')
        : inspection?.folderId || publicLinkInput.trim();

    if (!targetFolderId) {
      setDriveError(
        mode === 'oauth'
          ? 'Please select or open a Google Drive folder to import.'
          : 'Please paste a Google Drive folder link first.'
      );
      return;
    }

    setIsImportingDrive(true);
    setDriveError(null);
    setDriveSuccessMsg(null);

    try {
      const res = await fetch('/api/gallery/gdrive', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          galleryId,
          folderId: mode === 'oauth' ? targetFolderId : undefined,
          folderUrl: mode === 'link' ? publicLinkInput.trim() || targetFolderId : undefined,
          accountId: mode === 'oauth' ? selectedAccountId : selectedAccountId || undefined,
          targetCollectionId: targetCollection !== 'all' ? targetCollection : undefined,
          includeSubfolders,
          mapSubfoldersToAlbums,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to import photos from Google Drive');
      }

      const secs = ((data.elapsedMs || 400) / 1000).toFixed(1);
      setDriveSuccessMsg(
        data.importedCount > 0
          ? data.faceAiQueued > 0
            ? `Imported ${data.importedCount} photos from "${data.folderName}" in ${secs}s. Face AI is indexing all ${data.faceAiQueued} photos...`
            : `Imported ${data.importedCount} photos from "${data.folderName}" in ${secs}s (Face AI is OFF — zero GPU used).`
          : data.message || 'All photos from this folder are already synced.'
      );

      // Drive the reliable resumable Face AI batch loop in the background ONLY when Face AI is ON
      if (data.faceAiQueued > 0 && galleryId) {
        (async () => {
          try {
            let offset = 0;
            const limit = 32;
            let hasMore = true;
            let safetyLoops = 0;
            while (hasMore && safetyLoops < 200) {
              safetyLoops++;
              const idxRes = await fetch(
                `/api/gallery/reindex?gallery_id=${encodeURIComponent(galleryId)}&offset=${offset}&limit=${limit}&only_unindexed=true`,
                { method: 'POST' }
              );
              if (!idxRes.ok) break;
              const idxJson = await idxRes.json();
              if (!idxJson.success || idxJson.skipped) break;
              hasMore = Boolean(idxJson.hasMore);
              offset = idxJson.nextOffset ?? offset + limit;
            }
            // Re-match all pre-registered guests once complete
            await fetch(
              `/api/gallery/reindex?gallery_id=${encodeURIComponent(galleryId)}&rematch_guests=true&match_only=true`,
              { method: 'POST' }
            );
          } catch (aiErr) {
            console.warn('[UploadSettingsModal] Background Face AI batch loop warning:', aiErr);
          }
        })();
      }

      if (onDriveImportSuccess) {
        onDriveImportSuccess({
          importedCount: data.importedCount || 0,
          folderName: data.folderName || 'Google Drive',
          faceAiQueued: data.faceAiQueued || 0,
          elapsedMs: data.elapsedMs || 0,
        });
      }

      if (data.importedCount > 0) {
        setTimeout(() => {
          onClose();
        }, 1200);
      }
    } catch (err: any) {
      setDriveError(err?.message || 'Google Drive import failed.');
    } finally {
      setIsImportingDrive(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-[#FFFDF9] rounded-3xl p-5 sm:p-7 max-w-2xl w-full border border-[#EAE5DA] shadow-[0_24px_64px_-16px_rgba(24,21,18,0.28)] space-y-4 max-h-[92vh] overflow-y-auto scrollbar-thin scrollbar-thumb-[#EAE5DA]">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[#EAE5DA]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-100 to-amber-50 border border-amber-300/60 text-amber-700 flex items-center justify-center shadow-2xs">
              {sourceTab === 'local' ? <Upload className="w-4 h-4" /> : <GoogleDriveLogo className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-black text-zinc-900 tracking-tight">
                  Add Photos to Gallery
                </h3>
                {sourceTab !== 'local' && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    0 MB Studio Storage
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-500 font-medium">
                {sourceTab === 'local'
                  ? 'Upload directly from your computer to StudioCore Cloud'
                  : 'Stream directly from Photographer Google Drive with Edge Caching & Face AI'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-700 hover:bg-[#F2EFE9] transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Mode Source Switcher */}
        <div className="grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl bg-[#F4F0E8] border border-[#E6DFD1]">
          <button
            type="button"
            onClick={() => {
              setSourceTab('local');
              setDriveError(null);
            }}
            className={`py-2 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              sourceTab === 'local'
                ? 'bg-white text-zinc-900 shadow-xs border border-[#EAE5DA]'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span className="truncate">Local Upload</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSourceTab('gdrive');
              setDriveError(null);
            }}
            className={`py-2 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              sourceTab === 'gdrive'
                ? 'bg-white text-zinc-900 shadow-xs border border-[#EAE5DA]'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            <GoogleDriveLogo className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Connect Drive</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSourceTab('gdrive_link');
              setDriveError(null);
            }}
            className={`py-2 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer ${
              sourceTab === 'gdrive_link'
                ? 'bg-white text-zinc-900 shadow-xs border border-[#EAE5DA]'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            <Link2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span className="truncate">Drive Link</span>
          </button>
        </div>

        {/* Target Album Selection */}
        <div>
          <label className="block text-[11px] font-black uppercase tracking-wider text-zinc-700 mb-1">
            Target Collection / Default Album
          </label>
          <select
            value={targetCollection}
            onChange={(e) => setTargetCollection(e.target.value)}
            className="w-full px-3.5 py-2 bg-[#FAF9F5] rounded-xl border border-[#EAE5DA] text-xs font-bold text-zinc-800 cursor-pointer focus:outline-none focus:border-amber-500 transition"
          >
            <option value="all">Default / Main Album</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {/* ================================================================= */}
        {/* TAB 1: LOCAL UPLOAD                                               */}
        {/* ================================================================= */}
        {sourceTab === 'local' && (
          <>
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  onSelectFiles(Array.from(e.dataTransfer.files));
                }
              }}
              className="border-2 border-dashed border-[#D5CFBE] hover:border-amber-500 bg-[#FAF9F5] rounded-2xl p-6 text-center cursor-pointer transition-all space-y-2.5 group"
            >
              <div className="w-12 h-12 rounded-2xl bg-amber-100/80 text-amber-700 flex items-center justify-center mx-auto group-hover:scale-105 transition shadow-2xs">
                <Upload className="w-6 h-6" />
              </div>
              <div>
                <p className="text-sm font-bold text-zinc-800">Click or drag photos here to upload</p>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Supports high-res JPG, PNG, WebP up to 100MB per file
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/*"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onSelectFiles(Array.from(e.target.files));
                  }
                }}
                className="hidden"
              />
            </div>

            {showDuplicatePrompt && duplicateFiles.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-amber-50/90 border border-amber-200/80 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                  <Info className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>
                    {duplicateFiles.length} duplicate file{duplicateFiles.length > 1 ? 's' : ''} detected
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onSkipDuplicates}
                    className="flex-1 py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Skip Duplicates ({duplicateFiles.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={onUploadAllAnyway}
                    className="py-1.5 px-3 rounded-xl bg-zinc-200 hover:bg-zinc-300 text-zinc-800 font-bold text-xs transition cursor-pointer"
                  >
                    <span>Upload Anyway</span>
                  </button>
                </div>
              </div>
            )}

            {fileCount > 0 && (
              <div className="p-2.5 px-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs text-emerald-900 font-bold">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>
                    {fileCount} {fileCount === 1 ? 'photo' : 'photos'} selected
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onClearFiles}
                  className="text-[10px] text-rose-600 hover:underline cursor-pointer"
                >
                  Clear All
                </button>
              </div>
            )}

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                disabled={fileCount === 0}
                onClick={handleSubmitLocal}
                className="flex-1 py-3 px-4 rounded-full bg-gradient-to-r from-amber-500 via-amber-600 to-amber-700 hover:from-amber-600 hover:to-amber-800 disabled:from-zinc-300 disabled:to-zinc-300 text-white font-black text-xs transition flex items-center justify-center gap-2 cursor-pointer shadow-md active:scale-98"
              >
                <Upload className="w-4 h-4" />
                <span>
                  Start Upload ({fileCount} {fileCount === 1 ? 'Photo' : 'Photos'})
                </span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-3 rounded-full bg-[#FAF7F2] hover:bg-[#F2EFE9] border border-[#EAE5DA] text-zinc-700 font-bold text-xs transition cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </>
        )}

        {/* ================================================================= */}
        {/* TAB 2: CONNECT GOOGLE DRIVE + VISUAL DRIVE EXPLORER               */}
        {/* ================================================================= */}
        {sourceTab === 'gdrive' && (
          <div className="space-y-3.5">
            {loadingAccounts ? (
              <div className="py-10 flex flex-col items-center justify-center gap-2 text-zinc-500">
                <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
                <span className="text-xs font-semibold">Checking connected Google Drive accounts...</span>
              </div>
            ) : driveAccounts.length === 0 ? (
              /* High-Graphics Connect Drive Hero Card */
              <div className="rounded-2xl border border-[#EAE2D3] bg-gradient-to-b from-[#FFFDF9] to-[#FAF4E6] p-6 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-white border border-[#EAE2D3] shadow-sm flex items-center justify-center mx-auto">
                  <GoogleDriveLogo className="w-8 h-8" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <h4 className="text-base font-black text-zinc-900">
                    Connect Photographer Google Drive
                  </h4>
                  <p className="text-xs text-zinc-600 leading-relaxed">
                    Select any wedding folder directly from your Google Drive. Photos remain on your Drive (0 MB StudioCore storage used) while guests get instant Cloudflare-cached previews, full-res downloads, and Face AI search.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 max-w-md mx-auto text-[11px] font-bold text-zinc-700">
                  <div className="p-2 rounded-xl bg-white/90 border border-[#EAE2D3]">⚡ CDN Speed</div>
                  <div className="p-2 rounded-xl bg-white/90 border border-[#EAE2D3]">🤖 Full Face AI</div>
                  <div className="p-2 rounded-xl bg-white/90 border border-[#EAE2D3]">💾 0 MB Quota</div>
                </div>

                <div className="pt-1 flex flex-col sm:flex-row items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleConnectGoogleDrive}
                    className="px-5 py-2.5 rounded-full bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white font-black text-xs shadow-md flex items-center gap-2 cursor-pointer transition"
                  >
                    <GoogleDriveLogo className="w-4 h-4 bg-white rounded-full p-0.5" />
                    <span>Connect Google Drive</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceTab('gdrive_link')}
                    className="px-4 py-2.5 rounded-full bg-white hover:bg-[#FAF7F2] border border-[#EAE2D3] text-zinc-700 font-bold text-xs cursor-pointer transition"
                  >
                    Or Paste Public Folder Link →
                  </button>
                </div>
              </div>
            ) : (
              /* Connected Drive Visual Explorer */
              <div className="space-y-3">
                {/* Account Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-2xl bg-[#FAF7F2] border border-[#EAE2D3]">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <GoogleDriveLogo className="w-4 h-4 shrink-0" />
                    <select
                      value={selectedAccountId}
                      onChange={(e) => {
                        setSelectedAccountId(e.target.value);
                        setCurrentFolderId('root');
                        setBreadcrumbs([{ id: 'root', name: 'My Drive' }]);
                        setSelectedDriveFolder(null);
                      }}
                      className="bg-white px-2.5 py-1 rounded-lg border border-[#EAE2D3] text-xs font-bold text-zinc-800 truncate max-w-[240px] focus:outline-none"
                    >
                      {driveAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.account_email}
                        </option>
                      ))}
                    </select>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      Connected
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isImportingDrive}
                      onClick={handleOpenGooglePicker}
                      className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 hover:brightness-105 text-[11px] font-bold text-white flex items-center gap-1 cursor-pointer transition shadow-2xs"
                    >
                      <Folder className="w-3 h-3" />
                      <span>Pick Folder</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleConnectGoogleDrive}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 border border-[#EAE2D3] text-[11px] font-bold text-amber-800 flex items-center gap-1 cursor-pointer transition"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Account</span>
                    </button>
                  </div>
                </div>

                {/* Search + Breadcrumbs Explorer Box */}
                <div className="rounded-2xl border border-[#EAE2D3] bg-white overflow-hidden">
                  <div className="p-2.5 bg-[#FDFBF7] border-b border-[#EFE9DD] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    {/* Breadcrumbs */}
                    <div className="flex items-center gap-1 overflow-x-auto text-xs font-bold text-zinc-700 pb-0.5 sm:pb-0">
                      {breadcrumbs.map((b, idx) => (
                        <React.Fragment key={b.id}>
                          {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />}
                          <button
                            type="button"
                            onClick={() => handleBreadcrumbClick(b.id, idx)}
                            className={`px-2 py-0.5 rounded-md whitespace-nowrap transition cursor-pointer ${
                              idx === breadcrumbs.length - 1
                                ? 'bg-amber-100/80 text-amber-900 font-extrabold'
                                : 'hover:bg-zinc-100 text-zinc-600'
                            }`}
                          >
                            {b.name}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>

                    {/* Folder Search */}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        loadDriveDirectory(selectedAccountId, currentFolderId, folderSearch);
                      }}
                      className="relative flex items-center w-full sm:w-52 shrink-0"
                    >
                      <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 pointer-events-none" />
                      <input
                        type="text"
                        value={folderSearch}
                        onChange={(e) => setFolderSearch(e.target.value)}
                        placeholder="Search folders..."
                        className="w-full h-7 pl-8 pr-7 rounded-lg bg-white border border-[#EAE2D3] text-xs font-medium text-zinc-800 focus:outline-none focus:border-amber-500"
                      />
                      <button
                        type="button"
                        onClick={() => loadDriveDirectory(selectedAccountId, currentFolderId, folderSearch)}
                        className="absolute right-1.5 p-0.5 text-zinc-400 hover:text-amber-700 cursor-pointer"
                        title="Refresh"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                    </form>
                  </div>

                  {/* Folder Grid */}
                  <div className="max-h-56 overflow-y-auto p-2.5 space-y-1.5">
                    {loadingFolders ? (
                      <div className="py-8 flex items-center justify-center gap-2 text-xs text-zinc-500 font-semibold">
                        <Loader2 className="w-4 h-4 animate-spin text-amber-600" />
                        <span>Loading Google Drive folders...</span>
                      </div>
                    ) : driveFolders.length === 0 ? (
                      <div className="py-7 text-center space-y-2">
                        <p className="text-xs font-bold text-zinc-700">
                          {currentFolderImageCount > 0
                            ? `${currentFolderImageCount}+ photos ready inside "${breadcrumbs[breadcrumbs.length - 1]?.name}"`
                            : 'Select a folder using Google Drive Picker'}
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          {currentFolderImageCount > 0
                            ? 'Click "Import Current Folder" below to link all photos instantly.'
                            : 'For privacy & security, choose the exact wedding folder you want StudioCore to access.'}
                        </p>
                        {currentFolderImageCount === 0 && (
                          <button
                            type="button"
                            disabled={isImportingDrive}
                            onClick={handleOpenGooglePicker}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-gradient-to-r from-amber-500 to-amber-600 text-white text-xs font-bold cursor-pointer shadow-2xs hover:brightness-105"
                          >
                            <Folder className="w-3.5 h-3.5" />
                            <span>Open Google Drive Picker</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      driveFolders.map((folder) => {
                        const isChosen = selectedDriveFolder?.id === folder.id;
                        return (
                          <div
                            key={folder.id}
                            onClick={() => setSelectedDriveFolder({ id: folder.id, name: folder.name })}
                            onDoubleClick={() => handleOpenDriveSubfolder(folder)}
                            className={`p-2.5 rounded-xl border flex items-center justify-between gap-2.5 transition cursor-pointer ${
                              isChosen
                                ? 'bg-amber-50/90 border-amber-400 shadow-2xs'
                                : 'bg-[#FDFBF7] hover:bg-amber-50/40 border-[#EFE9DD]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <div className="w-8 h-8 rounded-lg bg-amber-100/80 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                                <Folder className="w-4 h-4 fill-amber-400/40" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-zinc-900 truncate">{folder.name}</div>
                                <div className="text-[10px] text-zinc-500 font-medium">
                                  {folder.filesCount ?? 0} photos
                                  {folder.foldersCount ? ` · ${folder.foldersCount} subfolders` : ''}
                                  {folder.formattedSize && folder.formattedSize !== '0 MB'
                                    ? ` · ${folder.formattedSize}`
                                    : ''}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenDriveSubfolder(folder);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-white hover:bg-zinc-50 border border-[#EAE2D3] text-[11px] font-bold text-zinc-700 cursor-pointer"
                              >
                                Open
                              </button>
                              <button
                                type="button"
                                disabled={isImportingDrive}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedDriveFolder({ id: folder.id, name: folder.name });
                                  handleImportFromDrive('oauth', { id: folder.id, name: folder.name });
                                }}
                                className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-amber-500 to-amber-600 text-white text-[11px] font-bold cursor-pointer shadow-2xs hover:brightness-105"
                              >
                                Import
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Subfolder Auto-Album Toggle */}
                <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#FAF7F2] border border-[#EAE2D3] cursor-pointer">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-amber-600 shrink-0" />
                    <div>
                      <div className="text-xs font-bold text-zinc-800">
                        Auto-create Albums from Subfolders
                      </div>
                      <div className="text-[10px] text-zinc-500">
                        Subfolders like Haldi, Sangeet &amp; Wedding automatically become Gallery Collections
                      </div>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={mapSubfoldersToAlbums}
                    onChange={(e) => {
                      setMapSubfoldersToAlbums(e.target.checked);
                      setIncludeSubfolders(true);
                    }}
                    className="w-4 h-4 accent-amber-600 cursor-pointer"
                  />
                </label>

                {/* Bottom Import Action */}
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isImportingDrive || (!selectedDriveFolder && currentFolderId === 'root')}
                    onClick={() => handleImportFromDrive('oauth')}
                    className="flex-1 py-3 px-4 rounded-full bg-gradient-to-r from-amber-500 via-amber-600 to-amber-700 hover:from-amber-600 hover:to-amber-800 disabled:from-zinc-300 disabled:to-zinc-300 text-white font-black text-xs transition flex items-center justify-center gap-2 cursor-pointer shadow-md"
                  >
                    {isImportingDrive ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Linking Drive Folder &amp; Starting Face AI...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>
                          Import &quot;
                          {selectedDriveFolder?.name ||
                            (currentFolderId !== 'root'
                              ? breadcrumbs[breadcrumbs.length - 1]?.name
                              : 'Select a Folder')}
                          &quot;
                        </span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-5 py-3 rounded-full bg-[#FAF7F2] hover:bg-[#F2EFE9] border border-[#EAE5DA] text-zinc-700 font-bold text-xs transition cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3: PUBLIC GOOGLE DRIVE LINK ("ANYONE WITH THE LINK")          */}
        {/* ================================================================= */}
        {sourceTab === 'gdrive_link' && (
          <div className="space-y-3.5">
            <div className="p-4 rounded-2xl bg-gradient-to-b from-[#FFFDF9] to-[#FAF5E8] border border-[#EAE2D3] space-y-3">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-white border border-[#EAE2D3] flex items-center justify-center shrink-0 mt-0.5">
                  <GoogleDriveLogo className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-black text-zinc-900">
                    Paste &quot;Anyone with the link&quot; Google Drive Folder URL
                  </h4>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    No Google login required. Share any Drive folder as &quot;Anyone with the link → Viewer&quot; and paste the link below.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={publicLinkInput}
                  onChange={(e) => {
                    setPublicLinkInput(e.target.value);
                    setInspection(null);
                    setDriveError(null);
                  }}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text');
                    if (pasted && pasted.includes('drive.google.com')) {
                      setTimeout(() => handleInspectLink(pasted), 60);
                    }
                  }}
                  placeholder="https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-white border border-[#EAE2D3] text-xs font-semibold text-zinc-800 focus:outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  disabled={inspectingLink || !publicLinkInput.trim()}
                  onClick={() => handleInspectLink()}
                  className="px-4 py-2.5 rounded-xl bg-amber-100 hover:bg-amber-200/80 border border-amber-300 text-amber-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition shrink-0 disabled:opacity-50"
                >
                  {inspectingLink ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Scanning...</span>
                    </>
                  ) : (
                    <>
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Verify Folder</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Verified Folder Live Preview Card */}
            {inspection && (
              <div className="p-4 rounded-2xl bg-white border border-emerald-200 shadow-xs space-y-3 animate-in fade-in duration-150">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-black text-zinc-900 truncate">
                        {inspection.folderName}
                      </div>
                      <div className="text-[11px] text-emerald-700 font-bold">
                        {inspection.totalPhotos} photos found
                        {inspection.subfolders.length > 0
                          ? ` across ${inspection.subfolders.length} subfolders`
                          : ''}{' '}
                        · Scanned in {(inspection.elapsedMs / 1000).toFixed(1)}s
                      </div>
                    </div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-[#FEF9EB] border border-[#F3DFAB] text-[10px] font-extrabold text-amber-900 shrink-0">
                    0 MB B2 Quota
                  </span>
                </div>

                {inspection.subfolders.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {inspection.subfolders.slice(0, 8).map((sf) => (
                      <span
                        key={sf.id}
                        className="px-2 py-0.5 rounded-md bg-[#FAF7F2] border border-[#EAE2D3] text-[10px] font-bold text-zinc-700"
                      >
                        📁 {sf.name}
                      </span>
                    ))}
                  </div>
                )}

                {inspection.sampleThumbs.length > 0 && (
                  <div className="grid grid-cols-6 gap-1.5">
                    {inspection.sampleThumbs.map((src, i) => (
                      <div
                        key={i}
                        className="aspect-square rounded-lg overflow-hidden bg-[#FAF7F2] border border-[#EAE2D3]"
                      >
                        <img src={src} alt="" className="w-full h-full object-cover" loading="lazy" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Subfolder Auto-Album Toggle */}
            <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#FAF7F2] border border-[#EAE2D3] cursor-pointer">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-amber-600 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-zinc-800">
                    Auto-create Albums from Subfolders
                  </div>
                  <div className="text-[10px] text-zinc-500">
                    Subfolders inside the shared link automatically map to Gallery Collections
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={mapSubfoldersToAlbums}
                onChange={(e) => {
                  setMapSubfoldersToAlbums(e.target.checked);
                  setIncludeSubfolders(true);
                }}
                className="w-4 h-4 accent-amber-600 cursor-pointer"
              />
            </label>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                disabled={isImportingDrive || !publicLinkInput.trim()}
                onClick={() => handleImportFromDrive('link')}
                className="flex-1 py-3 px-4 rounded-full bg-gradient-to-r from-amber-500 via-amber-600 to-amber-700 hover:from-amber-600 hover:to-amber-800 disabled:from-zinc-300 disabled:to-zinc-300 text-white font-black text-xs transition flex items-center justify-center gap-2 cursor-pointer shadow-md"
              >
                {isImportingDrive ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Importing Drive Photos &amp; Indexing Face AI...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>
                      {inspection
                        ? `Import ${inspection.totalPhotos} Photos Instantly`
                        : 'Import Folder Link to Gallery'}
                    </span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-3 rounded-full bg-[#FAF7F2] hover:bg-[#F2EFE9] border border-[#EAE5DA] text-zinc-700 font-bold text-xs transition cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Shared Error / Success Feedback Banner */}
        {driveError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800 flex items-center gap-2">
            <Info className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{driveError}</span>
          </div>
        )}
        {driveSuccessMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{driveSuccessMsg}</span>
          </div>
        )}
      </div>
    </div>
  );
}
