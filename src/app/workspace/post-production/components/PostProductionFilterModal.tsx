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
  AlertTriangle,
} from 'lucide-react';
import Searchable3DCreamSelect, {
  Searchable3DCreamSelectOption,
} from '@/components/ui/Searchable3DCreamSelect';

export interface PostProductionFilters {
  pm: string; // 'all' | 'unassigned' | specific pm name
  status: string; // 'all' | '__NONE__' | specific workflow status name
  deliverable: string; // 'all' | specific deliverable title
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
  const currentYear = new Date().getFullYear();
  const yearChoices = [
    currentYear - 2,
    currentYear - 1,
    currentYear,
    currentYear + 1,
    currentYear + 2,
    currentYear + 3,
  ];

  const activeCount = [
    filters.pm !== 'all',
    filters.status !== 'all',
    filters.deliverable !== 'all',
    filters.deadlineFilter !== 'all',
    filters.dateScopeMode !== 'all',
  ].filter(Boolean).length;

  const handleReset = () => {
    onChangeFilters({
      pm: 'all',
      status: 'all',
      deliverable: 'all',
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
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.15 }}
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
                    Matched deliverables highlight directly inside each couple&apos;s project card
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
              {/* Row 1: Project Manager & Specific Deliverable */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {/* 1. Project Manager Filter */}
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
                    searchPlaceholder="Search PM..."
                    placeholder="All Project Managers"
                    usePortal={true}
                  />
                </div>

                {/* 2. Specific Deliverable Filter */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-extrabold text-slate-700 dark:text-stone-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Film className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Specific Deliverable</span>
                  </label>
                  <Searchable3DCreamSelect
                    value={filters.deliverable}
                    onChange={(val) => onChangeFilters({ ...filters, deliverable: val })}
                    options={deliverableOptions}
                    searchable={true}
                    searchPlaceholder="Search deliverable (e.g. Teaser, Album)..."
                    placeholder="All Deliverables"
                    usePortal={true}
                  />
                </div>
              </div>

              {/* 3. Workflow Status Filter (Includes None / Not Set + All Studio Statuses) */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-extrabold text-slate-700 dark:text-stone-300 uppercase tracking-wider flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Deliverable Workflow Status</span>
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

              {/* 4. Deadline / Due Date Filter (Prominent "Deadline Not Selected" Filter) */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-extrabold text-slate-700 dark:text-stone-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                  <span>Deliverable Deadline Status</span>
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-[#F8F5EE] dark:bg-stone-900 p-1.5 rounded-2xl border border-[#EAE5DA] dark:border-stone-800">
                  {[
                    { id: 'all', label: 'All Deadlines' },
                    { id: 'not_selected', label: 'Not Selected' },
                    { id: 'overdue', label: 'Overdue' },
                    { id: 'has_deadline', label: 'Deadline Set' },
                  ].map((opt) => {
                    const active = filters.deadlineFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          onChangeFilters({ ...filters, deadlineFilter: opt.id as any })
                        }
                        className={`py-2 px-2 text-[11px] font-black rounded-xl transition cursor-pointer flex items-center justify-center gap-1 ${
                          active
                            ? opt.id === 'overdue'
                              ? 'bg-rose-500 text-white shadow-xs'
                              : 'bg-amber-500 text-white shadow-xs'
                            : 'text-slate-600 dark:text-stone-400 hover:text-slate-900 hover:bg-white/70'
                        }`}
                      >
                        {opt.id === 'overdue' && <AlertTriangle className="w-3 h-3 shrink-0" />}
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 5. Chronological Event Date Scope Filter */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-extrabold text-slate-700 dark:text-stone-300 uppercase tracking-wider flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-blue-600" />
                    <span>Event Date Scope (Sorted Date-Wise 1 → 31)</span>
                  </label>
                </div>

                {/* Scope Mode Selector Buttons */}
                <div className="grid grid-cols-4 gap-1.5 bg-[#F8F5EE] dark:bg-stone-900 p-1.5 rounded-2xl border border-[#EAE5DA] dark:border-stone-800 text-center">
                  {(
                    [
                      { id: 'all', label: 'All Dates' },
                      { id: 'month', label: 'Month-Wise' },
                      { id: 'year', label: 'Year-Wise' },
                      { id: 'custom', label: 'Custom Range' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        const nextMonth =
                          mode.id === 'month' && filters.dateScopeMonth === 'All'
                            ? String(new Date().getMonth())
                            : filters.dateScopeMonth;
                        onChangeFilters({
                          ...filters,
                          dateScopeMode: mode.id,
                          dateScopeMonth: nextMonth,
                        });
                      }}
                      className={`py-2 text-[11px] font-black rounded-xl transition cursor-pointer ${
                        filters.dateScopeMode === mode.id
                          ? 'bg-amber-500 text-white shadow-xs'
                          : 'text-slate-600 dark:text-stone-400 hover:text-slate-900 hover:bg-white/70'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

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
