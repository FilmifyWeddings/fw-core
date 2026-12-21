'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronDown,
  Check,
  Plus,
  X,
  Sparkles,
  Pencil,
  Trash2,
  Camera,
  Video,
  BookOpen,
  Printer,
  Search,
} from 'lucide-react';
import {
  PostProductionStatusSetting,
  StatusCategoryGroup,
  fetchPostProductionSettings,
  savePostProductionSettings,
  DEFAULT_POST_PRODUCTION_STATUSES,
  ensureGroupedStatuses,
  getOrderedStatusGroups,
  normalizeStatusGroup,
} from '@/lib/post-production-settings';

interface ThreeDStatusSelectProps {
  currentStatus: string;
  statuses?: PostProductionStatusSetting[];
  workspaceId: string;
  category?: string;
  onChange: (statusName: string) => void;
  className?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
}

const STATUS_PALETTE = [
  '#f59e0b', // Amber
  '#0ea5e9', // Sky Blue
  '#a855f7', // Purple
  '#10b981', // Emerald
  '#f43f5e', // Rose
  '#6366f1', // Indigo
  '#14b8a6', // Teal
  '#f97316', // Orange
  '#ec4899', // Pink
  '#64748b', // Slate
];

const STATUS_GROUPS: StatusCategoryGroup[] = ['Photos', 'Videos', 'Albums', 'Printing'];

export default function ThreeDStatusSelect({
  currentStatus,
  statuses,
  workspaceId,
  category,
  onChange,
  className = '',
  size = 'sm',
  disabled = false,
}: ThreeDStatusSelectProps) {
  const defaultGroup = getOrderedStatusGroups(category)[0];

  const [isOpen, setIsOpen] = useState(false);
  const [allStatuses, setAllStatuses] = useState<PostProductionStatusSetting[]>(() =>
    ensureGroupedStatuses(statuses && statuses.length > 0 ? statuses : DEFAULT_POST_PRODUCTION_STATUSES)
  );

  // Add new status state
  const [statusSearch, setStatusSearch] = useState('');
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [newStatusName, setNewStatusName] = useState('');
  const [newStatusColor, setNewStatusColor] = useState(STATUS_PALETTE[0]);
  const [newStatusGroup, setNewStatusGroup] = useState<StatusCategoryGroup>(defaultGroup);

  // Edit existing status state
  const [editingStatusId, setEditingStatusId] = useState<string | null>(null);
  const [editStatusName, setEditStatusName] = useState('');
  const [editStatusColor, setEditStatusColor] = useState(STATUS_PALETTE[0]);
  const [editStatusGroup, setEditStatusGroup] = useState<StatusCategoryGroup>(defaultGroup);

  const [isSaving, setIsSaving] = useState(false);
  const [isMounted, setIsMounted] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const portalRef = useRef<HTMLDivElement>(null);

  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    setNewStatusGroup(getOrderedStatusGroups(category)[0]);
  }, [category]);

  useEffect(() => {
    if (statuses && statuses.length > 0) {
      setAllStatuses(ensureGroupedStatuses(statuses));
    }
  }, [statuses]);

  // Live listener when statuses are added/edited/deleted anywhere in StudioCore
  useEffect(() => {
    const handleSettingsUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.settings?.statuses) {
        setAllStatuses(ensureGroupedStatuses(detail.settings.statuses));
      }
    };
    window.addEventListener('post_production_settings_updated', handleSettingsUpdated);
    return () => {
      window.removeEventListener('post_production_settings_updated', handleSettingsUpdated);
    };
  }, []);

  // Refresh latest statuses from backend when opened
  useEffect(() => {
    if (!isOpen || !workspaceId) return;
    let active = true;
    fetchPostProductionSettings(workspaceId)
      .then((data) => {
        if (active && data?.statuses) {
          setAllStatuses(ensureGroupedStatuses(data.statuses));
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isOpen, workspaceId]);

  const updateCoords = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const dropdownHeight = isAddingNew || editingStatusId ? 380 : 320;
    const dropdownWidth = 268; // w-[268px]

    const spaceBelow = window.innerHeight - rect.bottom;
    const shouldFlipAbove = spaceBelow < dropdownHeight && rect.top > dropdownHeight;

    const top = shouldFlipAbove
      ? Math.max(10, rect.top - dropdownHeight - 6)
      : Math.min(window.innerHeight - dropdownHeight - 10, rect.bottom + 6);

    const left = Math.max(10, Math.min(rect.left, window.innerWidth - dropdownWidth - 10));

    setCoords({
      top: Math.round(top),
      left: Math.round(left),
    });
  }, [isAddingNew, editingStatusId]);

  useEffect(() => {
    if (isOpen) {
      updateCoords();
      const handleResizeOrScroll = () => updateCoords();
      window.addEventListener('resize', handleResizeOrScroll, { passive: true });
      window.addEventListener('scroll', handleResizeOrScroll, { passive: true });
      return () => {
        window.removeEventListener('resize', handleResizeOrScroll);
        window.removeEventListener('scroll', handleResizeOrScroll);
      };
    }
  }, [isOpen, updateCoords]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current && triggerRef.current.contains(target)) return;
      if (portalRef.current && portalRef.current.contains(target)) return;
      setIsOpen(false);
      setIsAddingNew(false);
      setEditingStatusId(null);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const isNone =
    !currentStatus ||
    currentStatus.trim() === '' ||
    currentStatus.toLowerCase() === 'none' ||
    currentStatus.toLowerCase() === 'unset';

  const orderedGroups = getOrderedStatusGroups(category);
  const primaryGroup = orderedGroups[0];

  const activeSetting = isNone
    ? { id: 'none', name: 'None', color: '#78716c' }
    : allStatuses.find(
        (s) =>
          normalizeStatusGroup(s.group, s.name) === primaryGroup &&
          s.name.toLowerCase() === (currentStatus || '').toLowerCase()
      ) ||
      allStatuses.find((s) => s.name.toLowerCase() === (currentStatus || '').toLowerCase()) || {
        id: 'unknown',
        name: currentStatus,
        color: '#f59e0b',
      };

  const handleSelect = (name: string, e: React.MouseEvent) => {
    e.stopPropagation();
    onChange(name);
    setIsOpen(false);
    setIsAddingNew(false);
    setEditingStatusId(null);
  };

  const handleAddNewStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const clean = newStatusName.trim();
    if (!clean) return;

    setIsSaving(true);
    try {
      const currentData = await fetchPostProductionSettings(workspaceId);
      const newStatusObj: PostProductionStatusSetting = {
        id: `st_${newStatusGroup.toLowerCase().slice(0, 3)}_${Date.now()}`,
        name: clean,
        color: newStatusColor,
        group: newStatusGroup,
      };

      const updatedStatuses = [...ensureGroupedStatuses(currentData.statuses), newStatusObj];
      const updatedData = {
        ...currentData,
        statuses: updatedStatuses,
      };

      await savePostProductionSettings(workspaceId, updatedData);
      setAllStatuses(updatedStatuses);
      onChange(clean);
      setNewStatusName('');
      setIsAddingNew(false);
      setIsOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleStartEdit = (st: PostProductionStatusSetting, e: React.MouseEvent) => {
    e.stopPropagation();
    setIsAddingNew(false);
    setEditingStatusId(st.id);
    setEditStatusName(st.name);
    setEditStatusColor(st.color || STATUS_PALETTE[0]);
    setEditStatusGroup(normalizeStatusGroup(st.group, st.name));
    setTimeout(updateCoords, 40);
  };

  const handleSaveEdit = async (e: React.FormEvent, originalStatus: PostProductionStatusSetting) => {
    e.preventDefault();
    e.stopPropagation();
    const clean = editStatusName.trim();
    if (!clean) return;

    setIsSaving(true);
    try {
      const currentData = await fetchPostProductionSettings(workspaceId);
      const baseList = ensureGroupedStatuses(currentData.statuses);
      const updatedStatuses = baseList.map((s) =>
        s.id === originalStatus.id
          ? {
              ...s,
              name: clean,
              color: editStatusColor,
              group: editStatusGroup,
            }
          : s
      );

      await savePostProductionSettings(workspaceId, {
        ...currentData,
        statuses: updatedStatuses,
      });

      setAllStatuses(updatedStatuses);
      if (!isNone && (currentStatus || '').toLowerCase() === originalStatus.name.toLowerCase() && clean !== originalStatus.name) {
        onChange(clean);
      }
      setEditingStatusId(null);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteStatus = async (st: PostProductionStatusSetting, e: React.MouseEvent) => {
    e.stopPropagation();
    if (allStatuses.length <= 1) return;

    setIsSaving(true);
    try {
      const currentData = await fetchPostProductionSettings(workspaceId);
      const baseList = ensureGroupedStatuses(currentData.statuses);
      const updatedStatuses = baseList.filter((s) => s.id !== st.id);

      await savePostProductionSettings(workspaceId, {
        ...currentData,
        statuses: updatedStatuses,
      });

      setAllStatuses(updatedStatuses);
      if (editingStatusId === st.id) setEditingStatusId(null);
    } finally {
      setIsSaving(false);
    }
  };

  const getGroupBadgeMeta = (grp: StatusCategoryGroup) => {
    if (grp === 'Photos') {
      return {
        icon: <Camera className="w-3 h-3 text-indigo-600" />,
        bg: 'bg-indigo-50/90 text-indigo-900 border-indigo-200/80',
        label: 'Photos Statuses',
      };
    }
    if (grp === 'Videos') {
      return {
        icon: <Video className="w-3 h-3 text-rose-600" />,
        bg: 'bg-rose-50/90 text-rose-900 border-rose-200/80',
        label: 'Videos Statuses',
      };
    }
    if (grp === 'Printing') {
      return {
        icon: <Printer className="w-3 h-3 text-purple-600" />,
        bg: 'bg-purple-50/90 text-purple-900 border-purple-200/80',
        label: 'Printing Statuses',
      };
    }
    return {
      icon: <BookOpen className="w-3 h-3 text-amber-700" />,
      bg: 'bg-amber-50/90 text-amber-900 border-amber-200/80',
      label: 'Albums Statuses',
    };
  };

  const popoverContent = (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          ref={portalRef}
          initial={{ opacity: 0, scale: 0.96, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: -4 }}
          transition={{ duration: 0.14 }}
          style={{
            position: 'fixed',
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            zIndex: 99999,
          }}
          className="w-[268px] bg-[#FFFDF9] rounded-2xl border border-amber-300 shadow-2xl overflow-hidden text-stone-900"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-3 py-2 bg-[#FAF5EA] border-b border-amber-200/70 flex items-center justify-between">
            <span className="text-[10px] font-black uppercase tracking-wider text-amber-950 flex items-center gap-1.5">
              <Sparkles className="w-3 h-3 text-amber-600" />
              <span>Workflow Status</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                setIsAddingNew(false);
                setEditingStatusId(null);
              }}
              className="text-stone-400 hover:text-stone-600 cursor-pointer p-0.5 rounded-md hover:bg-amber-100/60"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Search Bar */}
          <div className="px-2 pt-2 pb-1 bg-[#FFFDF9] border-b border-amber-100/70">
            <div className="relative flex items-center">
              <Search className="w-3 h-3 text-stone-400 absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={statusSearch}
                onChange={(e) => setStatusSearch(e.target.value)}
                placeholder="Search status..."
                className="w-full pl-7 pr-6 py-1 rounded-lg bg-[#FAF8F4] border border-amber-200/80 text-[11px] font-medium text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-amber-400"
              />
              {statusSearch && (
                <button
                  type="button"
                  onClick={() => setStatusSearch('')}
                  className="absolute right-1.5 text-stone-400 hover:text-stone-600 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Grouped Statuses List */}
          <div className="p-1.5 max-h-60 overflow-y-auto space-y-1.5">
            {/* None / Unset Option */}
            <button
              type="button"
              onClick={(e) => handleSelect('', e)}
              className={`w-full px-2.5 py-1.5 rounded-xl text-left text-xs font-bold flex items-center justify-between transition cursor-pointer ${
                isNone ? 'bg-stone-100 text-stone-900 font-black shadow-2xs' : 'hover:bg-stone-50 text-stone-600'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full shrink-0 border border-dashed border-stone-400 bg-stone-200" />
                <span className="truncate italic text-stone-500">None (Not Set)</span>
              </div>
              {isNone && <Check className="w-3.5 h-3.5 text-stone-700 stroke-[3] shrink-0" />}
            </button>

            {orderedGroups.map((groupName, gIdx) => {
              const q = statusSearch.trim().toLowerCase();
              const groupStatuses = allStatuses.filter(
                (st) =>
                  normalizeStatusGroup(st.group, st.name) === groupName &&
                  (!q || st.name.toLowerCase().includes(q) || groupName.toLowerCase().includes(q))
              );
              if (q && groupStatuses.length === 0) return null;
              const meta = getGroupBadgeMeta(groupName);

              return (
                <div key={groupName} className="space-y-0.5 pt-0.5">
                  <div
                    className={`px-2 py-1 rounded-lg border flex items-center justify-between text-[10px] font-black uppercase tracking-wider ${meta.bg}`}
                  >
                    <span className="flex items-center gap-1.5">
                      {meta.icon}
                      <span>{meta.label}</span>
                    </span>
                    {gIdx === 0 && (
                      <span className="text-[9px] font-extrabold px-1.5 py-0.2 rounded bg-white/80 text-stone-600">
                        Active
                      </span>
                    )}
                  </div>

                  {groupStatuses.length === 0 ? (
                    <div className="px-2.5 py-1 text-[11px] text-stone-400 italic">
                      No statuses in {groupName}
                    </div>
                  ) : (
                    groupStatuses.map((status) => {
                      const isEditing = editingStatusId === status.id;
                      const isSelected =
                        !isNone &&
                        status.name.toLowerCase() === (currentStatus || '').toLowerCase() &&
                        (groupName === primaryGroup ||
                          !allStatuses.some(
                            (other) =>
                              normalizeStatusGroup(other.group, other.name) === primaryGroup &&
                              other.name.toLowerCase() === (currentStatus || '').toLowerCase()
                          ));

                      if (isEditing) {
                        return (
                          <form
                            key={status.id}
                            onSubmit={(e) => handleSaveEdit(e, status)}
                            className="p-2 bg-white rounded-xl border border-amber-300 shadow-xs space-y-2 my-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              autoFocus
                              value={editStatusName}
                              onChange={(e) => setEditStatusName(e.target.value)}
                              className="w-full px-2 py-1 bg-stone-50 border border-stone-200 rounded-lg text-xs font-bold text-stone-900 focus:outline-none focus:border-amber-500"
                              placeholder="Status name..."
                            />
                            <div className="flex items-center gap-1">
                              {STATUS_GROUPS.map((grp) => (
                                <button
                                  key={grp}
                                  type="button"
                                  onClick={() => setEditStatusGroup(grp)}
                                  className={`flex-1 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                                    editStatusGroup === grp
                                      ? 'bg-amber-100 border-amber-400 text-amber-950'
                                      : 'bg-stone-50 border-stone-200 text-stone-500 hover:bg-stone-100'
                                  }`}
                                >
                                  {grp}
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {STATUS_PALETTE.map((c) => (
                                <button
                                  key={c}
                                  type="button"
                                  onClick={() => setEditStatusColor(c)}
                                  className={`w-3.5 h-3.5 rounded-full transition cursor-pointer shrink-0 ${
                                    editStatusColor === c
                                      ? 'ring-2 ring-amber-600 scale-110'
                                      : 'opacity-75 hover:opacity-100'
                                  }`}
                                  style={{ backgroundColor: c }}
                                />
                              ))}
                            </div>
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingStatusId(null)}
                                className="px-2 py-0.5 text-[10px] font-bold text-stone-500 hover:text-stone-700 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={isSaving || !editStatusName.trim()}
                                className="px-2.5 py-0.5 bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-black rounded-md cursor-pointer disabled:opacity-50"
                              >
                                {isSaving ? '...' : 'Save'}
                              </button>
                            </div>
                          </form>
                        );
                      }

                      return (
                        <div
                          key={status.id || `${groupName}_${status.name}`}
                          className={`group/st w-full px-2 py-1.5 rounded-xl text-xs font-bold flex items-center justify-between gap-1 transition ${
                            isSelected
                              ? 'bg-amber-100/80 text-amber-950 font-black shadow-2xs'
                              : 'hover:bg-white text-stone-700'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => handleSelect(status.name, e)}
                            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0 shadow-2xs"
                              style={{ backgroundColor: status.color }}
                            />
                            <span className="truncate">{status.name}</span>
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0">
                            {isSelected && <Check className="w-3.5 h-3.5 text-amber-700 stroke-[3] mr-0.5" />}
                            <button
                              type="button"
                              onClick={(e) => handleStartEdit(status, e)}
                              title={`Edit "${status.name}"`}
                              className="opacity-0 group-hover/st:opacity-100 p-1 rounded-md text-stone-400 hover:text-amber-800 hover:bg-amber-100/70 transition cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => handleDeleteStatus(status, e)}
                              title={`Delete "${status.name}"`}
                              className="opacity-0 group-hover/st:opacity-100 p-1 rounded-md text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>

          {/* Inline "+ Add New Status" Engine */}
          <div className="p-2 bg-white border-t border-amber-200/60">
            {isAddingNew ? (
              <form onSubmit={handleAddNewStatus} className="space-y-2">
                <input
                  type="text"
                  autoFocus
                  placeholder="New status name..."
                  value={newStatusName}
                  onChange={(e) => setNewStatusName(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-stone-50 border border-stone-200 rounded-lg text-xs font-bold text-stone-900 focus:outline-none focus:border-amber-500"
                />

                {/* Category Group Selector */}
                <div className="flex items-center gap-1">
                  {STATUS_GROUPS.map((grp) => (
                    <button
                      key={grp}
                      type="button"
                      onClick={() => setNewStatusGroup(grp)}
                      className={`flex-1 py-1 rounded-lg text-[10px] font-black border transition cursor-pointer ${
                        newStatusGroup === grp
                          ? 'bg-amber-100 border-amber-400 text-amber-950'
                          : 'bg-stone-50 border-stone-200 text-stone-500 hover:bg-stone-100'
                      }`}
                    >
                      {grp}
                    </button>
                  ))}
                </div>

                {/* Color Chips */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {STATUS_PALETTE.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewStatusColor(c)}
                      className={`w-4 h-4 rounded-full transition cursor-pointer shrink-0 ${
                        newStatusColor === c ? 'ring-2 ring-amber-500 scale-110' : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => setIsAddingNew(false)}
                    className="text-[10px] font-bold text-stone-500 hover:text-stone-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving || !newStatusName.trim()}
                    className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-black rounded-lg transition cursor-pointer disabled:opacity-50"
                  >
                    {isSaving ? 'Saving...' : `Add to ${newStatusGroup}`}
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setEditingStatusId(null);
                  setNewStatusGroup(primaryGroup);
                  setIsAddingNew(true);
                  setTimeout(updateCoords, 50);
                }}
                className="w-full py-1.5 px-2 bg-amber-50/80 hover:bg-amber-100/80 text-amber-900 border border-dashed border-amber-300 rounded-xl text-[11px] font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3 h-3 text-amber-700" />
                <span>+ Add New Status</span>
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div className={`relative inline-block ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={(e) => {
          if (disabled) return;
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        className={`inline-flex items-center gap-1.5 rounded-xl font-black tracking-tight transition select-none shadow-2xs hover:shadow-xs border ${
          disabled ? 'opacity-65 cursor-not-allowed pointer-events-none' : 'cursor-pointer'
        } ${size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs'}`}
        style={{
          backgroundColor: isNone ? '#f8f7f4' : `${activeSetting.color}15`,
          color: isNone ? '#78716c' : activeSetting.color,
          borderColor: isNone ? '#d6d3d1' : `${activeSetting.color}50`,
          borderStyle: isNone ? 'dashed' : 'solid',
        }}
      >
        <span
          className="w-2 h-2 rounded-full shrink-0 shadow-xs"
          style={{ backgroundColor: isNone ? '#a8a29e' : activeSetting.color }}
        />
        <span className="truncate max-w-[135px] font-bold">{isNone ? 'None' : activeSetting.name}</span>
        <ChevronDown className="w-3 h-3 opacity-70 ml-0.5 shrink-0" />
      </button>

      {isMounted && typeof document !== 'undefined' && createPortal(popoverContent, document.body)}
    </div>
  );
}
