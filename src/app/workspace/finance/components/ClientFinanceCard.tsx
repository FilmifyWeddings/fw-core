'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Users,
  Pencil,
  FileText,
  ExternalLink,
  ChevronUp,
  ChevronDown,
  MoreVertical,
  History,
  UserCheck,
  Check,
  X,
  CreditCard,
  AlertTriangle,
  Trash2,
  RotateCcw
} from 'lucide-react';
import { MilestoneSchedule } from './MilestoneSchedule';
import { HandledByMultiSelect, FinanceTeamMember, isPlaceholderName } from './HandledByMultiSelect';
import type { ClientFinanceRecord, FinanceMilestoneItem } from '@/types';

interface ClientFinanceCardProps {
  record: ClientFinanceRecord;
  isExpanded: boolean;
  onToggle: () => void;
  todayStr: string;
  teamMembersList: string[];
  financeTeamMembers?: FinanceTeamMember[];
  paymentMilestoneTemplates: string[];
  onAssignTeamMember: (clientId: string, memberName: string) => void;
  onAddNewTeamMember: (clientId: string, memberName: string) => void;
  onOpenPricingEditModal: (record: ClientFinanceRecord) => void;
  onOpenRecordPayment: (record: ClientFinanceRecord) => void;
  onOpenInvoiceModal: (record: ClientFinanceRecord) => void;
  onOpenCompletePaymentModal: (record: ClientFinanceRecord, milestone: FinanceMilestoneItem) => void;
  onOpenEditMilestone: (recordId: string, milestone: FinanceMilestoneItem) => void;
  onDeleteMilestone: (recordId: string, milestoneId: string) => void;
  onMilestoneChange: (recordId: string, milestoneId: string, field: string, value: any) => void;
  onAddMilestoneStep: (recordId: string) => void;
  onSaveNewTemplate?: (name: string) => void;
  onDeleteRecord?: (record: ClientFinanceRecord) => void;
  onRestoreRecord?: (record: ClientFinanceRecord) => void;
  onPermanentDelete?: (record: ClientFinanceRecord) => void;
  statusFilter?: string;
  onOpenHistory?: (record: ClientFinanceRecord) => void;
  startDate?: string;
  endDate?: string;
  revenueTypeFilter?: 'ALL' | 'NEW_BOOKING' | 'DUE_BALANCE';
  isDateActive?: boolean;
  isReadOnly?: boolean;
}

export function formatDateDDMMYYYY(dateStr?: string | null): string {
  if (!dateStr) return '';
  const clean = dateStr.split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  try {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      return `${day}-${month}-${year}`;
    }
  } catch (_) {}
  return dateStr;
}

export function isAdvanceMilestone(milestone: FinanceMilestoneItem, index: number): boolean {
  if (index === 0) return true;
  const name = (milestone.step_name || milestone.title || '').toLowerCase();
  const type = ((milestone as any).milestone_type || '').toLowerCase();
  if (type === 'advance' || type === 'token' || type === 'booking') return true;
  if (name.includes('token') || name.includes('booking') || name.includes('advance')) {
    return true;
  }
  return false;
}

export interface MatchedPaymentHighlight {
  id?: string;
  step_name: string;
  amount: number;
  paid_date: string;
  payment_mode?: string;
  milestone_type?: 'advance' | 'due_clearance';
}

export function ClientFinanceCard({
  record,
  isExpanded,
  onToggle,
  todayStr,
  teamMembersList,
  financeTeamMembers,
  paymentMilestoneTemplates,
  onAssignTeamMember,
  onAddNewTeamMember,
  onOpenPricingEditModal,
  onOpenRecordPayment,
  onOpenInvoiceModal,
  onOpenCompletePaymentModal,
  onOpenEditMilestone,
  onDeleteMilestone,
  onMilestoneChange,
  onAddMilestoneStep,
  onSaveNewTemplate,
  onDeleteRecord,
  onRestoreRecord,
  onPermanentDelete,
  statusFilter,
  onOpenHistory,
  startDate,
  endDate,
  revenueTypeFilter = 'ALL',
  isDateActive,
  isReadOnly = false,
}: ClientFinanceCardProps) {
  const [openMenu, setOpenMenu] = useState(false);
  const [addingMember, setAddingMember] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');

  const menuRef = useRef<HTMLDivElement>(null);

  // 🛡️ TRUE CLICK-OUTSIDE DISMISSAL FOR THREE-DOTS CONTEXT MENU
  useEffect(() => {
    function handleClickOutside(event: MouseEvent | TouchEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpenMenu(false);
      }
    }

    if (openMenu) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [openMenu]);

  const client = record.client;
  const milestones = record.milestones || [];
  const finalTotal = Number(record.final_total_amount) || 0;

  // ⚡ DYNAMIC RECALCULATION FROM MILESTONES (STRICT ZERO STATS LAG)
  const milestoneSum = useMemo(() => {
    return (milestones || []).reduce((sum, m) => sum + (Math.round(Number(m.amount)) || 0), 0);
  }, [milestones]);

  const dynamicReceived = useMemo(() => {
    if (!milestones || milestones.length === 0) return Number(record.received_amount) || 0;
    return milestones
      .filter(m => m && (m.status === 'completed' || m.status === 'paid' || (m as any).status === 'Completed' || (m as any).status === 'PAID'))
      .reduce((sum, m) => sum + (Math.round(Number(m.amount)) || 0), 0);
  }, [milestones, record.received_amount]);

  const recAmt = dynamicReceived;
  const pendAmt = Math.max(0, finalTotal - recAmt);

  const dateRangePendingAmount = useMemo(() => {
    if (statusFilter === 'pending' && (startDate || endDate)) {
      const pendingInRange = (milestones || []).filter(m => {
        const isPaid = m.status === 'completed' || m.status === 'paid' || (m.status as string) === 'Completed' || (m as any).paidDate || (m as any).paid_date;
        if (isPaid) return false;
        if (!m.due_date) return false;
        if (startDate && m.due_date < startDate) return false;
        if (endDate && m.due_date > endDate) return false;
        return true;
      });
      return pendingInRange.reduce((sum, m) => sum + (Math.round(Number(m.amount)) || 0), 0);
    }
    return pendAmt;
  }, [milestones, statusFilter, startDate, endDate, pendAmt]);
  const milestoneGap = finalTotal - milestoneSum;
  const isUnsettled = (finalTotal <= 0 && recAmt <= 0) || (record as any).payment_status === 'unsettled';

  const rawHandled = (client as any)?.assigned_team_member || (client as any)?.handled_by || 'Unassigned';
  const handledBy = isPlaceholderName(rawHandled) ? 'Unassigned' : rawHandled;

  // 🔍 Calculate matching payment milestone for highlighted badge & accurate dates
  const matchedPayment = useMemo<MatchedPaymentHighlight | null>(() => {
    if (!milestones || milestones.length === 0) return null;

    // Filter paid milestones that match current filter scope
    const paidMilestones = milestones.filter((m, idx) => {
      const isPaid = m.status === 'completed' || m.status === 'paid' || (m.status as string) === 'Completed' || (m as any).paidDate || (m as any).paid_date;
      if (!isPaid) return false;

      const pDate = m.paid_date || (m as any).paidDate || (m as any).payment_date || m.due_date;
      if (startDate && pDate && pDate < startDate) return false;
      if (endDate && pDate && pDate > endDate) return false;

      if (revenueTypeFilter === 'NEW_BOOKING' && !isAdvanceMilestone(m, idx)) return false;
      if (revenueTypeFilter === 'DUE_BALANCE' && isAdvanceMilestone(m, idx)) return false;

      return true;
    });

    if (paidMilestones.length === 0) {
      // Fallback: if statusFilter is 'received' but no date was bounded, show latest paid milestone
      if (statusFilter === 'received') {
        const anyPaid = milestones.filter(m => m.status === 'completed' || m.status === 'paid' || (m as any).paidDate || (m as any).paid_date);
        if (anyPaid.length > 0) {
          const sorted = [...anyPaid].sort((a, b) => {
            const dateA = a.paid_date || (a as any).paidDate || a.due_date || '';
            const dateB = b.paid_date || (b as any).paidDate || b.due_date || '';
            return dateB.localeCompare(dateA);
          });
          const best = sorted[0];
          const bestIdx = milestones.indexOf(best);
          return {
            id: best.id,
            step_name: best.step_name || best.title || (bestIdx === 0 ? 'Booking Advance' : 'Milestone Payment'),
            amount: Number(best.amount) || 0,
            paid_date: best.paid_date || (best as any).paidDate || best.due_date || '',
            payment_mode: best.payment_mode,
            milestone_type: isAdvanceMilestone(best, bestIdx) ? 'advance' : 'due_clearance'
          };
        }
      }
      return null;
    }

    // Sort descending by paid_date so most recent matching transaction is featured
    const sorted = [...paidMilestones].sort((a, b) => {
      const dateA = a.paid_date || (a as any).paidDate || a.due_date || '';
      const dateB = b.paid_date || (b as any).paidDate || b.due_date || '';
      return dateB.localeCompare(dateA);
    });

    const target = sorted[0];
    const targetIdx = milestones.indexOf(target);
    return {
      id: target.id,
      step_name: target.step_name || target.title || (targetIdx === 0 ? 'Booking Advance' : 'Milestone Payment'),
      amount: Number(target.amount) || 0,
      paid_date: target.paid_date || (target as any).paidDate || target.due_date || '',
      payment_mode: target.payment_mode,
      milestone_type: isAdvanceMilestone(target, targetIdx) ? 'advance' : 'due_clearance'
    };
  }, [milestones, startDate, endDate, revenueTypeFilter, statusFilter]);

  // 🔍 Calculate matching due milestone for pending/overdue filters
  const matchedDueMilestone = useMemo(() => {
    if (!milestones || milestones.length === 0) return null;
    const pendingMilestones = milestones.filter(m => {
      const isPaid = m.status === 'completed' || m.status === 'paid' || (m.status as string) === 'Completed' || (m as any).paidDate || (m as any).paid_date;
      if (isPaid) return false;
      if (!m.due_date) return false;
      if (startDate && m.due_date < startDate) return false;
      if (endDate && m.due_date > endDate) return false;
      return true;
    });
    if (pendingMilestones.length > 0) return pendingMilestones[0];
    if (statusFilter === 'pending' || statusFilter === 'overdue_only') {
      const anyDue = milestones.filter(m => m.status !== 'completed' && m.status !== 'paid' && m.due_date);
      return anyDue[0] || null;
    }
    return null;
  }, [milestones, startDate, endDate, statusFilter]);

  const isCardTrashed = Boolean(
    statusFilter === 'trash' ||
    (record as any).status === 'trash' ||
    (record as any).status === 'trashed' ||
    (record as any).is_deleted === true ||
    Boolean((record as any).deleted_at) ||
    (client?.status as string) === 'trash' ||
    (client as any)?.is_deleted === true ||
    Boolean(record.notes && typeof record.notes === 'string' && record.notes.includes('[status:trash]'))
  );

  const step1 = milestones?.[0] || null;
  const step1Date = step1?.paid_date || (step1 as any)?.paidDate || (step1 as any)?.payment_date || step1?.due_date || (record as any).created_at?.split('T')[0];

  const handleSaveMember = () => {
    if (newMemberName.trim()) {
      onAddNewTeamMember(record.client_id, newMemberName.trim());
      setAddingMember(false);
      setNewMemberName('');
    }
  };

  return (
    <motion.div
      layout
      className="bg-white rounded-2xl sm:rounded-3xl border border-slate-200/80 shadow-[0_2px_12px_rgba(0,0,0,0.02)] transition-all overflow-visible"
    >
      {/* ─────────────────────────────────────────────────────────────
          1. COLLAPSED MINIMALIST HEADER ROW (APP-GRADE MOBILE & DESKTOP)
             Left: Avatar | Client Name | Event Date/Type
             Right: Net Pending Due | 3-Dots Menu | Chevron
      ───────────────────────────────────────────────────────────── */}
      <div 
        onClick={onToggle}
        className="p-3 sm:p-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/70 transition"
      >
        {/* Left: Avatar + Client Name + Subtitle (Type & Date) */}
        <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1">
          {/* Avatar / Initials Bubble */}
          <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-amber-50 text-amber-800 font-bold text-xs sm:text-sm flex items-center justify-center shrink-0 border border-amber-200/80">
            {client?.name ? client.name.slice(0, 2).toUpperCase() : <Users className="w-4 h-4 sm:w-5 sm:h-5" />}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-xs sm:text-sm md:text-base font-black text-slate-900 truncate max-w-[180px] sm:max-w-[280px]">
                {client?.name || 'Unnamed Client'}
              </h3>

              {/* Status Badge */}
              <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md ${
                isUnsettled
                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                  : record.payment_status === 'paid' || (finalTotal > 0 && pendAmt === 0)
                  ? 'bg-emerald-50 text-emerald-700'
                  : recAmt > 0
                  ? 'bg-orange-50 text-orange-700'
                  : 'bg-rose-50 text-rose-700'
              }`}>
                {isUnsettled ? 'Unsettled' : (record.payment_status === 'paid' || (finalTotal > 0 && pendAmt === 0)) ? 'Paid Full' : recAmt > 0 ? 'Partially Paid' : 'Pending'}
              </span>

            </div>

            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-0.5 truncate font-medium">
              <span className="truncate">
                {client?.event_type || 'Wedding Photography'}
              </span>
              {(client as any)?.city && (
                <>
                  <span className="text-slate-300">•</span>
                  <span className="text-slate-400 truncate">{(client as any).city}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: Net Pending Amount + 3-Dots Action Menu + Chevron Toggle */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          
          {/* Net Pending Amount (Prominent Red / Amber / Emerald) */}
          <div className="text-right">
            {isUnsettled ? (
              <div>
                <span className="text-xs sm:text-sm font-mono font-black text-amber-700 block leading-tight">
                  ₹0 Unsettled
                </span>
                <span className="text-[10px] text-slate-400 font-mono block hidden sm:block">
                  No Final Quotation
                </span>
              </div>
            ) : pendAmt > 0 ? (
              <div>
                <span className="text-xs sm:text-sm font-mono font-black text-rose-600 block leading-tight">
                  ₹{dateRangePendingAmount.toLocaleString('en-IN')} Due
                </span>
                <span className="text-[10px] text-slate-400 font-mono block hidden sm:block">
                  of ₹{finalTotal.toLocaleString('en-IN')}
                </span>
              </div>
            ) : (
              <div>
                <span className="text-xs sm:text-sm font-mono font-black text-emerald-600 block leading-tight">
                  ✓ Paid Full
                </span>
                <span className="text-[10px] text-slate-400 font-mono block hidden sm:block">
                  ₹{finalTotal.toLocaleString('en-IN')}
                </span>
              </div>
            )}
          </div>

          {/* Desktop Dual Progress Bar (Hidden on Mobile/Tablet) */}
          <div className="hidden xl:block w-28 text-right">
            <div className="w-full h-1.5 rounded-full bg-slate-100 flex overflow-hidden">
              <div 
                className="h-full bg-emerald-500 rounded-l-full"
                style={{ width: `${finalTotal > 0 ? (recAmt / finalTotal) * 100 : 0}%` }}
              />
              <div 
                className="h-full bg-rose-300 rounded-r-full"
                style={{ width: `${finalTotal > 0 ? (pendAmt / finalTotal) * 100 : 100}%` }}
              />
            </div>
            <span className="text-[9px] text-slate-400 font-mono block mt-0.5">
              {finalTotal > 0 ? Math.round((recAmt / finalTotal) * 100) : 0}% Collected
            </span>
          </div>

          {/* Direct Restore & Delete Buttons when in Trash View */}
          {!isReadOnly && isCardTrashed && (
            <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
              {onRestoreRecord && (
                <button
                  type="button"
                  onClick={() => onRestoreRecord(record)}
                  className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-black flex items-center gap-1.5 transition cursor-pointer shadow-2xs"
                  title="Restore to Active Ledger"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Restore</span>
                </button>
              )}
              {onPermanentDelete && (
                <button
                  type="button"
                  onClick={() => onPermanentDelete(record)}
                  className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 text-xs font-black flex items-center gap-1.5 transition cursor-pointer shadow-2xs"
                  title="Permanently Delete"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                  <span>Delete</span>
                </button>
              )}
            </div>
          )}

          {/* 3-Dots Context Menu with Outside Click Dismissal */}
          <div className="relative" ref={menuRef} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setOpenMenu(!openMenu)}
              className="p-1.5 sm:p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              title="Card Actions"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            <AnimatePresence>
              {openMenu && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: -5 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: -5 }}
                  className="absolute right-0 mt-1 w-52 bg-white rounded-2xl border border-slate-200 shadow-xl py-1.5 z-40 space-y-0.5 text-xs font-bold font-sans"
                >
                  {isCardTrashed ? (
                    !isReadOnly ? (
                      <>
                        {onRestoreRecord && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenu(false);
                              onRestoreRecord(record);
                            }}
                            className="w-full px-3 py-2 text-left text-emerald-800 hover:bg-emerald-50 flex items-center gap-2 cursor-pointer font-black"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Restore to Ledger</span>
                          </button>
                        )}
                        {onPermanentDelete && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenu(false);
                              onPermanentDelete(record);
                            }}
                            className="w-full px-3 py-2 text-left text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer border-t border-slate-100 font-bold"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                            <span>Delete Permanently</span>
                          </button>
                        )}
                      </>
                    ) : null
                  ) : (
                    <>
                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(false);
                            onOpenRecordPayment(record);
                          }}
                          className="w-full px-3 py-2 text-left text-emerald-800 hover:bg-emerald-50 flex items-center gap-2 cursor-pointer font-black"
                        >
                          <CreditCard className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Record Payment</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenu(false);
                          onOpenInvoiceModal(record);
                        }}
                        className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5 text-slate-500" />
                        <span>View / Send Invoice</span>
                      </button>

                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(false);
                            onOpenPricingEditModal(record);
                          }}
                          className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5 text-slate-500" />
                          <span>Edit Pricing Breakdown</span>
                        </button>
                      )}

                      {onOpenHistory && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(false);
                            onOpenHistory(record);
                          }}
                          className="w-full px-3 py-2 text-left text-indigo-700 hover:bg-indigo-50 flex items-center gap-2 cursor-pointer font-bold"
                        >
                          <History className="w-3.5 h-3.5 text-indigo-600" />
                          <span>Card History</span>
                        </button>
                      )}

                      {record.client_id && (
                        <a
                          href={`/workspace/clients/${record.client_id}`}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => setOpenMenu(false)}
                          className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                          <span>Client Profile</span>
                        </a>
                      )}

                      {!isReadOnly && onDeleteRecord && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(false);
                            onDeleteRecord(record);
                          }}
                          className="w-full px-3 py-2 text-left text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer border-t border-slate-100 font-bold"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                          <span>Move to Trash</span>
                        </button>
                      )}
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Chevron Toggle Button */}
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full border border-slate-200 text-slate-400 flex items-center justify-center hover:bg-slate-50 transition">
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <ChevronDown className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
          </div>

        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          2. EXPANDED CARD BODY: PRICING + MILESTONE SCHEDULE
             Responsive: Stacks on mobile/tablet (< xl), 2-col on desktop (>= xl)
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="border-t border-slate-100 p-3 sm:p-5 lg:p-6 bg-white space-y-5"
          >
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6">
              
              {/* ══════════════════════════════════════════════════════
                  LEFT COLUMN: PRICING BREAKDOWN + INTEGRATED HANDLED-BY
              ══════════════════════════════════════════════════════ */}
              <div className="xl:col-span-5 space-y-3 border-r-0 xl:border-r border-slate-100 xl:pr-6">
                
                {/* Header with Subtitle "Handled By" & Edit Button */}
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="min-w-0">
                    <h4 className="text-[11px] font-black tracking-wider uppercase text-slate-700">
                      Pricing Breakdown
                    </h4>
                    <div className="py-0.5">
                      <HandledByMultiSelect
                        value={handledBy}
                        onChange={(newVal) => onAssignTeamMember(record.client_id, newVal)}
                        financeMembers={financeTeamMembers || []}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenPricingEditModal(record)}
                    className="h-7 px-2.5 text-xs font-bold text-slate-800 rounded-md border border-amber-300 bg-amber-50 shrink-0 cursor-pointer hover:bg-amber-100 transition flex items-center gap-1"
                  >
                    <Pencil className="w-3 h-3 text-amber-700" /> Edit Pricing
                  </button>
                </div>

                {/* Pricing Line Items */}
                <div 
                  onClick={() => onOpenPricingEditModal(record)}
                  className="space-y-1.5 text-xs bg-slate-50/60 p-3 rounded-2xl border border-slate-100 cursor-pointer hover:bg-slate-50 transition"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 font-medium">Base Package Price</span>
                    <span className="font-mono font-bold text-slate-900">
                      ₹{(Number(record.base_package_price) || 0).toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-rose-500 font-bold">Discount (Complimentary)</span>
                    <span className="font-mono font-bold text-rose-500">
                      - ₹{(Number(record.discount_amount) || 0).toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 font-medium">Accommodation Charges</span>
                    <span className="font-mono font-bold text-slate-900">
                      ₹{(Number(record.accommodation_charges) || 0).toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 font-medium">Travel Charges</span>
                    <span className="font-mono font-bold text-slate-900">
                      ₹{(Number(record.travel_charges) || 0).toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 font-medium">Additional Charges</span>
                    <span className="font-mono font-bold text-slate-900">
                      ₹{(Number(record.additional_charges) || 0).toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-200">
                    <span className="text-slate-700 font-black">Subtotal (Gross Total)</span>
                    <span className="font-mono font-black text-slate-900">
                      ₹{(Number(record.subtotal_amount) || 0).toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-slate-500">
                    <span>GST ({Number(record.gst_rate) || 0}%)</span>
                    <span className="font-mono font-bold">
                      ₹{(Number(record.gst_amount) || 0).toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="p-2.5 bg-orange-50/80 rounded-xl border border-orange-200 flex items-center justify-between mt-2">
                    <div>
                      <span className="text-[10px] font-black uppercase text-orange-800 block">Final Net Investment</span>
                      <span className="text-[9px] text-orange-600">Inclusive of all taxes & fees</span>
                    </div>
                    <span className="text-sm font-mono font-black text-orange-950">
                      ₹{finalTotal.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

              </div>

              {/* ══════════════════════════════════════════════════════
                  RIGHT COLUMN: PAYMENT TERMS & SCHEDULE
              ══════════════════════════════════════════════════════ */}
              <div className="xl:col-span-7 space-y-3">
                <MilestoneSchedule
                  record={record}
                  todayStr={todayStr}
                  paymentMilestoneTemplates={paymentMilestoneTemplates}
                  onAddMilestoneStep={onAddMilestoneStep}
                  onMilestoneChange={onMilestoneChange}
                  onOpenCompletePaymentModal={onOpenCompletePaymentModal}
                  onOpenEditMilestone={onOpenEditMilestone}
                  onDeleteMilestone={onDeleteMilestone}
                  onSaveNewTemplate={onSaveNewTemplate}
                  isReadOnly={isReadOnly}
                  statusFilter={statusFilter}
                  startDate={startDate}
                  endDate={endDate}
                />

                {/* Bottom 3 Summary Metric Cards */}
                <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-1">
                  <div className="p-2 bg-slate-50/80 rounded-xl border border-slate-200/80 text-center">
                    <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500 block">Fixed</span>
                    <span className="font-mono font-bold text-xs sm:text-sm text-slate-900 mt-0.5 block truncate">
                      ₹{finalTotal.toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="p-2 bg-emerald-50/70 rounded-xl border border-emerald-200/80 text-center">
                    <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-emerald-800 block">Received</span>
                    <span className="font-mono font-bold text-xs sm:text-sm text-emerald-700 mt-0.5 block truncate">
                      ₹{recAmt.toLocaleString('en-IN')}
                    </span>
                  </div>

                  <div className="p-2 bg-rose-50/70 rounded-xl border border-rose-200/80 text-center">
                    <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-rose-800 block">Pending</span>
                    <span className="font-mono font-bold text-xs sm:text-sm text-rose-600 mt-0.5 block truncate">
                      ₹{dateRangePendingAmount.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

              </div>

            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

export default ClientFinanceCard;
