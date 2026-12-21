'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Camera, Video, BookOpen, Plus, Sparkles, Trash2, X, CheckSquare, Square, Check, Search, ChevronDown
} from 'lucide-react';
import DeliverableRowItem from './DeliverableRowItem';
import PostProductionConfirmModal from './PostProductionConfirmModal';
import {
  fetchPostProductionSettings,
  getCachedPostProductionSettings,
  DEFAULT_POST_PRODUCTION_CATEGORIES,
  normalizePreset,
  syncCustomDeliverableToStudioCatalog,
} from '@/lib/post-production-settings';

export interface DeliverableDriveLink {
  id: string;
  url: string;
  title?: string;
  label?: string;
}

export interface DeliverableCommentItem {
  id: string;
  author_name: string;
  comment_text: string;
  created_at: string;
  is_edited?: boolean;
  user_id?: string;
  reminder_at?: string;
  reminder_for?: string;
  reminder_done?: boolean;
  reminder_done_at?: string;
}

export interface PostProductionDeliverable {
  id: string;
  project_id?: string;
  segment: string;
  category: string;
  custom_category_name?: string;
  title: string;
  specs?: string | null;
  count?: string | null;
  status: 'Upcoming' | 'In Progress' | 'Under Review' | 'Done' | string;
  assigned_member_id?: string | null;
  assigned_to?: string | null;
  due_date?: string | null;
  deadline?: string | null;
  notes?: string | null;
  agreed_amount?: number | null;
  paid_amount?: number | null;
  balance_amount?: number | null;
  payment_status?: string | null;
  drive_link?: string | null;
  drive_links?: DeliverableDriveLink[];
  comments?: DeliverableCommentItem[];
  comments_count?: number;
  is_custom?: boolean;
  is_hidden?: boolean;
  segment_order?: number;
  created_at?: string;
  // Dual workflow for Albums: Designing & Printing
  designer_id?: string | null;
  designer_name?: string | null;
  designer_due_date?: string | null;
  designer_status?: string | null;
  designer_agreed_amount?: number | null;
  designer_paid_amount?: number | null;
  designer_balance_amount?: number | null;

  printer_id?: string | null;
  printer_name?: string | null;
  printing_due_date?: string | null;
  printing_deadline?: string | null;
  printing_status?: string | null;
  printing_agreed_amount?: number | null;
  printing_paid_amount?: number | null;
  printing_balance_amount?: number | null;
}

interface DeliverableCategorySectionProps {
  segment: string;
  category: string;
  items: PostProductionDeliverable[];
  teamMembers: { id: string; name: string; role?: string; default_daily_rate?: number; daily_rate?: number; email?: string }[];
  clientName?: string;
  workspaceId?: string;
  canManage?: boolean;
  isAllView?: boolean;
  isAssignedView?: boolean;
  isReadOnly?: boolean;
  currentUser?: any;
  highlightedDeliverableIds?: Set<string>;
  hasActiveDeliverableFilter?: boolean;
  onAddItem: (segment: string, category: string, title: string, specs?: string) => void;
  onAddMultipleItems?: (items: Partial<PostProductionDeliverable>[]) => void;
  onUpdateItem: (itemId: string, field: keyof PostProductionDeliverable, value: any) => void;
  onUpdateItemFields?: (itemId: string, fields: Partial<PostProductionDeliverable>) => void;
  onDeleteItem: (itemId: string) => void;
  onOpenComments: (itemId: string, title: string) => void;
  onOpenDrive?: (itemId: string, currentLink: string) => void;
  onRemoveCategory?: (segment: string, category: string) => void;
}

export default function DeliverableCategorySection({
  segment,
  category,
  items,
  teamMembers,
  clientName,
  workspaceId,
  canManage: propCanManage,
  isAllView = false,
  isAssignedView = false,
  isReadOnly = false,
  currentUser,
  highlightedDeliverableIds,
  hasActiveDeliverableFilter = false,
  onAddItem,
  onAddMultipleItems,
  onUpdateItem,
  onUpdateItemFields,
  onDeleteItem,
  onOpenComments,
  onOpenDrive,
  onRemoveCategory,
}: DeliverableCategorySectionProps) {
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customSpecs, setCustomSpecs] = useState('');
  const [showCustomInlineForm, setShowCustomInlineForm] = useState(false);
  const canManage = propCanManage !== undefined ? propCanManage : !isReadOnly;
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPresets, setSelectedPresets] = useState<Set<string>>(new Set());
  const [presetSpecs, setPresetSpecs] = useState<Record<string, string>>({});
  const [showDeleteCatConfirm, setShowDeleteCatConfirm] = useState(false);

  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Provide all team members to UnifiedTeamAssignDropdown so it cleanly categorizes
  // and displays all In-House staff, Freelancers, and Vendors under their designated sections.
  const filteredTeamMembers = useMemo(() => {
    return (teamMembers || []).filter(Boolean);
  }, [teamMembers]);

  // Auto-focus search input when opening dropdown
  useEffect(() => {
    if (isAddingItem) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
    }
  }, [isAddingItem]);

  // Click outside & Escape key listener to cleanly close dropdown
  useEffect(() => {
    if (!isAddingItem) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsAddingItem(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddingItem(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAddingItem]);

  // Category Presets from settings: { title: string; defaultSpecs: string }
  // Loaded synchronously from in-memory cache (0ms)
  const [categoryPresets, setCategoryPresets] = useState<{ title: string; defaultSpecs: string }[]>(() => {
    const catLower = String(category || '').toLowerCase();
    const cached = getCachedPostProductionSettings(workspaceId);
    const match = cached.categories?.find(c => String(c?.name || '').toLowerCase() === catLower);
    if (match && match.presets.length > 0) {
      return match.presets.map(p => {
        const n = normalizePreset(p);
        return { title: n.title, defaultSpecs: n.specs };
      });
    }
    const defMatch = DEFAULT_POST_PRODUCTION_CATEGORIES.find(c => String(c?.name || '').toLowerCase() === catLower);
    const rawPresets = defMatch?.presets || [{ title: 'Standard Deliverable', specs: '' }, { title: 'Final Master Export', specs: '' }];
    return rawPresets.map(p => {
      const n = normalizePreset(p);
      return { title: n.title, defaultSpecs: n.specs };
    });
  });

  const applySettings = (settings: any) => {
    if (!settings || !Array.isArray(settings.categories)) return;
    const catLower = String(category || '').toLowerCase();
    const match = settings.categories.find((c: any) => String(c?.name || '').toLowerCase() === catLower);
    if (match && Array.isArray(match.presets) && match.presets.length > 0) {
      const normalized = match.presets.map((p: any) => {
        const n = normalizePreset(p);
        return { title: n.title, defaultSpecs: n.specs };
      });
      setCategoryPresets(normalized);
      const defaults: Record<string, string> = {};
      normalized.forEach((item: { title: string; defaultSpecs: string }) => {
        if (item.defaultSpecs) defaults[item.title] = item.defaultSpecs;
      });
      setPresetSpecs(prev => ({ ...defaults, ...prev }));
    } else {
      const defMatch = DEFAULT_POST_PRODUCTION_CATEGORIES.find(c => String(c?.name || '').toLowerCase() === catLower);
      const rawPresets = defMatch?.presets || [{ title: 'Standard Deliverable', specs: '' }, { title: 'Final Master Export', specs: '' }];
      const normalized = rawPresets.map(p => {
        const n = normalizePreset(p);
        return { title: n.title, defaultSpecs: n.specs };
      });
      setCategoryPresets(normalized);
    }
  };

  const loadCategorySettings = () => {
    fetchPostProductionSettings(workspaceId).then(applySettings).catch(() => {});
  };

  useEffect(() => {
    loadCategorySettings();
    const handleSettingsUpdated = (e: Event) => {
      const detailSettings = (e as CustomEvent)?.detail?.settings;
      if (detailSettings) {
        applySettings(detailSettings);
      } else {
        loadCategorySettings();
      }
    };
    window.addEventListener('post_production_settings_updated', handleSettingsUpdated);
    return () => {
      window.removeEventListener('post_production_settings_updated', handleSettingsUpdated);
    };
  }, [category, workspaceId]);

  useEffect(() => {
    if (isAddingItem) {
      loadCategorySettings();
    }
  }, [isAddingItem]);

  // Filtered Presets based on live search query
  const filteredPresets = useMemo(() => {
    if (!searchQuery.trim()) return categoryPresets;
    const q = searchQuery.toLowerCase().trim();
    return categoryPresets.filter(p => 
      p.title.toLowerCase().includes(q) || 
      (p.defaultSpecs && p.defaultSpecs.toLowerCase().includes(q))
    );
  }, [categoryPresets, searchQuery]);

  const isAllFilteredSelected = filteredPresets.length > 0 && filteredPresets.every(p => selectedPresets.has(p.title));

  const handleToggleSelectAll = () => {
    setSelectedPresets(prev => {
      const next = new Set(prev);
      if (isAllFilteredSelected) {
        filteredPresets.forEach(p => next.delete(p.title));
      } else {
        filteredPresets.forEach(p => {
          next.add(p.title);
          if (p.defaultSpecs && !presetSpecs[p.title]) {
            setPresetSpecs(s => ({ ...s, [p.title]: p.defaultSpecs }));
          }
        });
      }
      return next;
    });
  };

  // Category Theme Icons, Light Pastel Category Backgrounds & Bold Heading Styles (R5)
  const config = useMemo(() => {
    switch (category) {
      case 'Photos':
        return {
          icon: <Camera className="w-4 h-4 stroke-[2.5] text-indigo-600 dark:text-indigo-400" />,
          title: 'Photos Deliverables',
          badge: 'Stills, Color Grading & Retouching',
          containerBg: 'bg-[#F2F6FF] dark:bg-[#131722]',
          containerBorder: 'border-[#D6E3FC] dark:border-indigo-900/50',
          headerText: 'text-indigo-950 dark:text-indigo-100',
          countBadge: 'bg-white/90 text-indigo-800 border-indigo-200 dark:bg-indigo-950 dark:text-indigo-200 dark:border-indigo-800',
          accent: 'border-indigo-300/90 bg-indigo-100/90 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
        };
      case 'Videos':
        return {
          icon: <Video className="w-4 h-4 stroke-[2.5] text-rose-600 dark:text-rose-400" />,
          title: 'Videos Deliverables',
          badge: 'Teasers, Highlight Films & Reels',
          containerBg: 'bg-[#FFF3F5] dark:bg-[#201416]',
          containerBorder: 'border-[#FAD2DA] dark:border-rose-900/50',
          headerText: 'text-rose-950 dark:text-rose-100',
          countBadge: 'bg-white/90 text-rose-800 border-rose-200 dark:bg-rose-950 dark:text-rose-200 dark:border-rose-800',
          accent: 'border-rose-300/90 bg-rose-100/90 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
        };
      case 'Albums':
        return {
          icon: <BookOpen className="w-4 h-4 stroke-[2.5] text-amber-700 dark:text-amber-400" />,
          title: 'Albums Deliverables',
          badge: 'Photobooks, Designing & Printing',
          containerBg: 'bg-[#FEF8EC] dark:bg-[#1F1912]',
          containerBorder: 'border-[#F5DFB0] dark:border-amber-900/50',
          headerText: 'text-amber-950 dark:text-amber-100',
          countBadge: 'bg-white/90 text-amber-900 border-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800',
          accent: 'border-amber-300/90 bg-amber-100/90 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
        };
      default:
        return {
          icon: <Sparkles className="w-4 h-4 stroke-[2.5] text-emerald-600 dark:text-emerald-400" />,
          title: `${category} Deliverables`,
          badge: 'Custom Category Deliverables',
          containerBg: 'bg-[#F1FAF5] dark:bg-[#121E18]',
          containerBorder: 'border-[#CBEAD9] dark:border-emerald-900/50',
          headerText: 'text-emerald-950 dark:text-emerald-100',
          countBadge: 'bg-white/90 text-emerald-800 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:border-emerald-800',
          accent: 'border-emerald-300/90 bg-emerald-100/90 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
        };
    }
  }, [category]);

  const togglePresetSelection = (preset: string) => {
    setSelectedPresets(prev => {
      const next = new Set(prev);
      if (next.has(preset)) {
        next.delete(preset);
      } else {
        next.add(preset);
        const match = categoryPresets.find(p => p.title === preset);
        if (match?.defaultSpecs && !presetSpecs[preset]) {
          setPresetSpecs(s => ({ ...s, [preset]: match.defaultSpecs }));
        }
      }
      return next;
    });
  };

  const handlePresetSpecChange = (preset: string, val: string) => {
    setPresetSpecs(prev => ({ ...prev, [preset]: val }));
    if (val.trim()) {
      setSelectedPresets(prev => new Set(prev).add(preset));
    }
  };

  const handleQuickAddCustom = () => {
    const cleanTitle = customTitle.trim();
    if (!cleanTitle) return;
    const cleanSpec = customSpecs.trim() || undefined;
    onAddItem(segment, category, cleanTitle, cleanSpec);
    setCategoryPresets((prev) => {
      if (prev.some((p) => p.title.toLowerCase() === cleanTitle.toLowerCase())) return prev;
      return [...prev, { title: cleanTitle, defaultSpecs: cleanSpec || '' }];
    });
    syncCustomDeliverableToStudioCatalog({
      workspaceId: workspaceId || undefined,
      category,
      title: cleanTitle,
      specs: cleanSpec,
    }).catch((err) => {
      console.warn('[DeliverableCategorySection] Custom deliverable sync failed:', err);
    });
    setCustomTitle('');
    setCustomSpecs('');
    setShowCustomInlineForm(false);
  };

  const handleBatchAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const existingKeys = new Set(
      items.map((d) => (d.title || '').trim().toLowerCase()).filter(Boolean)
    );
    const batch: Partial<PostProductionDeliverable>[] = [];

    selectedPresets.forEach(preset => {
      const cleanTitle = (preset || '').trim();
      const key = cleanTitle.toLowerCase();
      if (!cleanTitle || existingKeys.has(key)) return;
      existingKeys.add(key);

      const match = categoryPresets.find(p => p.title === preset);
      const spec = (presetSpecs[preset] !== undefined ? presetSpecs[preset] : match?.defaultSpecs || '').trim() || undefined;
      batch.push({ segment, category, title: cleanTitle, specs: spec });
    });

    if (customTitle.trim()) {
      const cleanCustom = customTitle.trim();
      const cleanSpec = customSpecs.trim() || undefined;
      const customKey = cleanCustom.toLowerCase();
      if (!existingKeys.has(customKey)) {
        existingKeys.add(customKey);
        batch.push({ segment, category, title: cleanCustom, specs: cleanSpec });
      }
      syncCustomDeliverableToStudioCatalog({
        workspaceId: workspaceId || undefined,
        category,
        title: cleanCustom,
        specs: cleanSpec,
      }).catch((err) => {
        console.warn('[DeliverableCategorySection] Custom deliverable sync failed:', err);
      });
    }

    if (batch.length > 0) {
      if (onAddMultipleItems) {
        onAddMultipleItems(batch);
      } else {
        batch.forEach((b) => onAddItem(segment, category, b.title || '', b.specs || undefined));
      }
    }

    setSelectedPresets(new Set());
    setPresetSpecs({});
    setCustomTitle('');
    setCustomSpecs('');
    setShowCustomInlineForm(false);
    setSearchQuery('');
    setIsAddingItem(false);
  };

  const totalToAddCount = selectedPresets.size + (customTitle.trim() ? 1 : 0);

  // If this member has assigned-only access and there are no assigned deliverables in this category, hide it completely
  if (isAssignedView && items.length === 0) {
    return null;
  }

  return (
    <div className={`w-full space-y-3 rounded-2xl border p-3.5 transition-colors ${config.containerBg} ${config.containerBorder}`}>
      {/* ── Bold Display Category Header (Distinct from Inner Editorial Serif Deliverables) ── */}
      <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-black/5 dark:border-stone-800/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 shadow-2xs ${config.accent}`}>
            {config.icon}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className={`font-sans text-[14px] font-black uppercase tracking-wider ${config.headerText}`}>
                {config.title}
              </h4>
              <span className={`text-[11px] font-extrabold px-2 py-0.5 rounded-full border tabular-nums ${config.countBadge}`}>
                {items.length}
              </span>
            </div>
          </div>
        </div>

        {/* Header Action Buttons & 3D Creamy Multi-Select Dropdown Popover */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Add Deliverable Dropdown Trigger & Popover */}
          {canManage && (
            <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => {
                setIsAddingItem(prev => !prev);
                if (isAddingItem) {
                  setSearchQuery('');
                }
              }}
              className="h-8 px-3 text-xs font-bold text-amber-900 dark:text-amber-200 bg-gradient-to-b from-[#FFFBF0] to-[#FDF3D6] dark:from-amber-950/60 dark:to-amber-950/40 hover:brightness-95 border border-[#F1DC9E] dark:border-amber-700 rounded-xl transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Add Deliverable</span>
              <span className="sm:hidden">Add</span>
              <ChevronDown className={`w-3 h-3 text-amber-700 dark:text-amber-400 transition-transform duration-200 ${isAddingItem ? 'rotate-180' : ''}`} />
            </button>

            {/* ── 3D Creamy Multi-Select Dropdown Popover ── */}
            {isAddingItem && (
              <form 
                onSubmit={handleBatchAdd}
                className="absolute right-0 top-full mt-2 w-[calc(100vw-2.5rem)] sm:w-[460px] max-w-[460px] bg-[#FFFDF9] dark:bg-[#1C1A17] rounded-2xl border border-[#EAE5DA] dark:border-stone-700 border-t-2 border-t-amber-400 dark:border-t-amber-500 shadow-[0_20px_50px_rgba(0,0,0,0.18)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.6)] z-50 flex flex-col font-sans overflow-hidden animate-in fade-in zoom-in-95 duration-150"
                onClick={(e) => e.stopPropagation()}
              >
                {/* 1. Header with icon, category, segment name & close button */}
                <div className="p-3.5 border-b border-[#EAE5DA] dark:border-stone-800 bg-gradient-to-r from-amber-50/80 via-[#FFFDF9] to-amber-50/50 dark:from-stone-900 dark:via-[#1C1A17] dark:to-stone-900 flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-lg bg-amber-100/80 dark:bg-amber-950/80 border border-amber-300/80 dark:border-amber-700/80 shadow-2xs">
                      <Sparkles className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    </div>
                    <div>
                      <span className="text-xs font-black text-amber-950 dark:text-amber-200 uppercase tracking-wider block">
                        Add {category} Deliverables
                      </span>
                      <span className="text-[10px] text-stone-500 dark:text-stone-400 font-semibold">
                        {segment} • Multi-select &amp; specs
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingItem(false);
                      setSearchQuery('');
                    }}
                    className="p-1 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 rounded-lg hover:bg-stone-100 dark:hover:bg-stone-800 transition cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* 2. Top Search Bar */}
                <div className="px-3 pt-3 pb-2 bg-[#FFFDF9] dark:bg-[#1C1A17] space-y-2">
                  <div className="relative flex items-center">
                    <Search className="w-3.5 h-3.5 text-stone-400 dark:text-stone-500 absolute left-3 pointer-events-none" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      placeholder={`Search ${category.toLowerCase()} deliverables...`}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-8 py-2 text-xs bg-[#FAF8F5] dark:bg-stone-900 border border-[#EAE5DA] dark:border-stone-700 rounded-xl text-slate-800 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-400 transition-all font-medium shadow-2xs"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-2.5 p-0.5 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* 2B. "+ Add Custom Deliverable" Directly Below Search Bar (Synced to Studio Settings!) */}
                  {!showCustomInlineForm ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (searchQuery && !customTitle) setCustomTitle(searchQuery);
                        setShowCustomInlineForm(true);
                      }}
                      className="w-full py-1.5 px-3 rounded-xl bg-amber-50/90 hover:bg-amber-100/90 dark:bg-amber-950/40 border border-dashed border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-xs font-extrabold flex items-center justify-between transition cursor-pointer"
                    >
                      <span className="flex items-center gap-1.5">
                        <Plus className="w-3.5 h-3.5 text-amber-600" />
                        <span>+ Add Custom Deliverable</span>
                      </span>
                      <span className="text-[10px] font-semibold text-amber-700/80 dark:text-amber-300/80">
                        Syncs to Studio Settings
                      </span>
                    </button>
                  ) : (
                    <div className="p-2.5 rounded-xl bg-[#FAF6EC] dark:bg-stone-900 border border-amber-300 dark:border-amber-700 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider text-amber-950 dark:text-amber-200 flex items-center gap-1">
                          <Plus className="w-3 h-3 text-amber-600" />
                          <span>New Custom {category} Deliverable</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setShowCustomInlineForm(false);
                            setCustomTitle('');
                            setCustomSpecs('');
                          }}
                          className="text-[10px] font-bold text-stone-500 hover:text-stone-700 cursor-pointer"
                        >
                          Close
                        </button>
                      </div>
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
                        <input
                          type="text"
                          autoFocus
                          placeholder="Deliverable name (e.g. 60-Sec Reel, Acrylic Frame)..."
                          value={customTitle}
                          onChange={(e) => setCustomTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleQuickAddCustom();
                            }
                          }}
                          className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-semibold bg-white dark:bg-stone-800 border border-amber-200 dark:border-stone-700 rounded-lg text-slate-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-amber-500"
                        />
                        <input
                          type="text"
                          placeholder="Specs / Count"
                          value={customSpecs}
                          onChange={(e) => setCustomSpecs(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleQuickAddCustom();
                            }
                          }}
                          className="w-full sm:w-28 shrink-0 px-2.5 py-1.5 text-xs font-semibold bg-white dark:bg-stone-800 border border-amber-200 dark:border-stone-700 rounded-lg text-slate-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-amber-500"
                        />
                        <button
                          type="button"
                          onClick={handleQuickAddCustom}
                          disabled={!customTitle.trim()}
                          className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-black transition cursor-pointer shrink-0"
                        >
                          + Add
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* 3. Filter Stats & Select All / Deselect All */}
                <div className="px-3.5 py-1.5 flex items-center justify-between text-[11px] border-b border-[#EAE5DA]/70 dark:border-stone-800/70 bg-[#FAF8F5]/80 dark:bg-stone-900/60">
                  <span className="font-semibold text-[10px] uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    {filteredPresets.length} {filteredPresets.length === 1 ? 'Deliverable' : 'Deliverables'} Available
                  </span>
                  {filteredPresets.length > 0 && (
                    <button
                      type="button"
                      onClick={handleToggleSelectAll}
                      className="font-bold text-amber-700 dark:text-amber-400 hover:text-amber-800 dark:hover:text-amber-300 hover:underline cursor-pointer text-[11px]"
                    >
                      {isAllFilteredSelected ? 'Deselect All' : 'Select All'}
                    </button>
                  )}
                </div>

                {/* 4. Scrollable Presets List with Proper Scrollbar */}
                <div className="max-h-60 sm:max-h-64 overflow-y-auto p-2.5 space-y-1.5 [scrollbar-width:thin] [scrollbar-color:#E6D7BE_transparent]">
                  {filteredPresets.length === 0 ? (
                    <div className="p-4 text-center rounded-xl bg-amber-50/40 dark:bg-stone-900/40 border border-dashed border-amber-200 dark:border-stone-800 text-stone-500 space-y-1">
                      <p className="text-xs font-semibold text-stone-600 dark:text-stone-300">
                        No deliverables match &quot;{searchQuery}&quot;
                      </p>
                      <p className="text-[11px] text-stone-400">
                        Click &quot;+ Add Custom Deliverable&quot; right above to add &amp; sync it to Studio Settings!
                      </p>
                    </div>
                  ) : (
                    filteredPresets.map((item) => {
                      const preset = item.title;
                      const isSelected = selectedPresets.has(preset);
                      const currentSpec = presetSpecs[preset] !== undefined ? presetSpecs[preset] : item.defaultSpecs;

                      return (
                        <div
                          key={preset}
                          onClick={() => togglePresetSelection(preset)}
                          className={`p-2 sm:p-2.5 rounded-xl border text-xs font-bold transition-all flex items-center justify-between gap-2.5 cursor-pointer select-none ${
                            isSelected
                              ? 'bg-gradient-to-r from-amber-50/90 to-[#FFFDF9] dark:from-amber-950/40 dark:to-stone-900 border-amber-400/90 dark:border-amber-700 shadow-2xs ring-1 ring-amber-400/20'
                              : 'bg-[#FAF8F5] dark:bg-stone-800/70 border-[#EAE5DA] dark:border-stone-700 hover:border-amber-300/80 dark:hover:border-amber-700/80 hover:bg-white dark:hover:bg-stone-800 shadow-2xs'
                          }`}
                        >
                          {/* Left: Checkbox & Title */}
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-stone-400 dark:text-stone-500 shrink-0" />
                            )}
                            <span className={`truncate text-xs ${isSelected ? 'font-black text-amber-950 dark:text-amber-200' : 'text-slate-800 dark:text-stone-200 font-semibold'}`}>
                              {preset}
                            </span>
                          </div>

                          {/* Right: Individual Specs Input */}
                          <div 
                            className="w-28 sm:w-32 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              placeholder={item.defaultSpecs ? item.defaultSpecs : 'Specs / Count'}
                              value={currentSpec}
                              onChange={(e) => handlePresetSpecChange(preset, e.target.value)}
                              className={`w-full px-2 py-1 text-[11px] font-bold rounded-lg border transition-all focus:outline-none ${
                                isSelected
                                  ? 'bg-white dark:bg-stone-900 border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 focus:ring-1 focus:ring-amber-500'
                                  : 'bg-white dark:bg-stone-900/60 border-[#EAE5DA] dark:border-stone-700 text-slate-800 dark:text-stone-200 placeholder:text-stone-400 focus:ring-1 focus:ring-amber-400'
                              }`}
                            />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* 6. Sticky Footer Action Bar */}
                <div className="p-3 border-t border-[#EAE5DA] dark:border-stone-800 bg-gradient-to-r from-[#FAF8F5] via-[#FFFDF9] to-[#FAF8F5] dark:from-stone-900 dark:via-[#1C1A17] dark:to-stone-900 flex items-center justify-between gap-2">
                  <div className="text-[11px] font-bold text-stone-600 dark:text-stone-300">
                    {totalToAddCount > 0 ? (
                      <span className="text-amber-900 dark:text-amber-300 font-extrabold flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                        {totalToAddCount} {totalToAddCount === 1 ? 'deliverable' : 'deliverables'} selected
                      </span>
                    ) : (
                      <span className="text-stone-400">0 selected</span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddingItem(false);
                        setSearchQuery('');
                      }}
                      className="px-3 py-1.5 text-xs font-bold text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-xl transition cursor-pointer"
                    >
                      Cancel
                    </button>

                    <button
                      type="submit"
                      disabled={totalToAddCount === 0}
                      className="px-4 py-1.5 text-xs font-black bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 active:translate-y-0.5 text-white rounded-xl shadow-md shadow-amber-500/20 disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none transition-all cursor-pointer flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        {totalToAddCount > 1 
                          ? `Add Selected (${totalToAddCount})` 
                          : totalToAddCount === 1
                          ? 'Add Selected (1)'
                          : 'Add Deliverable'}
                      </span>
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
          )}

          {/* Remove Category button */}
          {canManage && onRemoveCategory && (
            <button
              type="button"
              onClick={() => setShowDeleteCatConfirm(true)}
              className="p-2 text-neutral-400 hover:text-red-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl border border-[#EAE5DA] dark:border-stone-800 hover:border-rose-200 dark:hover:border-rose-900 transition-all cursor-pointer shadow-2xs"
              title={`Remove ${category} from ${segment}`}
            >
              <Trash2 className="w-3.5 h-3.5 text-neutral-400 hover:text-red-600 transition-colors" />
            </button>
          )}
        </div>
      </div>

      {/* ── Deliverable Items List ── */}
      {items.length === 0 ? (
        <div className="p-6 rounded-xl border border-dashed border-[#EAE5DA] dark:border-stone-800 text-center bg-white/40 dark:bg-stone-900/30 space-y-2">
          <p className="text-xs text-slate-500 dark:text-stone-400 font-medium">
            No {category.toLowerCase()} deliverables currently set for {segment}.
          </p>
          {canManage && (
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setIsAddingItem(true)}
                className="text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Create First {category} Item</span>
              </button>
              {onRemoveCategory && (
                <span className="text-slate-300 dark:text-stone-700">•</span>
              )}
              {onRemoveCategory && (
                <button
                  type="button"
                  onClick={() => setShowDeleteCatConfirm(true)}
                  className="text-xs font-bold text-stone-500 hover:text-rose-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Remove Empty Category</span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <DeliverableRowItem
              key={item.id}
              item={item}
              teamMembers={filteredTeamMembers}
              clientName={clientName}
              workspaceId={workspaceId}
              canManage={canManage}
              isAllView={isAllView}
              isAssignedView={isAssignedView}
              isReadOnly={isReadOnly}
              currentUser={currentUser}
              isFilterHighlighted={Boolean(highlightedDeliverableIds?.has(item.id))}
              hasActiveDeliverableFilter={hasActiveDeliverableFilter}
              onUpdateItem={onUpdateItem}
              onUpdateItemFields={onUpdateItemFields}
              onDeleteItem={onDeleteItem}
              onOpenComments={onOpenComments}
              onOpenDrive={onOpenDrive}
            />
          ))}
        </div>
      )}

      {/* Category Deletion 3D Confirmation Modal */}
      <PostProductionConfirmModal
        isOpen={showDeleteCatConfirm}
        onClose={() => setShowDeleteCatConfirm(false)}
        onConfirm={() => {
          if (onRemoveCategory) {
            onRemoveCategory(segment, category);
          }
          setShowDeleteCatConfirm(false);
        }}
        title={`Remove ${category} Category?`}
        message={`Are you sure you want to remove the entire "${category}" category from "${segment}"? Existing items will be hidden.`}
        confirmText="Yes, Remove"
      />
    </div>
  );
}
