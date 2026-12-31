"use client";

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  IndianRupee,
  Calendar,
  CreditCard,
  Plus,
  CheckCircle2,
  Clock,
  AlertCircle,
  Pencil,
  Trash2,
  RotateCcw,
  Sparkles,
  Film,
  Wallet,
  TrendingUp,
  History,
  Receipt,
  RefreshCw,
  Phone,
  Mail,
  BarChart3,
  BookOpen,
  MapPin,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Download,
  Search,
  Filter,
  Eye,
  EyeOff,
  Camera,
  MinusCircle,
  ChevronsUpDown,
  MessageSquare,
  Printer,
  Briefcase,
} from 'lucide-react';
import {
  TeamEventPayout,
  PartnerAlbumOrder,
  TeamSalaryRecord,
  TeamFinancialSummary,
  TeamDeliverableAssignment,
  saveOrUpdateEventPayout,
  fetchPartnerAlbumOrders,
  savePartnerAlbumOrder,
  recordAlbumOrderPayment,
  saveSalaryRecord,
  deleteSalaryRecord,
  syncTeamPaymentToExpensesAndAnalytics,
  fetchMemberDeliverables,
  recordDeliverablePayment,
} from '@/lib/team-finance-sync';
import { supabase } from '@/lib/supabase';
import {
  TeamFinanceTrashItem,
  TeamFinanceTrashItemType,
  fetchMemberTrashItems,
  moveItemToTrash,
  restoreItemFromTrash,
  permanentlyDeleteTrashItem,
  makeTrashKey,
  getAlbumOrderTrashType,
} from '@/lib/team-finance-trash';
import { recordCrewPayoutTranche } from '@/lib/services/payoutExpensesSyncService';
import RecordPaymentModal from './RecordPaymentModal';
import SalarySlipModal, { SalarySlipData } from './SalarySlipModal';
import DeleteSlipConfirmModal from './DeleteSlipConfirmModal';
import SalarySlipPdfTemplate from './SalarySlipPdfTemplate';
import EventPayoutPdfTemplate from './EventPayoutPdfTemplate';
import TeamInvoiceStatementModal, { UnifiedInvoiceLineItem } from './TeamInvoiceStatementModal';

function formatShortDate(raw?: string | null): string {
  if (!raw) return '';
  const clean = String(raw).split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return clean;
}

interface TeamMemberFinanceDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  workspaceName?: string;
  member: {
    id: string;
    name: string;
    email?: string;
    phone?: string;
    primary_role?: string;
    primary_type?: string;
    avatar_url?: string;
    default_daily_rate?: number;
    default_currency?: string;
    payout_frequency?: string;
    commercial_agreed?: number;
    commercial_paid?: number;
    events?: any[];
    [key: string]: any;
  } | null;
  initialSummary?: TeamFinancialSummary | null;
  initialTab?: 'bookings' | 'payroll' | 'analytics' | 'deliverables' | 'album_printing';
  onFinancialUpdate?: (memberId: string, updatedMetrics: Partial<TeamFinancialSummary>) => void;
  isReadOnly?: boolean;
  dateFilter?: {
    period: 'all' | 'today' | 'yesterday' | 'this_month' | 'last_month' | 'this_year' | 'custom';
    startDate?: string;
    endDate?: string;
  };
  initialPaymentRecord?: any | null;
  onConsumeInitialPayment?: () => void;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SHORT_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export const resolveClientName = (item: any): string => {
  if (!item) return 'Client Not Assigned';

  if (
    item.client_name &&
    typeof item.client_name === 'string' &&
    item.client_name.trim() !== '' &&
    !item.client_name.toLowerCase().includes('client not') &&
    !item.client_name.toLowerCase().includes('wedding shoot')
  ) {
    const cleaned = item.client_name.split(' - ')[0].split(' • ')[0].trim();
    if (cleaned) return cleaned;
  }

  const potentialName =
    item.project?.client_name ||
    item.project?.title ||
    item.project?.couple_name ||
    item.fw_projects?.client_name ||
    item.booking?.client_name ||
    item.booking?.title ||
    item.booking?.couple_title ||
    item.event?.client_name ||
    item.event?.project?.client_name ||
    item.sub_event?.client_name ||
    item.fw_sub_events?.client_name ||
    item.lead?.name;

  if (potentialName && typeof potentialName === 'string' && potentialName.trim() !== '') {
    const cleaned = potentialName.split(' - ')[0].split(' • ')[0].trim();
    if (cleaned) return cleaned;
  }

  if (typeof window !== 'undefined' && item.project_id && (window as any).__PROJECTS_CACHE?.[item.project_id]) {
    const cached = (window as any).__PROJECTS_CACHE[item.project_id];
    const name = typeof cached === 'string' ? cached : cached.client_name || cached.title || '';
    if (name && typeof name === 'string' && name.trim() !== '') {
      return name.split(' - ')[0].split(' • ')[0].trim();
    }
  }

  return 'Client Not Assigned';
};

function normalizeMonthYearKey(monthYear?: string, fallbackDate?: string): string {
  const raw = String(monthYear || '').trim();
  if (raw) {
    if (/^\d{4}-\d{1,2}$/.test(raw)) {
      const [y, m] = raw.split('-');
      return `${y}-${m.padStart(2, '0')}`;
    }
    const yMatch = raw.match(/\b(20\d{2})\b/);
    const mIdx = MONTH_NAMES.findIndex((mn) => raw.toLowerCase().includes(mn.toLowerCase()));
    if (yMatch && mIdx >= 0) {
      return `${yMatch[1]}-${String(mIdx + 1).padStart(2, '0')}`;
    }
    return raw.toLowerCase();
  }
  if (fallbackDate && /^\d{4}-\d{2}/.test(fallbackDate)) {
    return fallbackDate.slice(0, 7);
  }
  return '';
}

function isShootUpcoming(dateStr?: string): boolean {
  if (!dateStr) return false;
  const clean = String(dateStr).split('T')[0];
  const parts = clean.split('-');
  if (parts.length !== 3) return false;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  if (isNaN(y) || m < 0 || m >= 12 || isNaN(d)) return false;
  const target = new Date(y, m, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return target.getTime() > today.getTime();
}

function parseDateBadge(dateStr?: string): { day: string; mon: string; full: string; rel: string } {
  if (!dateStr) return { day: '--', mon: 'TBD', full: 'Date not set', rel: '' };
  const clean = String(dateStr).split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    if (!isNaN(y) && m >= 0 && m < 12 && !isNaN(d)) {
      const target = new Date(y, m, d);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const diffDays = Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      let rel = '';
      if (diffDays === 0) rel = 'Today';
      else if (diffDays === 1) rel = 'Tomorrow';
      else if (diffDays > 1 && diffDays <= 60) rel = `In ${diffDays} days`;
      else if (diffDays === -1) rel = 'Yesterday';
      return {
        day: String(d).padStart(2, '0'),
        mon: SHORT_MONTHS[m],
        full: `${String(d).padStart(2, '0')} ${MONTH_NAMES[m].slice(0, 3)} ${y}`,
        rel,
      };
    }
  }
  return { day: '--', mon: 'DATE', full: clean, rel: '' };
}

function formatMonthLabel(ym: string): string {
  if (!ym || ym === 'unscheduled') return 'Unscheduled';
  const [y, m] = ym.split('-');
  const mIdx = parseInt(m, 10) - 1;
  if (!isNaN(mIdx) && mIdx >= 0 && mIdx < 12) {
    return `${MONTH_NAMES[mIdx]} ${y}`;
  }
  return ym;
}

interface MonthGroup<T> {
  ym: string;
  label: string;
  isCurrent: boolean;
  isUpcoming: boolean;
  items: T[];
  amount: number;
  paid: number;
  due: number;
}

function groupByMonthFromCurrentDate<T>(
  items: T[],
  getDate: (item: T) => string,
  getAmounts: (item: T) => { amount: number; paid: number; due: number }
): MonthGroup<T>[] {
  const now = new Date();
  const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const todayIso = now.toISOString().split('T')[0];

  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const raw = String(getDate(item) || '').split('T')[0];
    const ym = /^\d{4}-\d{2}/.test(raw) ? raw.slice(0, 7) : 'unscheduled';
    if (!buckets.has(ym)) buckets.set(ym, []);
    buckets.get(ym)!.push(item);
  }

  const groups: MonthGroup<T>[] = [];
  for (const [ym, bucketItems] of buckets.entries()) {
    const isCurrent = ym === currentYm;
    const isUpcoming = ym !== 'unscheduled' && ym > currentYm;

    // Sort inside each month: 1) Payment Due cards FIRST (due > 0) -> 2) Date-wise (nearest/most recent first)
    const sortedItems = [...bucketItems].sort((a, b) => {
      const aDue = getAmounts(a).due > 0;
      const bDue = getAmounts(b).due > 0;
      if (aDue && !bDue) return -1;
      if (!aDue && bDue) return 1;

      const da = String(getDate(a) || '').split('T')[0];
      const db = String(getDate(b) || '').split('T')[0];
      if (isCurrent) {
        const aFuture = da >= todayIso;
        const bFuture = db >= todayIso;
        if (aFuture && !bFuture) return -1;
        if (!aFuture && bFuture) return 1;
        return aFuture ? da.localeCompare(db) : db.localeCompare(da);
      }
      if (isUpcoming) return da.localeCompare(db);
      return db.localeCompare(da);
    });

    let amount = 0;
    let paid = 0;
    let due = 0;
    for (const it of sortedItems) {
      const m = getAmounts(it);
      amount += m.amount;
      paid += m.paid;
      due += m.due;
    }

    groups.push({
      ym,
      label: formatMonthLabel(ym),
      isCurrent,
      isUpcoming,
      items: sortedItems,
      amount,
      paid,
      due,
    });
  }

  // Sort months: 1) Current month first -> 2) Upcoming months ascending -> 3) Past months descending -> 4) Unscheduled
  groups.sort((a, b) => {
    if (a.ym === b.ym) return 0;
    if (a.isCurrent) return -1;
    if (b.isCurrent) return 1;
    if (a.ym === 'unscheduled') return 1;
    if (b.ym === 'unscheduled') return -1;
    if (a.isUpcoming && b.isUpcoming) return a.ym.localeCompare(b.ym);
    if (a.isUpcoming && !b.isUpcoming) return -1;
    if (!a.isUpcoming && b.isUpcoming) return 1;
    return b.ym.localeCompare(a.ym);
  });

  return groups;
}

function HoverIconTip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span className="relative group/htip inline-flex items-center">
      {children}
      <span className="pointer-events-none opacity-0 group-hover/htip:opacity-100 transition-opacity duration-150 absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded-md bg-white text-slate-800 text-[10px] font-bold border border-slate-200 shadow-md z-50">
        {label}
      </span>
    </span>
  );
}

export default function TeamMemberFinanceDrawer({
  isOpen,
  onClose,
  workspaceId,
  workspaceName = 'Filmify Weddings',
  member,
  initialSummary,
  initialTab,
  onFinancialUpdate,
  isReadOnly = false,
  dateFilter,
  initialPaymentRecord,
  onConsumeInitialPayment,
}: TeamMemberFinanceDrawerProps) {
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  }, []);

  const memberType = (member?.primary_type || 'FREELANCER').toUpperCase();
  const isPartner =
    memberType.includes('PARTNER') ||
    memberType.includes('VENDOR') ||
    (Array.isArray((member as any)?.member_types) &&
      (member as any).member_types.some((t: any) => ['PARTNER', 'VENDOR', 'LAB'].includes(String(t).toUpperCase()))) ||
    /partner|vendor/i.test((member as any)?.type || '');
  const isLab =
    memberType.includes('LAB') ||
    memberType.includes('ALBUM') ||
    /lab|press|print|album/i.test(member?.primary_role || '');
  const isInHouse =
    member?.primary_type === 'IN_HOUSE' ||
    member?.primary_type === 'in-house' ||
    member?.member_types?.includes('IN_HOUSE') ||
    member?.payout_frequency === 'monthly';

  const [activeTab, setActiveTab] = useState<'bookings' | 'deliverables' | 'album_printing' | 'payroll' | 'analytics' | 'trash'>(
    initialTab || 'bookings'
  );
  const [trashItems, setTrashItems] = useState<TeamFinanceTrashItem[]>([]);
  const [trashBusyId, setTrashBusyId] = useState<string | null>(null);
  const [trashConfirmTarget, setTrashConfirmTarget] = useState<{
    item_type: TeamFinanceTrashItemType;
    item_id: string;
    title: string;
    subtitle?: string;
    event_date?: string;
    amount: number;
    paid_amount: number;
    due_amount: number;
    snapshot?: Record<string, any>;
  } | null>(null);
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<TeamFinanceTrashItem | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Data States
  const [payouts, setPayouts] = useState<TeamEventPayout[]>([]);
  const [shootsSettlementView, setShootsSettlementView] = useState<'all' | 'to_pay' | 'upcoming' | 'settled'>('all');
  const [collapsedMonths, setCollapsedMonths] = useState<Record<string, boolean>>({});
  const [albumOrders, setAlbumOrders] = useState<PartnerAlbumOrder[]>([]);
  const [albumOrdersFilter, setAlbumOrdersFilter] = useState<'all' | 'pending' | 'printing' | 'paid'>('all');
  const [showAddAlbumForm, setShowAddAlbumForm] = useState(false);
  const [newAlbumClientName, setNewAlbumClientName] = useState('');
  const [newAlbumType, setNewAlbumType] = useState('Luxury Photobook');
  const [newAlbumSheets, setNewAlbumSheets] = useState('30');
  const [newAlbumAgreed, setNewAlbumAgreed] = useState('');
  const [newAlbumDueDate, setNewAlbumDueDate] = useState('');
  const [isSavingNewAlbum, setIsSavingNewAlbum] = useState(false);
  const [deliverables, setDeliverables] = useState<TeamDeliverableAssignment[]>([]);
  const [deliverablesFilter, setDeliverablesFilter] = useState<'all' | 'pending' | 'paid'>('all');
  const [salaryRecords, setSalaryRecords] = useState<TeamSalaryRecord[]>([]);
  const [summary, setSummary] = useState<TeamFinancialSummary>(
    initialSummary || {
      member_id: member?.id || '',
      total_agreed: 0,
      total_paid: 0,
      total_balance: 0,
      active_events_count: 0,
      paid_events_count: 0,
      pending_events_count: 0,
      monthly_breakdown: [],
    }
  );

  const isDefaultInHouseShootFee = useCallback(
    (rawAgreed: number, paidAmt: number) => {
      if (!isInHouse || paidAmt > 0 || rawAgreed <= 0) return false;
      const defRate = Number(member?.default_daily_rate) || 0;
      const monSal = Number((member as any)?.monthly_salary) || 0;
      return (defRate > 0 && rawAgreed === defRate) || (monSal > 0 && rawAgreed === monSal);
    },
    [isInHouse, member]
  );

  useEffect(() => {
    if (isOpen) {
      if (initialTab) {
        if (initialTab === 'album_printing' && albumOrders.length === 0 && !isLab) {
          setActiveTab('bookings');
        } else {
          setActiveTab(initialTab);
        }
      } else if (isLab) {
        setActiveTab('album_printing');
      }
    }
  }, [isOpen, initialTab, isLab, isPartner, albumOrders.length]);

  useEffect(() => {
    if (activeTab === 'album_printing' && albumOrders.length === 0 && !isLab) {
      setActiveTab(deliverables.length > 0 ? 'deliverables' : 'bookings');
    }
  }, [activeTab, albumOrders.length, isLab, deliverables.length]);

  // Modal States for Payment
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);

  // Per-Member Date-Wise Activity History Drawer
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [memberHistory, setMemberHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadMemberHistory = useCallback(async () => {
    if (!workspaceId || !member?.id) return;
    setHistoryLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) return;
      const params = new URLSearchParams({
        workspace_id: workspaceId,
        member_id: member.id,
        member_name: member.name || '',
        limit: '100',
      });
      const res = await fetch(`/api/workspace/activity-logs?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (json.success && Array.isArray(json.logs)) {
        setMemberHistory(json.logs);
      }
    } catch (err) {
      console.warn('[TeamMemberFinanceDrawer] Failed loading history:', err);
    } finally {
      setHistoryLoading(false);
    }
  }, [workspaceId, member?.id, member?.name]);

  const logCompactMemberEvent = useCallback(async (action: string, description: string, details?: Record<string, any>) => {
    if (!workspaceId || !member?.id) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) return;
      await fetch('/api/workspace/activity-logs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          workspace_id: workspaceId,
          member_id: member.id,
          module: 'FINANCE',
          action,
          description,
          details: {
            member_id: member.id,
            member_name: member.name || '',
            ...(details || {}),
          },
        }),
      });
    } catch (_) {}
  }, [workspaceId, member?.id, member?.name]);
  const [paymentTarget, setPaymentTarget] = useState<{
    type: 'EVENT' | 'ALBUM' | 'SALARY' | 'DELIVERABLE';
    id: string;
    title: string;
    clientName?: string;
    totalAmount: number;
    paidAmount?: number;
    balanceAmount: number;
    role?: string;
    projectId?: string;
    subEventId?: string;
    assignmentId?: string;
    paymentDate?: string;
    paymentMethod?: string;
    notes?: string;
  } | null>(null);

  const [paymentAmount, setPaymentAmount] = useState<string>('');
  const [paymentDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [paymentMode] = useState<'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque'>('UPI');
  const [paymentRef] = useState<string>('');
  const [paymentNotes] = useState<string>('');
  const [autoSyncFinance] = useState<boolean>(true);
  const [submittingPayment, setSubmittingPayment] = useState(false);

  // Manual Add Custom Event
  const [isAddEventOpen, setIsAddEventOpen] = useState(false);
  const [newEventClient, setNewEventClient] = useState('');
  const [newEventName, setNewEventName] = useState('Wedding Shoot');
  const [newEventDate, setNewEventDate] = useState(new Date().toISOString().split('T')[0]);
  const [newEventRole] = useState(member?.primary_role || 'Photographer');
  const [newEventAgreedAmount, setNewEventAgreedAmount] = useState(
    member?.default_daily_rate && !isInHouse ? String(member.default_daily_rate) : ''
  );

  // Salary Slip Modals State
  const [selectedSlipForEdit, setSelectedSlipForEdit] = useState<SalarySlipData | null>(null);
  const [isEditSlipModalOpen, setIsEditSlipModalOpen] = useState(false);
  const [slipToDelete, setSlipToDelete] = useState<TeamSalaryRecord | null>(null);
  const [isDeleteSlipModalOpen, setIsDeleteSlipModalOpen] = useState(false);
  const [isDeletingSlip, setIsDeletingSlip] = useState(false);
  const [slipForPdf, setSlipForPdf] = useState<TeamSalaryRecord | null>(null);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);
  const [payoutForPdf, setPayoutForPdf] = useState<TeamEventPayout | null>(null);
  const [isStatementModalOpen, setIsStatementModalOpen] = useState(false);

  const unifiedInvoiceItems = useMemo<UnifiedInvoiceLineItem[]>(() => {
    const out: UnifiedInvoiceLineItem[] = [];

    // 1. Bookings / Event Payouts
    for (const p of payouts || []) {
      const agreed = Number(p.agreed_amount) || 0;
      const paid = Number(p.paid_amount) || 0;
      const due = Math.max(0, Number(p.balance_amount ?? agreed - paid));
      const isPaid = (agreed > 0 && due === 0) || p.status === 'PAID' || p.status === 'completed';
      const clientLabel = resolveClientName(p);
      out.push({
        id: `bk_${p.id || Math.random()}`,
        date: p.event_date || p.payment_date || (p as any).created_at || new Date().toISOString(),
        source: 'bookings',
        sourceLabel: 'Booking',
        title: `${clientLabel || 'Client'} — ${p.event_name || 'Event Shoot'}`,
        subtitle: [p.role, p.venue].filter(Boolean).join(' • ') || undefined,
        agreed,
        paid,
        due,
        isPaid,
      });
    }

    // 2. Post-Production Deliverables
    for (const d of deliverables || []) {
      const agreed = Number((d as any).agreed_amount ?? (d as any).agreed_fee ?? (d as any).amount) || 0;
      const paid = Number((d as any).paid_amount ?? (d as any).paid) || 0;
      const due = Math.max(0, agreed - paid);
      const isPaid = agreed > 0 ? due === 0 : String((d as any).payment_status || '').toLowerCase() === 'paid';
      out.push({
        id: `pp_${d.id || Math.random()}`,
        date: (d as any).due_date || (d as any).event_date || (d as any).created_at || new Date().toISOString(),
        source: 'post_production',
        sourceLabel: 'Post-Prod',
        title: `${resolveClientName(d) || 'Client'} — ${(d as any).title || (d as any).deliverable_title || 'Deliverable'}`,
        subtitle: [(d as any).category, (d as any).status].filter(Boolean).join(' • ') || undefined,
        agreed,
        paid,
        due,
        isPaid,
      });
    }

    // 3. Album / Vendor Printing Orders
    for (const o of albumOrders || []) {
      const agreed = Number((o as any).agreed_amount ?? (o as any).total_amount ?? (o as any).amount) || 0;
      const paid = Number((o as any).paid_amount ?? (o as any).paid) || 0;
      const due = Math.max(0, agreed - paid);
      const isPaid = (agreed > 0 && due === 0) || String((o as any).payment_status || '').toLowerCase() === 'paid';
      out.push({
        id: `ord_${o.id || Math.random()}`,
        date: o.order_date || o.due_date || o.created_at || new Date().toISOString(),
        source: 'post_production',
        sourceLabel: 'Album / Lab',
        title: `${resolveClientName(o) || 'Client'} — ${(o as any).title || (o as any).album_name || 'Album Order'}`,
        subtitle: (o as any).status || undefined,
        agreed,
        paid,
        due,
        isPaid,
      });
    }

    // 4. Payroll / Monthly Salary Slips (includes Base + Incentives + Deductions breakdown!)
    for (const s of salaryRecords || []) {
      const base = Number((s as any).base_salary) || 0;
      const incentive = Number((s as any).incentive_amount) || 0;
      const deduction = Number((s as any).deduction_amount ?? (s as any).deductions) || 0;
      const agreed =
        Number(
          (s as any).net_paid ??
            (s as any).net_payable ??
            (s as any).net_salary ??
            base + incentive - deduction
        ) || 0;
      const paid =
        String((s as any).status || '').toUpperCase() === 'PAID'
          ? agreed
          : Number((s as any).paid_amount) || 0;
      const due = Math.max(0, agreed - paid);
      const isPaid = agreed > 0 && due === 0;
      const breakdownParts: string[] = [];
      if (base > 0) breakdownParts.push(`Base: ₹${base.toLocaleString('en-IN')}`);
      if (incentive > 0) breakdownParts.push(`Incentive: +₹${incentive.toLocaleString('en-IN')}`);
      if (deduction > 0) breakdownParts.push(`Deduction: -₹${deduction.toLocaleString('en-IN')}`);
      if ((s as any).payment_mode) breakdownParts.push((s as any).payment_mode);
      out.push({
        id: `sal_${s.id || Math.random()}`,
        date: s.paid_date || s.payout_date || (s as any).created_at || new Date().toISOString(),
        source: 'payroll',
        sourceLabel: 'Payroll',
        title: `Salary Slip — ${(s as any).month_year || 'Monthly Payroll'}`,
        subtitle: breakdownParts.join(' • ') || (s as any).status || undefined,
        agreed: base > 0 ? base : agreed,
        incentive,
        deduction,
        paid,
        due,
        isPaid,
      });
    }

    return out;
  }, [payouts, deliverables, albumOrders, salaryRecords]);
  const [isEventPdfModalOpen, setIsEventPdfModalOpen] = useState(false);

  // Monthly Payroll Inline Form States
  const now = new Date();
  const [showAddSalary, setShowAddSalary] = useState(false);
  const [inlineSalaryMonth, setInlineSalaryMonth] = useState<string>(MONTH_NAMES[now.getMonth()]);
  const [inlineSalaryYear, setInlineSalaryYear] = useState<number>(now.getFullYear());
  const [salaryDate, setSalaryDate] = useState<string>(now.toISOString().split('T')[0]);
  const [salaryBaseAmount, setSalaryBaseAmount] = useState<string>(
    member?.default_daily_rate ? String(member.default_daily_rate) : '25000'
  );
  const [salaryIncentive, setSalaryIncentive] = useState<string>('0');
  const [salaryDeductions, setSalaryDeductions] = useState<string>('0');
  const [salaryPaymentMode, setSalaryPaymentMode] = useState<'Bank Transfer' | 'UPI' | 'Cash' | 'Cheque'>('Bank Transfer');
  const [salaryRefNo, setSalaryRefNo] = useState<string>('');
  const [salaryNotes, setSalaryNotes] = useState<string>('');
  const [salaryAutoSyncExpense, setSalaryAutoSyncExpense] = useState<boolean>(true);
  const [isSubmittingSalary] = useState<boolean>(false);

  const [payrollFilterYear, setPayrollFilterYear] = useState<string>('All');
  const [payrollFilterMonth, setPayrollFilterMonth] = useState<string>('All');

  const [analyticsYearScope, setAnalyticsYearScope] = useState<string>('All');
  const [analyticsCategoryScope, setAnalyticsCategoryScope] = useState<'all' | 'shoots' | 'deliverables' | 'salaries'>('all');
  const [analyticsStatusScope, setAnalyticsStatusScope] = useState<'all' | 'completed' | 'pending'>('all');

  const inlineYearOptions = useMemo(() => {
    const list: number[] = [];
    const curY = new Date().getFullYear();
    for (let y = curY - 5; y <= curY + 10; y++) list.push(y);
    return list;
  }, []);

  const formatSlipTitle = useCallback((monthYear?: string, paidDate?: string) => {
    if (monthYear && monthYear.trim()) {
      const trimmed = monthYear.trim();
      if (trimmed.includes('-')) {
        const parts = trimmed.split('-');
        const y = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10) - 1;
        if (!isNaN(y) && !isNaN(m) && m >= 0 && m < 12) {
          return `${MONTH_NAMES[m]} ${y}`;
        }
      }
      return trimmed;
    }
    if (paidDate) {
      const d = new Date(paidDate);
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      }
    }
    return 'Monthly';
  }, []);

  const formatDisplayDate = useCallback((dateStr?: string) => {
    if (!dateStr) return 'N/A';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }, []);

  const recomputeUnifiedSummary = useCallback(
    (
      evList: TeamEventPayout[],
      salList: TeamSalaryRecord[],
      ordList: PartnerAlbumOrder[],
      delList: TeamDeliverableAssignment[]
    ): TeamFinancialSummary => {
      const monthAgg = new Map<string, { agreed: number; paid: number; balance: number }>();
      const addMonth = (ymRaw: string, agr: number, pd: number) => {
        if (agr <= 0 && pd <= 0) return;
        const ym = ymRaw && /^\d{4}-\d{2}/.test(ymRaw) ? ymRaw.slice(0, 7) : 'Other';
        const cur = monthAgg.get(ym) || { agreed: 0, paid: 0, balance: 0 };
        cur.agreed += agr;
        cur.paid += pd;
        cur.balance = Math.max(0, cur.agreed - cur.paid);
        monthAgg.set(ym, cur);
      };

      const eventAgreed = evList.reduce((acc, b) => {
        const rawAmt = Number(b.agreed_amount || 0);
        const pd = Number(b.paid_amount || 0);
        const eff = isDefaultInHouseShootFee(rawAmt, pd) ? 0 : rawAmt;
        addMonth(b.event_date || b.created_at || '', eff, pd);
        return acc + eff;
      }, 0);
      const eventPaid = evList.reduce((acc, b) => acc + Number(b.paid_amount || 0), 0);

      const salaryAgreedTotal = salList.reduce((acc, s) => {
        const agr = Number(s.net_payable ?? s.base_salary ?? s.paid_amount ?? 0);
        const pd = Number(s.paid_amount ?? (s.payment_status === 'PAID' ? agr : 0));
        const ym = normalizeMonthYearKey(s.month_year, s.paid_date || s.payout_date);
        addMonth(ym, agr, pd);
        return acc + agr;
      }, 0);
      const salaryPaidTotal = salList.reduce(
        (acc, s) => acc + Number(s.paid_amount ?? (s.payment_status === 'PAID' ? s.net_payable : 0) ?? 0),
        0
      );

      const albumAgreedTotal = ordList.reduce((acc, o) => {
        const agr = Number(o.total_amount || 0);
        const pd = Number(o.paid_amount || 0);
        addMonth(o.order_date || o.due_date || o.created_at || '', agr, pd);
        return acc + agr;
      }, 0);
      const albumPaidTotal = ordList.reduce((acc, o) => acc + Number(o.paid_amount || 0), 0);

      const delivAgreedTotal = delList.reduce((acc, d) => {
        const agr = Number(d.agreed_amount || 0);
        const pd = Number(d.paid_amount || 0);
        addMonth(d.due_date || d.created_at || '', agr, pd);
        return acc + agr;
      }, 0);
      const delivPaidTotal = delList.reduce((acc, d) => acc + Number(d.paid_amount || 0), 0);

      const totalAgreed = eventAgreed + salaryAgreedTotal + albumAgreedTotal + delivAgreedTotal;
      const totalPaid = eventPaid + salaryPaidTotal + albumPaidTotal + delivPaidTotal;
      const totalBalance = Math.max(0, totalAgreed - totalPaid);

      const monthly_breakdown = Array.from(monthAgg.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([month, v]) => ({ month, ...v }));

      return {
        member_id: member?.id || '',
        total_agreed: totalAgreed,
        total_paid: totalPaid,
        total_balance: totalBalance,
        active_events_count: evList.length + ordList.length + delList.length,
        paid_events_count: evList.filter((p) => p.status === 'PAID' || p.status === 'completed').length,
        pending_events_count: evList.filter((p) => p.status !== 'PAID' && p.status !== 'completed').length,
        monthly_breakdown,
      };
    },
    [isDefaultInHouseShootFee, member?.id]
  );

  const loadData = useCallback(async () => {
    if (!member?.id) return;
    setIsRefreshing(true);
    try {
      const [assignRes, payoutRes, slipsRes, recsRes, ordersRes, delivsRes, trashRes] = await Promise.allSettled([
        (() => {
          let q = supabase.from('fw_assignments').select(`
              id,
              project_id,
              sub_event_id,
              assigned_member_id,
              required_role,
              agreed_amount,
              paid_amount,
              advance_amount,
              balance_amount,
              status,
              payment_status,
              payment_date,
              payment_method,
              notes,
              user_id,
              workspace_id,
              created_at,
              updated_at,
              sub_event:fw_sub_events(id, event_title, event_date, start_time_12h, end_time_12h, venue_name),
              project:fw_projects(id, client_name, user_id, main_date, main_venue, status)
            `);
          if (member.name && member.name.trim()) {
            q = q.or(`assigned_member_id.eq.${member.id},assigned_member_name.ilike.${member.name.trim()}`);
          } else {
            q = q.eq('assigned_member_id', member.id);
          }
          return q.order('created_at', { ascending: false });
        })(),
        (() => {
          let q = supabase.from('team_event_payouts').select('*');
          if (member.name && member.name.trim()) {
            q = q.or(`member_id.eq.${member.id},member_name.ilike.${member.name.trim()}`);
          } else {
            q = q.eq('member_id', member.id);
          }
          return q.order('created_at', { ascending: false });
        })(),
        supabase.from('team_salary_slips').select('*').eq('member_id', member.id).order('payout_date', { ascending: false }),
        (() => {
          let q = supabase.from('team_salary_records').select('*');
          if (member.name && member.name.trim()) {
            q = q.or(`member_id.eq.${member.id},member_name.ilike.${member.name.trim()}`);
          } else {
            q = q.eq('member_id', member.id);
          }
          return q.order('month_year', { ascending: false });
        })(),
        fetchPartnerAlbumOrders(workspaceId || '', member.id, member.name, member.email),
        fetchMemberDeliverables(workspaceId || '', [member.id]),
        fetchMemberTrashItems(workspaceId || '', member.id),
      ]);

      let rawAssigns = assignRes.status === 'fulfilled' && assignRes.value.data ? assignRes.value.data : [];
      if (rawAssigns.length === 0 && Array.isArray(member.assignments) && member.assignments.length > 0) {
        rawAssigns = member.assignments;
      }

      const seenAssignSubIds = new Set<string>();
      const eventPayouts: TeamEventPayout[] = [];

      rawAssigns.forEach((a: any) => {
        const proj = a.project || a.fw_projects;
        if (proj?.status === 'trash') return;
        const se = a.sub_event || a.fw_sub_events;
        if (a.sub_event_id) {
          if (seenAssignSubIds.has(String(a.sub_event_id))) return;
          seenAssignSubIds.add(String(a.sub_event_id));
        }

        const rawAgreed = a.agreed_amount !== undefined && a.agreed_amount !== null ? Number(a.agreed_amount) : 0;
        const agreed = isNaN(rawAgreed) ? 0 : rawAgreed;
        const paid = Number(a.paid_amount ?? a.advance_amount) || 0;
        const effAgreed = isDefaultInHouseShootFee(agreed, paid) ? 0 : agreed;
        const bal = Math.max(0, effAgreed - paid);
        const pStatus =
          (effAgreed > 0 && bal === 0) ||
          a.payment_status === 'completed' ||
          a.payment_status === 'PAID' ||
          a.status === 'PAID' ||
          a.status === 'completed'
            ? 'PAID'
            : paid > 0 || a.payment_status === 'partial' || a.payment_status === 'PARTIAL'
            ? 'PARTIAL'
            : 'PENDING';

        const clientName = resolveClientName({
          ...a,
          client_name: a.client_name || a.couple_name,
          project: proj,
          sub_event: se,
        });

        eventPayouts.push({
          id: a.id || a.assignment_id || `asg_${se?.id || Date.now()}`,
          workspace_id: a.workspace_id || a.user_id || workspaceId,
          member_id: member.id,
          member_name: member.name || '',
          project_id: a.project_id || se?.project_id || '',
          sub_event_id: a.sub_event_id || '',
          client_name: clientName,
          event_name: se?.event_title || se?.name || a.event_name || a.sub_event_name || 'Shoot Event',
          event_date:
            se?.event_date || a.event_date || a.sub_event_date || a.created_at?.split('T')[0] || new Date().toISOString().split('T')[0],
          role: a.required_role || a.role_name || a.role || member.primary_role || 'Crew',
          agreed_amount: effAgreed,
          paid_amount: paid,
          balance_amount: bal,
          status: pStatus,
          venue: se?.venue_name || proj?.main_venue || a.venue_location || a.venue || '',
          start_time: se?.start_time_12h || se?.start_time || a.start_time || '',
          end_time: se?.end_time_12h || se?.end_time || a.end_time || '',
          project: proj,
          sub_event: se,
          payment_date: a.payment_date,
          payment_method: a.payment_method,
          notes: a.notes,
          created_at: a.created_at,
          updated_at: a.updated_at,
        });
      });

      const rawPayouts = payoutRes.status === 'fulfilled' && payoutRes.value.data ? payoutRes.value.data : [];
      const seenIds = new Set(eventPayouts.map((e) => String(e.id)));
      const seenSubEvents = new Set(eventPayouts.map((e) => String(e.sub_event_id || '')).filter(Boolean));
      const seenEventKeys = new Set(
        eventPayouts.map(
          (e) => `${(e.client_name || '').toLowerCase().trim()}:::${(e.event_name || '').toLowerCase().trim()}:::${(e.event_date || '').trim()}`
        )
      );

      rawPayouts.forEach((p: any) => {
        const pSubEventId = String(p.sub_event_id || '');
        const pEventKey = `${(p.client_name || '').toLowerCase().trim()}:::${(p.event_name || '').toLowerCase().trim()}:::${(
          p.event_date || ''
        ).trim()}`;

        const isMatchedSubEvent = Boolean(pSubEventId && seenSubEvents.has(pSubEventId));
        const isMatchedKey = Boolean(p.client_name && p.event_name && seenEventKeys.has(pEventKey));

        if (isMatchedSubEvent || isMatchedKey) {
          const existing = eventPayouts.find(
            (e) =>
              (pSubEventId && String(e.sub_event_id || '') === pSubEventId) ||
              `${(e.client_name || '').toLowerCase().trim()}:::${(e.event_name || '').toLowerCase().trim()}:::${(e.event_date || '').trim()}` ===
                pEventKey
          );
          if (existing) {
            const pPaid = Number(p.paid_amount) || 0;
            const pRawAgr = Number(p.agreed_amount) || 0;
            const pEffAgr = isDefaultInHouseShootFee(pRawAgr, pPaid) ? 0 : pRawAgr;
            if (pEffAgr > existing.agreed_amount) existing.agreed_amount = pEffAgr;
            if (pPaid > existing.paid_amount) existing.paid_amount = pPaid;
            existing.balance_amount = Math.max(0, existing.agreed_amount - existing.paid_amount);
            if (p.notes && !existing.notes) existing.notes = p.notes;
          }
          return;
        }

        if (!seenIds.has(String(p.id))) {
          seenIds.add(String(p.id));
          if (pSubEventId) seenSubEvents.add(pSubEventId);
          seenEventKeys.add(pEventKey);
          const rawAmt = Number(p.agreed_amount) || 0;
          const pd = Number(p.paid_amount) || 0;
          const effAmt = isDefaultInHouseShootFee(rawAmt, pd) ? 0 : rawAmt;
          eventPayouts.push({
            ...p,
            agreed_amount: effAmt,
            paid_amount: pd,
            balance_amount: Math.max(0, effAmt - pd),
          });
        }
      });

      // Process salaries (deduplicating normalized month_year across slips & records)
      const rawSlips = slipsRes.status === 'fulfilled' && slipsRes.value.data ? slipsRes.value.data : [];
      const salaries: TeamSalaryRecord[] = [];
      const seenSalaryMonths = new Set<string>();
      const seenSalaryIds = new Set<string>();

      rawSlips.forEach((s: any) => {
        const normM = normalizeMonthYearKey(s.month_year, s.payout_date);
        if (seenSalaryIds.has(s.id) || (normM && seenSalaryMonths.has(normM))) return;
        seenSalaryIds.add(s.id);
        if (normM) seenSalaryMonths.add(normM);
        salaries.push({
          id: s.id,
          workspace_id: s.workspace_id || s.user_id || workspaceId,
          member_id: s.member_id,
          member_name: member.name,
          month_year: s.month_year,
          base_salary: Number(s.base_salary) || 0,
          incentive_amount: Number(s.incentive_amount) || 0,
          deductions: Number(s.deduction_amount) || 0,
          deduction_amount: Number(s.deduction_amount) || 0,
          net_payable: Number(s.net_paid) || 0,
          paid_amount: Number(s.net_paid) || 0,
          net_paid: Number(s.net_paid) || 0,
          payment_status: 'PAID',
          status: s.status || 'Paid',
          paid_date: s.payout_date || '',
          payout_date: s.payout_date || '',
          payment_mode: s.payment_mode || 'UPI',
          reference_no: s.reference_no || '',
          notes: s.notes || '',
          created_at: s.created_at,
          updated_at: s.updated_at,
        });
      });

      const rawRecs = recsRes.status === 'fulfilled' && recsRes.value.data ? recsRes.value.data : [];
      rawRecs.forEach((r: any) => {
        const normM = normalizeMonthYearKey(r.month_year, r.paid_date);
        if (seenSalaryIds.has(r.id) || (normM && seenSalaryMonths.has(normM))) return;
        seenSalaryIds.add(r.id);
        if (normM) seenSalaryMonths.add(normM);
        salaries.push(r as TeamSalaryRecord);
      });

      if (salaries.length === 0 && Array.isArray(member.salaries) && member.salaries.length > 0) {
        member.salaries.forEach((s: any) => salaries.push(s as TeamSalaryRecord));
      }

      const rawOrders: PartnerAlbumOrder[] = ordersRes.status === 'fulfilled' ? ordersRes.value || [] : [];
      const rawMemberDeliverables: TeamDeliverableAssignment[] =
        delivsRes && (delivsRes as any).status === 'fulfilled' ? (delivsRes as any).value || [] : [];
      const fetchedTrash: TeamFinanceTrashItem[] =
        trashRes && (trashRes as any).status === 'fulfilled' ? (trashRes as any).value || [] : [];

      const trashKeySet = new Set(fetchedTrash.map((t) => makeTrashKey(t.item_type, t.item_id)));

      const activePayouts = eventPayouts.filter((p) => !trashKeySet.has(makeTrashKey('booking', p.id)));
      const activeSalaries = salaries.filter((s) => !trashKeySet.has(makeTrashKey('payroll', s.id)));
      const activeOrders = rawOrders.filter((o) => !trashKeySet.has(makeTrashKey(getAlbumOrderTrashType(o), o.id)));
      const activeDeliverables = rawMemberDeliverables.filter((d) => !trashKeySet.has(makeTrashKey('post_production', d.id)));

      setTrashItems(fetchedTrash);
      setPayouts(activePayouts);
      setSalaryRecords(activeSalaries);
      setAlbumOrders(activeOrders);
      setDeliverables(activeDeliverables);

      const computedSummary = recomputeUnifiedSummary(activePayouts, activeSalaries, activeOrders, activeDeliverables);
      setSummary(computedSummary);
      onFinancialUpdate?.(member.id, computedSummary);
    } catch (err) {
      console.error('[TeamMemberFinanceDrawer] Fast load error:', err);
    } finally {
      setIsRefreshing(false);
    }
  }, [workspaceId, member, isDefaultInHouseShootFee, recomputeUnifiedSummary, onFinancialUpdate]);

  // Seed & load when drawer opens
  const [shootsYearFilter, setShootsYearFilter] = useState<string>('All');
  const [shootSearchQuery, setShootSearchQuery] = useState<string>('');
  const [shootDateScope, setShootDateScope] = useState<'all' | 'today' | 'yesterday' | 'this_month' | 'last_month' | 'this_year' | 'custom'>('all');
  const [shootCustomStartDate, setShootCustomStartDate] = useState<string>('');
  const [shootCustomEndDate, setShootCustomEndDate] = useState<string>('');

  useEffect(() => {
    if (isOpen && member?.id) {
      setShootsYearFilter('All');
      setShootSearchQuery('');
      setShootsSettlementView('all');
      setCollapsedMonths({});
      setPayouts([]);
      setSalaryRecords([]);
      setAlbumOrders([]);
      setDeliverables([]);

      if (initialSummary) {
        setSummary(initialSummary);
      } else {
        setSummary({
          member_id: member.id,
          total_agreed: Number(member.commercial_agreed) || 0,
          total_paid: Number(member.commercial_paid) || 0,
          total_balance: Math.max(0, (Number(member.commercial_agreed) || 0) - (Number(member.commercial_paid) || 0)),
          active_events_count: 0,
          paid_events_count: 0,
          pending_events_count: 0,
          monthly_breakdown: [],
        });
      }

      if (member.default_daily_rate) {
        setSalaryBaseAmount(String(member.default_daily_rate));
        setNewEventAgreedAmount(isInHouse ? '' : String(member.default_daily_rate));
      }

      loadData();
    }
  }, [isOpen, member?.id]);

  // Auto-open the exact shoot card's Payment modal when navigated from Payment Due Reminders!
  useEffect(() => {
    if (!isOpen || !initialPaymentRecord || payouts.length === 0) return;
    const recId = String(initialPaymentRecord.id || '');
    const recDate = String(initialPaymentRecord.date || '').split('T')[0];
    const recTitle = String(initialPaymentRecord.event_name || initialPaymentRecord.title || '').toLowerCase();

    const matched =
      payouts.find((p) => String(p.id || '') === recId) ||
      payouts.find((p) => {
        const pd = String(p.event_date || p.sub_event?.event_date || '').split('T')[0];
        const pt = String(p.event_name || p.sub_event?.event_title || '').toLowerCase();
        return recDate && pd === recDate && recTitle && (recTitle.includes(pt) || pt.includes(recTitle));
      });

    if (matched) {
      const agreed = Number(matched.agreed_amount) || 0;
      const paid = Number(matched.paid_amount || 0);
      const due = Math.max(0, agreed - paid);
      setActiveTab('bookings');
      setShootsSettlementView('to_pay');
      setPaymentTarget({
        type: 'EVENT',
        id: matched.id,
        title: matched.event_name || matched.sub_event?.event_title || 'Shoot Event',
        clientName: resolveClientName(matched),
        totalAmount: agreed,
        paidAmount: paid,
        balanceAmount: due,
        role: matched.role,
        projectId: matched.project_id || (matched as any).project?.id,
        subEventId: matched.sub_event_id || (matched as any).sub_event?.id,
        assignmentId: matched.id,
        paymentDate: (matched as any).payment_date,
        paymentMethod: (matched as any).payment_method,
        notes: (matched as any).notes,
      });
      setPaymentAmount(String(due > 0 ? due : agreed));
      setIsPaymentModalOpen(true);
      onConsumeInitialPayment?.();
    }
  }, [isOpen, initialPaymentRecord, payouts]);

  useEffect(() => {
    if (dateFilter?.period) {
      setShootDateScope(dateFilter.period);
      if (dateFilter.startDate) setShootCustomStartDate(dateFilter.startDate);
      if (dateFilter.endDate) setShootCustomEndDate(dateFilter.endDate);

      const cur = new Date();
      if (dateFilter.period === 'this_year') {
        setPayrollFilterYear(String(cur.getFullYear()));
        setPayrollFilterMonth('All');
      } else if (dateFilter.period === 'this_month') {
        setPayrollFilterYear(String(cur.getFullYear()));
        setPayrollFilterMonth(String(cur.getMonth() + 1).padStart(2, '0'));
      } else if (dateFilter.period === 'last_month') {
        const prev = new Date(cur.getFullYear(), cur.getMonth() - 1, 1);
        setPayrollFilterYear(String(prev.getFullYear()));
        setPayrollFilterMonth(String(prev.getMonth() + 1).padStart(2, '0'));
      } else if (dateFilter.period === 'all') {
        setPayrollFilterYear('All');
        setPayrollFilterMonth('All');
      }
    }
  }, [dateFilter, isOpen]);

  const studioShoots = payouts;

  const availableShootsYears = useMemo(() => {
    const set = new Set<string>();
    studioShoots.forEach((s) => {
      const d = s.event_date || s.sub_event?.event_date || s.created_at;
      if (d && d.length >= 4) set.add(d.slice(0, 4));
    });
    return Array.from(set).sort().reverse();
  }, [studioShoots]);

  const matchesActiveScope = useCallback(
    (dateRaw?: string) => {
      if (shootDateScope === 'all') return true;
      if (!dateRaw) return false;
      const d = String(dateRaw).split('T')[0];
      const cur = new Date();
      const todayIso = cur.toISOString().split('T')[0];
      const yest = new Date(cur);
      yest.setDate(cur.getDate() - 1);
      const yestIso = yest.toISOString().split('T')[0];
      const monthPrefix = todayIso.slice(0, 7);
      const yearPrefix = String(cur.getFullYear());
      const prevMonthDate = new Date(cur.getFullYear(), cur.getMonth() - 1, 1);
      const prevMonthPrefix = `${prevMonthDate.getFullYear()}-${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}`;

      if (shootDateScope === 'today') return d === todayIso;
      if (shootDateScope === 'yesterday') return d === yestIso;
      if (shootDateScope === 'this_month') return d.startsWith(monthPrefix);
      if (shootDateScope === 'last_month') return d.startsWith(prevMonthPrefix);
      if (shootDateScope === 'this_year') return d.startsWith(yearPrefix);
      if (shootDateScope === 'custom') {
        if (shootCustomStartDate && d < shootCustomStartDate) return false;
        if (shootCustomEndDate && d > shootCustomEndDate) return false;
        return true;
      }
      return true;
    },
    [shootDateScope, shootCustomStartDate, shootCustomEndDate]
  );

  const filteredShoots = useMemo(() => {
    return studioShoots.filter((s) => {
      const d = s.event_date || s.sub_event?.event_date || s.created_at || '';
      if (shootsYearFilter !== 'All' && !d.startsWith(shootsYearFilter)) return false;
      if (!matchesActiveScope(d)) return false;
      return true;
    });
  }, [studioShoots, shootsYearFilter, matchesActiveScope]);

  const searchedShoots = useMemo(() => {
    let base = filteredShoots;
    if (shootsSettlementView !== 'all') {
      base = base.filter((p) => {
        const rawAmt = Number(p.agreed_amount) || 0;
        const pd = Number(p.paid_amount) || 0;
        const amt = isDefaultInHouseShootFee(rawAmt, pd) ? 0 : rawAmt;
        const due = Math.max(0, amt - pd);
        const settled = (amt > 0 && due <= 0) || p.status === 'PAID' || p.status === 'completed';
        const upcoming = isShootUpcoming(p.event_date || p.sub_event?.event_date || p.created_at);
        if (shootsSettlementView === 'to_pay') return !upcoming && due > 0;
        if (shootsSettlementView === 'upcoming') return upcoming && !settled;
        if (shootsSettlementView === 'settled') return settled;
        return true;
      });
    }
    if (!shootSearchQuery.trim()) return base;
    const q = shootSearchQuery.trim().toLowerCase();
    return base.filter((p) => {
      const client = resolveClientName(p).toLowerCase();
      const eventName = (p.event_name || p.sub_event?.event_title || '').toLowerCase();
      const role = (p.role || '').toLowerCase();
      const venue = (p.venue || '').toLowerCase();
      const date = (p.event_date || '').toLowerCase();
      return client.includes(q) || eventName.includes(q) || role.includes(q) || venue.includes(q) || date.includes(q);
    });
  }, [filteredShoots, shootsSettlementView, shootSearchQuery, isDefaultInHouseShootFee]);

  // Month-wise grouped shoots sorted relative to current date
  const shootMonthGroups = useMemo(() => {
    return groupByMonthFromCurrentDate(
      searchedShoots,
      (p) => p.event_date || p.sub_event?.event_date || p.created_at || '',
      (p) => {
        const rawAmt = Number(p.agreed_amount) || 0;
        const pd = Number(p.paid_amount) || 0;
        const amt = isDefaultInHouseShootFee(rawAmt, pd) ? 0 : rawAmt;
        return { amount: amt, paid: pd, due: Math.max(0, amt - pd) };
      }
    );
  }, [searchedShoots, isDefaultInHouseShootFee]);

  // Shoot tab sub-totals
  const shootsTabTotals = useMemo(() => {
    let amount = 0;
    let paid = 0;
    let toPayCount = 0;
    let upcomingCount = 0;
    let settledCount = 0;
    filteredShoots.forEach((curr) => {
      const rawAmt = Number(curr.agreed_amount) || 0;
      const pd = Number(curr.paid_amount || curr.advance_amount) || 0;
      const amt = isDefaultInHouseShootFee(rawAmt, pd) ? 0 : rawAmt;
      const due = Math.max(0, amt - pd);
      const settled = (amt > 0 && due <= 0) || curr.status === 'PAID' || curr.status === 'completed';
      const upcoming = isShootUpcoming(curr.event_date || curr.sub_event?.event_date || curr.created_at);
      amount += amt;
      paid += pd;
      if (settled) settledCount += 1;
      else if (upcoming) upcomingCount += 1;
      else if (due > 0) toPayCount += 1;
    });
    return { amount, paid, due: Math.max(0, amount - paid), toPayCount, upcomingCount, settledCount };
  }, [filteredShoots, isDefaultInHouseShootFee]);

  // Consolidated Member Totals (100% Parity with outside Team & Partners list!)
  const consolidatedHeaderTotals = useMemo(() => {
    if (shootDateScope === 'all') {
      return {
        amount: summary.total_agreed,
        paid: summary.total_paid,
        due: Math.max(0, summary.total_agreed - summary.total_paid),
      };
    }
    const salInScope = salaryRecords.filter((s) => matchesActiveScope(s.paid_date || s.payout_date || (s.month_year ? `${normalizeMonthYearKey(s.month_year)}-01` : '')));
    const ordInScope = albumOrders.filter((o) => matchesActiveScope(o.order_date || o.due_date || o.created_at));
    const delInScope = deliverables.filter((d) => matchesActiveScope(d.due_date || d.created_at));

    // Match PAID amounts strictly by actual payment_date / paid_date (falling back to event/order/due date if missing)
    const paidShootsInScope = payouts.filter((p) => {
      const pd = Number(p.paid_amount || p.advance_amount) || 0;
      if (pd <= 0) return false;
      return matchesActiveScope(p.payment_date || (p as any).paid_date || p.updated_at || p.event_date || p.sub_event?.event_date || p.created_at);
    });
    const paidOrdInScope = albumOrders.filter((o) => {
      const pd = Number(o.paid_amount || 0);
      if (pd <= 0) return false;
      return matchesActiveScope((o as any).paid_date || (o as any).payment_date || o.updated_at || o.order_date || o.due_date || o.created_at);
    });
    const paidDelInScope = deliverables.filter((d) => {
      const pd = Number(d.paid_amount || 0);
      if (pd <= 0) return false;
      return matchesActiveScope((d as any).paid_date || (d as any).payment_date || (d as any).updated_at || d.due_date || d.created_at);
    });

    const salAmt = salInScope.reduce((a, s) => a + Number(s.net_payable ?? s.base_salary ?? s.paid_amount ?? 0), 0);
    const salPd = salInScope.reduce((a, s) => a + Number(s.paid_amount ?? s.net_payable ?? 0), 0);
    const ordAmt = ordInScope.reduce((a, o) => a + Number(o.total_amount || 0), 0);
    const ordPd = paidOrdInScope.reduce((a, o) => a + Number(o.paid_amount || 0), 0);
    const delAmt = delInScope.reduce((a, d) => a + Number(d.agreed_amount || 0), 0);
    const delPd = paidDelInScope.reduce((a, d) => a + Number(d.paid_amount || 0), 0);
    const shootsPdByPayDate = paidShootsInScope.reduce((a, p) => a + Number(p.paid_amount || p.advance_amount || 0), 0);

    const amount = shootsTabTotals.amount + salAmt + ordAmt + delAmt;
    const paid = shootsPdByPayDate + salPd + ordPd + delPd;
    return { amount, paid, due: Math.max(0, amount - paid) };
  }, [shootDateScope, summary, salaryRecords, albumOrders, deliverables, shootsTabTotals, matchesActiveScope]);

  const toggleMonthCollapse = useCallback((ym: string) => {
    setCollapsedMonths((prev) => ({ ...prev, [ym]: !prev[ym] }));
  }, []);

  const allMonthsCollapsed = useMemo(() => {
    if (shootMonthGroups.length === 0) return false;
    return shootMonthGroups.every((g) => Boolean(collapsedMonths[g.ym]));
  }, [shootMonthGroups, collapsedMonths]);

  const handleToggleAllMonths = useCallback(() => {
    if (allMonthsCollapsed) {
      setCollapsedMonths({});
    } else {
      const next: Record<string, boolean> = {};
      shootMonthGroups.forEach((g) => {
        next[g.ym] = true;
      });
      setCollapsedMonths(next);
    }
  }, [allMonthsCollapsed, shootMonthGroups]);

  // ── SAVE / UPDATE SALARY SLIP ──
  const handleSaveSalarySlip = async (slipData: any, autoSyncExpense: boolean) => {
    if (!member?.id) return;

    const base = Number(slipData.base_salary) || 0;
    const incentive = Number(slipData.incentive_amount) || 0;
    const ded = Number(slipData.deduction_amount ?? slipData.deductions) || 0;
    const net = Math.max(0, base + incentive - ded);
    const pDate = slipData.payout_date || slipData.paid_date || new Date().toISOString().split('T')[0];

    const isUuid = (id?: string) => Boolean(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
    const slipId = isUuid(slipData.id) ? slipData.id : crypto.randomUUID();
    const monthYearTitle = slipData.month_year || formatSlipTitle('', pDate);

    const recordSlip: TeamSalaryRecord = {
      id: slipId,
      workspace_id: workspaceId || member.user_id || 'default',
      member_id: member.id,
      member_name: member.name,
      month_year: monthYearTitle,
      base_salary: base,
      incentive_amount: incentive,
      deductions: ded,
      deduction_amount: ded,
      net_payable: net,
      paid_amount: net,
      net_paid: net,
      payment_status: 'PAID',
      paid_date: pDate,
      payout_date: pDate,
      payment_mode: slipData.payment_mode || 'UPI',
      reference_no: slipData.reference_no || '',
      notes: slipData.notes || `Salary for ${monthYearTitle}`,
      updated_at: new Date().toISOString(),
    };

    const updatedSalaryRecords = salaryRecords.some((s) => s.id === slipId)
      ? salaryRecords.map((s) => (s.id === slipId ? recordSlip : s))
      : [recordSlip, ...salaryRecords];

    setSalaryRecords(updatedSalaryRecords);
    const updatedSummary = recomputeUnifiedSummary(payouts, updatedSalaryRecords, albumOrders, deliverables);
    setSummary(updatedSummary);
    onFinancialUpdate?.(member.id, updatedSummary);

    setIsEditSlipModalOpen(false);
    setSelectedSlipForEdit(null);
    setShowAddSalary(false);
    showToast(slipData.id ? 'Salary slip updated!' : `Salary ₹${net.toLocaleString('en-IN')} recorded!`);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('team_finance_updated', {
          detail: {
            memberId: member.id,
            amount: net,
            summary: updatedSummary,
            salaryRecord: {
              id: slipId,
              member_id: member.id,
              record_type: 'salary',
              date: pDate,
              agreed_amount: net,
              paid_amount: net,
              balance_amount: 0,
              status: 'PAID',
            },
          },
        })
      );
      try {
        localStorage.setItem(`fw_salary_slips_${member.id}`, JSON.stringify(updatedSalaryRecords));
      } catch {}
    }

    (async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        const effectiveUserId = user?.id || workspaceId;

        try {
          await supabase.from('team_salary_slips').upsert({
            id: slipId,
            user_id: user?.id,
            member_id: member.id,
            month_year: monthYearTitle,
            payout_date: pDate,
            base_salary: base,
            incentive_amount: incentive,
            deduction_amount: ded,
            net_paid: net,
            payment_mode: slipData.payment_mode || 'UPI',
            reference_no: slipData.reference_no || '',
            notes: slipData.notes || '',
            status: 'Paid',
            updated_at: new Date().toISOString(),
          });
        } catch (dbErr) {
          console.warn('[TeamMemberFinanceDrawer] DB team_salary_slips upsert note:', dbErr);
        }

        await saveSalaryRecord(workspaceId || effectiveUserId, recordSlip);

        if (autoSyncExpense) {
          try {
            const safeSalaryAssignmentId = `sal_${slipId.slice(0, 8)}`;
            await syncTeamPaymentToExpensesAndAnalytics(workspaceId || effectiveUserId, {
              paymentType: 'Salary',
              memberName: member.name,
              memberId: member.id,
              memberType: 'team_member',
              paidAmount: net,
              paymentDate: pDate,
              paymentMethod: slipData.payment_mode || 'UPI',
              safeAssignmentId: safeSalaryAssignmentId,
              notes: `Base: ₹${base.toLocaleString('en-IN')} | Incentive: ₹${incentive.toLocaleString('en-IN')} | Ded: ₹${ded.toLocaleString('en-IN')} | Ref: ${slipData.reference_no || 'N/A'}`,
            });
          } catch {}

          try {
            if (typeof (window as any).mutate === 'function') {
              (window as any).mutate(
                (key: any) =>
                  typeof key === 'string' &&
                  (key.includes('expenses') || key.includes('analytics') || key.includes('team') || key.includes('finance')),
                undefined,
                { revalidate: true }
              );
            }
          } catch {}
        }
      } catch (err) {
        console.error('[TeamMemberFinanceDrawer] Background salary save error:', err);
      }
    })();
  };

  const handleConfirmMoveToTrash = async () => {
    if (!trashConfirmTarget || !member?.id) return;
    setTrashBusyId(trashConfirmTarget.item_id);
    try {
      const res = await moveItemToTrash({
        workspace_id: workspaceId || '',
        member_id: member.id,
        item_type: trashConfirmTarget.item_type,
        item_id: trashConfirmTarget.item_id,
        title: trashConfirmTarget.title,
        subtitle: trashConfirmTarget.subtitle,
        event_date: trashConfirmTarget.event_date,
        amount: trashConfirmTarget.amount,
        paid_amount: trashConfirmTarget.paid_amount,
        due_amount: trashConfirmTarget.due_amount,
        snapshot: trashConfirmTarget.snapshot,
      });

      if (!res.ok || !res.item) {
        showToast(res.error || 'Could not move item to Trash');
        return;
      }

      const nextTrash = [res.item, ...trashItems.filter((t) => !(t.item_type === res.item!.item_type && t.item_id === res.item!.item_id))];
      setTrashItems(nextTrash);

      let nextPayouts = payouts;
      let nextSalaries = salaryRecords;
      let nextOrders = albumOrders;
      let nextDelivs = deliverables;

      if (trashConfirmTarget.item_type === 'booking') {
        nextPayouts = payouts.filter((p) => p.id !== trashConfirmTarget.item_id);
        setPayouts(nextPayouts);
      } else if (trashConfirmTarget.item_type === 'payroll') {
        nextSalaries = salaryRecords.filter((s) => s.id !== trashConfirmTarget.item_id);
        setSalaryRecords(nextSalaries);
      } else if (trashConfirmTarget.item_type === 'album_design' || trashConfirmTarget.item_type === 'album_printing') {
        nextOrders = albumOrders.filter((o) => o.id !== trashConfirmTarget.item_id);
        setAlbumOrders(nextOrders);
      } else if (trashConfirmTarget.item_type === 'post_production') {
        nextDelivs = deliverables.filter((d) => d.id !== trashConfirmTarget.item_id);
        setDeliverables(nextDelivs);
      }

      const updatedSummary = recomputeUnifiedSummary(nextPayouts, nextSalaries, nextOrders, nextDelivs);
      setSummary(updatedSummary);
      onFinancialUpdate?.(member.id, updatedSummary);

      showToast(`"${trashConfirmTarget.title}" moved to Trash`);
      setTrashConfirmTarget(null);
    } finally {
      setTrashBusyId(null);
    }
  };

  const handleRestoreFromTrash = async (item: TeamFinanceTrashItem) => {
    if (!member?.id) return;
    setTrashBusyId(item.id);
    try {
      const res = await restoreItemFromTrash(item.id);
      if (!res.ok) {
        showToast(res.error || 'Failed to restore item');
        return;
      }
      setTrashItems((prev) => prev.filter((t) => t.id !== item.id));
      showToast(`"${item.title}" restored`);
      await loadData();
    } finally {
      setTrashBusyId(null);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!permanentDeleteTarget) return;
    setTrashBusyId(permanentDeleteTarget.id);
    try {
      const res = await permanentlyDeleteTrashItem(permanentDeleteTarget);
      if (!res.ok) {
        showToast(res.error || 'Failed to delete permanently');
        return;
      }
      setTrashItems((prev) => prev.filter((t) => t.id !== permanentDeleteTarget.id));
      showToast(`"${permanentDeleteTarget.title}" permanently deleted`);
      setPermanentDeleteTarget(null);
    } finally {
      setTrashBusyId(null);
    }
  };

  const handleDeleteSlipConfirm = async () => {
    if (!slipToDelete || !member?.id) return;
    setIsDeletingSlip(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user?.id) {
        try {
          await supabase.from('team_salary_slips').delete().eq('id', slipToDelete.id).eq('user_id', user.id);
        } catch {}
      }

      await deleteSalaryRecord(workspaceId, slipToDelete.id, member.id);

      const nextSals = salaryRecords.filter((s) => s.id !== slipToDelete.id);
      setSalaryRecords(nextSals);
      const updated = recomputeUnifiedSummary(payouts, nextSals, albumOrders, deliverables);
      setSummary(updated);
      onFinancialUpdate?.(member.id, updated);

      showToast(`Salary slip for ${slipToDelete.month_year} deleted`);
      setIsDeleteSlipModalOpen(false);
      setSlipToDelete(null);
      loadData();
    } catch (err) {
      console.error('[TeamMemberFinanceDrawer] Failed to delete salary slip:', err);
    } finally {
      setIsDeletingSlip(false);
    }
  };

  const handleCreateSalarySlip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!member?.id || !workspaceId) return;
    const monthTitle = `${inlineSalaryMonth} ${inlineSalaryYear}`;
    await handleSaveSalarySlip(
      {
        month_year: monthTitle,
        payout_date: salaryDate,
        paid_date: salaryDate,
        base_salary: Number(salaryBaseAmount) || 0,
        incentive_amount: Number(salaryIncentive) || 0,
        deduction_amount: Number(salaryDeductions) || 0,
        deductions: Number(salaryDeductions) || 0,
        payment_mode: salaryPaymentMode,
        reference_no: salaryRefNo,
        notes: salaryNotes || `Salary for ${monthTitle}`,
      },
      salaryAutoSyncExpense
    );
    setSalaryIncentive('0');
    setSalaryDeductions('0');
    setSalaryRefNo('');
    setSalaryNotes('');
    setShowAddSalary(false);
  };

  const filteredSalaries = useMemo(() => {
    const list = (salaryRecords || []).filter((s) => {
      if (!s) return false;
      const myStr = typeof s.month_year === 'string' ? s.month_year : '';
      const pdStr =
        typeof s.paid_date === 'string'
          ? s.paid_date
          : typeof (s as any).payout_date === 'string'
          ? (s as any).payout_date
          : '';

      if (payrollFilterYear !== 'All') {
        let y = '';
        if (myStr.includes('-')) y = myStr.split('-')[0];
        else if (/\b(20\d\d)\b/.test(myStr)) y = myStr.match(/\b(20\d\d)\b/)?.[1] || '';
        else if (pdStr.includes('-')) y = pdStr.split('-')[0];
        if (y && y !== payrollFilterYear) return false;
      }

      if (payrollFilterMonth !== 'All') {
        let m = '';
        if (myStr.includes('-')) m = myStr.split('-')[1];
        else if (pdStr.includes('-')) m = pdStr.split('-')[1];
        else {
          const foundIdx = MONTH_NAMES.findIndex((name) => myStr.toLowerCase().includes(name.toLowerCase()));
          if (foundIdx >= 0) m = String(foundIdx + 1).padStart(2, '0');
        }
        if (m && m !== payrollFilterMonth) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const ka = normalizeMonthYearKey(a.month_year, a.paid_date || a.payout_date);
      const kb = normalizeMonthYearKey(b.month_year, b.paid_date || b.payout_date);
      return kb.localeCompare(ka);
    });
  }, [salaryRecords, payrollFilterYear, payrollFilterMonth]);

  const totalSalariesPaid = useMemo(() => {
    return salaryRecords.reduce((acc, s) => acc + Number(s.paid_amount || s.net_payable || 0), 0);
  }, [salaryRecords]);

  const totalIncentivesPaid = useMemo(() => {
    return salaryRecords.reduce((acc, s) => acc + Number(s.incentive_amount || 0), 0);
  }, [salaryRecords]);

  // Payment Settlement Handler
  const handlePaymentSubmit = async (
    paramsOrEvent?:
      | React.FormEvent
      | {
          agreedAmount?: number;
          paidAmount?: number;
          balanceAmount?: number;
          amount?: number;
          paymentDate: string;
          paymentMode: string;
          paymentRef: string;
          paymentNotes: string;
          autoSyncFinance: boolean;
        }
  ) => {
    if (paramsOrEvent && 'preventDefault' in paramsOrEvent) {
      paramsOrEvent.preventDefault();
    }

    const isParamObj = paramsOrEvent && !('preventDefault' in paramsOrEvent);
    const agreedVal =
      isParamObj && paramsOrEvent.agreedAmount !== undefined
        ? Number(paramsOrEvent.agreedAmount)
        : paymentTarget?.totalAmount !== undefined
        ? Number(paymentTarget.totalAmount)
        : 0;
    const paidVal =
      isParamObj && paramsOrEvent.paidAmount !== undefined
        ? Number(paramsOrEvent.paidAmount)
        : isParamObj
        ? Number(paramsOrEvent.amount)
        : Number(paymentAmount);
    const pDate = isParamObj ? paramsOrEvent.paymentDate : paymentDate;
    const pMode = (isParamObj ? paramsOrEvent.paymentMode : paymentMode) as any;
    const pRef = isParamObj ? paramsOrEvent.paymentRef : paymentRef;
    const pNotes = isParamObj ? paramsOrEvent.paymentNotes : paymentNotes;
    const pAutoSync = isParamObj ? paramsOrEvent.autoSyncFinance : autoSyncFinance;

    if (!paymentTarget || isNaN(agreedVal) || agreedVal < 0 || isNaN(paidVal) || paidVal < 0) return;

    setSubmittingPayment(true);
    try {
      const amount = paidVal;
      const safeAssignmentId = paymentTarget?.id ? String(paymentTarget.id) : `pay_${Date.now()}`;
      const memberId = member?.id;
      const memberName = member?.name || 'Team Member';
      const mType =
        member?.primary_type?.toLowerCase() || ((member as any)?.member_types?.includes('PARTNER') ? 'partner' : 'team_member');
      const paymentType =
        paymentTarget.type === 'EVENT' ? 'Shoot Fee' : paymentTarget.type === 'ALBUM' ? 'Album / Lab Fee' : 'Advance Payout';

      const finalAgreed = agreedVal;
      const finalPaid = paidVal;
      const finalBalance = Math.max(0, agreedVal - paidVal);
      const finalStatus = finalBalance === 0 && finalAgreed > 0 ? 'PAID' : finalPaid > 0 ? 'PARTIAL' : 'PENDING';

      let nextPayouts = payouts;
      let nextOrders = albumOrders;
      let nextDelivs = deliverables;

      if (paymentTarget.type === 'EVENT') {
        nextPayouts = payouts.map((p) =>
          p.id === paymentTarget.id
            ? {
                ...p,
                agreed_amount: finalAgreed,
                paid_amount: finalPaid,
                balance_amount: finalBalance,
                status: finalStatus as any,
                payment_date: pDate,
                payment_method: pMode,
                notes: pNotes,
              }
            : p
        );
        setPayouts(nextPayouts);
      } else if (paymentTarget.type === 'ALBUM') {
        nextOrders = albumOrders.map((o) =>
          o.id === paymentTarget.id
            ? {
                ...o,
                total_amount: finalAgreed,
                paid_amount: finalPaid,
                balance_amount: finalBalance,
                payment_status: finalBalance === 0 && finalAgreed > 0 ? 'PAID' : finalPaid > 0 ? 'PARTIAL' : 'PENDING',
                notes: pNotes || o.notes,
              }
            : o
        );
        setAlbumOrders(nextOrders);
      } else if (paymentTarget.type === 'DELIVERABLE') {
        nextDelivs = deliverables.map((d) =>
          d.id === paymentTarget.id
            ? {
                ...d,
                agreed_amount: finalAgreed,
                paid_amount: finalPaid,
                balance_amount: finalBalance,
                payment_status: finalBalance === 0 && finalAgreed > 0 ? 'FULL_PAID' : finalPaid > 0 ? 'PARTIAL' : 'PENDING',
                notes: pNotes || d.notes,
              }
            : d
        );
        setDeliverables(nextDelivs);
      }

      const targetSnap = { ...paymentTarget };
      const updatedMetrics = recomputeUnifiedSummary(nextPayouts, salaryRecords, nextOrders, nextDelivs);
      setSummary(updatedMetrics);
      onFinancialUpdate?.(member!.id, updatedMetrics);

      setIsPaymentModalOpen(false);
      setPaymentTarget(null);
      showToast(`Saving... Amount: ₹${agreedVal.toLocaleString('en-IN')} • Paid: ₹${paidVal.toLocaleString('en-IN')}`);

      try {
        if (targetSnap.type === 'EVENT') {
          await recordCrewPayoutTranche({
            workspaceId,
            assignmentId: safeAssignmentId,
            memberId: memberId!,
            memberName: memberName,
            projectId: targetSnap.projectId,
            subEventId: targetSnap.subEventId,
            clientName: targetSnap.clientName,
            eventName: targetSnap.title,
            installmentAmount: Math.max(0, paidVal - Number(targetSnap.paidAmount || 0)),
            paymentDate: pDate,
            paymentMode: pMode,
            referenceNo: pRef,
            notes: pNotes,
            currentAgreedAmount: targetSnap.totalAmount,
            currentPaidAmount: targetSnap.paidAmount,
            explicitAgreedAmount: agreedVal,
            explicitPaidAmount: paidVal,
          });
        } else if (targetSnap.type === 'ALBUM') {
          const albumDelta = Math.max(0, paidVal - Number(targetSnap.paidAmount || 0));
          await recordAlbumOrderPayment(workspaceId, safeAssignmentId, member!.id, {
            amount: albumDelta,
            payment_date: pDate,
            payment_mode: pMode,
            reference_no: pRef,
            notes: pNotes,
            partnerName: member?.name,
            clientName: targetSnap.clientName,
          });
        } else if (targetSnap.type === 'DELIVERABLE') {
          await recordDeliverablePayment(workspaceId, {
            deliverableId: safeAssignmentId,
            projectId: targetSnap.projectId,
            memberId: memberId!,
            memberName: memberName,
            clientName: targetSnap.clientName,
            deliverableTitle: targetSnap.title,
            amountPaid: Math.max(0, paidVal - Number(targetSnap.paidAmount || 0)),
            paymentMode: pMode,
            referenceNo: pRef,
            paymentDate: pDate,
            notes: pNotes,
            autoSyncExpense: pAutoSync,
            explicitAgreed: agreedVal,
            explicitPaid: paidVal,
          });

          const freshDelivs = await fetchMemberDeliverables(workspaceId, [member!.id]);
          setDeliverables(freshDelivs);
        }

        // Persist compact KB-level audit history log BEFORE closing/refreshing
        const oldAgreed = Number(targetSnap.totalAmount || 0);
        const oldPaid = Number(targetSnap.paidAmount || 0);
        const actionType = paidVal > oldPaid ? 'PAYMENT_RECORDED' : agreedVal !== oldAgreed ? 'AMOUNT_UPDATED' : 'PAYMENT_UPDATED';
        await logCompactMemberEvent(
          actionType,
          `${memberName}: ${targetSnap.title || targetSnap.type}${targetSnap.clientName ? ` (${targetSnap.clientName})` : ''} — Agreed ₹${oldAgreed.toLocaleString('en-IN')} → ₹${agreedVal.toLocaleString('en-IN')}, Paid ₹${oldPaid.toLocaleString('en-IN')} → ₹${paidVal.toLocaleString('en-IN')}`,
          {
            type: targetSnap.type,
            title: targetSnap.title,
            client_name: targetSnap.clientName,
            old_agreed: oldAgreed,
            agreed: agreedVal,
            old_paid: oldPaid,
            paid: paidVal,
            due: Math.max(0, agreedVal - paidVal),
            mode: pMode,
            date: pDate,
            notes: pNotes,
          }
        );

        // Bust cached team overview on next fetch so payment NEVER reverts to stale SWR snapshot
        if (typeof window !== 'undefined' && memberId) {
          window.dispatchEvent(
            new CustomEvent('team_finance_updated', {
              detail: {
                memberId,
                assignmentId: targetSnap.id,
                amount,
                newAgreed: finalAgreed,
                newPaid: finalPaid,
                newBalance: finalBalance,
                summary: updatedMetrics,
                fresh: true,
              },
            })
          );
        }

        if (typeof (window as any).mutate === 'function') {
          (window as any).mutate(
            (key: any) =>
              typeof key === 'string' &&
              (key.includes('expenses') || key.includes('analytics') || key.includes('team') || key.includes('finance')),
            undefined,
            { revalidate: true }
          );
        }

        if (isHistoryOpen) {
          loadMemberHistory();
        }
        showToast(`Saved! Amount: ₹${agreedVal.toLocaleString('en-IN')} • Paid: ₹${paidVal.toLocaleString('en-IN')}`);
      } catch (bgErr) {
        console.error('[TeamMemberFinanceDrawer] Payment persistence error:', bgErr);
        showToast('Could not save payment to database. Please retry.');
      }
    } catch (err) {
      console.error('[TeamMemberFinanceDrawer] Failed to record payment:', err);
    } finally {
      setSubmittingPayment(false);
    }
  };

  // Filtered Post-Production & Album Month Groups
  const filteredDeliverablesList = useMemo(() => {
    return deliverables.filter((deliv) => {
      const isSettled = deliv.balance_amount <= 0 && deliv.agreed_amount > 0;
      if (deliverablesFilter === 'paid') return isSettled;
      if (deliverablesFilter === 'pending') return !isSettled;
      return true;
    });
  }, [deliverables, deliverablesFilter]);

  const deliverableMonthGroups = useMemo(() => {
    return groupByMonthFromCurrentDate(
      filteredDeliverablesList,
      (d) => d.due_date || d.created_at || '',
      (d) => ({
        amount: Number(d.agreed_amount) || 0,
        paid: Number(d.paid_amount) || 0,
        due: Math.max(0, (Number(d.agreed_amount) || 0) - (Number(d.paid_amount) || 0)),
      })
    );
  }, [filteredDeliverablesList]);

  const filteredAlbumOrdersList = useMemo(() => {
    return albumOrders.filter((order) => {
      const isSettled = order.balance_amount <= 0 && order.total_amount > 0;
      if (albumOrdersFilter === 'paid') return isSettled;
      if (albumOrdersFilter === 'pending') return !isSettled;
      if (albumOrdersFilter === 'printing') return order.order_status !== 'DELIVERED' && order.order_status !== 'Delivered';
      return true;
    });
  }, [albumOrders, albumOrdersFilter]);

  const albumMonthGroups = useMemo(() => {
    return groupByMonthFromCurrentDate(
      filteredAlbumOrdersList,
      (o) => o.due_date || o.delivery_date || o.order_date || o.created_at || '',
      (o) => ({
        amount: Number(o.total_amount) || 0,
        paid: Number(o.paid_amount) || 0,
        due: Math.max(0, (Number(o.total_amount) || 0) - (Number(o.paid_amount) || 0)),
      })
    );
  }, [filteredAlbumOrdersList]);

  if (!isOpen || !member) return null;

  const headerPaidPct =
    consolidatedHeaderTotals.amount > 0
      ? Math.min(100, Math.round((consolidatedHeaderTotals.paid / consolidatedHeaderTotals.amount) * 100))
      : consolidatedHeaderTotals.paid > 0
      ? 100
      : 0;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/30 backdrop-blur-xs">
        {/* Light Toast Notification */}
        <AnimatePresence>
          {toastMessage && (
            <motion.div
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -16, scale: 0.96 }}
              className="fixed top-5 right-5 z-[100020] bg-white text-slate-800 px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 border border-emerald-200 max-w-sm pointer-events-auto"
            >
              <div className="w-7 h-7 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 border border-emerald-200/70">
                <CheckCircle2 className="w-4 h-4" />
              </div>
              <p className="text-xs font-bold text-slate-800">{toastMessage}</p>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-transparent"
        />

        {/* Responsive Modal Shell (Mobile Bottom Sheet -> Tablet/Desktop Centered Clean Card) */}
        <motion.div
          initial={{ opacity: 0, scale: 0.97, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 16 }}
          transition={{ type: 'spring', damping: 28, stiffness: 300 }}
          className="w-full sm:w-[96vw] max-w-5xl bg-[#FAF9F6] rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[95vh] h-[94vh] sm:h-[90vh] flex flex-col overflow-hidden z-10 font-sans border border-slate-200/90"
          onClick={(e) => e.stopPropagation()}
        >
          {/* ── 1. MINIMAL LIGHT HEADER ── */}
          <div className="px-4 py-3.5 sm:px-6 sm:py-4 bg-white border-b border-slate-200/80 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200/80 overflow-hidden flex items-center justify-center shrink-0 text-amber-700 font-black text-sm">
                {member.avatar_url ? (
                  <img src={member.avatar_url} alt={member.name} className="w-full h-full object-cover" />
                ) : (
                  <span>{member.name.slice(0, 2).toUpperCase()}</span>
                )}
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h2 className="text-sm sm:text-base font-black text-slate-900 truncate">{member.name}</h2>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/70">
                    {member.primary_role || 'Crew'}
                  </span>
                  {Boolean(member.default_daily_rate && Number(member.default_daily_rate) > 0) &&
                    (() => {
                      const isMonthlyRate = member.payout_frequency === 'monthly' || (isInHouse && member.payout_frequency !== 'daily');
                      return (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                          <IndianRupee className="w-2.5 h-2.5" />
                          <span>
                            {Number(member.default_daily_rate).toLocaleString('en-IN')}/{isMonthlyRate ? 'mo' : 'day'}
                          </span>
                        </span>
                      );
                    })()}
                  {isInHouse && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200/70">
                      In-House
                    </span>
                  )}
                  {isReadOnly && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200/70 inline-flex items-center gap-1">
                      <Eye className="w-3 h-3" />
                      <span>Read-Only</span>
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3 text-[11px] text-slate-500 mt-0.5 flex-wrap">
                  {member.phone && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3 h-3 text-amber-600" />
                      <span>{member.phone}</span>
                    </span>
                  )}
                  {member.email && (
                    <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
                      <Mail className="w-3 h-3 text-amber-600 shrink-0" />
                      <span className="truncate">{member.email}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <HoverIconTip label="Generate Invoice / Statement PDF">
                <button
                  type="button"
                  onClick={() => setIsStatementModalOpen(true)}
                  className="px-2.5 h-8 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black border border-emerald-700 flex items-center gap-1.5 cursor-pointer transition shadow-2xs"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Invoice PDF</span>
                </button>
              </HoverIconTip>
              <HoverIconTip label="Member History">
                <button
                  type="button"
                  onClick={() => {
                    setIsHistoryOpen(true);
                    loadMemberHistory();
                  }}
                  className="w-8 h-8 rounded-xl bg-slate-50 hover:bg-amber-50 text-slate-500 hover:text-amber-700 border border-slate-200/80 flex items-center justify-center cursor-pointer transition"
                >
                  <History className="w-3.5 h-3.5" />
                </button>
              </HoverIconTip>
              <HoverIconTip label="Refresh Ledger">
                <button
                  type="button"
                  onClick={() => loadData()}
                  className="w-8 h-8 rounded-xl bg-slate-50 hover:bg-amber-50 text-slate-500 hover:text-amber-700 border border-slate-200/80 flex items-center justify-center cursor-pointer transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-amber-600' : ''}`} />
                </button>
              </HoverIconTip>
              <HoverIconTip label="Close">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-8 h-8 rounded-xl bg-slate-50 hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200/80 flex items-center justify-center cursor-pointer transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </HoverIconTip>
            </div>
          </div>

          {/* ── 2. CONSOLIDATED LIGHT SUMMARY STRIP (100% PARITY WITH OUTSIDE LIST) ── */}
          <div className="px-4 py-3 sm:px-6 bg-gradient-to-r from-amber-50/70 via-orange-50/30 to-white border-b border-slate-200/80 space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-4 sm:gap-6">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Amount</span>
                  <span className="text-sm sm:text-lg font-black text-slate-900 font-mono">
                    ₹{consolidatedHeaderTotals.amount.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="h-6 w-px bg-slate-200/80" />
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 block">Paid</span>
                  <span className="text-sm sm:text-lg font-black text-emerald-600 font-mono">
                    ₹{consolidatedHeaderTotals.paid.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="h-6 w-px bg-slate-200/80" />
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 block">Due</span>
                  <span
                    className={`text-sm sm:text-lg font-black font-mono ${
                      consolidatedHeaderTotals.due > 0 ? 'text-amber-700' : 'text-slate-400'
                    }`}
                  >
                    ₹{consolidatedHeaderTotals.due.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>

              {/* Date Range Pills */}
              <div className="flex items-center gap-1 bg-white/90 p-1 rounded-xl border border-slate-200/80">
                {(
                  [
                    { id: 'all', label: 'All Time' },
                    { id: 'this_month', label: 'This Month' },
                    { id: 'this_year', label: 'This Year' },
                    { id: 'custom', label: 'Custom' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setShootDateScope(opt.id)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                      shootDateScope === opt.id
                        ? 'bg-amber-500 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {shootDateScope === 'custom' && (
              <div className="flex items-center gap-2 pt-0.5">
                <input
                  type="date"
                  value={shootCustomStartDate}
                  onChange={(e) => setShootCustomStartDate(e.target.value)}
                  className="h-7 px-2 text-[11px] font-semibold bg-white border border-slate-200 rounded-lg text-slate-800"
                />
                <span className="text-[10px] font-bold text-slate-400">to</span>
                <input
                  type="date"
                  value={shootCustomEndDate}
                  onChange={(e) => setShootCustomEndDate(e.target.value)}
                  className="h-7 px-2 text-[11px] font-semibold bg-white border border-slate-200 rounded-lg text-slate-800"
                />
              </div>
            )}

            <div className="h-1 w-full rounded-full bg-slate-200/70 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  consolidatedHeaderTotals.due === 0 && consolidatedHeaderTotals.amount > 0 ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
                style={{ width: `${headerPaidPct}%` }}
              />
            </div>
          </div>

          {/* ── 3. NAVIGATION TABS (ICONS + LABELS, ZERO EMOJIS, LIGHT TONE) ── */}
          <div className="px-3 sm:px-6 py-2 bg-white border-b border-slate-200/80 flex items-center gap-1.5 shrink-0 overflow-x-auto">
            {[
              { id: 'bookings' as const, label: 'Bookings', full: 'Shoot Bookings & Events', Icon: Calendar, count: filteredShoots.length, show: true },
              { id: 'deliverables' as const, label: 'Post-Production', full: 'Post-Production & Edits', Icon: Film, count: deliverables.length, show: true },
              { id: 'album_printing' as const, label: 'Album Lab', full: 'Album Designing & Printing Lab', Icon: BookOpen, count: albumOrders.length, show: albumOrders.length > 0 || isLab },
              { id: 'payroll' as const, label: 'Payroll', full: 'Monthly Payroll & Salary', Icon: Wallet, count: salaryRecords.length, show: true },
              { id: 'analytics' as const, label: 'Analytics', full: 'Analytics Overview', Icon: BarChart3, count: null, show: true },
              { id: 'trash' as const, label: 'Trash', full: 'Deleted Items Trash (Excluded from Totals)', Icon: Trash2, count: trashItems.length, show: true },
            ]
              .filter((t) => t.show)
              .map((tab) => {
                const TabIcon = tab.Icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    title={tab.full}
                    onClick={() => setActiveTab(tab.id)}
                    className={`py-1.5 px-3 rounded-xl text-xs font-bold transition cursor-pointer shrink-0 flex items-center gap-1.5 border ${
                      active
                        ? 'bg-amber-50 text-amber-800 border-amber-300 shadow-2xs'
                        : 'bg-white text-slate-600 border-slate-200/70 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <TabIcon className={`w-3.5 h-3.5 ${active ? 'text-amber-600' : 'text-slate-400'}`} />
                    <span>{tab.label}</span>
                    {tab.count !== null && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                          active ? 'bg-amber-200/70 text-amber-900' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
          </div>

          {/* ── 4. SCROLLABLE LIGHT INTERIOR ── */}
          <div className="flex-1 overflow-y-auto min-h-0 p-3.5 sm:p-6 space-y-4">
            {/* ══════════════════════════════════════════════════════════════
                TAB 1: BOOKINGS & EVENTS (MONTH-WISE + REFERENCE CARD DESIGN)
               ══════════════════════════════════════════════════════════════ */}
            {activeTab === 'bookings' && (
              <div className="space-y-3.5">
                {/* Search + Quick To-Pay/Settled Pills + Collapse/Expand Months + Add Button */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={shootSearchQuery}
                      onChange={(e) => setShootSearchQuery(e.target.value)}
                      placeholder="Search couple, function, role, venue, or date..."
                      className="w-full h-9 pl-9 pr-8 bg-white border border-slate-200/90 focus:border-amber-400 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 outline-none transition shadow-2xs"
                    />
                    {shootSearchQuery && (
                      <button
                        type="button"
                        title="Clear search"
                        onClick={() => setShootSearchQuery('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    {/* All / Due / Upcoming / Settled Segmented Pill */}
                    <div className="flex items-center bg-white p-0.5 rounded-xl border border-slate-200/90">
                      {[
                        { id: 'all' as const, label: `All (${filteredShoots.length})` },
                        { id: 'to_pay' as const, label: `Due (${shootsTabTotals.toPayCount})` },
                        { id: 'upcoming' as const, label: `Upcoming (${shootsTabTotals.upcomingCount})` },
                        { id: 'settled' as const, label: `Paid (${shootsTabTotals.settledCount})` },
                      ].map((seg) => (
                        <button
                          key={seg.id}
                          type="button"
                          onClick={() => setShootsSettlementView(seg.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                            shootsSettlementView === seg.id
                              ? seg.id === 'upcoming'
                                ? 'bg-sky-500 text-white shadow-2xs'
                                : 'bg-amber-500 text-white shadow-2xs'
                              : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          {seg.label}
                        </button>
                      ))}
                    </div>

                    {shootMonthGroups.length > 1 && (
                      <HoverIconTip label={allMonthsCollapsed ? 'Show All Months' : 'Hide All Months'}>
                        <button
                          type="button"
                          onClick={handleToggleAllMonths}
                          className="h-9 w-9 rounded-xl bg-white border border-slate-200/90 hover:bg-amber-50 text-slate-600 hover:text-amber-700 flex items-center justify-center cursor-pointer transition"
                        >
                          <ChevronsUpDown className="w-4 h-4" />
                        </button>
                      </HoverIconTip>
                    )}

                    {!isReadOnly && (
                      <HoverIconTip label="Add Custom Event">
                        <button
                          type="button"
                          onClick={() => setIsAddEventOpen(!isAddEventOpen)}
                          className="h-9 px-3 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs shadow-2xs flex items-center gap-1.5 cursor-pointer transition"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Add Event</span>
                        </button>
                      </HoverIconTip>
                    )}
                  </div>
                </div>

                {/* Year Pills if multi-year */}
                {availableShootsYears.length > 1 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setShootsYearFilter('All')}
                      className={`px-2.5 py-0.5 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                        shootsYearFilter === 'All'
                          ? 'bg-amber-50 text-amber-800 border-amber-300'
                          : 'bg-white text-slate-500 border-slate-200/80 hover:bg-slate-50'
                      }`}
                    >
                      All Years ({studioShoots.length})
                    </button>
                    {availableShootsYears.map((yr) => {
                      const yrCount = studioShoots.filter((s) =>
                        String(s.event_date || s.sub_event?.event_date || s.created_at || '').startsWith(yr)
                      ).length;
                      return (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => setShootsYearFilter(yr)}
                          className={`px-2.5 py-0.5 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                            shootsYearFilter === yr
                              ? 'bg-amber-50 text-amber-800 border-amber-300'
                              : 'bg-white text-slate-500 border-slate-200/80 hover:bg-slate-50'
                          }`}
                        >
                          {yr} ({yrCount})
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Add Custom Event Form */}
                {isAddEventOpen && (
                  <div className="p-4 rounded-2xl bg-white border border-amber-300 shadow-sm space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <span className="text-xs font-bold text-slate-900">Add Custom Shoot Assignment</span>
                      <button type="button" onClick={() => setIsAddEventOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                      <input
                        type="text"
                        placeholder="Couple Name *"
                        value={newEventClient}
                        onChange={(e) => setNewEventClient(e.target.value)}
                        className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:border-amber-400 outline-none"
                      />
                      <input
                        type="text"
                        placeholder="Function (e.g. Haldi, Reception)"
                        value={newEventName}
                        onChange={(e) => setNewEventName(e.target.value)}
                        className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:border-amber-400 outline-none"
                      />
                      <input
                        type="date"
                        value={newEventDate}
                        onChange={(e) => setNewEventDate(e.target.value)}
                        className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:bg-white focus:border-amber-400 outline-none"
                      />
                      <input
                        type="number"
                        placeholder="Amount (₹)"
                        value={newEventAgreedAmount}
                        onChange={(e) => setNewEventAgreedAmount(e.target.value)}
                        className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 font-mono focus:bg-white focus:border-amber-400 outline-none"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={async () => {
                          if (newEventClient && newEventAgreedAmount !== '') {
                            await saveOrUpdateEventPayout(workspaceId, {
                              member_id: member.id,
                              member_name: member.name,
                              client_name: newEventClient,
                              event_name: newEventName,
                              event_date: newEventDate,
                              role: newEventRole,
                              agreed_amount: Number(newEventAgreedAmount) || 0,
                            });
                            setIsAddEventOpen(false);
                            setNewEventClient('');
                            setNewEventAgreedAmount('');
                            loadData();
                          }
                        }}
                        className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl cursor-pointer transition"
                      >
                        Save Shoot
                      </button>
                    </div>
                  </div>
                )}

                {/* Month-Wise Grouped Shoot Cards */}
                {isRefreshing && studioShoots.length === 0 ? (
                  <div className="p-10 text-center bg-white rounded-2xl border border-slate-200/80 space-y-2">
                    <div className="w-6 h-6 border-2 border-amber-500 border-t-transparent rounded-full animate-spin mx-auto" />
                    <p className="text-xs font-semibold text-slate-600">Loading shoot assignments...</p>
                  </div>
                ) : shootMonthGroups.length === 0 ? (
                  <div className="p-10 text-center bg-white rounded-2xl border border-slate-200/80 space-y-2">
                    <div className="w-11 h-11 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-200/70">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-bold text-slate-800">
                      {shootsSettlementView === 'to_pay'
                        ? 'Nothing due to pay'
                        : shootsSettlementView === 'upcoming'
                        ? 'No upcoming shoots'
                        : shootSearchQuery
                        ? 'No matching shoots'
                        : 'No shoot assignments'}
                    </p>
                    <p className="text-xs text-slate-400">
                      {shootsSettlementView === 'to_pay'
                        ? 'Every completed shoot assignment for this member is settled.'
                        : shootsSettlementView === 'upcoming'
                        ? 'Future scheduled shoots will appear here before the shoot date.'
                        : 'Assigned wedding functions and shoots will appear here grouped by month.'}
                    </p>
                    {shootsSettlementView !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setShootsSettlementView('all')}
                        className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>See all shoots</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {shootMonthGroups.map((group) => {
                      const isCollapsed = Boolean(collapsedMonths[group.ym]);
                      return (
                        <div key={group.ym} className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
                          {/* Clickable Month Header with Show/Hide Icon */}
                          <div
                            onClick={() => toggleMonthCollapse(group.ym)}
                            className="px-3.5 py-2.5 sm:px-4 bg-slate-50/70 hover:bg-amber-50/40 border-b border-slate-100 flex items-center justify-between gap-2 cursor-pointer select-none transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-slate-400">
                                {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4 text-amber-600" />}
                              </span>
                              <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">{group.label}</span>
                              {group.isCurrent && (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800 border border-amber-200/80">
                                  Current Month
                                </span>
                              )}
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-white text-slate-600 border border-slate-200/80">
                                {group.items.length}
                              </span>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              <div className="hidden sm:flex items-center gap-2.5 text-[11px] font-mono">
                                <span className="text-slate-500">
                                  Amt: <strong className="text-slate-800">₹{group.amount.toLocaleString('en-IN')}</strong>
                                </span>
                                <span className="text-emerald-600 font-bold">Paid: ₹{group.paid.toLocaleString('en-IN')}</span>
                                {group.due > 0 && <span className="text-amber-700 font-bold">Due: ₹{group.due.toLocaleString('en-IN')}</span>}
                              </div>
                              <HoverIconTip label={isCollapsed ? `Show ${group.label}` : `Hide ${group.label}`}>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleMonthCollapse(group.ym);
                                  }}
                                  className="w-7 h-7 rounded-lg bg-white border border-slate-200/80 hover:border-amber-300 text-slate-500 hover:text-amber-700 flex items-center justify-center cursor-pointer"
                                >
                                  {isCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                                </button>
                              </HoverIconTip>
                            </div>
                          </div>

                          {/* Single-Column Stacked Cards (Date-wise, Due First) */}
                          {!isCollapsed && (
                            <div className="p-3 sm:p-3.5 flex flex-col gap-3 bg-[#FAF9F6]/50">
                              {group.items.map((payout) => {
                                const rawCardAgreed = Number(payout.agreed_amount) || 0;
                                const cardPaid = Number(payout.paid_amount || 0);
                                const cardAmount = isDefaultInHouseShootFee(rawCardAgreed, cardPaid) ? 0 : rawCardAgreed;
                                const cardDue = Math.max(0, cardAmount - cardPaid);
                                const isPaid = (cardAmount > 0 && cardDue <= 0) || payout.status === 'PAID' || payout.status === 'completed';
                                const isPartly = !isPaid && cardPaid > 0 && cardDue > 0;
                                const paidBarPct = cardAmount > 0 ? Math.min(100, Math.round((cardPaid / cardAmount) * 100)) : isPaid ? 100 : 0;

                                const displayClient = resolveClientName(payout);
                                const displayEvent = payout.event_name || payout.sub_event?.event_title || 'Shoot Event';
                                const cardEventDate = payout.event_date || payout.sub_event?.event_date || payout.created_at;
                                const isUpcomingCard = isShootUpcoming(cardEventDate);
                                const dbadge = parseDateBadge(cardEventDate);

                                const openEditModal = () => {
                                  setPaymentTarget({
                                    type: 'EVENT',
                                    id: payout.id,
                                    title: displayEvent,
                                    clientName: displayClient,
                                    totalAmount: cardAmount,
                                    paidAmount: cardPaid,
                                    balanceAmount: cardDue,
                                    role: payout.role,
                                    projectId: payout.project_id || (payout as any).project?.id,
                                    subEventId: payout.sub_event_id || (payout as any).sub_event?.id,
                                    assignmentId: payout.id,
                                    paymentDate: (payout as any).payment_date,
                                    paymentMethod: (payout as any).payment_method,
                                    notes: (payout as any).notes,
                                  });
                                  setPaymentAmount(String(cardDue > 0 ? cardDue : cardPaid > 0 ? cardPaid : cardAmount > 0 ? cardAmount : '0'));
                                  setIsPaymentModalOpen(true);
                                };

                                return (
                                  <div
                                    key={payout.id}
                                    className="p-3.5 rounded-2xl bg-white border border-slate-200/85 hover:border-amber-300/90 transition-all shadow-2xs flex flex-col justify-between gap-3"
                                  >
                                    {/* Top Row: Date Box + Couple/Function/Role/Venue + Status & Edit Icon */}
                                    <div className="flex items-start justify-between gap-2.5">
                                      <div className="flex items-start gap-3 min-w-0 flex-1">
                                        {/* Reference-style Date Badge Box */}
                                        <div className="w-12 h-12 rounded-2xl bg-amber-50/90 border border-amber-200/70 flex flex-col items-center justify-center shrink-0">
                                          <span className="text-sm font-black text-amber-900 leading-none">{dbadge.day}</span>
                                          <span className="text-[9px] font-bold text-amber-700 uppercase tracking-wider mt-0.5">{dbadge.mon}</span>
                                        </div>

                                        <div className="min-w-0 flex-1">
                                          <h4 className="text-sm font-bold text-slate-900 truncate leading-snug">{displayClient}</h4>
                                          <p className="text-xs font-semibold text-amber-700 truncate">
                                            {displayEvent}
                                            {payout.role ? <span className="text-slate-500 font-medium"> • {payout.role}</span> : null}
                                          </p>
                                          <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400 flex-wrap">
                                            <span className="inline-flex items-center gap-1">
                                              <Calendar className="w-3 h-3 text-slate-400" />
                                              <span>{dbadge.full}</span>
                                              {dbadge.rel && <span className="text-amber-600 font-semibold">• {dbadge.rel}</span>}
                                            </span>
                                            {payout.venue && (
                                              <span className="inline-flex items-center gap-1 truncate max-w-[180px]" title={payout.venue}>
                                                <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                                <span className="truncate">{payout.venue}</span>
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      </div>

                                      {/* Status Pill + Icon Actions */}
                                      <div className="flex items-center gap-1 shrink-0">
                                        <span
                                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 border ${
                                            isPaid
                                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                              : isUpcomingCard
                                              ? 'bg-sky-50 text-sky-700 border-sky-200'
                                              : isPartly
                                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                                              : cardAmount === 0
                                              ? 'bg-slate-50 text-slate-500 border-slate-200'
                                              : 'bg-orange-50 text-orange-700 border-orange-200'
                                          }`}
                                        >
                                          {isPaid ? (
                                            <>
                                              <CheckCircle2 className="w-3 h-3" />
                                              <span>Paid</span>
                                            </>
                                          ) : isUpcomingCard ? (
                                            <>
                                              <Clock className="w-3 h-3" />
                                              <span>Upcoming</span>
                                            </>
                                          ) : isPartly ? (
                                            <>
                                              <Clock className="w-3 h-3" />
                                              <span>Partly paid</span>
                                            </>
                                          ) : cardAmount === 0 ? (
                                            <>
                                              <MinusCircle className="w-3 h-3" />
                                              <span>₹0 Rate</span>
                                            </>
                                          ) : (
                                            <>
                                              <AlertCircle className="w-3 h-3" />
                                              <span>Due</span>
                                            </>
                                          )}
                                        </span>

                                        {!isReadOnly && (
                                          <HoverIconTip label="Edit Amount / Record Payment">
                                            <button
                                              type="button"
                                              onClick={openEditModal}
                                              className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-amber-50 hover:border-amber-300 text-slate-500 hover:text-amber-700 flex items-center justify-center cursor-pointer transition"
                                            >
                                              <Pencil className="w-3.5 h-3.5" />
                                            </button>
                                          </HoverIconTip>
                                        )}

                                        {!isReadOnly && (
                                          <HoverIconTip label="Move to Trash">
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setTrashConfirmTarget({
                                                  item_type: 'booking',
                                                  item_id: payout.id,
                                                  title: `${payout.client_name || 'Client'} — ${payout.event_title || 'Shoot'}`,
                                                  subtitle: payout.role_label || payout.venue_name || 'Booking',
                                                  event_date: payout.event_date || '',
                                                  amount: cardAmount,
                                                  paid_amount: cardPaid,
                                                  due_amount: cardDue,
                                                  snapshot: payout as any,
                                                })
                                              }
                                              className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-300 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer transition"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </HoverIconTip>
                                        )}

                                        <HoverIconTip label="Download Shoot Voucher">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setPayoutForPdf(payout);
                                              setIsEventPdfModalOpen(true);
                                            }}
                                            className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer transition"
                                          >
                                            <Download className="w-3.5 h-3.5" />
                                          </button>
                                        </HoverIconTip>
                                      </div>
                                    </div>

                                    {/* Reference-Style 3-Column Strip (Amount / Paid / Due) + Progress Bar */}
                                    <div className="bg-slate-50/80 rounded-xl p-2.5 border border-slate-100 space-y-2">
                                      <div className="grid grid-cols-3 gap-2 text-center">
                                        <div>
                                          <span className="text-[10px] font-medium text-slate-400 block">Amount</span>
                                          <span className="text-xs font-bold text-slate-900 font-mono">
                                            ₹{cardAmount.toLocaleString('en-IN')}
                                          </span>
                                        </div>
                                        <div>
                                          <span className="text-[10px] font-medium text-slate-400 block">Paid</span>
                                          <span className="text-xs font-bold text-emerald-600 font-mono">
                                            ₹{cardPaid.toLocaleString('en-IN')}
                                          </span>
                                          {cardPaid > 0 && (payout.payment_date || (payout as any).paid_date) && (
                                            <span className="block text-[9.5px] font-semibold text-emerald-700/80 font-mono mt-0.5">
                                              {formatShortDate(payout.payment_date || (payout as any).paid_date)}
                                            </span>
                                          )}
                                        </div>
                                        <div>
                                          <span className="text-[10px] font-medium text-slate-400 block">Due</span>
                                          <span className={`text-xs font-bold font-mono ${cardDue > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                                            ₹{cardDue.toLocaleString('en-IN')}
                                          </span>
                                        </div>
                                      </div>
                                      <div className="h-1 w-full rounded-full bg-slate-200/70 overflow-hidden">
                                        <div
                                          className={`h-full rounded-full transition-all ${isPaid ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                          style={{ width: `${paidBarPct}%` }}
                                        />
                                      </div>
                                    </div>

                                    {/* Minimal Light Action Button (Record Payment when Due, subtle Edit otherwise) */}
                                    {!isReadOnly && (
                                      <button
                                        type="button"
                                        onClick={openEditModal}
                                        className={`w-full py-2 font-bold text-xs rounded-xl cursor-pointer flex items-center justify-center gap-1.5 transition border ${
                                          cardDue > 0
                                            ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-500 shadow-2xs'
                                            : 'bg-white hover:bg-amber-50/70 text-slate-600 hover:text-amber-800 border-slate-200/80'
                                        }`}
                                      >
                                        <CreditCard className="w-3.5 h-3.5" />
                                        <span>{cardDue > 0 ? 'Record payment' : 'Edit amount / payment'}</span>
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════
                TAB 2: POST-PRODUCTION & DELIVERABLES (MONTH-WISE LIGHT UI)
               ══════════════════════════════════════════════════════════════ */}
            {activeTab === 'deliverables' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Film className="w-4 h-4 text-amber-600" />
                    <span className="text-xs sm:text-sm font-bold text-slate-900">Post-Production &amp; Editing Tasks</span>
                  </div>

                  <div className="flex items-center gap-1 p-0.5 bg-white border border-slate-200/90 rounded-xl">
                    {[
                      { id: 'all', label: 'All' },
                      { id: 'pending', label: 'Due' },
                      { id: 'paid', label: 'Settled' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setDeliverablesFilter(f.id as any)}
                        className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition cursor-pointer ${
                          deliverablesFilter === f.id ? 'bg-amber-500 text-white shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {deliverableMonthGroups.length === 0 ? (
                  <div className="p-10 text-center bg-white rounded-2xl border border-slate-200/80 space-y-1.5">
                    <Sparkles className="w-8 h-8 text-slate-300 mx-auto mb-1" />
                    <p className="text-xs font-bold text-slate-700">No Post-Production Tasks</p>
                    <p className="text-[11px] text-slate-400">Assigned editing deliverables from Post-Production will appear here.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {deliverableMonthGroups.map((group) => {
                      const groupKey = `deliv_${group.ym}`;
                      const isCollapsed = Boolean(collapsedMonths[groupKey]);
                      return (
                        <div key={groupKey} className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
                          <div
                            onClick={() => toggleMonthCollapse(groupKey)}
                            className="px-4 py-2.5 bg-slate-50/70 hover:bg-amber-50/40 border-b border-slate-100 flex items-center justify-between cursor-pointer select-none"
                          >
                            <div className="flex items-center gap-2">
                              {isCollapsed ? <ChevronRight className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-amber-600" />}
                              <span className="text-xs sm:text-sm font-bold text-slate-900">{group.label}</span>
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-white text-slate-600 border border-slate-200/80">
                                {group.items.length}
                              </span>
                            </div>
                            <HoverIconTip label={isCollapsed ? 'Show Month' : 'Hide Month'}>
                              <span className="w-7 h-7 rounded-lg bg-white border border-slate-200/80 flex items-center justify-center text-slate-500">
                                {isCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                              </span>
                            </HoverIconTip>
                          </div>

                          {!isCollapsed && (
                            <div className="p-3 sm:p-3.5 flex flex-col gap-3 bg-[#FAF9F6]/50">
                              {group.items.map((deliv) => {
                                const amt = Number(deliv.agreed_amount) || 0;
                                const pd = Number(deliv.paid_amount) || 0;
                                const due = Math.max(0, amt - pd);
                                const isSettled = due <= 0 && amt > 0;
                                const db = parseDateBadge(deliv.due_date || deliv.created_at);
                                const pct = amt > 0 ? Math.min(100, Math.round((pd / amt) * 100)) : 0;

                                const openEdit = () => {
                                  setPaymentTarget({
                                    type: 'DELIVERABLE',
                                    id: deliv.id,
                                    title: deliv.title,
                                    clientName: deliv.client_name,
                                    totalAmount: amt,
                                    paidAmount: pd,
                                    balanceAmount: due,
                                    projectId: deliv.project_id,
                                    notes: deliv.notes,
                                  });
                                  setPaymentAmount(due > 0 ? String(due) : String(pd));
                                  setIsPaymentModalOpen(true);
                                };

                                return (
                                  <div
                                    key={deliv.id}
                                    className="p-3.5 rounded-2xl bg-white border border-slate-200/85 hover:border-amber-300/90 transition space-y-3 shadow-2xs"
                                  >
                                    <div className="flex items-start justify-between gap-2.5">
                                      <div className="flex items-start gap-3 min-w-0">
                                        <div className="w-12 h-12 rounded-2xl bg-amber-50/90 border border-amber-200/70 flex flex-col items-center justify-center shrink-0">
                                          <span className="text-sm font-black text-amber-900 leading-none">{db.day}</span>
                                          <span className="text-[9px] font-bold text-amber-700 uppercase mt-0.5">{db.mon}</span>
                                        </div>
                                        <div className="min-w-0">
                                          <h4 className="text-sm font-bold text-slate-900 truncate">{deliv.client_name || 'Client Project'}</h4>
                                          <p className="text-xs font-semibold text-amber-700 truncate">
                                            {deliv.title} <span className="text-slate-400 font-medium">• {deliv.category || 'Editing'}</span>
                                          </p>
                                          <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-500 flex-wrap">
                                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">{deliv.status}</span>
                                            {deliv.specs && <span>{deliv.specs}</span>}
                                          </div>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-1 shrink-0">
                                        <span
                                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 border ${
                                            isSettled
                                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                              : amt === 0
                                              ? 'bg-slate-50 text-slate-500 border-slate-200'
                                              : 'bg-amber-50 text-amber-700 border-amber-200'
                                          }`}
                                        >
                                          {isSettled ? <CheckCircle2 className="w-3 h-3" /> : amt === 0 ? <MinusCircle className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                                          <span>{isSettled ? 'Paid' : amt === 0 ? '₹0 Rate' : 'Due'}</span>
                                        </span>
                                        {!isReadOnly && (
                                          <>
                                            <HoverIconTip label="Edit Amount / Record Payment">
                                              <button
                                                type="button"
                                                onClick={openEdit}
                                                className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-amber-50 text-slate-500 hover:text-amber-700 flex items-center justify-center cursor-pointer"
                                              >
                                                <Pencil className="w-3.5 h-3.5" />
                                              </button>
                                            </HoverIconTip>
                                            <HoverIconTip label="Move to Trash">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setTrashConfirmTarget({
                                                    item_type: 'post_production',
                                                    item_id: deliv.id,
                                                    title: `${deliv.client_name || 'Project'} — ${deliv.title || 'Deliverable'}`,
                                                    subtitle: deliv.category || 'Post-Production',
                                                    event_date: deliv.due_date || '',
                                                    amount: amt,
                                                    paid_amount: pd,
                                                    due_amount: due,
                                                    snapshot: deliv as any,
                                                  })
                                                }
                                                className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-300 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                              </button>
                                            </HoverIconTip>
                                          </>
                                        )}
                                      </div>
                                    </div>

                                    <div className="bg-slate-50/80 rounded-xl p-2.5 border border-slate-100 space-y-2">
                                      <div className="grid grid-cols-3 gap-2 text-center">
                                        <div>
                                          <span className="text-[10px] font-medium text-slate-400 block">Amount</span>
                                          <span className="text-xs font-bold text-slate-900 font-mono">₹{amt.toLocaleString('en-IN')}</span>
                                        </div>
                                        <div>
                                          <span className="text-[10px] font-medium text-slate-400 block">Paid</span>
                                          <span className="text-xs font-bold text-emerald-600 font-mono">₹{pd.toLocaleString('en-IN')}</span>
                                          {pd > 0 && ((deliv as any).paid_date || (deliv as any).payment_date) && (
                                            <span className="block text-[9.5px] font-semibold text-emerald-700/80 font-mono mt-0.5">
                                              {formatShortDate((deliv as any).paid_date || (deliv as any).payment_date)}
                                            </span>
                                          )}
                                        </div>
                                        <div>
                                          <span className="text-[10px] font-medium text-slate-400 block">Due</span>
                                          <span className={`text-xs font-bold font-mono ${due > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                                            ₹{due.toLocaleString('en-IN')}
                                          </span>
                                        </div>
                                      </div>
                                      <div className="h-1 w-full rounded-full bg-slate-200/70 overflow-hidden">
                                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                                      </div>
                                    </div>

                                    {!isReadOnly && (
                                      <button
                                        type="button"
                                        onClick={openEdit}
                                        className={`w-full py-2 font-bold text-xs rounded-xl cursor-pointer flex items-center justify-center gap-1.5 transition border ${
                                          due > 0
                                            ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-500'
                                            : 'bg-white hover:bg-amber-50 text-slate-600 border-slate-200/80'
                                        }`}
                                      >
                                        <CreditCard className="w-3.5 h-3.5" />
                                        <span>{due > 0 ? 'Record payment' : 'Edit amount / payment'}</span>
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════
                TAB 3: ALBUM DESIGNING & PRINTING LAB (CLEAN LIGHT UI)
               ══════════════════════════════════════════════════════════════ */}
            {activeTab === 'album_printing' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-amber-600" />
                    <span className="text-xs sm:text-sm font-bold text-slate-900">Album Designing &amp; Printing Orders</span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <div className="flex items-center gap-1 p-0.5 bg-white border border-slate-200/90 rounded-xl">
                      {[
                        { id: 'all', label: 'All' },
                        { id: 'pending', label: 'Due' },
                        { id: 'printing', label: 'Active' },
                        { id: 'paid', label: 'Settled' },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setAlbumOrdersFilter(f.id as any)}
                          className={`px-2.5 py-1 text-[11px] font-bold rounded-lg transition cursor-pointer ${
                            albumOrdersFilter === f.id ? 'bg-amber-500 text-white shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => setShowAddAlbumForm((prev) => !prev)}
                        className="h-8 px-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{showAddAlbumForm ? 'Close' : 'Add Order'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {showAddAlbumForm && (
                  <div className="p-4 bg-white border border-amber-300 rounded-2xl space-y-3 shadow-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
                      <input
                        type="text"
                        placeholder="Couple Name *"
                        value={newAlbumClientName}
                        onChange={(e) => setNewAlbumClientName(e.target.value)}
                        className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-400 outline-none"
                      />
                      <input
                        type="text"
                        placeholder="Album Type (e.g. 40 Sheets Photobook)"
                        value={newAlbumType}
                        onChange={(e) => setNewAlbumType(e.target.value)}
                        className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-400 outline-none"
                      />
                      <input
                        type="number"
                        placeholder="Amount (₹) *"
                        value={newAlbumAgreed}
                        onChange={(e) => setNewAlbumAgreed(e.target.value)}
                        className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono focus:bg-white focus:border-amber-400 outline-none"
                      />
                      <input
                        type="date"
                        value={newAlbumDueDate}
                        onChange={(e) => setNewAlbumDueDate(e.target.value)}
                        className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold focus:bg-white focus:border-amber-400 outline-none"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddAlbumForm(false)}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isSavingNewAlbum || !newAlbumClientName.trim() || !newAlbumAgreed}
                        onClick={async () => {
                          if (!newAlbumClientName.trim() || !newAlbumAgreed) return;
                          setIsSavingNewAlbum(true);
                          try {
                            const agreed = Number(newAlbumAgreed) || 0;
                            const created = await savePartnerAlbumOrder(workspaceId || '', {
                              partner_id: member.id,
                              partner_name: member.name,
                              client_name: newAlbumClientName.trim(),
                              album_type: newAlbumType.trim() || 'Luxury Photobook',
                              sheet_count: Number(newAlbumSheets) || 30,
                              total_amount: agreed,
                              paid_amount: 0,
                              order_status: 'PRINTING',
                              delivery_date: newAlbumDueDate,
                              due_date: newAlbumDueDate,
                            });
                            const nextOrds = [created, ...albumOrders];
                            setAlbumOrders(nextOrds);
                            const nextSum = recomputeUnifiedSummary(payouts, salaryRecords, nextOrds, deliverables);
                            setSummary(nextSum);
                            onFinancialUpdate?.(member.id, nextSum);
                            setNewAlbumClientName('');
                            setNewAlbumAgreed('');
                            setShowAddAlbumForm(false);
                            showToast('Album order added!');
                          } catch (err) {
                            console.error('Error saving album order:', err);
                          } finally {
                            setIsSavingNewAlbum(false);
                          }
                        }}
                        className="px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {isSavingNewAlbum ? 'Saving...' : 'Save Order'}
                      </button>
                    </div>
                  </div>
                )}

                {albumMonthGroups.length === 0 ? (
                  <div className="p-10 text-center bg-white rounded-2xl border border-slate-200/80 space-y-1.5">
                    <BookOpen className="w-8 h-8 text-slate-300 mx-auto mb-1" />
                    <p className="text-xs font-bold text-slate-700">No Album Orders Found</p>
                    <p className="text-[11px] text-slate-400">Assigned album design or printing orders will appear here.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {albumMonthGroups.map((group) => {
                      const gKey = `alb_${group.ym}`;
                      const isCollapsed = Boolean(collapsedMonths[gKey]);
                      return (
                        <div key={gKey} className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden shadow-2xs">
                          <div
                            onClick={() => toggleMonthCollapse(gKey)}
                            className="px-4 py-2.5 bg-slate-50/70 hover:bg-amber-50/40 border-b border-slate-100 flex items-center justify-between cursor-pointer select-none"
                          >
                            <div className="flex items-center gap-2">
                              {isCollapsed ? <ChevronRight className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-amber-600" />}
                              <span className="text-xs sm:text-sm font-bold text-slate-900">{group.label}</span>
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-white text-slate-600 border border-slate-200/80">
                                {group.items.length}
                              </span>
                            </div>
                            <HoverIconTip label={isCollapsed ? 'Show Month' : 'Hide Month'}>
                              <span className="w-7 h-7 rounded-lg bg-white border border-slate-200/80 flex items-center justify-center text-slate-500">
                                {isCollapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                              </span>
                            </HoverIconTip>
                          </div>

                          {!isCollapsed && (
                            <div className="p-3 sm:p-3.5 flex flex-col gap-3 bg-[#FAF9F6]/50">
                              {group.items.map((order) => {
                                const amt = Number(order.total_amount) || 0;
                                const pd = Number(order.paid_amount) || 0;
                                const due = Math.max(0, amt - pd);
                                const isSettled = due <= 0 && amt > 0;
                                const isDesigningOrder = order.category === 'album_design' || (order.role && /design/i.test(order.role));
                                const db = parseDateBadge(order.due_date || order.delivery_date || order.order_date || order.created_at);
                                const pct = amt > 0 ? Math.min(100, Math.round((pd / amt) * 100)) : 0;

                                const openEdit = () => {
                                  setPaymentTarget({
                                    id: order.id,
                                    title: `${isDesigningOrder ? 'Album Designing' : 'Album Printing'}: ${order.album_type || 'Wedding Album'}`,
                                    clientName: order.client_name,
                                    type: 'ALBUM',
                                    balanceAmount: due,
                                    totalAmount: amt,
                                    paidAmount: pd,
                                    role: isDesigningOrder ? 'Album Designer' : 'Printing Lab',
                                  });
                                  setIsPaymentModalOpen(true);
                                };

                                return (
                                  <div
                                    key={order.id}
                                    className="p-3.5 rounded-2xl bg-white border border-slate-200/85 hover:border-amber-300/90 transition space-y-3 shadow-2xs"
                                  >
                                    <div className="flex items-start justify-between gap-2.5">
                                      <div className="flex items-start gap-3 min-w-0">
                                        <div className="w-12 h-12 rounded-2xl bg-amber-50/90 border border-amber-200/70 flex flex-col items-center justify-center shrink-0">
                                          <span className="text-sm font-black text-amber-900 leading-none">{db.day}</span>
                                          <span className="text-[9px] font-bold text-amber-700 uppercase mt-0.5">{db.mon}</span>
                                        </div>
                                        <div className="min-w-0">
                                          <h4 className="text-sm font-bold text-slate-900 truncate">{order.client_name}</h4>
                                          <p className="text-xs font-semibold text-amber-700 truncate flex items-center gap-1">
                                            {isDesigningOrder ? <Sparkles className="w-3 h-3 shrink-0" /> : <Printer className="w-3 h-3 shrink-0" />}
                                            <span>{order.album_type || 'Wedding Album'}</span>
                                          </p>
                                          {order.sheet_count > 0 && (
                                            <span className="text-[10px] text-slate-400 font-medium block mt-0.5">
                                              {order.sheet_count} Sheets
                                            </span>
                                          )}
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-1 shrink-0">
                                        <select
                                          value={order.order_status || (isDesigningOrder ? 'In Progress' : 'PRINTING')}
                                          onChange={async (e) => {
                                            const newStatus = e.target.value;
                                            setAlbumOrders((prev) =>
                                              prev.map((o) => (o.id === order.id ? { ...o, order_status: newStatus } : o))
                                            );
                                            await savePartnerAlbumOrder(workspaceId || '', { ...order, order_status: newStatus });
                                          }}
                                          className="text-[10px] font-bold px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 cursor-pointer"
                                        >
                                          {isDesigningOrder ? (
                                            <>
                                              <option value="Pending">Pending</option>
                                              <option value="In Progress">In Design</option>
                                              <option value="Client Review">Client Review</option>
                                              <option value="Changes Requested">Revisions</option>
                                              <option value="Completed">Completed</option>
                                            </>
                                          ) : (
                                            <>
                                              <option value="Pending">Pending</option>
                                              <option value="Sent for Printing">Sent to Lab</option>
                                              <option value="Printing In Progress">Printing</option>
                                              <option value="Quality Check">Binding / QC</option>
                                              <option value="Dispatched">Dispatched</option>
                                              <option value="Delivered">Delivered</option>
                                            </>
                                          )}
                                        </select>

                                        {!isReadOnly && (
                                          <>
                                            <HoverIconTip label="Edit Amount / Record Payment">
                                              <button
                                                type="button"
                                                onClick={openEdit}
                                                className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-amber-50 text-slate-500 hover:text-amber-700 flex items-center justify-center cursor-pointer"
                                              >
                                                <Pencil className="w-3.5 h-3.5" />
                                              </button>
                                            </HoverIconTip>
                                            <HoverIconTip label="Move to Trash">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setTrashConfirmTarget({
                                                    item_type: getAlbumOrderTrashType(order),
                                                    item_id: order.id,
                                                    title: `${order.client_name || 'Client'} — ${order.album_type || (order as any).item_title || 'Album'}`,
                                                    subtitle: getAlbumOrderTrashType(order) === 'album_printing' ? 'Album Printing' : 'Album Design',
                                                    event_date: order.due_date || order.order_date || '',
                                                    amount: amt,
                                                    paid_amount: pd,
                                                    due_amount: due,
                                                    snapshot: order as any,
                                                  })
                                                }
                                                className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 hover:border-rose-300 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                                              >
                                                <Trash2 className="w-3.5 h-3.5" />
                                              </button>
                                            </HoverIconTip>
                                          </>
                                        )}
                                      </div>
                                    </div>

                                    <div className="bg-slate-50/80 rounded-xl p-2.5 border border-slate-100 space-y-2">
                                      <div className="grid grid-cols-3 gap-2 text-center">
                                        <div>
                                          <span className="text-[10px] font-medium text-slate-400 block">Amount</span>
                                          <span className="text-xs font-bold text-slate-900 font-mono">₹{amt.toLocaleString('en-IN')}</span>
                                        </div>
                                        <div>
                                          <span className="text-[10px] font-medium text-slate-400 block">Paid</span>
                                          <span className="text-xs font-bold text-emerald-600 font-mono">₹{pd.toLocaleString('en-IN')}</span>
                                          {pd > 0 && ((order as any).paid_date || (order as any).payment_date) && (
                                            <span className="block text-[9.5px] font-semibold text-emerald-700/80 font-mono mt-0.5">
                                              {formatShortDate((order as any).paid_date || (order as any).payment_date)}
                                            </span>
                                          )}
                                        </div>
                                        <div>
                                          <span className="text-[10px] font-medium text-slate-400 block">Due</span>
                                          <span className={`text-xs font-bold font-mono ${due > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                                            ₹{due.toLocaleString('en-IN')}
                                          </span>
                                        </div>
                                      </div>
                                      <div className="h-1 w-full rounded-full bg-slate-200/70 overflow-hidden">
                                        <div className={`h-full rounded-full ${isSettled ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${pct}%` }} />
                                      </div>
                                    </div>

                                    {!isReadOnly && (
                                      <button
                                        type="button"
                                        onClick={openEdit}
                                        className={`w-full py-2 font-bold text-xs rounded-xl cursor-pointer flex items-center justify-center gap-1.5 transition border ${
                                          due > 0
                                            ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-500'
                                            : 'bg-white hover:bg-amber-50 text-slate-600 border-slate-200/80'
                                        }`}
                                      >
                                        <CreditCard className="w-3.5 h-3.5" />
                                        <span>{due > 0 ? 'Record payment' : 'Edit amount / payment'}</span>
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════
                TAB 4: MONTHLY PAYROLL & SALARY (CLEAN LIGHT MINIMAL CARDS)
               ══════════════════════════════════════════════════════════════ */}
            {activeTab === 'payroll' && (
              <div className="space-y-3.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-amber-600" />
                    <span className="text-xs sm:text-sm font-bold text-slate-900">Monthly Payroll &amp; Salary Slips</span>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <select
                      value={payrollFilterYear}
                      onChange={(e) => setPayrollFilterYear(e.target.value)}
                      className="h-8 px-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      <option value="All">All Years</option>
                      {[2024, 2025, 2026, 2027].map((y) => (
                        <option key={y} value={String(y)}>
                          {y}
                        </option>
                      ))}
                    </select>

                    <select
                      value={payrollFilterMonth}
                      onChange={(e) => setPayrollFilterMonth(e.target.value)}
                      className="h-8 px-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      <option value="All">All Months</option>
                      {MONTH_NAMES.map((name, idx) => (
                        <option key={name} value={String(idx + 1).padStart(2, '0')}>
                          {name}
                        </option>
                      ))}
                    </select>

                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSlipForEdit(null);
                          setIsEditSlipModalOpen(true);
                        }}
                        className="h-8 px-3 text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white rounded-xl shadow-2xs flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Salary Slip</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Inline Form (if triggered) */}
                <AnimatePresence>
                  {showAddSalary && (
                    <motion.form
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      onSubmit={handleCreateSalarySlip}
                      className="p-4 rounded-2xl bg-white border border-amber-300 shadow-xs space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <span className="text-xs font-bold text-slate-900">
                          Create Salary Slip ({inlineSalaryMonth} {inlineSalaryYear})
                        </span>
                        <button type="button" onClick={() => setShowAddSalary(false)} className="text-slate-400 hover:text-slate-700">
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                        <div className="grid grid-cols-2 gap-1">
                          <select
                            value={inlineSalaryMonth}
                            onChange={(e) => setInlineSalaryMonth(e.target.value)}
                            className="h-8 px-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold"
                          >
                            {MONTH_NAMES.map((m) => (
                              <option key={m} value={m}>
                                {m.slice(0, 3)}
                              </option>
                            ))}
                          </select>
                          <select
                            value={inlineSalaryYear}
                            onChange={(e) => setInlineSalaryYear(parseInt(e.target.value, 10))}
                            className="h-8 px-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold"
                          >
                            {inlineYearOptions.map((y) => (
                              <option key={y} value={y}>
                                {y}
                              </option>
                            ))}
                          </select>
                        </div>
                        <input
                          type="date"
                          required
                          value={salaryDate}
                          onChange={(e) => setSalaryDate(e.target.value)}
                          className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold"
                        />
                        <input
                          type="number"
                          min="0"
                          required
                          placeholder="Base (₹)"
                          value={salaryBaseAmount}
                          onChange={(e) => setSalaryBaseAmount(e.target.value)}
                          className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold font-mono"
                        />
                        <input
                          type="number"
                          min="0"
                          placeholder="+ Incentive"
                          value={salaryIncentive}
                          onChange={(e) => setSalaryIncentive(e.target.value)}
                          className="h-8 px-2.5 bg-emerald-50/50 border border-emerald-200 rounded-lg text-xs font-bold font-mono"
                        />
                        <input
                          type="number"
                          min="0"
                          placeholder="- Deduction"
                          value={salaryDeductions}
                          onChange={(e) => setSalaryDeductions(e.target.value)}
                          className="h-8 px-2.5 bg-rose-50/50 border border-rose-200 rounded-lg text-xs font-bold font-mono"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={isSubmittingSalary}
                        className="w-full py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl cursor-pointer"
                      >
                        Save Salary Slip
                      </button>
                    </motion.form>
                  )}
                </AnimatePresence>

                {/* Payroll Summary Strip */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="p-3 bg-white rounded-2xl border border-slate-200/80">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Total Paid</span>
                    <span className="text-sm font-black text-emerald-600 font-mono">₹{totalSalariesPaid.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="p-3 bg-white rounded-2xl border border-slate-200/80">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Incentives</span>
                    <span className="text-sm font-black text-amber-700 font-mono">₹{totalIncentivesPaid.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="p-3 bg-white rounded-2xl border border-slate-200/80">
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Slips</span>
                    <span className="text-sm font-black text-slate-900 font-mono">{salaryRecords.length}</span>
                  </div>
                </div>

                {/* Salary Slips Grid */}
                {filteredSalaries.length === 0 ? (
                  <div className="p-10 text-center bg-white rounded-2xl border border-slate-200/80 space-y-2">
                    <Receipt className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="text-xs font-bold text-slate-700">No Salary Slips Found</p>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSlipForEdit(null);
                          setIsEditSlipModalOpen(true);
                        }}
                        className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add First Salary Slip</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {filteredSalaries.map((slip) => {
                      const slipTitle = formatSlipTitle(slip.month_year, slip.paid_date);
                      const normYm = normalizeMonthYearKey(slip.month_year, slip.paid_date);
                      const mNum = normYm.includes('-') ? parseInt(normYm.split('-')[1], 10) - 1 : -1;
                      const shortMon = mNum >= 0 && mNum < 12 ? SHORT_MONTHS[mNum] : 'PAY';
                      const shortYr = normYm.includes('-') ? normYm.split('-')[0].slice(2) : '';
                      const netAmt = Number(slip.net_payable ?? slip.paid_amount ?? slip.base_salary ?? 0);
                      const paidAmt = Number(slip.paid_amount ?? slip.net_paid ?? netAmt);
                      const dueAmt = Math.max(0, netAmt - paidAmt);

                      return (
                        <div
                          key={slip.id}
                          className="p-3.5 rounded-2xl bg-white border border-slate-200/85 hover:border-amber-300/90 transition space-y-3 shadow-2xs"
                        >
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-start gap-3 min-w-0">
                              <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200/70 flex flex-col items-center justify-center shrink-0">
                                <span className="text-xs font-black text-emerald-800 leading-none">{shortMon}</span>
                                {shortYr && <span className="text-[9px] font-bold text-emerald-600 mt-0.5">&apos;{shortYr}</span>}
                              </div>
                              <div className="min-w-0">
                                <h4 className="text-sm font-bold text-slate-900 truncate">{slipTitle}</h4>
                                <p className="text-[11px] text-slate-500 font-medium">
                                  Paid {formatDisplayDate(slip.paid_date)} • {slip.payment_mode || 'Bank Transfer'}
                                </p>
                                <div className="flex items-center gap-2 text-[10px] text-slate-500 mt-1 flex-wrap font-mono">
                                  <span>Base ₹{Number(slip.base_salary || 0).toLocaleString('en-IN')}</span>
                                  {Number(slip.incentive_amount || 0) > 0 && (
                                    <span className="text-emerald-600 font-bold">+₹{Number(slip.incentive_amount).toLocaleString('en-IN')}</span>
                                  )}
                                  {Number(slip.deductions || 0) > 0 && (
                                    <span className="text-rose-500 font-bold">-₹{Number(slip.deductions).toLocaleString('en-IN')}</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            {/* Status + Icon-Only Actions with Hover Tooltips */}
                            <div className="flex items-center gap-1 shrink-0">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Paid</span>
                              </span>

                              <HoverIconTip label="Download Salary Slip PDF">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSlipForPdf(slip);
                                    setIsPdfModalOpen(true);
                                  }}
                                  className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 hover:text-slate-800 flex items-center justify-center cursor-pointer"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                              </HoverIconTip>

                              {!isReadOnly && (
                                <>
                                  <HoverIconTip label="Edit Salary Slip">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedSlipForEdit({
                                          ...slip,
                                          base_salary: Number(slip.base_salary) || 0,
                                          incentive_amount: Number(slip.incentive_amount) || 0,
                                          deduction_amount: Number(slip.deductions ?? (slip as any).deduction_amount) || 0,
                                          deductions: Number(slip.deductions ?? (slip as any).deduction_amount) || 0,
                                          payout_date: slip.paid_date || (slip as any).payout_date,
                                        });
                                        setIsEditSlipModalOpen(true);
                                      }}
                                      className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-amber-50 text-slate-500 hover:text-amber-700 flex items-center justify-center cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                  </HoverIconTip>

                                  <HoverIconTip label="Move to Trash">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setTrashConfirmTarget({
                                          item_type: 'payroll',
                                          item_id: slip.id,
                                          title: `Salary Slip — ${slip.month_year || 'Payroll'}`,
                                          subtitle: slip.payment_mode || 'Payroll',
                                          event_date: slip.paid_date || '',
                                          amount: netAmt,
                                          paid_amount: paidAmt,
                                          due_amount: Math.max(0, netAmt - paidAmt),
                                          snapshot: slip as any,
                                        })
                                      }
                                      className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </HoverIconTip>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="bg-slate-50/80 rounded-xl p-2.5 border border-slate-100 grid grid-cols-3 gap-2 text-center">
                            <div>
                              <span className="text-[10px] font-medium text-slate-400 block">Amount</span>
                              <span className="text-xs font-bold text-slate-900 font-mono">₹{netAmt.toLocaleString('en-IN')}</span>
                            </div>
                            <div>
                              <span className="text-[10px] font-medium text-slate-400 block">Paid</span>
                              <span className="text-xs font-bold text-emerald-600 font-mono">₹{paidAmt.toLocaleString('en-IN')}</span>
                              {paidAmt > 0 && (slip.paid_date || (slip as any).payout_date) && (
                                <span className="block text-[9.5px] font-semibold text-emerald-700/80 font-mono mt-0.5">
                                  {formatShortDate(slip.paid_date || (slip as any).payout_date)}
                                </span>
                              )}
                            </div>
                            <div>
                              <span className="text-[10px] font-medium text-slate-400 block">Due</span>
                              <span className="text-xs font-bold text-slate-400 font-mono">₹{dueAmt.toLocaleString('en-IN')}</span>
                            </div>
                          </div>

                          {slip.notes && (
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 bg-amber-50/40 px-2.5 py-1.5 rounded-lg border border-amber-100">
                              <MessageSquare className="w-3 h-3 text-amber-600 shrink-0" />
                              <span className="truncate">{slip.notes}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ══════════════════════════════════════════════════════════════
                TAB 5: ANALYTICS DASHBOARD (100% LIGHT TONE + EXACT PARITY)
               ══════════════════════════════════════════════════════════════ */}
            {activeTab === 'analytics' &&
              (() => {
                const yScope = analyticsYearScope;
                const cScope = analyticsCategoryScope;
                const sScope = analyticsStatusScope;

                const anShoots = studioShoots.filter((s) => {
                  const sDate = s.event_date || s.created_at || '';
                  if (yScope !== 'All' && !sDate.startsWith(yScope)) return false;
                  const pd = Number(s.paid_amount) || 0;
                  const amt = isDefaultInHouseShootFee(Number(s.agreed_amount) || 0, pd) ? 0 : Number(s.agreed_amount) || 0;
                  const isPaid = s.status === 'PAID' || (amt > 0 && amt - pd <= 0);
                  if (sScope === 'completed' && !isPaid) return false;
                  if (sScope === 'pending' && isPaid) return false;
                  return true;
                });
                const shootsCompleted = anShoots.filter((s) => {
                  const pd = Number(s.paid_amount) || 0;
                  const amt = isDefaultInHouseShootFee(Number(s.agreed_amount) || 0, pd) ? 0 : Number(s.agreed_amount) || 0;
                  return s.status === 'PAID' || (amt > 0 && amt - pd <= 0);
                }).length;
                const shootsUpcoming = Math.max(0, anShoots.length - shootsCompleted);

                const anDelivs = deliverables.filter((d) => {
                  const dDate = d.due_date || '';
                  if (yScope !== 'All' && dDate && !dDate.startsWith(yScope)) return false;
                  const isPaid = d.payment_status === 'FULL_PAID' || (d.agreed_amount > 0 && d.balance_amount === 0);
                  if (sScope === 'completed' && !isPaid) return false;
                  if (sScope === 'pending' && isPaid) return false;
                  return true;
                });

                const anOrders = albumOrders.filter((o) => {
                  const oDate = o.order_date || o.due_date || '';
                  if (yScope !== 'All' && oDate && !oDate.startsWith(yScope)) return false;
                  const isPaid = o.payment_status === 'PAID' || (o.total_amount > 0 && o.balance_amount === 0);
                  if (sScope === 'completed' && !isPaid) return false;
                  if (sScope === 'pending' && isPaid) return false;
                  return true;
                });

                const anSalaries = salaryRecords.filter((sl) => {
                  const slDate = sl.payout_date || sl.month_year || '';
                  if (yScope !== 'All' && !slDate.includes(yScope)) return false;
                  const isPaid = (sl.status || '').toUpperCase() === 'PAID' || sl.payment_status === 'PAID';
                  if (sScope === 'completed' && !isPaid) return false;
                  if (sScope === 'pending' && isPaid) return false;
                  return true;
                });

                const includeShoots = cScope === 'all' || cScope === 'shoots';
                const includeDelivs = cScope === 'all' || cScope === 'deliverables';
                const includeSalaries = cScope === 'all' || cScope === 'salaries';

                const shootsAgreed = includeShoots
                  ? anShoots.reduce((a, s) => {
                      const pd = Number(s.paid_amount) || 0;
                      const raw = Number(s.agreed_amount) || 0;
                      return a + (isDefaultInHouseShootFee(raw, pd) ? 0 : raw);
                    }, 0)
                  : 0;
                const shootsPaid = includeShoots ? anShoots.reduce((a, s) => a + (Number(s.paid_amount) || 0), 0) : 0;

                const delivAgreed = includeDelivs
                  ? anDelivs.reduce((a, d) => a + (Number(d.agreed_amount) || 0), 0) +
                    anOrders.reduce((a, o) => a + (Number(o.total_amount) || 0), 0)
                  : 0;
                const delivPaid = includeDelivs
                  ? anDelivs.reduce((a, d) => a + (Number(d.paid_amount) || 0), 0) +
                    anOrders.reduce((a, o) => a + (Number(o.paid_amount) || 0), 0)
                  : 0;

                const salaryAgreed = includeSalaries
                  ? anSalaries.reduce((a, s) => a + (Number(s.net_payable ?? s.base_salary) || 0), 0)
                  : 0;
                const salaryPaid = includeSalaries
                  ? anSalaries.reduce((a, s) => a + (Number(s.net_paid ?? s.paid_amount ?? s.net_payable ?? s.base_salary) || 0), 0)
                  : 0;

                const totalAmountAll = shootsAgreed + delivAgreed + salaryAgreed;
                const totalPaidAll = shootsPaid + delivPaid + salaryPaid;
                const totalDueAll = Math.max(0, totalAmountAll - totalPaidAll);
                const realizationPct = totalAmountAll > 0 ? Math.min(100, Math.round((totalPaidAll / totalAmountAll) * 100)) : 100;

                return (
                  <div className="space-y-4">
                    {/* Clean Light Filter Bar */}
                    <div className="bg-white p-3 rounded-2xl border border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Filter className="w-3.5 h-3.5 text-amber-600" />
                        <span>Analytics Scope</span>
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={analyticsYearScope}
                          onChange={(e) => setAnalyticsYearScope(e.target.value)}
                          className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          <option value="All">All Years</option>
                          <option value="2024">2024</option>
                          <option value="2025">2025</option>
                          <option value="2026">2026</option>
                          <option value="2027">2027</option>
                        </select>
                        <select
                          value={analyticsCategoryScope}
                          onChange={(e) => setAnalyticsCategoryScope(e.target.value as any)}
                          className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          <option value="all">All Streams</option>
                          <option value="shoots">Shoots Only</option>
                          <option value="deliverables">Post-Prod &amp; Albums</option>
                          <option value="salaries">Payroll Only</option>
                        </select>
                        <select
                          value={analyticsStatusScope}
                          onChange={(e) => setAnalyticsStatusScope(e.target.value as any)}
                          className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 cursor-pointer"
                        >
                          <option value="all">All Statuses</option>
                          <option value="completed">Settled / Paid</option>
                          <option value="pending">Due / Upcoming</option>
                        </select>
                      </div>
                    </div>

                    {/* 4 Clean Light KPI Cards */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="p-4 rounded-2xl bg-white border border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Shoots</span>
                          <Camera className="w-4 h-4 text-amber-600" />
                        </div>
                        <div className="text-2xl font-black text-slate-900">{anShoots.length}</div>
                        <span className="text-[11px] text-slate-500 block">
                          {shootsCompleted} Settled • {shootsUpcoming} Active
                        </span>
                      </div>

                      <div className="p-4 rounded-2xl bg-white border border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Amount</span>
                          <Briefcase className="w-4 h-4 text-amber-600" />
                        </div>
                        <div className="text-2xl font-black text-slate-900 font-mono">₹{totalAmountAll.toLocaleString('en-IN')}</div>
                        <span className="text-[11px] text-slate-500 block">{anDelivs.length + anOrders.length} Deliverables/Orders</span>
                      </div>

                      <div className="p-4 rounded-2xl bg-emerald-50/40 border border-emerald-200/70 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Paid</span>
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        </div>
                        <div className="text-2xl font-black text-emerald-600 font-mono">₹{totalPaidAll.toLocaleString('en-IN')}</div>
                        <span className="text-[11px] text-emerald-700 font-semibold block">{realizationPct}% Settled</span>
                      </div>

                      <div className="p-4 rounded-2xl bg-amber-50/50 border border-amber-200/80 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Due</span>
                          <Clock className="w-4 h-4 text-amber-600" />
                        </div>
                        <div className="text-2xl font-black text-amber-700 font-mono">₹{totalDueAll.toLocaleString('en-IN')}</div>
                        <span className="text-[11px] text-amber-800/80 block">{totalDueAll === 0 ? 'All settled' : 'Pending payout'}</span>
                      </div>
                    </div>

                    {/* Workstream Distribution */}
                    <div className="bg-white p-4 rounded-2xl border border-slate-200/80 space-y-2.5">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                          <BarChart3 className="w-3.5 h-3.5 text-amber-600" />
                          <span>Earnings Distribution</span>
                        </span>
                        <div className="flex items-center gap-3 text-[11px] font-semibold">
                          <span className="flex items-center gap-1 text-amber-700">
                            <span className="w-2 h-2 rounded-full bg-amber-500" />
                            Shoots ₹{shootsPaid.toLocaleString('en-IN')}
                          </span>
                          <span className="flex items-center gap-1 text-sky-700">
                            <span className="w-2 h-2 rounded-full bg-sky-500" />
                            Tasks ₹{delivPaid.toLocaleString('en-IN')}
                          </span>
                          <span className="flex items-center gap-1 text-emerald-700">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                            Payroll ₹{salaryPaid.toLocaleString('en-IN')}
                          </span>
                        </div>
                      </div>
                      <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden flex">
                        {totalPaidAll > 0 && (
                          <>
                            <div style={{ width: `${Math.round((shootsPaid / totalPaidAll) * 100)}%` }} className="bg-amber-500 h-full" />
                            <div style={{ width: `${Math.round((delivPaid / totalPaidAll) * 100)}%` }} className="bg-sky-500 h-full" />
                            <div style={{ width: `${Math.round((salaryPaid / totalPaidAll) * 100)}%` }} className="bg-emerald-500 h-full" />
                          </>
                        )}
                      </div>
                    </div>

                    {/* Monthly Breakdown */}
                    <div className="bg-white p-4 rounded-2xl border border-slate-200/80 space-y-3">
                      <h4 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <TrendingUp className="w-3.5 h-3.5 text-amber-600" />
                        <span>Month-Wise Summary</span>
                      </h4>
                      {!summary.monthly_breakdown || summary.monthly_breakdown.length === 0 ? (
                        <p className="text-xs text-slate-400 py-4 text-center">No monthly financial entries yet.</p>
                      ) : (
                        <div className="space-y-2">
                          {summary.monthly_breakdown.map((m) => {
                            const mAmount = Number(m?.agreed) || 0;
                            const mPaid = Number(m?.paid) || 0;
                            const mDue = Number(m?.balance) || 0;
                            const pct = mAmount > 0 ? Math.min(100, Math.round((mPaid / mAmount) * 100)) : 0;
                            return (
                              <div key={m.month} className="p-3 rounded-xl bg-slate-50/70 border border-slate-100 space-y-1.5">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-bold text-slate-800">{formatMonthLabel(m.month)}</span>
                                  <div className="flex items-center gap-3 text-[11px] font-mono">
                                    <span className="text-slate-600">Amt: ₹{mAmount.toLocaleString('en-IN')}</span>
                                    <span className="text-emerald-600 font-bold">Paid: ₹{mPaid.toLocaleString('en-IN')}</span>
                                    {mDue > 0 && <span className="text-amber-700 font-bold">Due: ₹{mDue.toLocaleString('en-IN')}</span>}
                                  </div>
                                </div>
                                <div className="h-1.5 w-full bg-slate-200/70 rounded-full overflow-hidden">
                                  <div style={{ width: `${pct}%` }} className="bg-emerald-500 h-full rounded-full" />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

            {/* ══════════════════════════════════════════════════════════════
                TAB 6: TRASH (EXCLUDED FROM ALL AMOUNT / PAID / DUE TOTALS)
               ══════════════════════════════════════════════════════════════ */}
            {activeTab === 'trash' && (
              <div className="space-y-3.5">
                <div className="p-3.5 rounded-2xl bg-rose-50/60 border border-rose-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                      <Trash2 className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="text-xs font-extrabold text-slate-900">Trash Bin ({trashItems.length})</h4>
                      <p className="text-[11px] text-slate-600">
                        Trash wale items ke Amount, Paid aur Due totals mein count <strong>nahi</strong> hote.
                      </p>
                    </div>
                  </div>
                </div>

                {trashItems.length === 0 ? (
                  <div className="py-12 px-4 text-center rounded-2xl border border-dashed border-slate-200 bg-white/70">
                    <Trash2 className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs font-bold text-slate-600">Trash is empty</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Bookings, Post-Production, Album Lab ya Payroll cards se delete kiya hua data yahan dikhega.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {trashItems.map((item) => {
                      const badgeLabel =
                        item.item_type === 'booking'
                          ? 'Booking'
                          : item.item_type === 'post_production'
                          ? 'Post-Prod'
                          : item.item_type === 'payroll'
                          ? 'Payroll'
                          : item.item_type === 'album_printing'
                          ? 'Album Printing'
                          : 'Album Design';
                      const badgeCls =
                        item.item_type === 'booking'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : item.item_type === 'post_production'
                          ? 'bg-sky-50 text-sky-800 border-sky-200'
                          : item.item_type === 'payroll'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-purple-50 text-purple-800 border-purple-200';
                      const isBusy = trashBusyId === item.id;
                      return (
                        <div
                          key={item.id}
                          className="p-3.5 rounded-2xl bg-white border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${badgeCls}`}>
                                {badgeLabel}
                              </span>
                              <span className="text-xs font-extrabold text-slate-800 truncate">{item.title}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                              {item.subtitle && <span>{item.subtitle}</span>}
                              {item.event_date && <span>• {item.event_date}</span>}
                              <span className="line-through font-mono text-slate-400">
                                • ₹{(Number(item.amount) || 0).toLocaleString('en-IN')}
                              </span>
                            </div>
                          </div>

                          {!isReadOnly && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRestoreFromTrash(item)}
                                className="h-8 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Restore</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setPermanentDeleteTarget(item)}
                                className="h-8 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete Forever</span>
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </motion.div>

        {/* Sub-Modals */}
        <RecordPaymentModal
          isOpen={isPaymentModalOpen}
          onClose={() => {
            setIsPaymentModalOpen(false);
            setPaymentTarget(null);
          }}
          paymentTarget={paymentTarget}
          member={member}
          workspaceId={workspaceId}
          onSubmitPayment={handlePaymentSubmit}
          isSubmitting={submittingPayment}
        />

        <SalarySlipModal
          isOpen={isEditSlipModalOpen}
          onClose={() => {
            setIsEditSlipModalOpen(false);
            setSelectedSlipForEdit(null);
          }}
          member={member}
          workspaceId={workspaceId}
          slipToEdit={selectedSlipForEdit}
          onSave={handleSaveSalarySlip}
          isSaving={isSubmittingSalary}
        />

        <DeleteSlipConfirmModal
          isOpen={isDeleteSlipModalOpen}
          onClose={() => {
            setIsDeleteSlipModalOpen(false);
            setSlipToDelete(null);
          }}
          onConfirm={handleDeleteSlipConfirm}
          monthYear={slipToDelete?.month_year || 'this cycle'}
          netPaid={Number(slipToDelete?.paid_amount || slipToDelete?.net_payable || 0)}
          isDeleting={isDeletingSlip}
        />

        <SalarySlipPdfTemplate
          isOpen={isPdfModalOpen}
          onClose={() => {
            setIsPdfModalOpen(false);
            setSlipForPdf(null);
          }}
          workspaceId={workspaceId}
          slip={slipForPdf}
          member={member}
          studioName={workspaceName || 'Filmify Weddings'}
        />

        <EventPayoutPdfTemplate
          isOpen={isEventPdfModalOpen}
          onClose={() => {
            setIsEventPdfModalOpen(false);
            setPayoutForPdf(null);
          }}
          payout={payoutForPdf}
          member={member}
          workspaceId={workspaceId}
          studioName={workspaceName || 'Filmify Weddings'}
        />

        {/* Move to Trash Confirm Modal */}
        {trashConfirmTarget && (
          <div className="fixed inset-0 z-[100001] bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900">Move to Trash?</h3>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    <strong>{trashConfirmTarget.title}</strong> Trash mein chala jayega. Iska Amount, Paid aur Due totals mein show nahi hoga. Aap ise Trash se kabhi bhi Restore ya Delete Forever kar sakte ho.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setTrashConfirmTarget(null)}
                  className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={trashBusyId === trashConfirmTarget.item_id}
                  onClick={handleConfirmMoveToTrash}
                  className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {trashBusyId === trashConfirmTarget.item_id ? 'Moving...' : 'Move to Trash'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Permanent Delete Confirm Modal */}
        {permanentDeleteTarget && (
          <div className="fixed inset-0 z-[100001] bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-white rounded-2xl border border-rose-200 shadow-2xl p-5 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <AlertCircle className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900">Delete Permanently?</h3>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    <strong>{permanentDeleteTarget.title}</strong> permanently delete ho jayega aur wapas restore nahi ho sakega.
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPermanentDeleteTarget(null)}
                  className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={trashBusyId === permanentDeleteTarget.id}
                  onClick={handleConfirmPermanentDelete}
                  className="h-9 px-3.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {trashBusyId === permanentDeleteTarget.id ? 'Deleting...' : 'Delete Forever'}
                </button>
              </div>
            </div>
          </div>
        )}

        <TeamInvoiceStatementModal
          isOpen={isStatementModalOpen}
          onClose={() => setIsStatementModalOpen(false)}
          workspaceId={workspaceId}
          studioName={workspaceName || 'StudioCore Partner Studio'}
          member={member}
          items={unifiedInvoiceItems}
          defaultSourceFilter="all"
        />

        {/* Per-Member Date-Wise Activity History Drawer (Post-Production style) */}
        {isHistoryOpen && (
          <div
            className="fixed inset-0 z-[10001] flex items-center justify-end bg-black/40 backdrop-blur-[2px]"
            onClick={() => setIsHistoryOpen(false)}
          >
            <div
              className="w-full max-w-md h-full bg-[#FAF9F6] border-l border-slate-200 shadow-2xl flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 bg-white border-b border-slate-200/80 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-700 flex items-center justify-center shrink-0">
                    <History className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-black text-slate-900 truncate">{member?.name} — History</h3>
                    <p className="text-[10px] font-medium text-slate-500">All payments, status, dates &amp; edits</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={loadMemberHistory}
                    className="w-7 h-7 rounded-lg bg-slate-50 hover:bg-amber-50 border border-slate-200/80 text-slate-500 hover:text-amber-700 flex items-center justify-center cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsHistoryOpen(false)}
                    className="w-7 h-7 rounded-lg bg-slate-50 hover:bg-rose-50 border border-slate-200/80 text-slate-500 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                {historyLoading ? (
                  <div className="py-12 text-center text-xs font-bold text-slate-400">Loading activity history...</div>
                ) : memberHistory.length === 0 ? (
                  <div className="py-12 text-center space-y-1.5">
                    <History className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="text-xs font-bold text-slate-600">No activity recorded yet</p>
                    <p className="text-[11px] text-slate-400">Payments, status edits, and notes will appear here automatically.</p>
                  </div>
                ) : (
                  memberHistory.map((log: any, idx: number) => {
                    const dt = log.created_at ? new Date(log.created_at) : null;
                    const dateLabel = dt && !isNaN(dt.getTime())
                      ? dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                      : '';
                    const timeLabel = dt && !isNaN(dt.getTime())
                      ? dt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })
                      : '';
                    return (
                      <div key={log.id || idx} className="bg-white rounded-xl border border-slate-200/80 p-3 space-y-1.5 shadow-2xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200/80 text-[9px] font-black uppercase tracking-wider text-amber-800">
                            {String(log.action || 'UPDATED').replace(/_/g, ' ')}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-400 whitespace-nowrap">
                            {dateLabel}{timeLabel ? ` • ${timeLabel}` : ''}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-slate-800 leading-snug">{log.description}</p>
                        {log.details?.notes && (
                          <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-100 rounded-lg px-2 py-1">
                            {log.details.notes}
                          </p>
                        )}
                        <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
                          <span>By <strong className="text-slate-600">{log.user_name || 'Studio Owner'}</strong></span>
                          {log.details?.mode && <span className="font-mono uppercase">{log.details.mode}</span>}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </AnimatePresence>
  );
}
