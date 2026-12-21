'use client';

import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Filter,
  X,
  Calendar,
  User,
  CheckCircle2,
  RotateCcw,
  Film,
  Clock,
} from 'lucide-react';
import Searchable3DCreamSelect, {
  Searchable3DCreamSelectOption,
} from '@/components/ui/Searchable3DCreamSelect';

export interface PostProductionFilters {
  pm: string; // 'all' | 'unassigned' | specific pm name
  status: string; // 'all' | '__NONE__' | specific workflow status name
  deliverable: string; // legacy single select ('all' | specific deliverable title)
  deliverables?: string[]; // multi-select base deliverable titles
  assignmentFilter?: 'all' | 'unassigned' | 'assigned';
  deadlineFilter: 'all' | 'not_selected' | 'overdue' | 'has_deadline';
  dateScopeMode: 'all' | 'year' | 'month' | 'custom';
  dateScopeYear: number;
  dateScopeMonth: string; // 'All' or '0'..'11'
  dateScopeStartDate: string;
  dateScopeEndDate: string;
}

interface PostProductionFilterModalProps {
  isOpen: boolean;
  onClose: () => void;
  filters: PostProductionFilters;
  onChangeFilters: (newFilters: PostProductionFilters) => void;
  pmOptions: Searchable3DCreamSelectOption[];
  statusOptions: Searchable3DCreamSelectOption[];
  deliverableOptions: Searchable3DCreamSelectOption[];
  totalProjectsCount: number;
  filteredProjectsCount: number;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const DEADLINE_STATUS_OPTIONS: Searchable3DCreamSelectOption[] = [
  {
    value: 'all',
    label: 'All Deadlines',
    dotColor: '#64748b',
  },
  {
    value: 'not_selected',
    label: 'Not Selected (No Deadline)',
    dotColor: '#f59e0b',
    color: '#b45309',
  },
  {
    value: 'overdue',
    label: 'Overdue Deliverables',
    dotColor: '#e11d48',
    color: '#be123c',
  },
  {
    value: 'has_deadline',
    label: 'Deadline Set',
    dotColor: '#10b981',
    color: '#047857',
  },
];

const DATE_SCOPE_OPTIONS: Searchable3DCreamSelectOption[] = [
  { value: 'all', label: 'All Dates (Upcoming First)', dotColor: '#64748b' },
  { value: 'month', label: 'Month-Wise (Day 1 → 31)', dotColor: '#f59e0b', color: '#92400e' },
  { value: 'year', label: 'Year-Wise (Jan → Dec)', dotColor: '#3b82f6', color: '#1d4ed8' },
  { value: 'custom', label: 'Custom Date Range', dotColor: '#8b5cf6', color: '#6d28d9' },
];

const ASSIGNMENT_FILTER_OPTIONS: Searchable3DCreamSelectOption[] = [
  { value: 'all', label: 'All (Assigned & Unassigned)', dotColor: '#64748b' },
  { value: 'unassigned', label: 'Unassigned Only (No Editor)', dotColor: '#e11d48', color: '#be123c' },
  { value: 'assigned', label: 'Assigned Only', dotColor: '#10b981', color: '#047857' },
];

export default function PostProductionFilterModal({
  isOpen,
  onClose,
  filters,
  onChangeFilters,
  pmOptions,
  statusOptions,
  deliverableOptions,
  totalProjectsCount,
  filteredProjectsCount,
}: PostProductionFilterModalProps) {
  const [delivSearch, setDelivSearch] = React.useState('');
  const [delivOpen, setDelivOpen] = React.useState(false);
  const delivDropdownRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!delivOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (delivDropdownRef.current && !delivDropdownRef.current.contains(e.target as Node)) {
        setDelivOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDelivOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [delivOpen]);

  React.useEffect(() => {
    if (!isOpen) setDelivOpen(false);
  }, [isOpen]);

  const currentYear = new Date().getFullYear();
  const yearChoices = [
    currentYear - 2,
    currentYear - 1,
    currentYear,
    currentYear + 1,
    currentYear + 2,
    currentYear + 3,
  ];

  const selectedDeliverables: string[] = Array.isArray(filters.deliverables) && filters.deliverables.length > 0
    ? filters.deliverables
    : filters.deliverable && filters.deliverable !== 'all'
    ? [filters.deliverable]
    : [];

  const toggleDeliverable = (val: string) => {
    const next = selectedDeliverables.includes(val)
      ? selectedDeliverables.filter((v) => v !== val)
      : [...selectedDeliverables, val];
    onChangeFilters({
      ...filters,
      deliverables: next,
      deliverable: next.length === 1 ? next[0] : next.length > 1 ? '__MULTI__' : 'all',
    });
  };

  const deliverableChoices = deliverableOptions.filter((opt) => opt.value !== 'all');
  const filteredDeliverableChoices = delivSearch.trim()
    ? deliverableChoices.filter((opt) => opt.label.toLowerCase().includes(delivSearch.trim().toLowerCase()))
    : deliverableChoices;

  const activeCount = [
    filters.pm !== 'all',
    filters.status !== 'all',
    selectedDeliverables.length > 0,
    (filters.assignmentFilter || 'all') !== 'all',
    filters.deadlineFilter !== 'all',
    filters.dateScopeMode !== 'all',
  ].filter(Boolean).length;

  const handleReset = () => {
    onChangeFilters({
      pm: 'all',
      status: 'all',
      deliverable: 'all',
      deliverables: [],
      assignmentFilter: 'all',
      deadlineFilter: 'all',
      dateScopeMode: 'all',
      dateScopeYear: currentYear,
      dateScopeMonth: 'All',
      dateScopeStartDate: '',
      dateScopeEndDate: '',
    });
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          onClick={() => {
            if (delivOpen) {
              setDelivOpen(false);
            } else {
              onClose();
            }
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.15 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-[#FFFDF9] dark:bg-[#1A1816] rounded-3xl border border-[#EAE5DA] dark:border-stone-800 shadow-2xl max-w-xl w-full p-5 sm:p-6 space-y-4 text-slate-900 dark:text-stone-100 relative max-h-[90vh] overflow-y-auto"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-[#EAE5DA] dark:border-stone-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                  <Filter className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black uppercase tracking-wide text-amber-950 dark:text-stone-100">
                    Filter Post-Production Pipeline
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-stone-400 font-medium">
                    Matched deliverables highlight &amp; blink directly inside each card
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {activeCount > 0 && (
                  <button
                    type="button"
                    onClick={handleReset}
                    className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-bold text-rose-600 hover:text-rose-700 flex items-center gap-1 cursor-pointer transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset ({activeCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-stone-100 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Filter Form Controls */}
            <div className="space-y-4">
              {/* Row 1: Project Manager (Grouped: In-House / Freelancers / Partners) & Specific Deliverable */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-extrabold text-slate-700 dark:text-stone-300 uppercase tracking-wider flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-amber-600" />
                    <span>Project Manager (PM)</span>
                  </label>
                  <Searchable3DCreamSelect
                    value={filters.pm}
                    onChange={(val) => onChangeFilters({ ...filters, pm: val })}
                    options={pmOptions}
                    searchable={true}
                    searchPlaceholder="Search team member..."
                    placeholder="All Project Managers"
                    usePortal={true}
                  />
                </div>

                <div className="space-y-1.5 relative" ref={delivDropdownRef}>
                  <label className="text-[11px] font-extrabold text-slate-700 dark:text-stone-300 uppercase tracking-wider flex items-center justify-between gap-1.5">
                    <span className="flex items-center gap-1.5">
                      <Film className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Deliverables (Multi-Select)</span>
                    </span>
                    {selectedDeliverables.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onChangeFilters({ ...filters, deliverables: [], deliverable: 'all' })}
                        className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer normal-case"
                      >
                        Clear ({selectedDeliverables.length})
                      </button>
                    )}
                  </label>
                  <button
                    type="button"
                    onClick={() => setDelivOpen((o) => !o)}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-gradient-to-b from-[#FFFDF8] to-[#F7F1E5] border border-[#E5DCCB] text-left text-xs font-bold text-slate-800 flex items-center justify-between gap-2 shadow-2xs cursor-pointer hover:border-amber-400 transition"
                  >
                    <span className="truncate">
                      {selectedDeliverables.length === 0
                        ? 'All Deliverables'
                        : selectedDeliverables.length === 1
                        ? selectedDeliverables[0]
                        : `${selectedDeliverables.length} Deliverables Selected`}
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0">{delivOpen ? '▲' : '▼'}</span>
                  </button>

                  {selectedDeliverables.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {selectedDeliverables.map((title) => (
                        <span
                          key={title}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-900"
                        >
                          <span className="truncate max-w-[140px]">{title}</span>
                          <button
                            type="button"
                            onClick={() => toggleDeliverable(title)}
                            className="text-amber-600 hover:text-rose-600 cursor-pointer"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {delivOpen && (
                    <div className="absolute left-0 right-0 top-[62px] z-[80] bg-white rounded-2xl border border-[#E5DCCB] shadow-2xl p-2 space-y-1.5 max-h-60 flex flex-col">
                      <input
                        type="text"
                        value={delivSearch}
                        onChange={(e) => setDelivSearch(e.target.value)}
                        placeholder="Search deliverable name..."
                        className="w-full px-2.5 py-1.5 text-xs font-medium bg-[#FAF8F4] border border-[#E5DCCB] rounded-lg focus:outline-none focus:border-amber-400"
                      />
                      <div className="overflow-y-auto space-y-0.5 flex-1">
                        {filteredDeliverableChoices.length === 0 ? (
                          <div className="py-3 text-center text-[11px] text-slate-400 font-medium">No matching deliverables</div>
                        ) : (
                          filteredDeliverableChoices.map((opt) => {
                            const checked = selectedDeliverables.includes(opt.value);
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => toggleDeliverable(opt.value)}
                                className={`w-full px-2.5 py-1.5 rounded-lg text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition ${
                                  checked
                                    ? 'bg-amber-50 text-amber-950 font-bold border border-amber-200'
                                    : 'hover:bg-slate-50 text-slate-700 font-medium border border-transparent'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`w-3.5 h-3.5 rounded flex items-center justify-center border shrink-0 text-[9px] font-black ${
                                      checked ? 'bg-amber-500 border-amber-600 text-white' : 'bg-white border-slate-300'
                                    }`}
                                  >
                                    {checked ? '✓' : ''}
                                  </span>
                                  <span className="truncate">{opt.label}</span>
                                </span>
                                {opt.badge && (
                                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 ${opt.badgeClassName || 'bg-slate-100 text-slate-600'}`}>
                                    {opt.badge}
                                  </span>
                                )}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Row 2: Editor Assignment Filter (Unassigned Only / Assigned Only) */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-extrabold text-slate-700 dark:text-stone-300 uppercase tracking-wider flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-rose-600" />
                  <span>Deliverable Assignment</span>
                </label>
                <Searchable3DCreamSelect
                  value={filters.assignmentFilter || 'all'}
                  onChange={(val) =>
                    onChangeFilters({
                      ...filters,
                      assignmentFilter: val as 'all' | 'unassigned' | 'assigned',
                    })
                  }
                  options={ASSIGNMENT_FILTER_OPTIONS}
                  placeholder="All (Assigned & Unassigned)"
                  usePortal={true}
                />
              </div>

              {/* 3. Event Date Scope (Dropdown — Placed ABOVE Deliverable Workflow Status) */}
              <div className="space-y-2">
                <label className="text-[11px] font-extrabold text-slate-700 dark:text-stone-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-blue-600" />
                  <span>Event Date Scope (Sorted Date-Wise 1 → 31)</span>
                </label>

                <Searchable3DCreamSelect
                  value={filters.dateScopeMode}
                  onChange={(val) => {
                    const mode = val as PostProductionFilters['dateScopeMode'];
                    const nextMonth =
                      mode === 'month' && filters.dateScopeMonth === 'All'
                        ? String(new Date().getMonth())
                        : filters.dateScopeMonth;
                    onChangeFilters({
                      ...filters,
                      dateScopeMode: mode,
                      dateScopeMonth: nextMonth,
                    });
                  }}
                  options={DATE_SCOPE_OPTIONS}
                  placeholder="Select Date Scope..."
                  usePortal={true}
                />

                {/* Sub-controls based on Date Scope */}
                {filters.dateScopeMode === 'year' && (
                  <div className="p-3 bg-amber-50/60 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-900/50 flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-700 dark:text-stone-300">
                      Select Event Year (Jan → Dec):
                    </span>
                    <select
                      value={filters.dateScopeYear}
                      onChange={(e) =>
                        onChangeFilters({
                          ...filters,
                          dateScopeYear: parseInt(e.target.value, 10),
                        })
                      }
                      className="px-3 py-1.5 font-bold bg-white dark:bg-stone-800 border border-amber-300 rounded-lg text-slate-900 dark:text-stone-100 cursor-pointer"
                    >
                      {yearChoices.map((yr) => (
                        <option key={yr} value={yr}>
                          {yr}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {filters.dateScopeMode === 'month' && (
                  <div className="p-3 bg-amber-50/60 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-900/50 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-700 dark:text-stone-300">
                        Select Month &amp; Year (Day 1 → 31):
                      </span>
                      <select
                        value={filters.dateScopeYear}
                        onChange={(e) =>
                          onChangeFilters({
                            ...filters,
                            dateScopeYear: parseInt(e.target.value, 10),
                          })
                        }
                        className="px-2.5 py-1 font-bold bg-white dark:bg-stone-800 border border-amber-300 rounded-lg text-slate-900 dark:text-stone-100 cursor-pointer"
                      >
                        {yearChoices.map((yr) => (
                          <option key={yr} value={yr}>
                            {yr}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                      {MONTH_NAMES.map((mName, mIdx) => {
                        const isSelected = filters.dateScopeMonth === String(mIdx);
                        return (
                          <button
                            key={mName}
                            type="button"
                            onClick={() =>
                              onChangeFilters({ ...filters, dateScopeMonth: String(mIdx) })
                            }
                            className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                              isSelected
                                ? 'bg-amber-500 border-amber-600 text-white font-black shadow-2xs'
                                : 'bg-white dark:bg-stone-800 border-amber-200/80 dark:border-stone-700 text-slate-700 dark:text-stone-300 hover:bg-amber-100/60'
                            }`}
                          >
                            {mName.slice(0, 3)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {filters.dateScopeMode === 'custom' && (
                  <div className="p-3 bg-amber-50/60 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-900/50 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="space-y-1">
                      <span className="font-bold text-slate-700 dark:text-stone-300 block">
                        From Date:
                      </span>
                      <input
                        type="date"
                        value={filters.dateScopeStartDate}
                        onChange={(e) =>
                          onChangeFilters({ ...filters, dateScopeStartDate: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 font-bold bg-white dark:bg-stone-800 border border-amber-300 rounded-lg text-slate-900 dark:text-stone-100 cursor-pointer"
                      />
                    </div>
                    <div className="space-y-1">
                      <span className="font-bold text-slate-700 dark:text-stone-300 block">
                        To Date:
                      </span>
                      <input
                        type="date"
                        value={filters.dateScopeEndDate}
                        onChange={(e) =>
                          onChangeFilters({ ...filters, dateScopeEndDate: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 font-bold bg-white dark:bg-stone-800 border border-amber-300 rounded-lg text-slate-900 dark:text-stone-100 cursor-pointer"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Deliverable Workflow Status & 5. Deliverable Deadline Status (Proper Colored Dropdowns) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-extrabold text-slate-700 dark:text-stone-300 uppercase tracking-wider flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Workflow Status</span>
                  </label>
                  <Searchable3DCreamSelect
                    value={filters.status}
                    onChange={(val) => onChangeFilters({ ...filters, status: val })}
                    options={statusOptions}
                    searchable={true}
                    searchPlaceholder="Search status or None..."
                    placeholder="All Workflow Statuses"
                    usePortal={true}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-extrabold text-slate-700 dark:text-stone-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-600" />
                    <span>Deadline Status</span>
                  </label>
                  <Searchable3DCreamSelect
                    value={filters.deadlineFilter}
                    onChange={(val) =>
                      onChangeFilters({ ...filters, deadlineFilter: val as any })
                    }
                    options={DEADLINE_STATUS_OPTIONS}
                    placeholder="All Deadlines"
                    usePortal={true}
                  />
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between pt-3 border-t border-[#EAE5DA] dark:border-stone-800">
              <span className="text-xs font-bold text-slate-600 dark:text-stone-400">
                Matching <strong className="text-amber-800 dark:text-amber-300">{filteredProjectsCount}</strong> of{' '}
                {totalProjectsCount} Projects
              </span>
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 text-xs font-black bg-amber-500 hover:bg-amber-600 text-white rounded-xl transition cursor-pointer shadow-xs"
              >
                Apply Filters
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
