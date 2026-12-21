'use client';

import React, { useState, useEffect } from 'react';
import { 
  Film, Plus, Trash2, Check, Sparkles, Camera, Video, BookOpen, Printer,
  Palette, Tag, AlertCircle, Save, RefreshCw, CheckCircle2, ChevronRight,
  Edit3, X
} from 'lucide-react';
import { 
  PostProductionSettingsData,
  PostProductionCategorySetting,
  PostProductionStatusSetting,
  PostProductionPreset,
  PostProductionPresetItem,
  StatusCategoryGroup,
  normalizePreset,
  normalizeStatusGroup,
  ensureGroupedStatuses,
  DEFAULT_POST_PRODUCTION_SETTINGS,
  fetchPostProductionSettings,
  savePostProductionSettings
} from '@/lib/post-production-settings';

interface PostProductionSettingsTabProps {
  workspaceId: string;
  onShowToast: (message: string) => void;
  hideWorkflowStatuses?: boolean;
}

const PRESET_COLORS = [
  '#f59e0b', // Amber / Gold
  '#0ea5e9', // Sky Blue
  '#a855f7', // Purple
  '#10b981', // Emerald
  '#f43f5e', // Rose / Red
  '#6366f1', // Indigo
  '#14b8a6', // Teal
  '#84cc16', // Lime
  '#ec4899', // Pink
  '#64748b', // Slate
];

export default function PostProductionSettingsTab({
  workspaceId,
  onShowToast,
  hideWorkflowStatuses = false,
}: PostProductionSettingsTabProps) {
  const [settings, setSettings] = useState<PostProductionSettingsData>(DEFAULT_POST_PRODUCTION_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Category & Preset form states
  const [activeCategoryTab, setActiveCategoryTab] = useState<string>('cat_photos');
  const [newPresetTitle, setNewPresetTitle] = useState('');
  const [newPresetSpecs, setNewPresetSpecs] = useState('');
  const [newPresetCategoryId, setNewPresetCategoryId] = useState<string>('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editCategoryName, setEditCategoryName] = useState('');

  // Preset editing state
  const [editingPresetKey, setEditingPresetKey] = useState<string | null>(null);
  const [editPresetTitle, setEditPresetTitle] = useState('');
  const [editPresetSpecs, setEditPresetSpecs] = useState('');

  // Status form states
  const [activeStatusGroupTab, setActiveStatusGroupTab] = useState<'ALL' | StatusCategoryGroup>('ALL');
  const [newStatusName, setNewStatusName] = useState('');
  const [newStatusColor, setNewStatusColor] = useState('#6366f1');
  const [newStatusGroup, setNewStatusGroup] = useState<StatusCategoryGroup>('Photos');
  const [isAddingStatus, setIsAddingStatus] = useState(false);

  // Status editing state
  const [editingStatusId, setEditingStatusId] = useState<string | null>(null);
  const [editStatusName, setEditStatusName] = useState('');
  const [editStatusColor, setEditStatusColor] = useState('');
  const [editStatusGroup, setEditStatusGroup] = useState<StatusCategoryGroup>('Photos');

  useEffect(() => {
    loadSettings();
  }, [workspaceId]);

  useEffect(() => {
    const handleLiveUpdate = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.settings) {
        setSettings({
          categories: detail.settings.categories || DEFAULT_POST_PRODUCTION_SETTINGS.categories,
          statuses: ensureGroupedStatuses(detail.settings.statuses),
        });
      }
    };
    window.addEventListener('post_production_settings_updated', handleLiveUpdate);
    return () => window.removeEventListener('post_production_settings_updated', handleLiveUpdate);
  }, []);

  const loadSettings = async () => {
    setLoading(true);
    try {
      const data = await fetchPostProductionSettings(workspaceId, true);
      setSettings({
        categories: data.categories,
        statuses: ensureGroupedStatuses(data.statuses),
      });
      if (data.categories.length > 0) {
        setActiveCategoryTab((prev) =>
          data.categories.some((c) => c.id === prev) ? prev : data.categories[0].id
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (
    updated: PostProductionSettingsData,
    newDeliverableSync?: { category: string; title: string; specs?: string }
  ) => {
    setSettings(updated);
    setSaving(true);
    try {
      await savePostProductionSettings(workspaceId, updated, newDeliverableSync);
      onShowToast('Post-Production settings saved to Supabase & synced!');
    } finally {
      setSaving(false);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // CATEGORIES & PRESETS HANDLERS
  // ─────────────────────────────────────────────────────────────
  const handleAddCategory = () => {
    const cleanName = newCategoryName.trim();
    if (!cleanName) return;

    const newCatId = 'cat_' + Date.now();
    const newCategory: PostProductionCategorySetting = {
      id: newCatId,
      name: cleanName,
      presets: [
        { title: 'Master Export', specs: 'Full Res' },
        { title: 'Client Review Draft', specs: '720p / Watermarked' },
      ],
    };

    const updated: PostProductionSettingsData = {
      ...settings,
      categories: [...settings.categories, newCategory],
    };

    handleSave(updated);
    setNewCategoryName('');
    setIsAddingCategory(false);
    setActiveCategoryTab(newCatId);
  };

  const handleStartEditCategory = (cat: PostProductionCategorySetting) => {
    setEditingCategoryId(cat.id);
    setEditCategoryName(cat.name);
  };

  const handleSaveEditCategory = (catId: string) => {
    const cleanName = editCategoryName.trim();
    if (!cleanName) return;
    const duplicate = settings.categories.find(
      (c) => c.id !== catId && c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicate) {
      alert(`Category "${duplicate.name}" already exists!`);
      return;
    }
    const updated: PostProductionSettingsData = {
      ...settings,
      categories: settings.categories.map((c) =>
        c.id === catId ? { ...c, name: cleanName } : c
      ),
    };
    handleSave(updated);
    setEditingCategoryId(null);
    setEditCategoryName('');
  };

  const handleDeleteCategory = (catId: string) => {
    // Prevent deleting default 3 categories
    if (['cat_photos', 'cat_videos', 'cat_albums'].includes(catId)) {
      onShowToast('Default category cannot be deleted.');
      return;
    }

    const updated: PostProductionSettingsData = {
      ...settings,
      categories: settings.categories.filter(c => c.id !== catId),
    };

    handleSave(updated);
    if (activeCategoryTab === catId && updated.categories.length > 0) {
      setActiveCategoryTab(updated.categories[0].id);
    }
  };

  const handleAddPreset = (catId: string) => {
    const cleanTitle = newPresetTitle.trim();
    if (!cleanTitle) return;
    const cleanSpecs = newPresetSpecs.trim();
    const targetCatId = newPresetCategoryId || catId;

    const baseKeyOf = (raw: string) =>
      raw
        .trim()
        .replace(/\s*\([^)]*\d+[^)]*\)\s*$/i, '')
        .replace(/\s*[-–•:|]\s*\d+[\s\w+.-]*$/i, '')
        .replace(/\s+\d+\+?\s*(?:photos?|pics?|pictures?|images?|edited|raw|reels?|videos?|films?|mins?|minutes?|hours?|hrs?|pages?|sheets?|frames?|albums?|prints?|copies)?\s*$/i, '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ') || raw.trim().toLowerCase();

    const targetKey = baseKeyOf(cleanTitle);
    // Strict global base-title duplicate check across ALL categories (ignores count/specs!)
    for (const c of settings.categories) {
      const dup = c.presets.find((p) => baseKeyOf(normalizePreset(p).title) === targetKey);
      if (dup) {
        alert(`"${normalizePreset(dup).title}" already exists in "${c.name}"! Duplicate titles are not allowed even with different counts/specs.`);
        return;
      }
    }

    const newPreset: PostProductionPresetItem = {
      id: 'preset_' + Date.now(),
      title: cleanTitle,
      specs: cleanSpecs || undefined,
    };

    const updatedCategories = settings.categories.map(c => {
      if (c.id === targetCatId) {
        return {
          ...c,
          presets: [...c.presets, newPreset],
        };
      }
      return c;
    });

    if (targetCatId !== activeCategoryTab) {
      setActiveCategoryTab(targetCatId);
    }

    const updated: PostProductionSettingsData = {
      ...settings,
      categories: updatedCategories,
    };

    const targetCategoryObj = settings.categories.find(c => c.id === targetCatId);
    handleSave(updated, {
      category: targetCategoryObj?.name || 'Photos',
      title: cleanTitle,
      specs: cleanSpecs || undefined,
    });
    setNewPresetTitle('');
    setNewPresetSpecs('');
  };

  const handleDeletePreset = (catId: string, presetToRemove: PostProductionPreset) => {
    const targetNorm = normalizePreset(presetToRemove);
    const updatedCategories = settings.categories.map(c => {
      if (c.id === catId) {
        return {
          ...c,
          presets: c.presets.filter(p => {
            const norm = normalizePreset(p);
            if (targetNorm.id && norm.id) {
              return norm.id !== targetNorm.id;
            }
            return norm.title !== targetNorm.title;
          }),
        };
      }
      return c;
    });

    const updated: PostProductionSettingsData = {
      ...settings,
      categories: updatedCategories,
    };

    handleSave(updated);
  };

  const handleStartEditPreset = (preset: PostProductionPreset, index: number) => {
    const norm = normalizePreset(preset);
    const key = norm.id || `${norm.title}_${index}`;
    setEditingPresetKey(key);
    setEditPresetTitle(norm.title);
    setEditPresetSpecs(norm.specs || '');
  };

  const handleCancelEditPreset = () => {
    setEditingPresetKey(null);
    setEditPresetTitle('');
    setEditPresetSpecs('');
  };

  const handleSaveEditPreset = (catId: string, originalPreset: PostProductionPreset) => {
    const cleanTitle = editPresetTitle.trim();
    if (!cleanTitle) return;
    const cleanSpecs = editPresetSpecs.trim();

    const targetNorm = normalizePreset(originalPreset);
    const baseKeyOf = (raw: string) =>
      raw
        .trim()
        .replace(/\s*\([^)]*\d+[^)]*\)\s*$/i, '')
        .replace(/\s*[-–•:|]\s*\d+[\s\w+.-]*$/i, '')
        .replace(/\s+\d+\+?\s*(?:photos?|pics?|pictures?|images?|edited|raw|reels?|videos?|films?|mins?|minutes?|hours?|hrs?|pages?|sheets?|frames?|albums?|prints?|copies)?\s*$/i, '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ') || raw.trim().toLowerCase();

    const nextKey = baseKeyOf(cleanTitle);
    for (const c of settings.categories) {
      const dup = c.presets.find((p) => {
        const norm = normalizePreset(p);
        const isSelf =
          c.id === catId &&
          ((targetNorm.id && norm.id && norm.id === targetNorm.id) ||
            (!targetNorm.id && norm.title === targetNorm.title));
        if (isSelf) return false;
        return baseKeyOf(norm.title) === nextKey;
      });
      if (dup) {
        alert(`"${normalizePreset(dup).title}" already exists in "${c.name}"! Duplicate titles are not allowed even with different counts/specs.`);
        return;
      }
    }

    const updatedCategories = settings.categories.map(c => {
      if (c.id === catId) {
        return {
          ...c,
          presets: c.presets.map(p => {
            const norm = normalizePreset(p);
            const isMatch = (targetNorm.id && norm.id && norm.id === targetNorm.id) || (!targetNorm.id && norm.title === targetNorm.title);
            if (isMatch) {
              return {
                id: norm.id || 'preset_' + Date.now(),
                title: cleanTitle,
                specs: cleanSpecs || undefined,
                count: cleanSpecs || undefined,
              };
            }
            return p;
          }),
        };
      }
      return c;
    });

    const updated: PostProductionSettingsData = {
      ...settings,
      categories: updatedCategories,
    };

    handleSave(updated);
    handleCancelEditPreset();
  };

  // ─────────────────────────────────────────────────────────────
  // WORKFLOW STATUSES HANDLERS
  // ─────────────────────────────────────────────────────────────
  const handleAddStatus = () => {
    const clean = newStatusName.trim();
    if (!clean) return;

    const targetGroup: StatusCategoryGroup =
      activeStatusGroupTab !== 'ALL' ? activeStatusGroupTab : newStatusGroup;

    const newStatus: PostProductionStatusSetting = {
      id: `st_${targetGroup.toLowerCase().slice(0, 3)}_${Date.now()}`,
      name: clean,
      color: newStatusColor,
      group: targetGroup,
    };

    const updated: PostProductionSettingsData = {
      ...settings,
      statuses: [...ensureGroupedStatuses(settings.statuses), newStatus],
    };

    handleSave(updated);
    setNewStatusName('');
    setIsAddingStatus(false);
  };

  const handleDeleteStatus = (statusId: string) => {
    if (settings.statuses.length <= 1) {
      onShowToast('At least one status is required.');
      return;
    }

    const updated: PostProductionSettingsData = {
      ...settings,
      statuses: settings.statuses.filter(s => s.id !== statusId),
    };

    handleSave(updated);
  };

  const handleStartEditStatus = (status: PostProductionStatusSetting) => {
    setEditingStatusId(status.id);
    setEditStatusName(status.name);
    setEditStatusColor(status.color || '#6366f1');
    setEditStatusGroup(normalizeStatusGroup(status.group, status.name));
  };

  const handleCancelEditStatus = () => {
    setEditingStatusId(null);
    setEditStatusName('');
    setEditStatusColor('');
  };

  const handleSaveEditStatus = (statusId: string) => {
    const clean = editStatusName.trim();
    if (!clean) return;

    const updatedStatuses = settings.statuses.map(s => {
      if (s.id === statusId) {
        return {
          ...s,
          name: clean,
          color: editStatusColor || s.color,
          group: editStatusGroup,
        };
      }
      return s;
    });

    const updated: PostProductionSettingsData = {
      ...settings,
      statuses: updatedStatuses,
    };

    handleSave(updated);
    handleCancelEditStatus();
  };

  const handleUpdateStatusColor = (statusId: string, color: string) => {
    const updatedStatuses = settings.statuses.map(s => {
      if (s.id === statusId) {
        return { ...s, color };
      }
      return s;
    });

    const updated: PostProductionSettingsData = {
      ...settings,
      statuses: updatedStatuses,
    };

    handleSave(updated);
  };

  const currentCategory = settings.categories.find(c => c.id === activeCategoryTab) || settings.categories[0];

  const getCategoryIcon = (name: string) => {
    const n = name.toLowerCase();
    if (n.includes('photo')) return <Camera className="w-4 h-4 text-indigo-600" />;
    if (n.includes('video')) return <Video className="w-4 h-4 text-rose-600" />;
    if (n.includes('album')) return <BookOpen className="w-4 h-4 text-amber-600" />;
    return <Sparkles className="w-4 h-4 text-teal-600" />;
  };

  if (loading) {
    return (
      <div className="py-16 text-center text-zinc-500 space-y-3 bg-white rounded-2xl border border-amber-200/90 shadow-xs">
        <RefreshCw className="w-7 h-7 animate-spin mx-auto text-[#0F9D58]" />
        <p className="text-xs font-bold">Loading Post-Production settings...</p>
      </div>
    );
  }

  return (
    <div className="bg-white border border-amber-200/90 rounded-2xl p-6 shadow-xs space-y-8">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-amber-100 pb-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-800 flex items-center justify-center font-bold border border-amber-200">
            <Film className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-black text-amber-950">
              {hideWorkflowStatuses
                ? 'Deliverables Catalog (Categories & Presets)'
                : 'Post-Production Deliverables & Workflow Statuses'}
            </h2>
            <p className="text-xs font-medium text-zinc-500 mt-0.5">
              {hideWorkflowStatuses
                ? 'Add, rename, or delete categories and deliverables — synced live with Post-Production Settings.'
                : 'Manage preset deliverables for Photos, Videos & Albums, and customize studio workflow status stages.'}
            </p>
          </div>
        </div>

        {saving && (
          <div className="flex items-center gap-2 text-xs font-bold text-[#0F9D58] bg-emerald-50 px-3 py-1.5 rounded-xl border border-emerald-200">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>Saving changes...</span>
          </div>
        )}
      </div>

      {/* ─────────────────────────────────────────────────────────────
          SECTION 1: CATEGORIES & PRESET DELIVERABLES
      ───────────────────────────────────────────────────────────── */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <label className="text-xs font-black text-amber-950 uppercase tracking-wider block">
              1. Deliverable Categories &amp; Pre-configured Templates
            </label>
            <p className="text-xs text-zinc-500 mt-0.5">
              Select a category to customize the default deliverables that appear when adding deliverables on the Post-Production dashboard.
            </p>
          </div>

          {!isAddingCategory && (
            <button
              type="button"
              onClick={() => setIsAddingCategory(true)}
              className="px-3 py-1.5 text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Custom Category</span>
            </button>
          )}
        </div>

        {/* Add Category Input */}
        {isAddingCategory && (
          <div className="p-3.5 bg-[#FEFDF8] rounded-xl border border-amber-300 flex items-center gap-2 max-w-md shadow-xs">
            <input
              type="text"
              autoFocus
              placeholder="New Category Name (e.g. Reels & Social, Aerial / Drone)..."
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAddCategory();
                if (e.key === 'Escape') setIsAddingCategory(false);
              }}
              className="flex-1 px-3 py-1.5 text-xs bg-white border border-amber-200 rounded-lg text-amber-950 focus:outline-none focus:ring-1 focus:ring-amber-500"
            />
            <button
              type="button"
              onClick={handleAddCategory}
              disabled={!newCategoryName.trim()}
              className="px-3 py-1.5 text-xs font-bold bg-[#0F9D58] hover:bg-[#0B8043] disabled:opacity-50 text-white rounded-lg transition cursor-pointer"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => setIsAddingCategory(false)}
              className="text-xs text-zinc-500 hover:text-zinc-700 px-2"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Category Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {settings.categories.map((cat) => {
            const isActive = activeCategoryTab === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategoryTab(cat.id)}
                className={`px-4 py-2 text-xs font-bold rounded-xl border transition flex items-center gap-2 cursor-pointer shadow-2xs ${
                  isActive
                    ? 'bg-amber-100/90 border-amber-400 text-amber-950 font-black'
                    : 'bg-white hover:bg-amber-50/60 border-amber-200/90 text-zinc-700'
                }`}
              >
                {getCategoryIcon(cat.name)}
                <span>{cat.name}</span>
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-white/80 border border-amber-200 text-zinc-600 font-extrabold">
                  {cat.presets.length}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Category Deliverables Card */}
        {currentCategory && (
          <div className="p-4 bg-[#FAF8F5] rounded-2xl border border-amber-200/90 space-y-4 shadow-2xs">
            <div className="flex items-center justify-between gap-2 border-b border-amber-200/60 pb-3">
              {editingCategoryId === currentCategory.id ? (
                <div className="flex items-center gap-2 flex-1 max-w-md">
                  <input
                    type="text"
                    autoFocus
                    value={editCategoryName}
                    onChange={(e) => setEditCategoryName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveEditCategory(currentCategory.id);
                      if (e.key === 'Escape') {
                        setEditingCategoryId(null);
                        setEditCategoryName('');
                      }
                    }}
                    className="flex-1 px-2.5 py-1 text-xs font-bold bg-white border border-amber-300 rounded-lg text-amber-950 focus:outline-none focus:ring-1 focus:ring-amber-500"
                    placeholder="Category name"
                  />
                  <button
                    type="button"
                    onClick={() => handleSaveEditCategory(currentCategory.id)}
                    disabled={!editCategoryName.trim()}
                    className="px-2.5 py-1 text-xs font-bold bg-[#0F9D58] hover:bg-[#0B8043] disabled:opacity-50 text-white rounded-lg cursor-pointer"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingCategoryId(null);
                      setEditCategoryName('');
                    }}
                    className="px-2 py-1 text-xs font-bold text-zinc-600 hover:text-zinc-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  {getCategoryIcon(currentCategory.name)}
                  <span className="text-xs font-black text-amber-950">
                    {currentCategory.name} Deliverables ({currentCategory.presets.length} Presets)
                  </span>
                </div>
              )}

              {!['cat_photos', 'cat_videos', 'cat_albums'].includes(currentCategory.id) && editingCategoryId !== currentCategory.id && (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleStartEditCategory(currentCategory)}
                    className="text-xs text-amber-800 hover:text-amber-950 flex items-center gap-1 font-bold cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Rename</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(currentCategory.id)}
                    className="text-xs text-rose-600 hover:text-rose-700 flex items-center gap-1 font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Category</span>
                  </button>
                </div>
              )}
            </div>

            {/* Add Preset Input with Title + Specs / Count + Category Dropdown (Top Position) */}
            <div className="pb-3 border-b border-amber-200/60 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="text"
                placeholder={`Deliverable title (e.g. Edited Photos, 4K Master Film)...`}
                value={newPresetTitle}
                onChange={(e) => setNewPresetTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddPreset(currentCategory.id);
                }}
                className="flex-1 min-w-0 px-3.5 py-2 text-xs bg-white border border-amber-200 rounded-xl text-amber-950 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-amber-500 shadow-2xs"
              />
              <input
                type="text"
                placeholder="Specs / Count (e.g. 500 Photos)"
                value={newPresetSpecs}
                onChange={(e) => setNewPresetSpecs(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddPreset(currentCategory.id);
                }}
                className="w-full sm:w-44 px-3 py-2 text-xs bg-white border border-amber-200 rounded-xl text-amber-950 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-amber-500 shadow-2xs"
              />
              <select
                value={newPresetCategoryId || currentCategory.id}
                onChange={(e) => {
                  const chosen = e.target.value;
                  setNewPresetCategoryId(chosen);
                  setActiveCategoryTab(chosen);
                }}
                title="Select Category"
                className="w-full sm:w-36 px-3 py-2 text-xs font-bold bg-white border border-amber-200 rounded-xl text-amber-950 focus:outline-none focus:ring-1 focus:ring-amber-500 shadow-2xs cursor-pointer"
              >
                {settings.categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => handleAddPreset(currentCategory.id)}
                disabled={!newPresetTitle.trim()}
                className="px-4 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl shadow-xs transition cursor-pointer flex items-center justify-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Deliverable</span>
              </button>
            </div>

            {/* Presets Vertical List */}
            <div className="space-y-2">
              {currentCategory.presets.length === 0 ? (
                <div className="text-center py-6 text-xs text-zinc-400 font-medium bg-white rounded-xl border border-dashed border-amber-200">
                  No deliverables added to this category yet. Add one above.
                </div>
              ) : (
                currentCategory.presets.map((preset, pIdx) => {
                  const norm = normalizePreset(preset);
                  const key = norm.id || `${norm.title}_${pIdx}`;
                  const isEditing = editingPresetKey === key;

                  if (isEditing) {
                    return (
                      <div 
                        key={key} 
                        className="p-3 bg-white rounded-xl border-2 border-amber-400 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                      >
                        <input
                          type="text"
                          autoFocus
                          value={editPresetTitle}
                          onChange={(e) => setEditPresetTitle(e.target.value)}
                          placeholder="Deliverable title"
                          className="flex-1 px-3 py-1.5 text-xs bg-[#FEFDF8] border border-amber-200 rounded-lg text-amber-950 font-bold focus:outline-none focus:ring-1 focus:ring-amber-500"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEditPreset(currentCategory.id, preset);
                            if (e.key === 'Escape') handleCancelEditPreset();
                          }}
                        />
                        <input
                          type="text"
                          value={editPresetSpecs}
                          onChange={(e) => setEditPresetSpecs(e.target.value)}
                          placeholder="Space / Count (e.g. 500 Photos, 25 Mins)"
                          className="w-full sm:w-56 px-3 py-1.5 text-xs bg-[#FEFDF8] border border-amber-200 rounded-lg text-amber-950 focus:outline-none focus:ring-1 focus:ring-amber-500"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEditPreset(currentCategory.id, preset);
                            if (e.key === 'Escape') handleCancelEditPreset();
                          }}
                        />
                        <div className="flex items-center gap-1.5 shrink-0 justify-end">
                          <button
                            type="button"
                            onClick={() => handleSaveEditPreset(currentCategory.id, preset)}
                            disabled={!editPresetTitle.trim()}
                            className="px-3 py-1.5 text-xs font-bold bg-[#0F9D58] hover:bg-[#0B8043] disabled:opacity-50 text-white rounded-lg transition flex items-center gap-1 cursor-pointer"
                            title="Save changes"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleCancelEditPreset}
                            className="px-2.5 py-1.5 text-xs font-bold text-zinc-600 hover:text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={key}
                      className="p-3 bg-white rounded-xl border border-amber-200/90 hover:border-amber-400 transition-all flex items-center justify-between gap-3 shadow-2xs group"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-6 h-6 rounded-lg bg-amber-50 text-amber-800 flex items-center justify-center font-bold shrink-0 border border-amber-200/60 text-[11px]">
                          {pIdx + 1}
                        </div>
                        <span className="text-xs font-black text-amber-950 truncate">
                          {norm.title}
                        </span>
                        {norm.specs ? (
                          <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold bg-amber-50 text-amber-900 border border-amber-200/90 shrink-0">
                            {norm.specs}
                          </span>
                        ) : (
                          <span className="text-[10px] text-zinc-400 italic shrink-0">
                            No space/count set
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleStartEditPreset(preset, pIdx)}
                          className="p-1.5 text-zinc-500 hover:text-amber-800 hover:bg-amber-50 rounded-lg transition cursor-pointer"
                          title={`Edit "${norm.title}"`}
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePreset(currentCategory.id, preset)}
                          className="p-1.5 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                          title={`Delete "${norm.title}"`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* ─────────────────────────────────────────────────────────────
          SECTION 2: WORKFLOW PIPELINE STATUSES (GROUPED BY PHOTOS / VIDEOS / ALBUMS)
      ───────────────────────────────────────────────────────────── */}
      {!hideWorkflowStatuses && (
      <div className="space-y-4 pt-4 border-t border-amber-100">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <label className="text-xs font-black text-amber-950 uppercase tracking-wider block">
              2. Category-Grouped Workflow Statuses (Photos · Videos · Albums · Printing)
            </label>
            <p className="text-xs text-zinc-500 mt-0.5">
              Customize unlimited workflow status stages for Photos, Videos, Albums, and Printing. Synced live with Post-Production cards in Supabase.
            </p>
          </div>

          {!isAddingStatus && (
            <button
              type="button"
              onClick={() => {
                if (activeStatusGroupTab !== 'ALL') {
                  setNewStatusGroup(activeStatusGroupTab);
                }
                setIsAddingStatus(true);
              }}
              className="px-3 py-1.5 text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-2xs shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Custom Status</span>
            </button>
          )}
        </div>

        {/* Status Category Group Filter Tabs */}
        <div className="flex items-center gap-2 flex-wrap">
          {(['ALL', 'Photos', 'Videos', 'Albums', 'Printing'] as const).map((tab) => {
            const isSelected = activeStatusGroupTab === tab;
            const count =
              tab === 'ALL'
                ? settings.statuses.length
                : settings.statuses.filter((s) => normalizeStatusGroup(s.group, s.name) === tab).length;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setActiveStatusGroupTab(tab);
                  if (tab !== 'ALL') setNewStatusGroup(tab);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 cursor-pointer ${
                  isSelected
                    ? 'bg-amber-100/90 border-amber-400 text-amber-950 shadow-2xs'
                    : 'bg-[#FAF8F5] border-amber-200/70 text-zinc-600 hover:bg-amber-50/50'
                }`}
              >
                {tab === 'Photos' && <Camera className="w-3.5 h-3.5 text-indigo-600" />}
                {tab === 'Videos' && <Video className="w-3.5 h-3.5 text-rose-600" />}
                {tab === 'Albums' && <BookOpen className="w-3.5 h-3.5 text-amber-700" />}
                {tab === 'Printing' && <Printer className="w-3.5 h-3.5 text-purple-600" />}
                <span>{tab === 'ALL' ? 'All Groups' : `${tab} Statuses`}</span>
                <span className="px-1.5 py-0.2 rounded-full bg-white border border-amber-200/70 text-[10px] font-black text-amber-900">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Add Status Form */}
        {isAddingStatus && (
          <div className="p-4 bg-[#FEFDF8] rounded-2xl border border-amber-300 space-y-3 shadow-sm max-w-xl">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-amber-950">Add New Status Stage</span>
              <button
                type="button"
                onClick={() => setIsAddingStatus(false)}
                className="text-xs text-zinc-500 hover:text-zinc-700 cursor-pointer"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['Photos', 'Videos', 'Albums', 'Printing'] as StatusCategoryGroup[]).map((grp) => {
                const selectedGrp = activeStatusGroupTab !== 'ALL' ? activeStatusGroupTab : newStatusGroup;
                return (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => {
                      if (activeStatusGroupTab !== 'ALL') setActiveStatusGroupTab(grp);
                      setNewStatusGroup(grp);
                    }}
                    className={`py-1.5 px-2.5 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition cursor-pointer ${
                      selectedGrp === grp
                        ? 'bg-amber-100 border-amber-400 text-amber-950 font-black'
                        : 'bg-white border-amber-200/70 text-zinc-600 hover:bg-amber-50'
                    }`}
                  >
                    {grp === 'Photos' && <Camera className="w-3.5 h-3.5 text-indigo-600" />}
                    {grp === 'Videos' && <Video className="w-3.5 h-3.5 text-rose-600" />}
                    {grp === 'Albums' && <BookOpen className="w-3.5 h-3.5 text-amber-700" />}
                    {grp === 'Printing' && <Printer className="w-3.5 h-3.5 text-purple-600" />}
                    <span>{grp} Status</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                autoFocus
                placeholder="Status Name (e.g. Color Grading, Sheet Designing, Sent for Printing)..."
                value={newStatusName}
                onChange={(e) => setNewStatusName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddStatus();
                }}
                className="flex-1 px-3 py-1.5 text-xs bg-white border border-amber-200 rounded-lg text-amber-950 focus:outline-none focus:ring-1 focus:ring-amber-500"
              />
            </div>

            {/* Color Picker */}
            <div className="space-y-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500">Pick Status Color:</span>
              <div className="flex items-center gap-2 flex-wrap">
                {PRESET_COLORS.map((col) => (
                  <button
                    key={col}
                    type="button"
                    onClick={() => setNewStatusColor(col)}
                    className={`w-6 h-6 rounded-full cursor-pointer transition flex items-center justify-center ${
                      newStatusColor === col ? 'ring-2 ring-amber-950 ring-offset-2 scale-110' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: col }}
                  >
                    {newStatusColor === col && <Check className="w-3 h-3 text-white" />}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleAddStatus}
                disabled={!newStatusName.trim()}
                className="px-4 py-1.5 text-xs font-bold bg-[#0F9D58] hover:bg-[#0B8043] disabled:opacity-50 text-white rounded-lg shadow-xs cursor-pointer"
              >
                Save Status
              </button>
            </div>
          </div>
        )}

        {/* Existing Statuses Grouped by Photos / Videos / Albums */}
        <div className="space-y-5">
          {(['Photos', 'Videos', 'Albums', 'Printing'] as StatusCategoryGroup[])
            .filter((grp) => activeStatusGroupTab === 'ALL' || activeStatusGroupTab === grp)
            .map((grp) => {
              const groupList = settings.statuses.filter(
                (st) => normalizeStatusGroup(st.group, st.name) === grp
              );
              const headerTheme =
                grp === 'Photos'
                  ? 'bg-[#F4F7FF] border-[#DCE6FA] text-indigo-950'
                  : grp === 'Videos'
                  ? 'bg-[#FFF5F7] border-[#FADCE1] text-rose-950'
                  : grp === 'Printing'
                  ? 'bg-[#F8F4FF] border-[#E4D8FC] text-purple-950'
                  : 'bg-[#FEF9EE] border-[#F5E2B8] text-amber-950';

              return (
                <div key={grp} className="space-y-2">
                  <div
                    className={`px-3.5 py-2 rounded-xl border flex items-center justify-between ${headerTheme}`}
                  >
                    <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider">
                      {grp === 'Photos' && <Camera className="w-4 h-4 text-indigo-600" />}
                      {grp === 'Videos' && <Video className="w-4 h-4 text-rose-600" />}
                      {grp === 'Albums' && <BookOpen className="w-4 h-4 text-amber-700" />}
                      {grp === 'Printing' && <Printer className="w-4 h-4 text-purple-600" />}
                      <span>{grp} Statuses</span>
                      <span className="px-2 py-0.5 rounded-full bg-white/90 text-[10px] font-extrabold border border-black/5">
                        {groupList.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setNewStatusGroup(grp);
                        setIsAddingStatus(true);
                      }}
                      className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-white/90 hover:bg-white border border-black/10 transition flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add {grp} Status</span>
                    </button>
                  </div>

                  {groupList.length === 0 ? (
                    <div className="p-3 rounded-xl border border-dashed border-amber-200 text-xs text-zinc-400 italic">
                      No custom statuses in {grp} yet.
                    </div>
                  ) : (
                    groupList.map((st, sIdx) => {
                      const isEditing = editingStatusId === st.id;

                      if (isEditing) {
                        return (
                          <div key={st.id} className="p-3.5 bg-white rounded-xl border-2 border-amber-400 shadow-sm space-y-3">
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                              <input
                                type="text"
                                autoFocus
                                value={editStatusName}
                                onChange={(e) => setEditStatusName(e.target.value)}
                                placeholder="Status Name"
                                className="flex-1 px-3 py-1.5 text-xs bg-[#FEFDF8] border border-amber-200 rounded-lg text-amber-950 font-bold focus:outline-none focus:ring-1 focus:ring-amber-500"
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveEditStatus(st.id);
                                  if (e.key === 'Escape') handleCancelEditStatus();
                                }}
                              />
                              <select
                                value={editStatusGroup}
                                onChange={(e) => setEditStatusGroup(e.target.value as StatusCategoryGroup)}
                                className="px-2.5 py-1.5 text-xs font-bold bg-[#FEFDF8] border border-amber-200 rounded-lg text-amber-950"
                              >
                                <option value="Photos">Photos Group</option>
                                <option value="Videos">Videos Group</option>
                                <option value="Albums">Albums Group</option>
                                <option value="Printing">Printing Group</option>
                              </select>
                              <div className="flex items-center gap-1.5 justify-end">
                                <button
                                  type="button"
                                  onClick={() => handleSaveEditStatus(st.id)}
                                  disabled={!editStatusName.trim()}
                                  className="px-3 py-1.5 text-xs font-bold bg-[#0F9D58] hover:bg-[#0B8043] disabled:opacity-50 text-white rounded-lg transition flex items-center gap-1 cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Save</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={handleCancelEditStatus}
                                  className="px-2.5 py-1.5 text-xs font-bold text-zinc-600 hover:text-zinc-800 bg-zinc-100 hover:bg-zinc-200 rounded-lg transition cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>

                            {/* Color Picker Swatches */}
                            <div className="flex items-center gap-2 pt-1 border-t border-amber-100">
                              <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500">Color:</span>
                              <div className="flex items-center gap-2 flex-wrap">
                                {PRESET_COLORS.map((col) => (
                                  <button
                                    key={col}
                                    type="button"
                                    onClick={() => setEditStatusColor(col)}
                                    className={`w-5 h-5 rounded-full cursor-pointer transition flex items-center justify-center ${
                                      editStatusColor === col ? 'ring-2 ring-amber-950 ring-offset-1 scale-110' : 'hover:scale-105'
                                    }`}
                                    style={{ backgroundColor: col }}
                                  >
                                    {editStatusColor === col && <Check className="w-3 h-3 text-white" />}
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={st.id}
                          className="p-3 bg-[#FAF8F5] rounded-xl border border-amber-200/90 hover:border-amber-400 transition-all flex items-center justify-between gap-3 shadow-2xs group"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-6 h-6 rounded-lg bg-amber-50 text-amber-800 flex items-center justify-center font-bold shrink-0 border border-amber-200/60 text-[11px]">
                              {sIdx + 1}
                            </div>
                            <span
                              className="w-3.5 h-3.5 rounded-full shrink-0 shadow-2xs ring-1 ring-black/10"
                              style={{ backgroundColor: st.color }}
                            />
                            <span className="text-xs font-black text-amber-950 truncate">
                              {st.name}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleStartEditStatus(st)}
                              className="p-1.5 text-zinc-500 hover:text-amber-800 hover:bg-amber-100/60 rounded-lg transition cursor-pointer"
                              title={`Edit "${st.name}"`}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteStatus(st.id)}
                              className="p-1.5 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                              title={`Delete status "${st.name}"`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
      </div>
      )}
    </div>
  );
}
