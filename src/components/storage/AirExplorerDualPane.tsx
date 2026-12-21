'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Laptop,
  Folder,
  FolderPlus,
  UploadCloud,
  RefreshCw,
  Search,
  ChevronRight,
  ArrowRight,
  ArrowLeft,
  Link2,
  X,
  CheckSquare,
  Square,
  Film,
  Image as ImageIcon,
  Music,
  FileText,
  File as FileIcon,
  Download,
  ExternalLink,
  Trash2,
  Loader2,
  FolderOpen,
  AlertCircle,
} from 'lucide-react';
import { GoogleDriveLogo } from '@/components/storage/GoogleDriveLogo';
import { formatBytesCompact } from '@/lib/gallery/resumableDriveUpload';

export interface DualPaneDriveAccount {
  id: string;
  account_email: string;
  account_label?: string;
  total_storage_bytes?: number;
  used_storage_bytes?: number;
}

interface PaneFolderItem {
  id: string;
  name: string;
  webViewLink?: string;
  modifiedTime?: string;
}

interface PaneFileItem {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  webViewLink?: string;
  thumbnailLink?: string | null;
  modifiedTime?: string;
  localFile?: File;
  relativePath?: string;
}

interface Breadcrumb {
  id: string;
  name: string;
}

// 'this_pc' | 'drive:<accountId>' | 'share:<accountId>:<folderId>'
type PaneSource = string;

interface AirExplorerDualPaneProps {
  accounts: DualPaneDriveAccount[];
  workspaceId: string;
  defaultRightAccountId?: string;
  onUploadLocalFiles: (files: File[], targetAccountId: string, targetFolderId: string) => void;
  onToast: (type: 'ok' | 'err', msg: string) => void;
}

function parseGoogleDriveId(rawInput: string): string | null {
  const input = (rawInput || '').trim();
  if (!input) return null;
  const folderMatch = input.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch?.[1]) return folderMatch[1];
  const fileMatch = input.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch?.[1]) return fileMatch[1];
  const idParam = input.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParam?.[1]) return idParam[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(input)) return input;
  return null;
}

function getFileIcon(mimeType: string, name: string) {
  const m = (mimeType || '').toLowerCase();
  const n = (name || '').toLowerCase();
  if (m.startsWith('image/') || /\.(jpg|jpeg|png|webp|heic|raw|arw|cr2|cr3|nef|dng)$/.test(n)) {
    return <ImageIcon className="w-4 h-4 text-sky-600 shrink-0" />;
  }
  if (m.startsWith('video/') || /\.(mp4|mov|mkv|avi|mxf|mts)$/.test(n)) {
    return <Film className="w-4 h-4 text-rose-600 shrink-0" />;
  }
  if (m.startsWith('audio/') || /\.(mp3|wav|m4a|flac)$/.test(n)) {
    return <Music className="w-4 h-4 text-purple-600 shrink-0" />;
  }
  if (m.includes('pdf') || m.includes('document') || m.includes('text') || /\.(pdf|doc|docx|txt)$/.test(n)) {
    return <FileText className="w-4 h-4 text-amber-600 shrink-0" />;
  }
  return <FileIcon className="w-4 h-4 text-slate-400 shrink-0" />;
}

function ExplorerPane({
  side,
  accounts,
  source,
  onChangeSource,
  localFiles,
  onAddLocalFiles,
  onClearLocalFiles,
  onRemoveLocalFile,
  folders,
  files,
  loading,
  errorMsg,
  breadcrumbs,
  onNavigateFolder,
  onNavigateBreadcrumb,
  onRefresh,
  search,
  onSearchChange,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  onCreateFolder,
  onOpenShareImport,
  workspaceId,
}: {
  side: 'left' | 'right';
  accounts: DualPaneDriveAccount[];
  source: PaneSource;
  onChangeSource: (next: PaneSource) => void;
  localFiles: PaneFileItem[];
  onAddLocalFiles: (files: FileList | null) => void;
  onClearLocalFiles: () => void;
  onRemoveLocalFile: (id: string) => void;
  folders: PaneFolderItem[];
  files: PaneFileItem[];
  loading: boolean;
  errorMsg: string | null;
  breadcrumbs: Breadcrumb[];
  onNavigateFolder: (folder: PaneFolderItem) => void;
  onNavigateBreadcrumb: (idx: number) => void;
  onRefresh: () => void;
  search: string;
  onSearchChange: (val: string) => void;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  onCreateFolder: (name: string) => Promise<void>;
  onOpenShareImport: () => void;
  workspaceId: string;
}) {
  const filePickerRef = useRef<HTMLInputElement>(null);
  const folderPickerRef = useRef<HTMLInputElement>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const isThisPc = source === 'this_pc';
  const isShare = source.startsWith('share:');
  const isDrive = source.startsWith('drive:') || isShare;

  const q = search.trim().toLowerCase();
  const visibleFolders = q ? folders.filter((f) => f.name.toLowerCase().includes(q)) : folders;
  const visibleFiles = (isThisPc ? localFiles : files).filter((f) =>
    q ? f.name.toLowerCase().includes(q) || (f.relativePath || '').toLowerCase().includes(q) : true
  );
  const selectableIds = [
    ...visibleFolders.map((f) => `folder:${f.id}`),
    ...visibleFiles.map((f) => f.id),
  ];
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedIds.has(id));

  const submitFolder = async () => {
    const name = newFolderName.trim();
    if (!name) return;
    await onCreateFolder(name);
    setNewFolderName('');
    setCreatingFolder(false);
  };

  return (
    <div className="bg-white border border-[#EBE6DB] rounded-3xl shadow-2xs flex flex-col min-h-[460px] max-h-[680px] overflow-hidden">
      {/* Pane Top Header & Source Selector */}
      <div className="px-3.5 py-3 bg-gradient-to-b from-[#FCFBF8] to-[#F7F3EA] border-b border-[#EBE6DB] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="px-2 py-0.5 rounded-lg bg-amber-100 border border-amber-200 text-[10px] font-black uppercase tracking-wider text-amber-900 shrink-0">
              {side === 'left' ? 'Left' : 'Right'}
            </span>
            <select
              value={isShare ? source : source}
              onChange={(e) => onChangeSource(e.target.value)}
              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-white border border-[#E2D9C8] text-xs font-bold text-slate-900 focus:outline-none focus:border-amber-500 cursor-pointer shadow-2xs"
            >
              <option value="this_pc">💻 This PC (Local Device)</option>
              {accounts.map((a) => (
                <option key={a.id} value={`drive:${a.id}`}>
                  ☁️ Google Drive — {a.account_email}
                </option>
              ))}
              {isShare && (
                <option value={source}>
                  🔗 Imported Share Link
                </option>
              )}
            </select>
          </div>

          <button
            type="button"
            onClick={onOpenShareImport}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-amber-50 border border-[#E2D9C8] text-[11px] font-bold text-amber-900 cursor-pointer shrink-0 transition"
            title="Import files/folders from Google Drive Share Link"
          >
            <Link2 className="w-3.5 h-3.5 text-amber-600" />
            <span className="hidden xl:inline">Share Link</span>
          </button>
        </div>

        {/* Pane Action Bar */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {isThisPc ? (
            <>
              <input
                ref={filePickerRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  onAddLocalFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={folderPickerRef}
                type="file"
                multiple
                // @ts-expect-error webkitdirectory is standard in Chromium browsers
                webkitdirectory=""
                className="hidden"
                onChange={(e) => {
                  onAddLocalFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => filePickerRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
              >
                <UploadCloud className="w-3 h-3" />
                Pick Files
              </button>
              <button
                type="button"
                onClick={() => folderPickerRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 border border-[#E2D9C8] text-slate-800 text-[11px] font-bold cursor-pointer"
              >
                <FolderOpen className="w-3 h-3 text-amber-600" />
                Pick Folder
              </button>
              {localFiles.length > 0 && (
                <button
                  type="button"
                  onClick={onClearLocalFiles}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  Clear ({localFiles.length})
                </button>
              )}
            </>
          ) : (
            <>
              <nav className="flex items-center gap-0.5 flex-wrap flex-1 min-w-0">
                {breadcrumbs.map((bc, idx) => (
                  <React.Fragment key={`${bc.id}_${idx}`}>
                    {idx > 0 && <ChevronRight className="w-3 h-3 text-slate-400 shrink-0" />}
                    <button
                      type="button"
                      onClick={() => onNavigateBreadcrumb(idx)}
                      className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold truncate max-w-[130px] cursor-pointer ${
                        idx === breadcrumbs.length - 1
                          ? 'bg-amber-100 text-amber-950'
                          : 'text-slate-600 hover:bg-white'
                      }`}
                    >
                      {bc.name}
                    </button>
                  </React.Fragment>
                ))}
              </nav>
              {!isShare && (
                <button
                  type="button"
                  onClick={() => setCreatingFolder((v) => !v)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-amber-50 border border-[#E2D9C8] text-slate-700 text-[11px] font-bold cursor-pointer shrink-0"
                  title="Create folder"
                >
                  <FolderPlus className="w-3 h-3 text-amber-600" />
                  New
                </button>
              )}
              <button
                type="button"
                onClick={onRefresh}
                className="p-1.5 rounded-lg bg-white hover:bg-amber-50 border border-[#E2D9C8] text-slate-600 cursor-pointer shrink-0"
                title="Refresh"
              >
                <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </>
          )}
        </div>

        {/* Inline New Folder input */}
        {creatingFolder && !isThisPc && !isShare && (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              autoFocus
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitFolder();
                if (e.key === 'Escape') setCreatingFolder(false);
              }}
              placeholder="New folder name..."
              className="flex-1 px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-xs font-medium outline-none"
            />
            <button
              type="button"
              onClick={submitFolder}
              className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setCreatingFolder(false)}
              className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Search + Select All row */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Filter files & folders..."
              className="w-full pl-7 pr-2.5 py-1 rounded-lg bg-white border border-[#E2D9C8] text-[11px] outline-none focus:border-amber-400"
            />
          </div>
          {selectableIds.length > 0 && (
            <button
              type="button"
              onClick={onToggleSelectAll}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-amber-50 border border-[#E2D9C8] text-[11px] font-bold text-slate-700 cursor-pointer shrink-0"
            >
              {allSelected ? (
                <CheckSquare className="w-3 h-3 text-amber-600" />
              ) : (
                <Square className="w-3 h-3 text-slate-400" />
              )}
              <span>{allSelected ? 'None' : 'All'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Pane Content List */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400">
            <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
            <span className="text-xs font-semibold">Loading files...</span>
          </div>
        ) : errorMsg ? (
          <div className="m-2 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-center space-y-2">
            <AlertCircle className="w-6 h-6 text-rose-500 mx-auto" />
            <p className="text-xs font-semibold text-rose-800">{errorMsg}</p>
            {isDrive && !isShare && (
              <a
                href={`/api/storage/google/auth?workspace_id=${encodeURIComponent(workspaceId)}&return_url=${encodeURIComponent('/workspace/drive-upload')}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold"
              >
                <GoogleDriveLogo className="w-3.5 h-3.5 bg-white rounded-sm p-0.5" />
                Reconnect Drive
              </a>
            )}
          </div>
        ) : visibleFolders.length === 0 && visibleFiles.length === 0 ? (
          <div className="py-16 text-center space-y-2 px-4">
            <div className="w-11 h-11 rounded-2xl bg-[#FAF8F3] border border-[#EBE6DB] flex items-center justify-center mx-auto">
              {isThisPc ? (
                <Laptop className="w-5 h-5 text-amber-600" />
              ) : (
                <GoogleDriveLogo className="w-5 h-5" />
              )}
            </div>
            <p className="text-xs font-bold text-slate-700">
              {isThisPc
                ? 'Select local files or a folder from This PC'
                : 'This folder is empty'}
            </p>
            <p className="text-[11px] text-slate-400">
              {isThisPc
                ? 'Use "Pick Files" or "Pick Folder" above, then select items to transfer.'
                : 'Double-click folders to open, or paste a Share Link to import files.'}
            </p>
          </div>
        ) : (
          <>
            {visibleFolders.map((folder) => {
              const selKey = `folder:${folder.id}`;
              const checked = selectedIds.has(selKey);
              return (
                <div
                  key={selKey}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-xs transition ${
                    checked
                      ? 'bg-amber-50 border-amber-300'
                      : 'bg-[#FCFBF8] border-[#F0ECE2] hover:border-amber-200 hover:bg-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onToggleSelect(selKey)}
                    className="cursor-pointer shrink-0"
                  >
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-amber-600" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-300 hover:text-slate-500" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateFolder(folder)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <Folder className="w-4 h-4 text-amber-600 fill-amber-100 shrink-0" />
                    <span className="font-bold text-slate-900 truncate">{folder.name}</span>
                  </button>
                  <span className="text-[10px] font-semibold text-slate-400 shrink-0">Folder</span>
                </div>
              );
            })}

            {visibleFiles.map((file) => {
              const checked = selectedIds.has(file.id);
              return (
                <div
                  key={file.id}
                  onClick={() => onToggleSelect(file.id)}
                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs cursor-pointer transition ${
                    checked
                      ? 'bg-amber-50 border-amber-300'
                      : 'bg-white border-[#F0ECE2] hover:border-amber-200'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="w-4 h-4 text-amber-600 shrink-0" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-300 shrink-0" />
                  )}
                  {getFileIcon(file.mimeType, file.name)}
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-800 truncate">{file.name}</div>
                    {file.relativePath && file.relativePath !== file.name && (
                      <div className="text-[10px] text-slate-400 truncate">{file.relativePath}</div>
                    )}
                  </div>
                  <span className="text-[10px] font-bold text-slate-500 tabular-nums shrink-0">
                    {formatBytesCompact(file.sizeBytes || 0)}
                  </span>
                  {isThisPc ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveLocalFile(file.id);
                      }}
                      className="p-1 rounded-md text-slate-300 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      title="Remove from list"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  ) : file.webViewLink ? (
                    <a
                      href={file.webViewLink}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      className="p-1 rounded-md text-slate-300 hover:text-amber-700 hover:bg-amber-50"
                      title="Open in Google Drive"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : null}
                </div>
              );
            })}
          </>
        )}
      </div>

      {/* Pane Footer */}
      <div className="px-3.5 py-2 bg-[#FAF8F3] border-t border-[#EBE6DB] flex items-center justify-between text-[11px] font-semibold text-slate-500">
        <span>
          {visibleFolders.length} folder{visibleFolders.length === 1 ? '' : 's'} • {visibleFiles.length} file{visibleFiles.length === 1 ? '' : 's'}
        </span>
        {selectedIds.size > 0 && (
          <span className="text-amber-800 font-black">{selectedIds.size} selected</span>
        )}
      </div>
    </div>
  );
}

export default function AirExplorerDualPane({
  accounts,
  workspaceId,
  defaultRightAccountId,
  onUploadLocalFiles,
  onToast,
}: AirExplorerDualPaneProps) {
  const [leftSource, setLeftSource] = useState<PaneSource>('this_pc');
  const [rightSource, setRightSource] = useState<PaneSource>(() =>
    defaultRightAccountId ? `drive:${defaultRightAccountId}` : accounts[0] ? `drive:${accounts[0].id}` : 'this_pc'
  );

  // Local PC files per pane
  const [leftLocalFiles, setLeftLocalFiles] = useState<PaneFileItem[]>([]);
  const [rightLocalFiles, setRightLocalFiles] = useState<PaneFileItem[]>([]);

  // Remote folder/file state per pane
  const [leftFolders, setLeftFolders] = useState<PaneFolderItem[]>([]);
  const [leftFiles, setLeftFiles] = useState<PaneFileItem[]>([]);
  const [leftLoading, setLeftLoading] = useState(false);
  const [leftError, setLeftError] = useState<string | null>(null);
  const [leftBreadcrumbs, setLeftBreadcrumbs] = useState<Breadcrumb[]>([{ id: 'root', name: 'My Drive' }]);
  const [leftSearch, setLeftSearch] = useState('');
  const [leftSelected, setLeftSelected] = useState<Set<string>>(new Set());

  const [rightFolders, setRightFolders] = useState<PaneFolderItem[]>([]);
  const [rightFiles, setRightFiles] = useState<PaneFileItem[]>([]);
  const [rightLoading, setRightLoading] = useState(false);
  const [rightError, setRightError] = useState<string | null>(null);
  const [rightBreadcrumbs, setRightBreadcrumbs] = useState<Breadcrumb[]>([{ id: 'root', name: 'My Drive' }]);
  const [rightSearch, setRightSearch] = useState('');
  const [rightSelected, setRightSelected] = useState<Set<string>>(new Set());

  // Transfer progress state
  const [transferring, setTransferring] = useState(false);

  // Share link import modal
  const [shareModalSide, setShareModalSide] = useState<'left' | 'right' | null>(null);
  const [shareLinkInput, setShareLinkInput] = useState('');

  // Keep right pane synced if accounts change / disconnect
  useEffect(() => {
    const validIds = new Set(accounts.map((a) => a.id));
    if (leftSource.startsWith('drive:')) {
      const id = leftSource.slice(6);
      if (!validIds.has(id)) setLeftSource('this_pc');
    }
    if (rightSource.startsWith('drive:')) {
      const id = rightSource.slice(6);
      if (!validIds.has(id)) {
        setRightSource(accounts[0] ? `drive:${accounts[0].id}` : 'this_pc');
      }
    } else if (rightSource === 'this_pc' && defaultRightAccountId && validIds.has(defaultRightAccountId)) {
      setRightSource(`drive:${defaultRightAccountId}`);
    }
  }, [accounts, defaultRightAccountId]);

  const loadRemotePane = useCallback(
    async (side: 'left' | 'right', source: PaneSource, folderId: string) => {
      if (source === 'this_pc') return;
      const isShare = source.startsWith('share:');
      const parts = source.split(':');
      const accountId = isShare ? parts[1] : source.slice(6);
      if (!accountId) return;

      const setLoading = side === 'left' ? setLeftLoading : setRightLoading;
      const setErr = side === 'left' ? setLeftError : setRightError;
      const setF = side === 'left' ? setLeftFolders : setRightFolders;
      const setFiles = side === 'left' ? setLeftFiles : setRightFiles;
      const setSel = side === 'left' ? setLeftSelected : setRightSelected;

      setLoading(true);
      setErr(null);
      setSel(new Set());
      try {
        const res = await fetch(
          `/api/storage/google/folders?account_id=${encodeURIComponent(accountId)}&folder_id=${encodeURIComponent(folderId)}&workspace_id=${encodeURIComponent(workspaceId)}`,
          { cache: 'no-store' }
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) {
          throw new Error(json.error || `Failed to load folder (${res.status})`);
        }
        const fList: PaneFolderItem[] = (json.folders || []).map((f: any) => ({
          id: f.id,
          name: f.name,
          webViewLink: f.webViewLink,
          modifiedTime: f.modifiedTime,
        }));
        const fileList: PaneFileItem[] = (json.files || []).map((f: any) => ({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType || 'application/octet-stream',
          sizeBytes: Number(f.size || 0),
          webViewLink: f.webViewLink,
          thumbnailLink: f.thumbnailLink || null,
          modifiedTime: f.modifiedTime,
        }));
        setF(fList);
        setFiles(fileList);
      } catch (err: any) {
        setErr(err?.message || 'Could not load Google Drive folder');
        setF([]);
        setFiles([]);
      } finally {
        setLoading(false);
      }
    },
    [workspaceId]
  );

  // Trigger load when source changes
  useEffect(() => {
    setLeftSelected(new Set());
    if (leftSource === 'this_pc') {
      setLeftFolders([]);
      setLeftFiles([]);
      setLeftError(null);
      return;
    }
    const isShare = leftSource.startsWith('share:');
    const startId = isShare ? leftSource.split(':')[2] : 'root';
    const startName = isShare ? 'Shared Folder' : 'My Drive';
    setLeftBreadcrumbs([{ id: startId, name: startName }]);
    loadRemotePane('left', leftSource, startId);
  }, [leftSource, loadRemotePane]);

  useEffect(() => {
    setRightSelected(new Set());
    if (rightSource === 'this_pc') {
      setRightFolders([]);
      setRightFiles([]);
      setRightError(null);
      return;
    }
    const isShare = rightSource.startsWith('share:');
    const startId = isShare ? rightSource.split(':')[2] : 'root';
    const startName = isShare ? 'Shared Folder' : 'My Drive';
    setRightBreadcrumbs([{ id: startId, name: startName }]);
    loadRemotePane('right', rightSource, startId);
  }, [rightSource, loadRemotePane]);

  const toLocalItems = (list: FileList | null): PaneFileItem[] => {
    if (!list) return [];
    return Array.from(list).map((file, idx) => ({
      id: `local_${Date.now()}_${idx}_${file.name}`,
      name: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size || 0,
      localFile: file,
      relativePath: (file as any).webkitRelativePath || file.name,
    }));
  };

  const toggleInSet = (side: 'left' | 'right', id: string) => {
    const setter = side === 'left' ? setLeftSelected : setRightSelected;
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllInPane = (side: 'left' | 'right') => {
    const isLeft = side === 'left';
    const src = isLeft ? leftSource : rightSource;
    const f = isLeft ? leftFolders : rightFolders;
    const fl = src === 'this_pc' ? (isLeft ? leftLocalFiles : rightLocalFiles) : (isLeft ? leftFiles : rightFiles);
    const cur = isLeft ? leftSelected : rightSelected;
    const setter = isLeft ? setLeftSelected : setRightSelected;
    const allIds = [...f.map((x) => `folder:${x.id}`), ...fl.map((x) => x.id)];
    const allChecked = allIds.length > 0 && allIds.every((id) => cur.has(id));
    setter(allChecked ? new Set() : new Set(allIds));
  };

  const createFolderInPane = async (side: 'left' | 'right', name: string) => {
    const src = side === 'left' ? leftSource : rightSource;
    if (!src.startsWith('drive:')) return;
    const accountId = src.slice(6);
    const crumbs = side === 'left' ? leftBreadcrumbs : rightBreadcrumbs;
    const parentId = crumbs[crumbs.length - 1]?.id || 'root';
    try {
      const res = await fetch('/api/storage/google/folder-actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_folder',
          account_id: accountId,
          parent_id: parentId,
          folder_name: name,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        onToast('err', json.error || 'Could not create folder');
        return;
      }
      onToast('ok', `Folder "${name}" created!`);
      loadRemotePane(side, src, parentId);
    } catch (err: any) {
      onToast('err', err?.message || 'Could not create folder');
    }
  };

  const handleImportShareLink = () => {
    const id = parseGoogleDriveId(shareLinkInput);
    if (!id) {
      onToast('err', 'Please paste a valid Google Drive folder or file share link');
      return;
    }
    const helperAccount = accounts[0]?.id;
    if (!helperAccount) {
      onToast('err', 'Connect at least 1 Google Drive account first to browse share links');
      return;
    }
    const targetSide = shareModalSide || 'right';
    const nextSrc = `share:${helperAccount}:${id}`;
    if (targetSide === 'left') setLeftSource(nextSrc);
    else setRightSource(nextSrc);
    setShareLinkInput('');
    setShareModalSide(null);
    onToast('ok', `Share link opened in ${targetSide === 'left' ? 'Left' : 'Right'} pane!`);
  };

  const handleTransfer = async (direction: 'left_to_right' | 'right_to_left') => {
    const fromLeft = direction === 'left_to_right';
    const srcSource = fromLeft ? leftSource : rightSource;
    const dstSource = fromLeft ? rightSource : leftSource;
    const srcSelected = fromLeft ? leftSelected : rightSelected;
    const srcFiles = srcSource === 'this_pc' ? (fromLeft ? leftLocalFiles : rightLocalFiles) : (fromLeft ? leftFiles : rightFiles);
    const dstCrumbs = fromLeft ? rightBreadcrumbs : leftBreadcrumbs;
    const dstSide: 'left' | 'right' = fromLeft ? 'right' : 'left';
    const dstFolderId = dstCrumbs[dstCrumbs.length - 1]?.id || 'root';

    const selectedFiles = srcFiles.filter((f) => srcSelected.has(f.id));
    if (selectedFiles.length === 0) {
      onToast('err', 'Select one or more files to transfer');
      return;
    }

    // 1. This PC -> Google Drive (resumable chunk upload)
    if (srcSource === 'this_pc' && dstSource.startsWith('drive:')) {
      const targetAccountId = dstSource.slice(6);
      const rawFiles = selectedFiles.map((f) => f.localFile).filter(Boolean) as File[];
      onUploadLocalFiles(rawFiles, targetAccountId, dstFolderId);
      onToast('ok', `Uploading ${rawFiles.length} file(s) to Google Drive!`);
      return;
    }

    // 2. Google Drive / Share Link -> Google Drive (server-side copy!)
    if ((srcSource.startsWith('drive:') || srcSource.startsWith('share:')) && dstSource.startsWith('drive:')) {
      const targetAccountId = dstSource.slice(6);
      setTransferring(true);
      let okCount = 0;
      let failCount = 0;
      for (const file of selectedFiles) {
        try {
          const res = await fetch('/api/storage/google/folder-actions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'copy_file',
              account_id: targetAccountId,
              parent_id: dstFolderId,
              file_id: file.id,
              file_name: file.name,
            }),
          });
          const json = await res.json().catch(() => ({}));
          if (res.ok && json.success) okCount++;
          else failCount++;
        } catch {
          failCount++;
        }
      }
      setTransferring(false);
      if (okCount > 0) {
        onToast('ok', `Copied ${okCount} file(s) to destination Drive${failCount > 0 ? ` (${failCount} failed)` : ''}!`);
        loadRemotePane(dstSide, dstSource, dstFolderId);
      } else {
        onToast('err', 'Could not copy selected files (make sure the share link grants viewer access to your connected Drive account).');
      }
      return;
    }

    // 3. Google Drive / Share Link -> This PC (open direct downloads)
    if ((srcSource.startsWith('drive:') || srcSource.startsWith('share:')) && dstSource === 'this_pc') {
      selectedFiles.forEach((f) => {
        const dlUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(f.id)}`;
        window.open(dlUrl, '_blank', 'noopener,noreferrer');
      });
      onToast('ok', `Started download for ${selectedFiles.length} file(s)!`);
      return;
    }

    onToast('err', 'Select a Google Drive account on the destination side to transfer files.');
  };

  const canLeftToRight = leftSelected.size > 0 && !transferring;
  const canRightToLeft = rightSelected.size > 0 && !transferring;

  return (
    <section className="space-y-3">
      {/* Header strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-amber-100 border border-amber-200 flex items-center justify-center">
            <Laptop className="w-4 h-4 text-amber-800" />
          </div>
          <div>
            <h2 className="text-sm font-black text-slate-900">Dual-Pane Explorer (Air Explorer Mode)</h2>
            <p className="text-[11px] text-slate-500 font-medium">
              Open This PC, any connected Google Drive, or an imported Share Link on either side &amp; multi-select transfer.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setShareModalSide('right');
            setShareLinkInput('');
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black shadow-xs cursor-pointer shrink-0 transition"
        >
          <Link2 className="w-3.5 h-3.5" />
          Import Share Link
        </button>
      </div>

      {/* Dual Pane Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto_1fr] gap-3 items-stretch">
        <ExplorerPane
          side="left"
          accounts={accounts}
          source={leftSource}
          onChangeSource={setLeftSource}
          localFiles={leftLocalFiles}
          onAddLocalFiles={(list) => setLeftLocalFiles((prev) => [...prev, ...toLocalItems(list)])}
          onClearLocalFiles={() => {
            setLeftLocalFiles([]);
            setLeftSelected(new Set());
          }}
          onRemoveLocalFile={(id) => {
            setLeftLocalFiles((prev) => prev.filter((f) => f.id !== id));
            setLeftSelected((prev) => {
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
          }}
          folders={leftFolders}
          files={leftFiles}
          loading={leftLoading}
          errorMsg={leftError}
          breadcrumbs={leftBreadcrumbs}
          onNavigateFolder={(folder) => {
            setLeftBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
            loadRemotePane('left', leftSource, folder.id);
          }}
          onNavigateBreadcrumb={(idx) => {
            const next = leftBreadcrumbs.slice(0, idx + 1);
            setLeftBreadcrumbs(next);
            loadRemotePane('left', leftSource, next[next.length - 1].id);
          }}
          onRefresh={() => loadRemotePane('left', leftSource, leftBreadcrumbs[leftBreadcrumbs.length - 1]?.id || 'root')}
          search={leftSearch}
          onSearchChange={setLeftSearch}
          selectedIds={leftSelected}
          onToggleSelect={(id) => toggleInSet('left', id)}
          onToggleSelectAll={() => toggleAllInPane('left')}
          onCreateFolder={(name) => createFolderInPane('left', name)}
          onOpenShareImport={() => setShareModalSide('left')}
          workspaceId={workspaceId}
        />

        {/* Center Transfer Controls */}
        <div className="flex lg:flex-col items-center justify-center gap-2 py-1">
          <button
            type="button"
            disabled={!canLeftToRight}
            onClick={() => handleTransfer('left_to_right')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-2xl bg-amber-600 hover:bg-amber-700 disabled:opacity-35 text-white text-xs font-black shadow-sm cursor-pointer transition min-w-[92px]"
            title="Copy / Upload selected items from Left to Right"
          >
            {transferring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRight className="w-3.5 h-3.5" />}
            <span>Copy</span>
          </button>
          <button
            type="button"
            disabled={!canRightToLeft}
            onClick={() => handleTransfer('right_to_left')}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-2xl bg-white hover:bg-amber-50 border border-[#E2D9C8] disabled:opacity-35 text-amber-950 text-xs font-black shadow-xs cursor-pointer transition min-w-[92px]"
            title="Copy / Download selected items from Right to Left"
          >
            {transferring ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowLeft className="w-3.5 h-3.5" />}
            <span>Copy</span>
          </button>
          {rightSource.startsWith('share:') && leftSource === 'this_pc' && rightSelected.size > 0 && (
            <span className="hidden lg:inline-flex items-center gap-1 text-[9px] font-bold text-slate-400">
              <Download className="w-2.5 h-2.5" />
              Downloads
            </span>
          )}
        </div>

        <ExplorerPane
          side="right"
          accounts={accounts}
          source={rightSource}
          onChangeSource={setRightSource}
          localFiles={rightLocalFiles}
          onAddLocalFiles={(list) => setRightLocalFiles((prev) => [...prev, ...toLocalItems(list)])}
          onClearLocalFiles={() => {
            setRightLocalFiles([]);
            setRightSelected(new Set());
          }}
          onRemoveLocalFile={(id) => {
            setRightLocalFiles((prev) => prev.filter((f) => f.id !== id));
            setRightSelected((prev) => {
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
          }}
          folders={rightFolders}
          files={rightFiles}
          loading={rightLoading}
          errorMsg={rightError}
          breadcrumbs={rightBreadcrumbs}
          onNavigateFolder={(folder) => {
            setRightBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
            loadRemotePane('right', rightSource, folder.id);
          }}
          onNavigateBreadcrumb={(idx) => {
            const next = rightBreadcrumbs.slice(0, idx + 1);
            setRightBreadcrumbs(next);
            loadRemotePane('right', rightSource, next[next.length - 1].id);
          }}
          onRefresh={() => loadRemotePane('right', rightSource, rightBreadcrumbs[rightBreadcrumbs.length - 1]?.id || 'root')}
          search={rightSearch}
          onSearchChange={setRightSearch}
          selectedIds={rightSelected}
          onToggleSelect={(id) => toggleInSet('right', id)}
          onToggleSelectAll={() => toggleAllInPane('right')}
          onCreateFolder={(name) => createFolderInPane('right', name)}
          onOpenShareImport={() => setShareModalSide('right')}
          workspaceId={workspaceId}
        />
      </div>

      {/* Import Share Link Modal */}
      {shareModalSide && (
        <div
          className="fixed inset-0 z-[120] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setShareModalSide(null)}
        >
          <div
            className="w-full max-w-md bg-[#FFFDF9] border border-amber-200 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-gradient-to-r from-amber-50 to-[#FFFDF9] border-b border-amber-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black text-amber-950">Import Google Drive Share Link</h3>
                <p className="text-[11px] font-medium text-amber-800/80">
                  Files inside this link will open inside the {shareModalSide === 'left' ? 'Left' : 'Right'} Pane
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShareModalSide(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-amber-100/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-amber-950 uppercase tracking-wider block">
                  Open In Pane
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['left', 'right'] as const).map((side) => (
                    <button
                      key={side}
                      type="button"
                      onClick={() => setShareModalSide(side)}
                      className={`py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition ${
                        shareModalSide === side
                          ? 'bg-amber-100 border-amber-400 text-amber-950'
                          : 'bg-white border-amber-200/70 text-slate-600'
                      }`}
                    >
                      {side === 'left' ? 'Left Pane' : 'Right Pane'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-amber-950 uppercase tracking-wider block">
                  Google Drive Share Link / Folder ID
                </label>
                <input
                  type="text"
                  autoFocus
                  value={shareLinkInput}
                  onChange={(e) => setShareLinkInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleImportShareLink();
                  }}
                  placeholder="https://drive.google.com/drive/folders/..."
                  className="w-full px-3 py-2 text-xs font-medium bg-white border border-amber-200 rounded-xl text-slate-900 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-amber-100">
                <button
                  type="button"
                  onClick={() => setShareModalSide(null)}
                  className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!shareLinkInput.trim()}
                  onClick={handleImportShareLink}
                  className="px-4 py-2 text-xs font-black bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl cursor-pointer"
                >
                  Open Link in {shareModalSide === 'left' ? 'Left' : 'Right'} Pane
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
