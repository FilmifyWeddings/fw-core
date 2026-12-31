'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  DollarSign, TrendingUp, CreditCard, Receipt, Users, Plus, Search, Filter, 
  Calendar, CheckCircle2, Clock, AlertTriangle, ArrowUpRight, ArrowDownRight, 
  FileText, Download, Printer, ExternalLink, ChevronDown, ChevronUp, Edit3, 
  Trash2, X, RefreshCw, Sparkles, Phone, Calculator, Tag, PieChart, Wallet, 
  ArrowRight, Bell, Send, Check, Crown, Lock, Unlock, ShieldCheck, Key,
  Eye, EyeOff, AlertCircle, CheckSquare, Square, Pencil, MoreVertical, SlidersHorizontal,
  MapPin, CheckCheck, UserCheck, UserPlus, Upload, RotateCcw
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { authFetchJson } from '@/lib/client-auth-fetch';
import { extractFinancialsFromQuotation, normalizeToIsoDate } from '@/lib/quotation-finance-sync';
import { parseClientExtended, serializeClientExtended } from '@/components/clients/client-insider-modal';
import { LeadQuotationModal } from '@/components/dashboard/lead-quotation-modal';
import { InvoiceModalDialog } from '@/components/finance/invoice-modal-dialog';
import { ExcelMigrationModal } from '@/components/finance/excel-migration-modal';
import MilestoneStepDropdown from '@/components/finance/MilestoneStepDropdown';
import { FinancePinVerificationCard } from '@/components/finance/FinancePinVerificationCard';
import { FinanceAnalyticsView } from '@/app/workspace/finance/components/FinanceAnalyticsView';
import { FinanceFiltersModal } from '@/app/workspace/finance/components/FinanceFiltersModal';
import { ClientFinanceCard, isAdvanceMilestone } from '@/app/workspace/finance/components/ClientFinanceCard';
import RecordExpenseModal, { ExpenseFormData } from '@/app/workspace/finance/components/RecordExpenseModal';
import PaymentProofUploader from '@/components/finance/PaymentProofUploader';
import { exportCurrentFinanceToExcel } from '@/lib/excel-finance-migration';
import type { 
  WorkspaceClient, ClientFinanceRecord, FinanceMilestoneItem, FinanceExpenseItem, 
  FinanceAuditLog, FinanceSecuritySettings, Lead, LeadStatus, LeadScore 
} from '@/types';
import { useWorkspaceData } from '@/context/WorkspaceDataContext';
import { useWorkspace } from '@/lib/context/BhamstraContext';
import { extractFinanceMembers, isPlaceholderName, FinanceTeamMember } from '@/app/workspace/finance/components/HandledByMultiSelect';
import StudioCoreLiquidLoader from '@/components/ui/StudioCoreLiquidLoader';

// Default expense categories
const DEFAULT_EXPENSE_CATEGORIES = [
  'Crew & Freelancer Payout',
  'Photographer Payout',
  'Cinematographer Payout',
  'Video Editor Payout',
  'Drone Operator Payout',
  'Album Printing & Binding',
  'Travel & Flights',
  'Hotel & Accommodation',
  'Equipment Rental',
  'Hard Drives & Delivery',
  'Studio Rent & Utilities',
  'Marketing & Meta Ads',
  'Software & Subscriptions',
  'Miscellaneous'
];

// Initial default team members
const DEFAULT_TEAM_MEMBERS = [
  'Rahul Sharma (Lead Photo)',
  'Sneha Reddy (Lead Editor)',
  'Amit Patel (Cinematographer)',
  'Karan Singh (Drone Operator)',
  'Priya Desai (Client Manager)',
  'Sushant (Operations Head)'
];

// Module-level in-memory cache for instant 0ms transitions
let memCachedFinanceRecords: ClientFinanceRecord[] = [];
let memCachedFinanceExpenses: FinanceExpenseItem[] = [];
let memCachedFinanceClients: WorkspaceClient[] = [];

export default function FinancePage() {
  const { workspaceMembers } = useWorkspaceData();
  const { userName, isOwner, userEmail, workspaceId, permissions, isReady } = useWorkspace();

  const financeAccess = isOwner ? 'MANAGE' : (permissions?.finance_access || 'NONE');
  const isReadOnly = !isOwner && (financeAccess === 'VIEW' || financeAccess === 'VIEW_ONLY');

  const [currentWorkspaceId, setCurrentWorkspaceId] = useState<string>(workspaceId || '');
  const activeWsId = workspaceId || currentWorkspaceId || (typeof window !== 'undefined' ? (localStorage.getItem('sc_active_workspace_id') || '') : '');

  useEffect(() => {
    if (workspaceId) {
      setCurrentWorkspaceId(workspaceId);
    }
  }, [workspaceId]);

  const resolveFinanceWsId = async (): Promise<string> => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const stored = typeof window !== 'undefined' ? localStorage.getItem('sc_active_workspace_id') : null;
      return String(workspaceId || activeWsId || stored || session?.user?.id || 'ws_demo');
    } catch {
      return String(workspaceId || activeWsId || 'ws_demo');
    }
  };

  // 👥 Filter ONLY Studio Owner + team members who have Finance Access strictly for the active studio
  const financeTeamMembers = useMemo(() => {
    return extractFinanceMembers(workspaceMembers, userName, userEmail, isOwner, activeWsId);
  }, [workspaceMembers, userName, userEmail, isOwner, activeWsId]);

  const financeMemberNames = useMemo(() => {
    return financeTeamMembers.map(m => m.name);
  }, [financeTeamMembers]);

  const [activeTab, setActiveTab] = useState<'clients' | 'expenses' | 'analytics'>('clients');

  // Synchronous initialization from in-memory cache or localStorage
  const [clients, setClients] = useState<WorkspaceClient[]>(() => {
    if (memCachedFinanceClients.length > 0) return memCachedFinanceClients;
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('sc_cached_finance_clients');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            memCachedFinanceClients = parsed;
            return parsed;
          }
        }
      } catch (_) {}
    }
    return [];
  });

  const [financeRecords, setFinanceRecords] = useState<ClientFinanceRecord[]>(() => {
    if (memCachedFinanceRecords.length > 0) return memCachedFinanceRecords;
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('sc_cached_finance_records');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            memCachedFinanceRecords = parsed;
            return parsed;
          }
        }
      } catch (_) {}
    }
    return [];
  });

  const [expenses, setExpenses] = useState<FinanceExpenseItem[]>(() => {
    if (memCachedFinanceExpenses.length > 0) return memCachedFinanceExpenses;
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('sc_cached_finance_expenses');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            memCachedFinanceExpenses = parsed;
            return parsed;
          }
        }
      } catch (_) {}
    }
    return [];
  });

  const [auditLogs, setAuditLogs] = useState<FinanceAuditLog[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = localStorage.getItem('sc_cached_finance_audits');
        if (s) {
          const p = JSON.parse(s);
          if (Array.isArray(p)) return p;
        }
      } catch (_) {}
    }
    return [];
  });
  const [loading, setLoading] = useState<boolean>(() => memCachedFinanceRecords.length === 0);

  // ─────────────────────────────────────────────────────────────
  // 👥 TEAM MEMBERS LIST & HANDLED BY ATTRIBUTION
  // ─────────────────────────────────────────────────────────────
  const [teamMembersList, setTeamMembersList] = useState<string[]>([]);

  const effectiveTeamMembers = useMemo(() => {
    if (financeMemberNames.length > 0) return financeMemberNames;
    return [userName && !isPlaceholderName(userName) ? userName : 'Studio Owner'];
  }, [financeMemberNames, userName]);

  const [teamMemberFilter, setTeamMemberFilter] = useState('all');
  const [addingMemberForClientId, setAddingMemberForClientId] = useState<string | null>(null);
  const [newMemberInputName, setNewMemberInputName] = useState('');

  // ─────────────────────────────────────────────────────────────
  // 🪙 PAYMENT TERMS & 3D MILESTONE TEMPLATES
  // ─────────────────────────────────────────────────────────────
  const [paymentMilestoneTemplates, setPaymentMilestoneTemplates] = useState<string[]>([
    'Token Amount',
    'Advance Amount',
    'On Wedding Day'
  ]);

  // ─────────────────────────────────────────────────────────────
  // 🔐 ADMIN SECURITY GATE & HARD PIN LOCK (ZERO DOM EXPOSURE)
  // ─────────────────────────────────────────────────────────────
  const [securitySettings, setSecuritySettings] = useState<FinanceSecuritySettings | null>(null);
  const [isMounted, setIsMounted] = useState<boolean>(false);
  const [isPinVerified, setIsPinVerified] = useState<boolean>(false);
  const [isCheckingPinStatus, setIsCheckingPinStatus] = useState<boolean>(true);
  const [isPinRequired, setIsPinRequired] = useState<boolean>(false);


  // ─────────────────────────────────────────────────────────────
  // 🔍 UNIFIED ADVANCED FILTERS & SEARCH
  // ─────────────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'overall_turnover' | 'new_bookings' | 'received' | 'pending' | 'partially_paid' | 'paid' | 'overdue_only' | 'trash'>('all');
  const [historyModalRecord, setHistoryModalRecord] = useState<ClientFinanceRecord | null>(null);
  const financeRecordsRef = React.useRef<ClientFinanceRecord[]>(financeRecords);
  const fetchSeqRef = React.useRef<number>(0);
  const lastMutationAtRef = React.useRef<number>(0);

  useEffect(() => {
    if (auditLogs.length > 0 && typeof window !== 'undefined') {
      try {
        localStorage.setItem('sc_cached_finance_audits', JSON.stringify(auditLogs.slice(0, 1000)));
      } catch (_) {}
    }
  }, [auditLogs]);
  const saveTimersRef = React.useRef<Map<string, any>>(new Map());
  const pendingSavesRef = React.useRef<Map<string, ClientFinanceRecord>>(new Map());

  useEffect(() => {
    financeRecordsRef.current = financeRecords;
    if (financeRecords.length > 0 && typeof window !== 'undefined') {
      memCachedFinanceRecords = financeRecords;
      try {
        localStorage.setItem('sc_cached_finance_records', JSON.stringify(financeRecords));
      } catch (_) {}
    }
  }, [financeRecords]);
  
  const trashedFinanceCount = useMemo(() => {
    return financeRecords.filter(rec => 
      (rec as any).status === 'trash' ||
      (rec as any).status === 'trashed' ||
      (rec as any).is_deleted === true ||
      Boolean((rec as any).deleted_at) ||
      (rec.client?.status as string) === 'trash' ||
      (rec.client as any)?.is_deleted === true ||
      Boolean(rec.notes && typeof rec.notes === 'string' && rec.notes.includes('[status:trash]'))
    ).length;
  }, [financeRecords]);

  const activeFinanceCount = useMemo(() => {
    return Math.max(0, financeRecords.length - trashedFinanceCount);
  }, [financeRecords.length, trashedFinanceCount]);

  const handleRestoreFinanceRecord = async (record: ClientFinanceRecord) => {
    try {
      const nowIso = new Date().toISOString();
      const clientId = record.client_id;
      const resolvedWsId = await resolveFinanceWsId();
      const cleanNotes = (record.notes || '').replace(/\[status:trash\]/g, '').trim();

      if (resolvedWsId !== 'ws_demo') {
        await authFetchJson('/api/workspace/finance', {
          method: 'POST',
          body: JSON.stringify({
            action: 'restore',
            workspace_id: resolvedWsId,
            recordId: record.id,
            clientId,
            notes: cleanNotes,
          }),
        });
      }

      setFinanceRecords(prev => prev.map(r => (r.id === record.id || (clientId && r.client_id === clientId)) ? {
        ...r,
        status: 'active',
        is_deleted: false,
        deleted_at: null,
        notes: cleanNotes,
        client: r.client ? { ...r.client, status: 'active', is_deleted: false } : r.client
      } : r));

      memCachedFinanceRecords = memCachedFinanceRecords.map(r => (r.id === record.id || (clientId && r.client_id === clientId)) ? {
        ...r,
        status: 'active',
        is_deleted: false,
        deleted_at: null,
        notes: cleanNotes,
        client: r.client ? { ...r.client, status: 'active', is_deleted: false } : r.client
      } : r);

      try {
        localStorage.setItem('sc_cached_finance_records', JSON.stringify(memCachedFinanceRecords));
      } catch (_) {}

      setClients(prev => prev.map(c => c.id === clientId ? { ...c, status: 'active', is_deleted: false } : c));

      window.dispatchEvent(new CustomEvent('finance_updated'));
      window.dispatchEvent(new CustomEvent('client_updated'));
    } catch (err: any) {
      console.error('[handleRestoreFinanceRecord] Error:', err);
      alert('Failed to restore record: ' + err.message);
    }
  };

  const [recordToPermanentlyDelete, setRecordToPermanentlyDelete] = useState<ClientFinanceRecord | null>(null);
  const [isPermanentlyDeleting, setIsPermanentlyDeleting] = useState(false);

  const handlePermanentDeleteFinanceRecord = (record: ClientFinanceRecord) => {
    setRecordToPermanentlyDelete(record);
  };

  const executePermanentDeleteFinanceRecord = async () => {
    if (!recordToPermanentlyDelete) return;
    const record = recordToPermanentlyDelete;
    const targetId = record.id;
    const targetClientId = record.client_id || record.client?.id;
    const targetLeadId = record.client?.lead_id;

    setIsPermanentlyDeleting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch('/api/workspace/finance/permanent-delete', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          recordId: targetId,
          clientId: targetClientId,
          leadId: targetLeadId
        })
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Server failed to delete record');
      }

      // Clean up client-side state
      setFinanceRecords(prev => prev.filter(r => 
        r.id !== targetId && 
        (!targetClientId || r.client_id !== targetClientId) &&
        (!targetClientId || r.client?.id !== targetClientId)
      ));

      memCachedFinanceRecords = memCachedFinanceRecords.filter(r => 
        r.id !== targetId && 
        (!targetClientId || r.client_id !== targetClientId) &&
        (!targetClientId || r.client?.id !== targetClientId)
      );

      try {
        localStorage.setItem('sc_cached_finance_records', JSON.stringify(memCachedFinanceRecords));
      } catch (_) {}

      if (targetClientId) {
        setClients(prev => prev.filter(c => c.id !== targetClientId && c.lead_id !== targetClientId));
      }

      window.dispatchEvent(new CustomEvent('finance_updated'));
      window.dispatchEvent(new CustomEvent('client_updated'));

      setRecordToPermanentlyDelete(null);
    } catch (err: any) {
      console.error('[executePermanentDeleteFinanceRecord] Error:', err);
      alert('Failed to permanently delete record: ' + (err.message || 'Unknown error'));
    } finally {
      setIsPermanentlyDeleting(false);
    }
  };

  const [locationFilter, setLocationFilter] = useState('all');
  const [paymentModeFilter, setPaymentModeFilter] = useState('all');
  const [revenueTypeFilter, setRevenueTypeFilter] = useState<'ALL' | 'NEW_BOOKING' | 'DUE_BALANCE'>('ALL');
  const [clientFilter, setClientFilter] = useState('all');
  const [isFilterDropdownOpen, setIsFilterDropdownOpen] = useState(false);
  const filterDropdownRef = useRef<HTMLDivElement | null>(null);

  // ─────────────────────────────────────────────────────────────
  // 📅 LEAD CRM CALENDAR DATE RANGE ENGINE
  // ─────────────────────────────────────────────────────────────
  const [dateRangePreset, setDateRangePreset] = useState<'all' | 'today' | 'yesterday' | 'this_week' | 'this_month' | 'last_30_days' | 'this_quarter' | 'custom'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');



  // Expanded client cards set
  const [expandedCards, setExpandedCards] = useState<Set<string>>(new Set());
  const [openMenuRecordId, setOpenMenuRecordId] = useState<string | null>(null);

  // Category list for expenses & Custom Category creation
  const [expenseCategories, setExpenseCategories] = useState<string[]>(DEFAULT_EXPENSE_CATEGORIES);
  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // ─────────────────────────────────────────────────────────────
  // 📜 REAL-TIME AUDIT LOG DRAWER
  // ─────────────────────────────────────────────────────────────
  const [isAuditDrawerOpen, setIsAuditDrawerOpen] = useState(false);
  const [auditLogFilter, setAuditLogFilter] = useState<'all' | 'INCOME' | 'EXPENSE'>('all');

  // ─────────────────────────────────────────────────────────────
  // 🔔 FINANCIAL NOTIFICATIONS & DUE DATE ALERTS
  // ─────────────────────────────────────────────────────────────
  const [isNotificationDropdownOpen, setIsNotificationDropdownOpen] = useState(false);
  const notificationRef = useRef<HTMLDivElement | null>(null);

  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);

  // Auto-close notification, filter & more popovers on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (notificationRef.current && !notificationRef.current.contains(event.target as Node)) {
        setIsNotificationDropdownOpen(false);
      }
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(event.target as Node)) {
        setIsFilterDropdownOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(event.target as Node)) {
        setIsMoreMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ─────────────────────────────────────────────────────────────
  // 📊 INTERACTIVE METRIC CARDS DRILL-DOWN MODALS
  // ─────────────────────────────────────────────────────────────
  const [showOverdueModal, setShowOverdueModal] = useState(false);
  const [showUpcomingModal, setShowUpcomingModal] = useState(false);
  const [upcomingTimeframe, setUpcomingTimeframe] = useState<'7' | '15' | '30' | '90' | 'custom'>('30');

  // ─────────────────────────────────────────────────────────────
  // ✏️ PRICING BREAKDOWN EDIT CONFIRMATION MODAL
  // ─────────────────────────────────────────────────────────────
  const [showPricingEditModal, setShowPricingEditModal] = useState<{
    open: boolean;
    record?: ClientFinanceRecord;
  }>({ open: false });

  const [pricingEditFormData, setPricingEditFormData] = useState({
    base_package_price: '',
    discount_amount: '',
    accommodation_charges: '',
    travel_charges: '',
    additional_charges: '',
    gst_rate: 0
  });

  // ─────────────────────────────────────────────────────────────
  // 💳 COMPLETE PAYMENT / MILESTONE STATUS MODAL
  // ─────────────────────────────────────────────────────────────
  const [showCompletePaymentModal, setShowCompletePaymentModal] = useState<{
    open: boolean;
    recordId: string;
    clientName: string;
    milestone: FinanceMilestoneItem | null;
  }>({ open: false, recordId: '', clientName: '', milestone: null });

  const [completePaymentFormData, setCompletePaymentFormData] = useState({
    amount: '',
    status: 'completed' as 'completed' | 'pending',
    payment_date: new Date().toISOString().split('T')[0],
    payment_mode: 'UPI',
    reference_id: '',
    notes: '',
    proof_image_urls: [] as string[]
  });

  // ─────────────────────────────────────────────────────────────
  // 💸 GENERAL RECORD PAYMENT & ADD STEP MODALS
  // ─────────────────────────────────────────────────────────────
  const [showRecordPaymentModal, setShowRecordPaymentModal] = useState<{
    open: boolean;
    client?: WorkspaceClient;
    financeRecord?: ClientFinanceRecord;
    milestoneId?: string;
  }>({ open: false });

  const [paymentFormData, setPaymentFormData] = useState({
    amount: '',
    payment_mode: 'UPI',
    reference_id: '',
    payment_date: new Date().toISOString().split('T')[0],
    notes: '',
    target_milestone_id: ''
  });

  const [showAddStepModal, setShowAddStepModal] = useState<{
    open: boolean;
    recordId?: string;
  }>({ open: false });

  const [stepFormData, setStepFormData] = useState({
    step_name: '',
    due_date: new Date().toISOString().split('T')[0],
    amount: ''
  });

  // ─────────────────────────────────────────────────────────────
  // ✏️ FLEXIBLE INSTALLMENT QUICK EDIT MODAL
  // ─────────────────────────────────────────────────────────────
  const [showEditMilestoneModal, setShowEditMilestoneModal] = useState(false);
  const [editingMilestoneData, setEditingMilestoneData] = useState<{
    recordId: string;
    milestoneId: string;
    step_name: string;
    amount: string;
    due_date: string;
    paid_date: string;
    status: string;
    payment_mode: string;
    reference_id: string;
    notes: string;
  }>({
    recordId: '',
    milestoneId: '',
    step_name: '',
    amount: '',
    due_date: '',
    paid_date: '',
    status: 'pending',
    payment_mode: 'UPI',
    reference_id: '',
    notes: ''
  });

  // Action dropdown state for milestones
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);

  // Soft Delete / Move to Trash Modal state
  const [recordToDelete, setRecordToDelete] = useState<ClientFinanceRecord | null>(null);
  const [isDeletingRecord, setIsDeletingRecord] = useState(false);

  // ─────────────────────────────────────────────────────────────
  // 💸 TEAM PAYOUTS & EXPENSES EDIT & CREATE MODALS
  // ─────────────────────────────────────────────────────────────
  const [showAddExpenseModal, setShowAddExpenseModal] = useState(false);
  const [expenseFormData, setExpenseFormData] = useState<{
    expense_type: 'project_expense' | 'team_payout' | 'other_expense';
    category: string;
    title: string;
    amount: string;
    paid_to: string;
    team_member_id: string;
    payment_mode: string;
    payment_date: string;
    client_id: string;
    notes: string;
  }>({
    expense_type: 'project_expense',
    category: 'Photographer Payout',
    title: '',
    amount: '',
    paid_to: '',
    team_member_id: '',
    payment_mode: 'UPI',
    payment_date: new Date().toISOString().split('T')[0],
    client_id: '',
    notes: ''
  });

  const [showEditExpenseModal, setShowEditExpenseModal] = useState(false);
  const [expenseEditFormData, setExpenseEditFormData] = useState<{
    id: string;
    expense_type: 'project_expense' | 'team_payout' | 'other_expense';
    category: string;
    title: string;
    amount: string;
    paid_to: string;
    team_member_id: string;
    payment_mode: string;
    payment_date: string;
    client_id: string;
    notes: string;
  }>({
    id: '',
    expense_type: 'project_expense',
    category: 'Photographer Payout',
    title: '',
    amount: '',
    paid_to: '',
    team_member_id: '',
    payment_mode: 'UPI',
    payment_date: new Date().toISOString().split('T')[0],
    client_id: '',
    notes: ''
  });

  const [deleteConfirmExpenseId, setDeleteConfirmExpenseId] = useState<string | null>(null);

  // ─────────────────────────────────────────────────────────────
  // 🧾 INVOICE & QUOTATION MODAL
  // ─────────────────────────────────────────────────────────────
  const [showInvoiceModal, setShowInvoiceModal] = useState<{
    open: boolean;
    client?: WorkspaceClient;
    financeRecord?: ClientFinanceRecord;
  }>({ open: false });

  const [quotationModalLead, setQuotationModalLead] = useState<Lead | null>(null);
  const [isQuotationModalOpen, setIsQuotationModalOpen] = useState(false);
  const [defaultQuotationTemplate, setDefaultQuotationTemplate] = useState<any>(null);
  const [settingFinalLoadingId, setSettingFinalLoadingId] = useState<string | null>(null);
  const [isExcelMigrationModalOpen, setIsExcelMigrationModalOpen] = useState(false);

  // ─────────────────────────────────────────────────────────────
  // 🧮 HELPER: COMPUTE TOTALS (STRICT ZERO DUMMY DATA)
  // ─────────────────────────────────────────────────────────────
  function computeFinanceTotals(
    rec: ClientFinanceRecord, 
    customMilestones?: FinanceMilestoneItem[], 
    overrideReceived?: number
  ): ClientFinanceRecord {
    const miles = customMilestones !== undefined ? customMilestones : (rec.milestones || []);
    
    const base = Math.max(0, Math.round(Number(rec.base_package_price || 0)));
    const discount = Math.max(0, Math.round(Number(rec.discount_amount || 0)));
    const accom = Math.max(0, Math.round(Number(rec.accommodation_charges || 0)));
    const travel = Math.max(0, Math.round(Number(rec.travel_charges || 0)));
    const addl = Math.max(0, Math.round(Number(rec.additional_charges || 0)));
    const subtotal = Math.max(0, base - discount + accom + travel + addl);
    const gstRate = Number(rec.gst_rate ?? 0);
    const gstAmount = Math.round((subtotal * gstRate) / 100);
    const finalTotal = subtotal + gstAmount;

    let received = 0;
    if (overrideReceived !== undefined) {
      received = Math.round(overrideReceived);
    } else if (miles.length > 0) {
      received = miles
        .filter(m => m && (m.status === 'completed' || (m as any).status === 'Completed' || (m as any).status === 'PAID' || (m as any).status === 'paid'))
        .reduce((sum, m) => sum + Math.round(Number(m.amount || 0)), 0);
    } else {
      received = Math.round(Number(rec.received_amount || 0));
    }

    const pending = Math.max(0, finalTotal - received);
    const paymentStatus = pending === 0 && finalTotal > 0 ? 'paid' : (received > 0 ? 'partially_paid' : 'pending');

    return {
      ...rec,
      base_package_price: base,
      discount_amount: discount,
      accommodation_charges: accom,
      travel_charges: travel,
      additional_charges: addl,
      subtotal_amount: subtotal,
      gst_rate: gstRate,
      gst_amount: gstAmount,
      final_total_amount: finalTotal,
      received_amount: received,
      pending_amount: pending,
      payment_status: paymentStatus,
      milestones: miles
    };
  }

  // ─────────────────────────────────────────────────────────────
  // 🚀 INITIAL SECURITY CHECK (HARD PIN GATE INITIALIZATION)
  // ─────────────────────────────────────────────────────────────
  useEffect(() => {
    setIsMounted(true);
    let isCancelled = false;

    async function initSecurityAndSession() {
      setIsCheckingPinStatus(true);
      try {
        const wsId = await resolveFinanceWsId();
        if (!isCancelled) {
          setCurrentWorkspaceId(wsId);
        }

        // Fetch security settings from DB
        let secData: FinanceSecuritySettings | null = null;
        try {
          let secQuery = supabase.from('finance_security_settings').select('*');
          if (wsId && wsId !== 'ws_demo') {
            secQuery = secQuery.or(`user_id.eq.${wsId},workspace_id.eq.${wsId}`);
          }
          const { data } = await secQuery.maybeSingle();
          secData = data;
        } catch (e) {
          console.warn('Finance security settings notice:', e);
        }

        if (!isCancelled) {
          setSecuritySettings(secData);

          if (secData && secData.is_locked) {
            try {
              localStorage.setItem('sc_finance_pin_required', 'true');
            } catch (_) {}
            setIsPinRequired(true);
            const unlockTimestamp = sessionStorage.getItem(`finance_unlocked_${wsId}`);
            if (unlockTimestamp) {
              const elapsedMinutes = (Date.now() - parseInt(unlockTimestamp, 10)) / (1000 * 60);
              const timeoutMinutes = secData.session_timeout_minutes || 15;
              if (elapsedMinutes < timeoutMinutes) {
                setIsPinVerified(true);
              } else {
                sessionStorage.removeItem(`finance_unlocked_${wsId}`);
                setIsPinVerified(false);
              }
            } else {
              setIsPinVerified(false);
            }
          } else {
            try {
              localStorage.setItem('sc_finance_pin_required', 'false');
            } catch (_) {}
            setIsPinRequired(false);
            setIsPinVerified(true);
          }
        }
      } catch (err) {
        console.error('Error during security check:', err);
        if (!isCancelled) {
          setIsPinRequired(false);
          setIsPinVerified(true);
        }
      } finally {
        if (!isCancelled) {
          setIsCheckingPinStatus(false);
        }
      }
    }

    initSecurityAndSession();

    return () => {
      isCancelled = true;
    };
  }, [workspaceId]);

  // ─────────────────────────────────────────────────────────────
  // 📥 GUARDED DATA FETCH: ONLY DOWNLOADS WHEN PIN IS 100% VERIFIED
  // ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (isCheckingPinStatus || !isPinVerified || !currentWorkspaceId) return;
    if (!isReady && !activeWsId) return;

    fetchFinanceData();

    const handleExpensesUpdated = () => {
      fetchFinanceData();
    };
    const handleQuotationFinalized = () => {
      memCachedFinanceRecords = [];
      memCachedFinanceClients = [];
      try {
        localStorage.removeItem('sc_cached_finance_records');
        localStorage.removeItem('sc_cached_finance_clients');
      } catch (_) {}
      fetchFinanceData();
    };
    window.addEventListener('finance_expenses_updated', handleExpensesUpdated);
    window.addEventListener('team_finance_updated', handleExpensesUpdated);
    window.addEventListener('quotation_finalized', handleQuotationFinalized);
    window.addEventListener('finance_updated', handleQuotationFinalized);
    window.addEventListener('client_created', handleQuotationFinalized);
    window.addEventListener('client_updated', handleQuotationFinalized);
    window.addEventListener('team_events_updated', handleQuotationFinalized);
    window.addEventListener('sc_session_refreshed', handleExpensesUpdated);
    window.addEventListener('sc_workspace_switched', handleQuotationFinalized);

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'sc_booking_sync_event' || e.key === 'finance_updated' || e.key === 'sc_cached_finance_records' || e.key === 'client_created') {
        handleQuotationFinalized();
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener('finance_expenses_updated', handleExpensesUpdated);
      window.removeEventListener('team_finance_updated', handleExpensesUpdated);
      window.removeEventListener('quotation_finalized', handleQuotationFinalized);
      window.removeEventListener('finance_updated', handleQuotationFinalized);
      window.removeEventListener('client_created', handleQuotationFinalized);
      window.removeEventListener('client_updated', handleQuotationFinalized);
      window.removeEventListener('team_events_updated', handleQuotationFinalized);
      window.removeEventListener('sc_session_refreshed', handleExpensesUpdated);
      window.removeEventListener('sc_workspace_switched', handleQuotationFinalized);
      window.removeEventListener('storage', handleStorage);
    };
  }, [isPinVerified, isCheckingPinStatus, currentWorkspaceId]);

  const handleLockVault = () => {
    if (currentWorkspaceId) {
      sessionStorage.removeItem(`finance_unlocked_${currentWorkspaceId}`);
    }
    setIsPinVerified(false);
  };

  // ─────────────────────────────────────────────────────────────
  // 📥 FETCH FINANCE DATA, AUDIT LOGS, CLIENTS & TEAM
  // ─────────────────────────────────────────────────────────────
  const fetchFinanceData = async () => {
    const myFetchSeq = ++fetchSeqRef.current;
    const fetchStartedAt = Date.now();
    if (memCachedFinanceRecords.length === 0) {
      setLoading(true);
    }
    try {
      const workspaceId = await resolveFinanceWsId();
      if (!currentWorkspaceId && workspaceId !== 'ws_demo') {
        setCurrentWorkspaceId(workspaceId);
      }
      if (!workspaceId || workspaceId === 'ws_demo') {
        setLoading(false);
        return;
      }

      const apiData = await authFetchJson(`/api/workspace/finance?workspace_id=${encodeURIComponent(workspaceId)}&fresh=1`);
      const clientList: WorkspaceClient[] = Array.isArray(apiData.clients) ? [...apiData.clients] : [];

      const leadsData: any[] = Array.isArray(apiData.leads) ? apiData.leads : [];
      for (const lead of leadsData) {
        const coupleName = lead.raw_payload?.couple_name || lead.couple_names || lead.client_name || lead.name || 'Untitled Client';
        const matchedClient = clientList.find(c => {
          const cleanLeadName = coupleName.toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
          const cleanCName = (c.name || '').toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
          return (
            c.id === lead.id ||
            c.lead_id === lead.id ||
            Boolean(lead.client_id && (c.id === lead.client_id || c.lead_id === lead.client_id)) ||
            Boolean(lead.raw_payload?.client_id && c.id === lead.raw_payload.client_id) ||
            Boolean((c as any).final_quotation_id && lead.final_quotation_id && (c as any).final_quotation_id === lead.final_quotation_id) ||
            Boolean(cleanLeadName && cleanCName && cleanLeadName === cleanCName)
          );
        });
        if (matchedClient) {
          if (lead.final_quotation_id) (matchedClient as any).final_quotation_id = lead.final_quotation_id;
          if (!matchedClient.lead_id) matchedClient.lead_id = lead.id;
        } else if (['booked', 'accepted', 'closed', 'converted'].includes(String(lead.status || '').toLowerCase())) {
          clientList.push({
            id: lead.id,
            lead_id: lead.id,
            name: coupleName,
            phone: lead.phone,
            email: lead.email,
            event_date: lead.event_date || lead.created_at,
            event_type: lead.event_type || 'Wedding',
            status: lead.status || 'booked',
            created_at: lead.created_at,
            notes: lead.notes,
            final_quotation_id: lead.final_quotation_id,
            total_package_amount: lead.raw_payload?.total_amount || 0,
            paid_amount: 0
          } as any);
        }
      }

      clientList.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

      const financeData: ClientFinanceRecord[] = Array.isArray(apiData.financeRecords) ? apiData.financeRecords : [];
      const financeMap = new Map<string, ClientFinanceRecord>();
      financeData.forEach(f => {
        const existingF = financeMap.get(f.client_id);
        if (!existingF || Number(f.final_total_amount || 0) > Number(existingF.final_total_amount || 0)) {
          financeMap.set(f.client_id, f);
        }
      });

      const memberSet = new Set<string>();
      if (userName && !isPlaceholderName(userName)) memberSet.add(userName.trim());
      financeTeamMembers.forEach(m => {
        if (m.name && !isPlaceholderName(m.name)) memberSet.add(m.name.trim());
      });
      if (Array.isArray(apiData.teamMembers)) {
        apiData.teamMembers.forEach((m: any) => {
          if (m.name && !isPlaceholderName(m.name)) memberSet.add(String(m.name).trim());
        });
      }
      clientList.forEach(c => {
        let handled = (c as any).handled_by || (c as any).assigned_team_member_name;
        if (!handled && (c as any).custom_data?.handled_by) handled = (c as any).custom_data.handled_by;
        if (!handled && c.notes && typeof c.notes === 'string') {
          const match = c.notes.match(/handled_by:\s*([^\n\r,]+)/i);
          if (match && match[1]) handled = match[1].trim();
        }
        if (handled && typeof handled === 'string' && handled.trim() && !isPlaceholderName(handled)) {
          memberSet.add(handled.trim());
        }
      });
      setTeamMembersList(Array.from(memberSet));

      const templateSet = new Set<string>(['Token Amount', 'Advance Amount', 'On Wedding Day']);
      if (apiData.financeSettings?.payment_milestone_templates && Array.isArray(apiData.financeSettings.payment_milestone_templates)) {
        apiData.financeSettings.payment_milestone_templates.forEach((t: string) => {
          if (t && typeof t === 'string' && t.trim()) templateSet.add(t.trim());
        });
      } else if (typeof window !== 'undefined') {
        try {
          const savedLocal = localStorage.getItem(`fw_milestone_templates_${workspaceId}`);
          if (savedLocal) {
            const parsed = JSON.parse(savedLocal);
            if (Array.isArray(parsed)) parsed.forEach(t => templateSet.add(t));
          }
        } catch (_) {}
      }
      setPaymentMilestoneTemplates(Array.from(templateSet));

      if (Array.isArray(apiData.expenseCategories) && apiData.expenseCategories.length > 0) {
        setExpenseCategories(Array.from(new Set([...DEFAULT_EXPENSE_CATEGORIES, ...apiData.expenseCategories])));
      }

      const quoteDocMap = new Map<string, any>();
      const allLeadQuotesMap = new Map<string, any[]>();
      const leadMap = new Map<string, any>();
      leadsData.forEach(l => leadMap.set(l.id, l));

      const quoteDocs: any[] = Array.isArray(apiData.quotationDocs) ? apiData.quotationDocs : [];
      if (quoteDocs.length > 0) {
        const leadGroups = new Map<string, any[]>();
        for (const doc of quoteDocs) {
          const parsed = extractFinancialsFromQuotation(doc.content_json);
          if (parsed) {
            quoteDocMap.set(doc.template_id, parsed);
            if (doc.lead_id) {
              const arr = leadGroups.get(doc.lead_id) || [];
              arr.push({
                ...parsed,
                template_id: doc.template_id,
                version: doc.lead_version || doc.version,
                is_final: Boolean(doc.content_json?.is_final === true || ['accepted', 'approved', 'finalized'].includes((doc.content_json?.status || '').toLowerCase())),
              });
              leadGroups.set(doc.lead_id, arr);
            }
          }
        }
        leadGroups.forEach((quotes, leadId) => {
          quotes.sort((a, b) => (b.version || 0) - (a.version || 0));
          allLeadQuotesMap.set(leadId, quotes);
        });
      }

      // 5. Build Unified Client Finance Records
      const finalRecords: ClientFinanceRecord[] = [];

      for (const c of clientList) {
        const isClientTrash = Boolean(
          (c.status as string) === 'trash' || 
          (c as any).status === 'trashed' || 
          (c as any).status === 'archived' ||
          (c as any).is_deleted === true || 
          (c.notes && typeof c.notes === 'string' && c.notes.includes('[status:trash]'))
        );
        const existing = financeMap.get(c.id) || (c.lead_id ? financeMap.get(c.lead_id) : undefined);
        const isExistingTrash = Boolean(
          existing && (
            (existing as any).status === 'trash' ||
            (existing as any).status === 'trashed' ||
            (existing as any).is_deleted === true || 
            Boolean((existing as any).deleted_at) ||
            (existing.notes && typeof existing.notes === 'string' && existing.notes.includes('[status:trash]'))
          )
        );
        const isCardTrash = isClientTrash || isExistingTrash;

        const availableQuotes = (c.lead_id ? allLeadQuotesMap.get(c.lead_id) : []) || [];
        const leadObj = c.lead_id ? leadMap.get(c.lead_id) : null;
        const targetQId = (c as any).final_quotation_id || leadObj?.final_quotation_id || null;
        const linkedFinalQuote = availableQuotes.find(q => q.is_final || (targetQId && q.template_id === targetQId))
          || (targetQId ? quoteDocMap.get(targetQId) : null);
        const hasFinalQuotation = Boolean(linkedFinalQuote || existing?.has_final_quotation);
        const finalVersion = linkedFinalQuote?.version || existing?.final_quotation_version;

        // Handled By: Strictly manual independent finance attribution (persisted in client_finance_records)
        // NEVER inherit from project_manager or general assigned_team_member
        let handledBy = (existing as any)?.handled_by || (c as any).handled_by || null;
        if (!handledBy && (c as any).custom_data?.handled_by) handledBy = (c as any).custom_data.handled_by;
        if (!handledBy && c.notes && typeof c.notes === 'string') {
          const match = c.notes.match(/handled_by:\s*([^\n\r,]+)/i);
          if (match && match[1]) handledBy = match[1].trim();
        }

        if (existing) {
          // SINGLE SOURCE OF TRUTH: client_finance_records (existing) NEVER gets overwritten by old Quotation!
          // Quotation only seeds pricing/milestones when Finance has none saved yet.
          const hasSavedPricing = Number(existing.final_total_amount) > 0 || Number(existing.base_package_price) > 0;
          const rawBase = hasSavedPricing
            ? (Number(existing.base_package_price) > 0 ? Math.max(0, Math.round(Number(existing.base_package_price))) : 0)
            : (hasFinalQuotation && linkedFinalQuote ? (linkedFinalQuote.base_package_price || linkedFinalQuote.subtotal_amount) : 0);
          const discount = hasSavedPricing
            ? (Number(existing.discount_amount) > 0 ? Math.max(0, Math.round(Number(existing.discount_amount))) : 0)
            : (hasFinalQuotation && linkedFinalQuote ? (linkedFinalQuote.discount_amount || 0) : 0);
          const accommodation = hasSavedPricing
            ? (Number(existing.accommodation_charges) > 0 ? Math.max(0, Math.round(Number(existing.accommodation_charges))) : 0)
            : (hasFinalQuotation && linkedFinalQuote ? (linkedFinalQuote.accommodation_charges || 0) : 0);
          const travel = hasSavedPricing
            ? (Number(existing.travel_charges) > 0 ? Math.max(0, Math.round(Number(existing.travel_charges))) : 0)
            : (hasFinalQuotation && linkedFinalQuote ? (linkedFinalQuote.travel_charges || 0) : 0);
          const additional = hasSavedPricing
            ? (Number(existing.additional_charges) > 0 ? Math.max(0, Math.round(Number(existing.additional_charges))) : 0)
            : (hasFinalQuotation && linkedFinalQuote ? (linkedFinalQuote.additional_charges || 0) : 0);
          const subtotal = Math.max(0, rawBase - discount + accommodation + travel + additional);
          const gstRate = hasSavedPricing
            ? (Number(existing.gst_rate) > 0 ? Number(existing.gst_rate) : 0)
            : (hasFinalQuotation && linkedFinalQuote ? (linkedFinalQuote.gst_rate || 0) : 0);
          const gstAmount = Math.round((subtotal * gstRate) / 100);
          const finalTotal = hasSavedPricing
            ? (Number(existing.final_total_amount) > 0 ? Number(existing.final_total_amount) : (subtotal + gstAmount))
            : (hasFinalQuotation && linkedFinalQuote ? linkedFinalQuote.final_total_amount : (subtotal + gstAmount));

          let mergedMilestones: FinanceMilestoneItem[] = [];
          if (Array.isArray(existing.milestones) && existing.milestones.length > 0) {
            mergedMilestones = existing.milestones;
          } else if (hasFinalQuotation && Array.isArray(linkedFinalQuote?.milestones) && linkedFinalQuote.milestones.length > 0) {
            mergedMilestones = linkedFinalQuote.milestones;
          }

          const calculatedCompletedTotal = mergedMilestones
            .filter(m => m.status === 'completed' || m.status === 'paid' || (m.status as string) === 'Completed')
            .reduce((sum, m) => sum + (Number(m.amount) || 0), 0);
          const received = Math.max(0, Math.round(
            mergedMilestones.length > 0
              ? calculatedCompletedTotal
              : (Number(existing.received_amount) || Number(c.paid_amount) || (hasFinalQuotation ? linkedFinalQuote!.received_amount : 0) || 0)
          ));
          const pending = Math.max(0, finalTotal - received);

          finalRecords.push({
            ...existing,
            status: isCardTrash ? 'trash' : existing.payment_status,
            is_deleted: isCardTrash,
            deleted_at: isCardTrash ? ((existing as any).deleted_at || new Date().toISOString()) : null,
            client: { 
              ...c, 
              status: isCardTrash ? 'trash' : c.status,
              is_deleted: isCardTrash,
              handled_by: handledBy 
            } as any,
            has_final_quotation: hasFinalQuotation,
            final_quotation_version: finalVersion,
            final_quotation_id: linkedFinalQuote?.template_id || leadObj?.final_quotation_id || undefined,
            available_quotations: availableQuotes,
            base_package_price: rawBase,
            discount_amount: discount,
            accommodation_charges: accommodation,
            travel_charges: travel,
            additional_charges: additional,
            subtotal_amount: subtotal,
            gst_rate: gstRate,
            gst_amount: gstAmount,
            final_total_amount: finalTotal,
            received_amount: received,
            pending_amount: pending,
            payment_status: (!hasFinalQuotation && finalTotal === 0 && received === 0 && mergedMilestones.length === 0) ? 'unsettled' : (pending === 0 && finalTotal > 0 && !mergedMilestones.some(m => m.status !== 'completed' && m.status !== 'paid') ? 'paid' : received > 0 ? 'partially_paid' : 'pending'),
            milestones: mergedMilestones
          });
        } else {
          // CLEAN INITIAL STATE: STRICT ZERO DUMMY DATA FOR NEW BOOKED CLIENTS
          const fallbackPkg = Number((c as any).total_package_amount || 0);
          const rawBase = hasFinalQuotation && linkedFinalQuote
            ? (linkedFinalQuote.base_package_price || linkedFinalQuote.subtotal_amount)
            : (fallbackPkg > 0 ? Math.round(fallbackPkg) : 0);
          const discount = hasFinalQuotation && linkedFinalQuote ? (linkedFinalQuote.discount_amount || 0) : 0;
          const accommodation = hasFinalQuotation && linkedFinalQuote ? (linkedFinalQuote.accommodation_charges || 0) : 0;
          const travel = hasFinalQuotation && linkedFinalQuote ? (linkedFinalQuote.travel_charges || 0) : 0;
          const additional = hasFinalQuotation && linkedFinalQuote ? (linkedFinalQuote.additional_charges || 0) : 0;
          const subtotal = Math.max(0, rawBase - discount + accommodation + travel + additional);
          const gstRate = hasFinalQuotation && linkedFinalQuote ? (linkedFinalQuote.gst_rate || 0) : 0;
          const gstAmount = Math.round((subtotal * gstRate) / 100);
          const finalTotal = hasFinalQuotation && linkedFinalQuote ? linkedFinalQuote.final_total_amount : (fallbackPkg > 0 ? Math.round(fallbackPkg) : 0);
          const effectiveMilestones = (hasFinalQuotation && Array.isArray(linkedFinalQuote?.milestones)) ? linkedFinalQuote.milestones : [];
          const calculatedCompletedTotal = effectiveMilestones
            .filter((m: any) => m.status === 'completed')
            .reduce((sum: number, m: any) => sum + (Number(m.amount) || 0), 0);
          const received = Math.max(0, Math.round(calculatedCompletedTotal > 0 ? calculatedCompletedTotal : (Number(c.paid_amount) || 0)));
          const pending = Math.max(0, finalTotal - received);

          const newRecord: ClientFinanceRecord = {
            id: `fin_${c.id}`,
            user_id: workspaceId,
            workspace_id: workspaceId,
            client_id: c.id,
            status: isCardTrash ? 'trash' : undefined,
            is_deleted: isCardTrash,
            deleted_at: isCardTrash ? new Date().toISOString() : null,
            client: { 
              ...c, 
              status: isCardTrash ? 'trash' : c.status,
              is_deleted: isCardTrash,
              handled_by: handledBy 
            } as any,
            has_final_quotation: hasFinalQuotation,
            final_quotation_version: finalVersion,
            final_quotation_id: linkedFinalQuote?.template_id || leadObj?.final_quotation_id || undefined,
            available_quotations: availableQuotes,
            base_package_price: rawBase,
            discount_amount: discount,
            accommodation_charges: accommodation,
            travel_charges: travel,
            additional_charges: additional,
            subtotal_amount: subtotal,
            gst_rate: gstRate,
            gst_amount: gstAmount,
            final_total_amount: finalTotal,
            received_amount: received,
            pending_amount: pending,
            payment_status: (!hasFinalQuotation && finalTotal === 0 && received === 0) ? 'unsettled' : (pending === 0 && finalTotal > 0 ? 'paid' : received > 0 ? 'partially_paid' : 'pending'),
            milestones: effectiveMilestones,
            created_at: c.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString()
          };

          finalRecords.push(newRecord);
        }
      }

      // Deduplicate finalRecords: always keep the richest non-deleted funded record per client/lead/quote
      // while preserving chronological New-to-Old order.
      const recordScore = (r: ClientFinanceRecord) => {
        let score = 0;
        if (!r.is_deleted && r.status !== 'trash') score += 10000;
        if (Number(r.final_total_amount || 0) > 0) score += 5000;
        if (r.has_final_quotation) score += 2000;
        if (Number(r.received_amount || 0) > 0) score += 1000;
        if (Array.isArray(r.milestones) && r.milestones.length > 0) score += 500;
        return score;
      };

      const bestByKey = new Map<string, ClientFinanceRecord>();
      for (const rec of finalRecords) {
        const c = rec.client;
        const cId = c?.id || rec.client_id;
        const lId = c?.lead_id;
        const isSyntheticLeadCard = String(rec.id || '').startsWith('fin_');
        const qId = isSyntheticLeadCard ? (rec.final_quotation_id || (c as any)?.final_quotation_id) : null;
        const keys = [cId ? `id:${cId}` : null, lId && isSyntheticLeadCard ? `lead:${lId}` : null, qId ? `quote:${qId}` : null].filter(Boolean) as string[];
        let incumbent: ClientFinanceRecord | undefined;
        for (const k of keys) {
          if (bestByKey.has(k)) { incumbent = bestByKey.get(k); break; }
        }
        const winner = !incumbent || recordScore(rec) > recordScore(incumbent) ? rec : incumbent;
        for (const k of keys) bestByKey.set(k, winner);
      }

      const emitted = new Set<ClientFinanceRecord>();
      const deduplicatedRecords: ClientFinanceRecord[] = [];
      for (const rec of finalRecords) {
        const c = rec.client;
        const cId = c?.id || rec.client_id;
        const lId = c?.lead_id;
        const isSyntheticLeadCard = String(rec.id || '').startsWith('fin_');
        const qId = isSyntheticLeadCard ? (rec.final_quotation_id || (c as any)?.final_quotation_id) : null;
        const keys = [cId ? `id:${cId}` : null, lId && isSyntheticLeadCard ? `lead:${lId}` : null, qId ? `quote:${qId}` : null].filter(Boolean) as string[];
        const chosen = (keys.map(k => bestByKey.get(k)).find(Boolean)) || rec;
        if (!emitted.has(chosen)) {
          emitted.add(chosen);
          deduplicatedRecords.push(chosen);
        }
      }
      deduplicatedRecords.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());

      if (myFetchSeq !== fetchSeqRef.current || lastMutationAtRef.current > fetchStartedAt) {
        console.log('[Finance] Skipping stale fetch overwrite because a newer edit occurred.');
        return;
      }
      setFinanceRecords(deduplicatedRecords);
      memCachedFinanceRecords = deduplicatedRecords;
      if (deduplicatedRecords.length > 0) {
        setExpandedCards(new Set([deduplicatedRecords[0].id]));
      }

      const studioExpenseList: FinanceExpenseItem[] = (Array.isArray(apiData.studioExpenses) ? apiData.studioExpenses : []).map((se: any) => {
        const clientName = se.project?.client_name || se.client_name || (se.notes?.match(/for ([^(â€¢]+)/)?.[1] || '').trim();
        const memberName = se.member?.name || (se.title ? se.title.split(' - ')[0] : 'Crew Member');
        const notesStr = se.notes
          ? `${se.notes}${se.reference_no ? ` â€¢ UTR: ${se.reference_no}` : ''}`
          : (se.reference_no ? `UTR: ${se.reference_no}` : null);
        return {
          id: se.id,
          user_id: se.user_id,
          workspace_id: se.user_id,
          client_id: se.project_id || null,
          expense_type: 'team_payout' as const,
          category: se.category || 'Crew Payout',
          title: se.title,
          amount: Number(se.amount) || 0,
          payment_date: se.expense_date || se.created_at?.split('T')[0] || '',
          paid_to: memberName,
          payment_mode: se.payment_mode || 'UPI',
          status: 'paid' as const,
          receipt_url: null,
          notes: notesStr,
          created_at: se.created_at,
          updated_at: se.updated_at,
          client: clientName ? ({ name: clientName } as any) : null
        };
      });
      const legacyExpenseList: FinanceExpenseItem[] = Array.isArray(apiData.financeExpenses) ? apiData.financeExpenses : [];
      const studioIds = new Set(studioExpenseList.map(s => s.id));
      const combinedExpenses = [
        ...studioExpenseList,
        ...legacyExpenseList.filter(e => !studioIds.has(e.id))
      ];
      setExpenses(combinedExpenses);
      memCachedFinanceExpenses = combinedExpenses;

      if (Array.isArray(apiData.auditLogs)) {
        setAuditLogs(apiData.auditLogs as FinanceAuditLog[]);
      }

      setClients(clientList);
      memCachedFinanceClients = clientList;

      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('sc_cached_finance_records', JSON.stringify(deduplicatedRecords));
          localStorage.setItem('sc_cached_finance_expenses', JSON.stringify(combinedExpenses));
          localStorage.setItem('sc_cached_finance_clients', JSON.stringify(clientList));
        } catch (_) {}
      }
    } catch (e) {
      console.error('Error fetching finance data:', e);
    } finally {
      setLoading(false);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // 📝 LOG AUDIT ENTRY HELPER
  // ─────────────────────────────────────────────────────────────
  const logAudit = async (
    log_type: 'INCOME' | 'EXPENSE' | 'ADJUSTMENT' | 'SECURITY',
    amount: number,
    description: string,
    client_id?: string | null,
    client_name?: string | null,
    payment_mode?: string | null
  ) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const resolvedWsId = await resolveFinanceWsId();
      const actorName = userName || session?.user?.user_metadata?.full_name || 'Admin';

      const entry: FinanceAuditLog = {
        id: `log_${Date.now()}_${Math.random().toString(36).substring(5)}`,
        workspace_id: resolvedWsId,
        user_id: resolvedWsId,
        client_id: client_id || null,
        client_name: client_name || null,
        log_type,
        amount: Math.round(amount || 0),
        actor_name: actorName,
        description,
        payment_mode: payment_mode || null,
        created_at: new Date().toISOString()
      };

      setAuditLogs(prev => [entry, ...prev]);

      if (resolvedWsId !== 'ws_demo') {
        const res = await authFetchJson('/api/workspace/finance', {
          method: 'POST',
          body: JSON.stringify({ action: 'save_audit_log', workspace_id: resolvedWsId, entry }),
        });
        if (res?.entry?.id) {
          setAuditLogs(prev => prev.map(x => (x.id === entry.id ? res.entry : x)));
        }
      }
    } catch (err) {
      console.warn('Failed to log finance audit:', err);
    }
  };

  // Toggle card expansion
  const toggleCard = (recordId: string) => {
    setExpandedCards(prev => {
      const next = new Set(prev);
      if (next.has(recordId)) next.delete(recordId);
      else next.add(recordId);
      return next;
    });
  };

  // Persist finance record changes to Supabase via authenticated server API
  const updateFinanceRecordInDB = async (record: ClientFinanceRecord) => {
    lastMutationAtRef.current = Date.now();
    try {
      const resolvedWsId = await resolveFinanceWsId();
      if (resolvedWsId === 'ws_demo') return;

      const res = await authFetchJson('/api/workspace/finance', {
        method: 'POST',
        body: JSON.stringify({
          action: 'upsert_record',
          workspace_id: resolvedWsId,
          actor_name: userName || userEmail || 'Studio Admin',
          record,
        }),
      });
      if (Array.isArray(res?.auditEntries) && res.auditEntries.length > 0) {
        setAuditLogs(prev => [...res.auditEntries, ...prev]);
      }
    } catch (e: any) {
      console.error('Error updating finance record in DB:', e);
      alert('Failed to save finance update: ' + (e?.message || 'Please check your connection and try again.'));
    }
  };

  
  useEffect(() => {
    const flushPending = () => {
      if (pendingSavesRef.current.size === 0) return;
      pendingSavesRef.current.forEach((rec, recId) => {
        const t = saveTimersRef.current.get(recId);
        if (t) clearTimeout(t);
        saveTimersRef.current.delete(recId);
        updateFinanceRecordInDB(rec);
      });
      pendingSavesRef.current.clear();
    };
    window.addEventListener('beforeunload', flushPending);
    window.addEventListener('pagehide', flushPending);
    return () => {
      window.removeEventListener('beforeunload', flushPending);
      window.removeEventListener('pagehide', flushPending);
    };
  }, []);

  // ─────────────────────────────────────────────────────────────
  // 👥 TEAM ATTRIBUTION: HANDLE ASSIGN MEMBER TO CLIENT
  // ─────────────────────────────────────────────────────────────
  const handleAssignTeamMember = async (clientId: string, memberName: string) => {
    if (!clientId) return;

    setFinanceRecords(prev => prev.map(rec => {
      if (rec.client_id === clientId) {
        return {
          ...rec,
          client: { ...rec.client, handled_by: memberName } as any
        };
      }
      return rec;
    }));

    setClients(prev => prev.map(c => {
      if (c.id === clientId) {
        return { ...c, handled_by: memberName } as any;
      }
      return c;
    }));

    try {
      const resolvedWsId = await resolveFinanceWsId();
      if (resolvedWsId !== 'ws_demo') {
        await authFetchJson('/api/workspace/finance', {
          method: 'POST',
          body: JSON.stringify({
            action: 'assign_team',
            workspace_id: resolvedWsId,
            clientId,
            memberName,
          }),
        });
      }

      const targetClient = clients.find(c => c.id === clientId);
      logAudit(
        'ADJUSTMENT',
        0,
        `Assigned ${targetClient?.name || 'Client'} to team member: "${memberName}"`,
        clientId,
        targetClient?.name
      );
    } catch (err: any) {
      console.error('Error saving team member assignment:', err);
      alert('Failed to save team member assignment: ' + (err?.message || 'Unknown error'));
    }
  };

  const handleAddNewTeamMember = async (clientId: string) => {
    if (!newMemberInputName.trim()) return;
    const cleanName = newMemberInputName.trim();
    if (!teamMembersList.includes(cleanName)) {
      setTeamMembersList(prev => [...prev, cleanName]);
    }

    // Persist new team member to fw_team_members via authenticated server API (no invalid workspace_id column)
    try {
      const resolvedWsId = await resolveFinanceWsId();
      if (resolvedWsId && resolvedWsId !== 'ws_demo') {
        await authFetchJson('/api/workspace/finance', {
          method: 'POST',
          body: JSON.stringify({
            action: 'add_team_member',
            workspace_id: resolvedWsId,
            name: cleanName,
          }),
        });
      }
    } catch (e: any) {
      console.error('Could not insert team member into fw_team_members:', e);
      alert('Failed to add team member: ' + (e?.message || 'Unknown error'));
      return;
    }

    await handleAssignTeamMember(clientId, cleanName);
    setAddingMemberForClientId(null);
    setNewMemberInputName('');
  };

  // ─────────────────────────────────────────────────────────────
  // 🪙 PAYMENT TERMS & MILESTONE TEMPLATES SAVING
  // ─────────────────────────────────────────────────────────────
  const handleSaveNewMilestoneTemplate = async (newTemplateName: string) => {
    if (!newTemplateName || !newTemplateName.trim()) return;
    const clean = newTemplateName.trim();

    let updatedList = [...paymentMilestoneTemplates];
    if (!updatedList.includes(clean)) {
      updatedList = [...updatedList, clean];
      setPaymentMilestoneTemplates(updatedList);
    }

    try {
      const resolvedWsId = await resolveFinanceWsId();
      if (typeof window !== 'undefined') {
        localStorage.setItem(`fw_milestone_templates_${resolvedWsId}`, JSON.stringify(updatedList));
      }
      if (resolvedWsId !== 'ws_demo') {
        await authFetchJson('/api/workspace/finance', {
          method: 'POST',
          body: JSON.stringify({
            action: 'save_milestone_template',
            workspace_id: resolvedWsId,
            templates: updatedList,
          }),
        });
      }
    } catch (e: any) {
      console.error('Error persisting milestone template in DB:', e);
      alert('Failed to save milestone template: ' + (e?.message || 'Unknown error'));
    }
  };

  // ─────────────────────────────────────────────────────────────
  // ✏️ PRICING BREAKDOWN EDIT CONFIRMATION MODAL HANDLERS
  // ─────────────────────────────────────────────────────────────
  const handleOpenPricingEditModal = (rec: ClientFinanceRecord) => {
    setPricingEditFormData({
      base_package_price: String(rec.base_package_price || 0),
      discount_amount: String(rec.discount_amount || 0),
      accommodation_charges: String(rec.accommodation_charges || 0),
      travel_charges: String(rec.travel_charges || 0),
      additional_charges: String(rec.additional_charges || 0),
      gst_rate: Number(rec.gst_rate || 0)
    });
    setShowPricingEditModal({ open: true, record: rec });
  };

  const handleSavePricingBreakdown = () => {
    if (!showPricingEditModal.record) return;
    const rec = showPricingEditModal.record;

    const base = Math.max(0, Math.round(parseFloat(pricingEditFormData.base_package_price) || 0));
    const discount = Math.max(0, Math.round(parseFloat(pricingEditFormData.discount_amount) || 0));
    const accom = Math.max(0, Math.round(parseFloat(pricingEditFormData.accommodation_charges) || 0));
    const travel = Math.max(0, Math.round(parseFloat(pricingEditFormData.travel_charges) || 0));
    const addl = Math.max(0, Math.round(parseFloat(pricingEditFormData.additional_charges) || 0));
    const gstRate = Math.max(0, Number(pricingEditFormData.gst_rate || 0));

    const updatedRecordObj: ClientFinanceRecord = {
      ...rec,
      base_package_price: base,
      discount_amount: discount,
      accommodation_charges: accom,
      travel_charges: travel,
      additional_charges: addl,
      gst_rate: gstRate
    };

    const finalUpdated = computeFinanceTotals(updatedRecordObj);

    setFinanceRecords(prev => prev.map(r => r.id === rec.id ? finalUpdated : r));
    updateFinanceRecordInDB(finalUpdated);

    logAudit(
      'ADJUSTMENT',
      finalUpdated.final_total_amount,
      `Updated pricing breakdown for ${rec.client?.name || 'Client'}: Net Investment ₹${finalUpdated.final_total_amount.toLocaleString('en-IN')}`,
      rec.client_id,
      rec.client?.name
    );

    setShowPricingEditModal({ open: false });
  };

  // ─────────────────────────────────────────────────────────────
  // 💳 COMPLETE PAYMENT / MILESTONE STATUS MODAL HANDLERS
  // ─────────────────────────────────────────────────────────────
  const handleOpenCompletePaymentModal = (record: ClientFinanceRecord, milestone: FinanceMilestoneItem) => {
    const isCompleted = milestone.status === 'completed' || milestone.status === 'paid' || (milestone.status as string) === 'Completed';
    const existingUrls: string[] = Array.isArray((milestone as any).proof_image_urls)
      ? (milestone as any).proof_image_urls
      : (milestone as any).proof_image_url
      ? [(milestone as any).proof_image_url]
      : [];
    setCompletePaymentFormData({
      amount: String(milestone.amount || 0),
      status: isCompleted ? 'completed' : 'completed',
      payment_date: milestone.paid_date || new Date().toISOString().split('T')[0],
      payment_mode: milestone.payment_mode || 'UPI',
      reference_id: milestone.reference_id || '',
      notes: milestone.notes || '',
      proof_image_urls: existingUrls
    });
    setShowCompletePaymentModal({
      open: true,
      recordId: record.id,
      clientName: record.client?.name || 'Client',
      milestone
    });
  };

  const handleSaveCompletePaymentModal = () => {
    const { recordId, milestone } = showCompletePaymentModal;
    if (!recordId || !milestone) return;

    const numAmt = Math.round(parseFloat(completePaymentFormData.amount) || 0);
    const isComp = completePaymentFormData.status === 'completed';

    setFinanceRecords(prev => prev.map(rec => {
      if (rec.id === recordId) {
        const updatedMilestones = [...(rec.milestones || [])];
        const mIndex = updatedMilestones.findIndex(m => m.id === milestone.id);

        if (mIndex !== -1) {
          const originalAmt = Number(updatedMilestones[mIndex].amount) || 0;
          const diff = originalAmt - numAmt;

          updatedMilestones[mIndex] = {
            ...updatedMilestones[mIndex],
            amount: numAmt,
            status: (completePaymentFormData.status as any),
            paid_date: isComp ? (completePaymentFormData.payment_date || new Date().toISOString().split('T')[0]) : undefined,
            payment_mode: isComp ? completePaymentFormData.payment_mode : undefined,
            reference_id: completePaymentFormData.reference_id || null,
            notes: completePaymentFormData.notes || null,
            ...(completePaymentFormData.proof_image_urls.length > 0
              ? {
                  proof_image_urls: completePaymentFormData.proof_image_urls,
                  proof_image_url: completePaymentFormData.proof_image_urls[0],
                }
              : {
                  proof_image_urls: [],
                  proof_image_url: null,
                }),
          } as any;

          // Automatic Partial Rollover: Difference is added to the subsequent milestone
          if (diff !== 0 && mIndex + 1 < updatedMilestones.length) {
            const nextM = updatedMilestones[mIndex + 1];
            const nextOriginalAmt = Number(nextM.amount) || 0;
            const newNextAmt = Math.max(0, nextOriginalAmt + diff);
            updatedMilestones[mIndex + 1] = {
              ...nextM,
              amount: newNextAmt
            };
          }
        }

        const finalUpdated = computeFinanceTotals(rec, updatedMilestones);
        updateFinanceRecordInDB(finalUpdated);

        logAudit(
          isComp ? 'INCOME' : 'ADJUSTMENT',
          numAmt,
          `${isComp ? 'Recorded Payment' : 'Updated Milestone'} "${milestone.step_name || 'Milestone'}" for ${rec.client?.name || 'Client'}: ₹${numAmt.toLocaleString('en-IN')} (${completePaymentFormData.payment_mode})`,
          rec.client_id,
          rec.client?.name,
          completePaymentFormData.payment_mode
        );

        return finalUpdated;
      }
      return rec;
    }));

    setShowCompletePaymentModal({ open: false, recordId: '', clientName: '', milestone: null });
  };

  // Handle Milestone Inline Editing (0ms UI + localStorage sync, race-free DB save)
  const handleMilestoneStepChange = (recordId: string, milestoneId: string, field: string, val: any) => {
    const currentList = financeRecordsRef.current;
    const targetRec = currentList.find(r => r.id === recordId);
    if (!targetRec) return;

    const updatedMilestones = (targetRec.milestones || []).map(m => {
      if (m.id === milestoneId) {
        return { ...m, [field]: val };
      }
      return m;
    });
    const finalUpdated = computeFinanceTotals(targetRec, updatedMilestones);

    setFinanceRecords(prev => prev.map(r => (r.id === recordId ? finalUpdated : r)));

    lastMutationAtRef.current = Date.now();
    const prevTimer = saveTimersRef.current.get(recordId);
    if (prevTimer) clearTimeout(prevTimer);
    pendingSavesRef.current.delete(recordId);
    updateFinanceRecordInDB(finalUpdated);
  };

  // Handle Deleting a Milestone Step
  const handleDeleteMilestone = (recordId: string, milestoneId: string) => {
    if (!confirm('Are you sure you want to delete this payment milestone?')) return;

    setFinanceRecords(prev => prev.map(rec => {
      if (rec.id === recordId) {
        const target = (rec.milestones || []).find(m => m.id === milestoneId);
        const updatedMilestones = (rec.milestones || []).filter(m => m.id !== milestoneId);
        const updated = computeFinanceTotals(rec, updatedMilestones);
        updateFinanceRecordInDB(updated);

        if (target) {
          logAudit(
            'ADJUSTMENT',
            target.amount,
            `Removed installment "${target.step_name || target.title}" from ${rec.client?.name || 'Client'}`,
            rec.client_id,
            rec.client?.name
          );
        }

        return updated;
      }
      return rec;
    }));
    setOpenActionMenuId(null);
  };

  // Open Edit Milestone Modal
  const handleOpenEditMilestone = (recordId: string, milestone: FinanceMilestoneItem) => {
    setEditingMilestoneData({
      recordId,
      milestoneId: milestone.id,
      step_name: milestone.step_name || milestone.title || 'Payment Milestone',
      amount: String(milestone.amount || 0),
      due_date: milestone.due_date || new Date().toISOString().split('T')[0],
      paid_date: milestone.paid_date || '',
      status: milestone.status || 'pending',
      payment_mode: milestone.payment_mode || 'UPI',
      reference_id: milestone.reference_id || '',
      notes: milestone.notes || ''
    });
    setShowEditMilestoneModal(true);
    setOpenActionMenuId(null);
  };

  const handleSaveEditedMilestone = () => {
    const { recordId, milestoneId, step_name, amount, due_date, paid_date, status, payment_mode, reference_id, notes } = editingMilestoneData;
    const numAmt = Math.round(parseFloat(amount) || 0);

    setFinanceRecords(prev => prev.map(rec => {
      if (rec.id === recordId) {
        const updatedMilestones = (rec.milestones || []).map(m => {
          if (m.id === milestoneId) {
            return {
              ...m,
              step_name: step_name.trim(),
              title: step_name.trim(),
              amount: numAmt,
              due_date: due_date || null,
              paid_date: status === 'completed' || status === 'paid' ? (paid_date || new Date().toISOString().split('T')[0]) : null,
              status: (status as any),
              payment_mode: status === 'completed' || status === 'paid' ? payment_mode : undefined,
              reference_id: reference_id || null,
              notes: notes || null
            };
          }
          return m;
        });

        const updated = computeFinanceTotals(rec, updatedMilestones);
        updateFinanceRecordInDB(updated);

        logAudit(
          status === 'completed' || status === 'paid' ? 'INCOME' : 'ADJUSTMENT',
          numAmt,
          `Updated installment "${step_name}" to ₹${numAmt.toLocaleString('en-IN')} (Status: ${status}, Mode: ${payment_mode})`,
          rec.client_id,
          rec.client?.name,
          payment_mode
        );

        return updated;
      }
      return rec;
    }));

    setShowEditMilestoneModal(false);
  };

  // Record Payment Modal Save
  const handleSaveRecordedPayment = () => {
    if (!showRecordPaymentModal.financeRecord) return;
    const rec = showRecordPaymentModal.financeRecord;
    const paidAmt = Math.round(parseFloat(paymentFormData.amount) || 0);
    if (paidAmt <= 0) {
      alert('Please enter a valid payment amount.');
      return;
    }

    let updatedMilestones = Array.isArray(rec.milestones) ? [...rec.milestones] : [];
    
    if (paymentFormData.target_milestone_id) {
      updatedMilestones = updatedMilestones.map(m => {
        if (m.id === paymentFormData.target_milestone_id) {
          return {
            ...m,
            amount: paidAmt,
            status: 'completed' as const,
            paid_date: paymentFormData.payment_date || new Date().toISOString().split('T')[0],
            payment_mode: paymentFormData.payment_mode || 'UPI',
            reference_id: paymentFormData.reference_id || null,
            notes: paymentFormData.notes || null
          };
        }
        return m;
      });
    } else {
      const firstPendingIdx = updatedMilestones.findIndex(m => m.status !== 'completed' && m.status !== 'paid');
      if (firstPendingIdx !== -1) {
        updatedMilestones[firstPendingIdx] = {
          ...updatedMilestones[firstPendingIdx],
          amount: paidAmt,
          status: 'completed' as const,
          paid_date: paymentFormData.payment_date || new Date().toISOString().split('T')[0],
          payment_mode: paymentFormData.payment_mode || 'UPI',
          reference_id: paymentFormData.reference_id || null,
          notes: paymentFormData.notes || null
        };
      } else {
        updatedMilestones.push({
          id: `m_pay_${Date.now()}`,
          step_name: `Payment (${paymentFormData.payment_mode || 'UPI'})`,
          due_date: paymentFormData.payment_date || new Date().toISOString().split('T')[0],
          paid_date: paymentFormData.payment_date || new Date().toISOString().split('T')[0],
          amount: paidAmt,
          status: 'completed',
          payment_mode: paymentFormData.payment_mode || 'UPI',
          reference_id: paymentFormData.reference_id || null,
          notes: paymentFormData.notes || null
        });
      }
    }

    const updatedRecord = computeFinanceTotals(rec, updatedMilestones);
    setFinanceRecords(prev => prev.map(r => r.id === rec.id ? updatedRecord : r));
    updateFinanceRecordInDB(updatedRecord);

    logAudit(
      'INCOME',
      paidAmt,
      `Recorded payment of ₹${paidAmt.toLocaleString('en-IN')} (${paymentFormData.payment_mode}) for ${rec.client?.name || 'Client'}`,
      rec.client_id,
      rec.client?.name,
      paymentFormData.payment_mode
    );

    setShowRecordPaymentModal({ open: false });
    setPaymentFormData({
      amount: '',
      payment_mode: 'UPI',
      reference_id: '',
      payment_date: new Date().toISOString().split('T')[0],
      notes: '',
      target_milestone_id: ''
    });
  };

  // Add Step Modal Save
  const handleSaveNewStep = () => {
    if (!showAddStepModal.recordId || !stepFormData.step_name.trim()) {
      alert('Please enter Step Name');
      return;
    }

    const amt = Math.round(parseFloat(stepFormData.amount) || 0);
    const newMilestone: FinanceMilestoneItem = {
      id: `m_step_${Date.now()}`,
      step_name: stepFormData.step_name.trim(),
      title: stepFormData.step_name.trim(),
      due_date: stepFormData.due_date,
      amount: amt,
      status: 'pending'
    };

    setFinanceRecords(prev => prev.map(rec => {
      if (rec.id === showAddStepModal.recordId) {
        const updatedMilestones = [...(rec.milestones || []), newMilestone];
        const updated = computeFinanceTotals(rec, updatedMilestones);
        updateFinanceRecordInDB(updated);

        logAudit(
          'ADJUSTMENT',
          amt,
          `Added new milestone step "${stepFormData.step_name.trim()}" (₹${amt.toLocaleString('en-IN')}) for ${rec.client?.name || 'Client'}`,
          rec.client_id,
          rec.client?.name
        );

        return updated;
      }
      return rec;
    }));

    setShowAddStepModal({ open: false });
    setStepFormData({
      step_name: '',
      due_date: new Date().toISOString().split('T')[0],
      amount: ''
    });
  };

  const handleConfirmDeleteRecord = async () => {
    if (!recordToDelete) return;
    setIsDeletingRecord(true);
    try {
      const clientId = recordToDelete.client_id;
      const resolvedWsId = await resolveFinanceWsId();
      const trashedNotes = (recordToDelete.notes || '').includes('[status:trash]')
        ? recordToDelete.notes
        : ((recordToDelete.notes || '') + ' [status:trash]').trim();

      if (resolvedWsId !== 'ws_demo') {
        await authFetchJson('/api/workspace/finance', {
          method: 'POST',
          body: JSON.stringify({
            action: 'soft_delete',
            workspace_id: resolvedWsId,
            recordId: recordToDelete.id,
            clientId,
            notes: trashedNotes,
          }),
        });
      }

      setFinanceRecords(prev => prev.map(r => {
        if (r.id === recordToDelete.id || (clientId && r.client_id === clientId)) {
          return {
            ...r,
            status: 'trash',
            is_deleted: true,
            deleted_at: new Date().toISOString(),
            notes: trashedNotes,
            client: r.client ? { ...r.client, status: 'trash', is_deleted: true } : r.client
          } as any;
        }
        return r;
      }));

      memCachedFinanceRecords = memCachedFinanceRecords.map(r => {
        if (r.id === recordToDelete.id || (clientId && r.client_id === clientId)) {
          return {
            ...r,
            status: 'trash',
            is_deleted: true,
            deleted_at: new Date().toISOString(),
            notes: trashedNotes,
            client: r.client ? { ...r.client, status: 'trash', is_deleted: true } : r.client
          } as any;
        }
        return r;
      });

      try {
        localStorage.setItem('sc_cached_finance_records', JSON.stringify(memCachedFinanceRecords));
      } catch (_) {}

      setClients(prev => prev.map(c => {
        if (c.id === clientId) {
          return { ...c, status: 'trash', is_deleted: true };
        }
        return c;
      }));

      window.dispatchEvent(new CustomEvent('finance_updated'));
      window.dispatchEvent(new CustomEvent('client_updated'));

      logAudit(
        'ADJUSTMENT',
        0,
        `Moved finance record for "${recordToDelete.client?.name || 'Client'}" to trash`,
        recordToDelete.client_id,
        recordToDelete.client?.name
      );

      setRecordToDelete(null);
    } catch (err) {
      console.error('Error soft-deleting finance record:', err);
      alert('Failed to delete finance record. Please try again.');
    } finally {
      setIsDeletingRecord(false);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // 💸 EXPENSES & TEAM PAYOUTS MANAGEMENT
  // ─────────────────────────────────────────────────────────────
  const handleCreateCustomCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    try {
      const resolvedWsId = await resolveFinanceWsId();
      if (resolvedWsId && resolvedWsId !== 'ws_demo') {
        await authFetchJson('/api/workspace/finance', {
          method: 'POST',
          body: JSON.stringify({
            action: 'save_expense_category',
            workspace_id: resolvedWsId,
            categoryName: trimmed,
          }),
        });
      }
      setExpenseCategories(prev => Array.from(new Set([...prev, trimmed])));
      setExpenseFormData(prev => ({ ...prev, category: trimmed }));
      setExpenseEditFormData(prev => ({ ...prev, category: trimmed }));
      setNewCategoryName('');
      setShowAddCategoryModal(false);
    } catch (err) {
      console.error('Error creating custom category:', err);
    }
  };

  const handleSaveExpense = async () => {
    const amt = Math.round(parseFloat(expenseFormData.amount) || 0);
    if (!expenseFormData.title || amt <= 0) {
      alert('Please enter Expense Title and a valid Amount.');
      return;
    }

    try {
      const resolvedWsId = await resolveFinanceWsId();

      const newExp: FinanceExpenseItem & { team_member_id?: string | null } = {
        id: `exp_${Date.now()}`,
        user_id: resolvedWsId,
        workspace_id: resolvedWsId,
        client_id: expenseFormData.client_id || null,
        expense_type: expenseFormData.expense_type,
        category: expenseFormData.category,
        title: expenseFormData.title,
        amount: amt,
        paid_to: expenseFormData.paid_to || null,
        team_member_id: expenseFormData.team_member_id || null,
        payment_mode: expenseFormData.payment_mode,
        payment_date: expenseFormData.payment_date,
        status: 'paid',
        notes: expenseFormData.notes || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      if (resolvedWsId !== 'ws_demo') {
        const res = await authFetchJson('/api/workspace/finance', {
          method: 'POST',
          body: JSON.stringify({
            action: 'save_expense',
            workspace_id: resolvedWsId,
            expense: newExp,
          }),
        });
        const savedExp = res?.expense || newExp;
        setExpenses(prev => [savedExp, ...prev]);
      } else {
        setExpenses(prev => [newExp, ...prev]);
      }

      const clientObj = clients.find(c => c.id === newExp.client_id);
      logAudit(
        'EXPENSE',
        amt,
        `Logged ${newExp.category}: "${newExp.title}" paid to ${newExp.paid_to || 'Vendor'} (${newExp.payment_mode})`,
        newExp.client_id,
        clientObj?.name,
        newExp.payment_mode
      );

      setShowAddExpenseModal(false);
      setExpenseFormData({
        expense_type: 'project_expense',
        category: expenseCategories[0] || 'Photographer Payout',
        title: '',
        amount: '',
        paid_to: '',
        team_member_id: '',
        payment_mode: 'UPI',
        payment_date: new Date().toISOString().split('T')[0],
        client_id: '',
        notes: ''
      });
    } catch (e: any) {
      console.error('Error saving expense:', e);
      alert('Failed to save expense: ' + (e?.message || 'Unknown error'));
    }
  };

  const handleOpenEditExpense = (exp: FinanceExpenseItem & { team_member_id?: string | null }) => {
    setExpenseEditFormData({
      id: exp.id,
      expense_type: exp.expense_type || 'project_expense',
      category: exp.category || 'Photographer Payout',
      title: exp.title || '',
      amount: String(exp.amount || 0),
      paid_to: exp.paid_to || '',
      team_member_id: exp.team_member_id || '',
      payment_mode: exp.payment_mode || 'UPI',
      payment_date: exp.payment_date || new Date().toISOString().split('T')[0],
      client_id: exp.client_id || '',
      notes: exp.notes || ''
    });
    setShowEditExpenseModal(true);
  };

  const handleSaveEditedExpense = async () => {
    const amt = Math.round(parseFloat(expenseEditFormData.amount) || 0);
    if (!expenseEditFormData.title || amt <= 0) {
      alert('Please enter Title and a valid Amount.');
      return;
    }

    try {
      const workspaceId = await resolveFinanceWsId();

      const updatedExp: FinanceExpenseItem & { team_member_id?: string | null } = {
        id: expenseEditFormData.id,
        workspace_id: workspaceId,
        user_id: workspaceId,
        client_id: expenseEditFormData.client_id || null,
        expense_type: expenseEditFormData.expense_type,
        category: expenseEditFormData.category,
        title: expenseEditFormData.title,
        amount: amt,
        paid_to: expenseEditFormData.paid_to || null,
        team_member_id: expenseEditFormData.team_member_id || null,
        payment_mode: expenseEditFormData.payment_mode,
        payment_date: expenseEditFormData.payment_date,
        status: 'paid',
        notes: expenseEditFormData.notes || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      setExpenses(prev => prev.map(e => e.id === updatedExp.id ? updatedExp : e));

      if (workspaceId !== 'ws_demo') {
        await authFetchJson('/api/workspace/finance', {
          method: 'POST',
          body: JSON.stringify({
            action: 'update_expense',
            workspace_id: workspaceId,
            expense: updatedExp,
          }),
        });

        // ── TWO-WAY SYNC TO ORIGIN SOURCES (SHOOT, DELIVERABLE, SALARY) ──
        const targetExp = expenses.find(e => e.id === updatedExp.id);
        const targetAssignmentId = (targetExp as any)?.assignment_id || (updatedExp as any).assignment_id;
        const targetMemberId = updatedExp.team_member_id || (targetExp as any)?.team_member_id || (targetExp as any)?.member_id;
        const expCatLower = (updatedExp.category || '').toLowerCase();

        // 1. Shoot Event Assignment
        if (targetAssignmentId) {
          try {
            const { data: assignRow } = await supabase
              .from('fw_assignments')
              .select('*')
              .eq('id', targetAssignmentId)
              .maybeSingle();

            if (assignRow) {
              const agreed = Number(assignRow.agreed_amount) || 0;
              const newBal = Math.max(0, agreed - amt);
              const pStatus = newBal === 0 && agreed > 0 ? 'completed' : 'pending';
              await supabase
                .from('fw_assignments')
                .update({
                  paid_amount: amt,
                  balance_amount: newBal,
                  payment_status: pStatus,
                  updated_at: new Date().toISOString()
                })
                .eq('id', targetAssignmentId);
            }

            await supabase
              .from('crew_assignments_finance')
              .update({
                advance_paid_amount: amt,
                payment_status: amt > 0 ? 'paid' : 'pending',
                payment_method: updatedExp.payment_mode,
                payment_date: updatedExp.payment_date,
                updated_at: new Date().toISOString()
              })
              .eq('id', targetAssignmentId);

            await supabase
              .from('team_event_payouts')
              .update({
                paid_amount: amt,
                payment_status: amt > 0 ? 'PAID' : 'PENDING',
                updated_at: new Date().toISOString()
              })
              .eq('id', targetAssignmentId);
          } catch (syncErr) {
            console.warn('[Finance] Error syncing edited expense to shoot assignment:', syncErr);
          }
        }

        // 2. Post-Production Deliverable or Album Order
        if (expCatLower.includes('post') || expCatLower.includes('edit') || expCatLower.includes('album')) {
          try {
            const { data: dRow } = await supabase
              .from('post_production_deliverables')
              .select('*')
              .or(`id.eq.${targetAssignmentId || 'none'},title.ilike.%${updatedExp.title}%`)
              .maybeSingle();

            if (dRow) {
              const agreed = Number(dRow.agreed_amount) || 0;
              const newBal = Math.max(0, agreed - amt);
              await supabase
                .from('post_production_deliverables')
                .update({
                  paid_amount: amt,
                  balance_amount: newBal,
                  payment_status: newBal === 0 && agreed > 0 ? 'FULL_PAID' : 'PARTIAL',
                  updated_at: new Date().toISOString()
                })
                .eq('id', dRow.id);
            }

            const { data: oRow } = await supabase
              .from('partner_album_orders')
              .select('*')
              .or(`id.eq.${targetAssignmentId || 'none'},deliverable_id.eq.${targetAssignmentId || 'none'}`)
              .maybeSingle();

            if (oRow) {
              const agreed = Number(oRow.total_amount) || 0;
              const newBal = Math.max(0, agreed - amt);
              await supabase
                .from('partner_album_orders')
                .update({
                  paid_amount: amt,
                  balance_amount: newBal,
                  payment_status: newBal === 0 && agreed > 0 ? 'PAID' : 'PARTIAL',
                  updated_at: new Date().toISOString()
                })
                .eq('id', oRow.id);
            }
          } catch (syncErr) {
            console.warn('[Finance] Error syncing edited expense to deliverable:', syncErr);
          }
        }

        // 3. Staff Salary Slip
        if (expCatLower.includes('salary') || expCatLower.includes('payroll')) {
          try {
            if (targetMemberId) {
              await supabase
                .from('team_salary_slips')
                .update({
                  net_paid: amt,
                  paid_amount: amt,
                  payment_mode: updatedExp.payment_mode,
                  paid_date: updatedExp.payment_date,
                  status: 'Paid',
                  updated_at: new Date().toISOString()
                })
                .eq('member_id', targetMemberId);
            }
          } catch (syncErr) {
            console.warn('[Finance] Error syncing edited expense to salary slip:', syncErr);
          }
        }

        // Dispatch window events so Team Drawer and other tabs update instantly
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('team_finance_updated'));
          window.dispatchEvent(new CustomEvent('finance_updated'));
        }
      }

      logAudit(
        'EXPENSE',
        amt,
        `Updated expense: "${updatedExp.title}" (₹${amt.toLocaleString('en-IN')})`,
        updatedExp.client_id,
        null,
        updatedExp.payment_mode
      );

      setShowEditExpenseModal(false);
    } catch (err) {
      console.error('Error editing expense:', err);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    const target = expenses.find(e => e.id === id);
    if (!target) return;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const workspaceId = session?.user?.id || 'ws_demo';

      // ── TWO-WAY SYNC ON DELETE: REVERT MATCHING ORIGIN TO UNPAID / DUE ──
      const targetAssignmentId = (target as any)?.assignment_id;
      const targetMemberId = (target as any)?.team_member_id || (target as any)?.member_id;
      const catLower = (target.category || '').toLowerCase();

      if (workspaceId !== 'ws_demo') {
        // 1. Revert shoot assignment in fw_assignments, crew_assignments_finance & team_event_payouts
        if (targetAssignmentId) {
          try {
            const { data: assignRow } = await supabase
              .from('fw_assignments')
              .select('*')
              .eq('id', targetAssignmentId)
              .maybeSingle();

            if (assignRow) {
              const agreed = Number(assignRow.agreed_amount) || 0;
              await supabase
                .from('fw_assignments')
                .update({
                  paid_amount: 0,
                  balance_amount: agreed,
                  payment_status: 'pending',
                  updated_at: new Date().toISOString()
                })
                .eq('id', targetAssignmentId);
            }

            await supabase
              .from('crew_assignments_finance')
              .update({
                advance_paid_amount: 0,
                payment_status: 'pending',
                updated_at: new Date().toISOString()
              })
              .eq('id', targetAssignmentId);

            const { data: epRow } = await supabase
              .from('team_event_payouts')
              .select('*')
              .eq('id', targetAssignmentId)
              .maybeSingle();

            if (epRow) {
              await supabase
                .from('team_event_payouts')
                .update({
                  paid_amount: 0,
                  balance_amount: epRow.agreed_amount || 0,
                  payment_status: 'PENDING',
                  updated_at: new Date().toISOString()
                })
                .eq('id', targetAssignmentId);
            }
          } catch (syncErr) {
            console.warn('[Finance] Error reverting shoot assignment payment on delete:', syncErr);
          }
        }

        // 2. Revert post-production deliverable or partner album order
        if (catLower.includes('post') || catLower.includes('edit') || catLower.includes('album')) {
          try {
            const { data: dRow } = await supabase
              .from('post_production_deliverables')
              .select('*')
              .or(`id.eq.${targetAssignmentId || 'none'},title.ilike.%${target.title}%`)
              .maybeSingle();

            if (dRow) {
              const agreed = Number(dRow.agreed_amount) || 0;
              await supabase
                .from('post_production_deliverables')
                .update({
                  paid_amount: 0,
                  balance_amount: agreed,
                  payment_status: 'PENDING',
                  updated_at: new Date().toISOString()
                })
                .eq('id', dRow.id);
            }

            const { data: oRow } = await supabase
              .from('partner_album_orders')
              .select('*')
              .or(`id.eq.${targetAssignmentId || 'none'},deliverable_id.eq.${targetAssignmentId || 'none'}`)
              .maybeSingle();

            if (oRow) {
              const agreed = Number(oRow.total_amount) || 0;
              await supabase
                .from('partner_album_orders')
                .update({
                  paid_amount: 0,
                  balance_amount: agreed,
                  payment_status: 'PENDING',
                  updated_at: new Date().toISOString()
                })
                .eq('id', oRow.id);
            }
          } catch (syncErr) {
            console.warn('[Finance] Error reverting deliverable payment on delete:', syncErr);
          }
        }

        // 3. Revert salary slip to Pending
        if (catLower.includes('salary') || catLower.includes('payroll')) {
          try {
            if (targetMemberId) {
              await supabase
                .from('team_salary_slips')
                .update({
                  status: 'Pending',
                  net_paid: 0,
                  paid_amount: 0,
                  updated_at: new Date().toISOString()
                })
                .eq('member_id', targetMemberId);
            }
          } catch (syncErr) {
            console.warn('[Finance] Error reverting salary slip on delete:', syncErr);
          }
        }

        // Delete the expense row from finance_expenses and studio_expenses via server API
        const resolvedWsId = await resolveFinanceWsId();
        await authFetchJson('/api/workspace/finance', {
          method: 'POST',
          body: JSON.stringify({
            action: 'delete_expense',
            workspace_id: resolvedWsId,
            id,
          }),
        });

        // Dispatch events for immediate visual update
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('team_finance_updated'));
          window.dispatchEvent(new CustomEvent('finance_updated'));
        }
      }

      setExpenses(prev => prev.filter(e => e.id !== id));

      logAudit(
        'ADJUSTMENT',
        target.amount,
        `Deleted expense & reverted payout to Due: "${target.title}" (₹${target.amount.toLocaleString('en-IN')})`,
        target.client_id
      );

      setDeleteConfirmExpenseId(null);
    } catch (err) {
      console.error('Error deleting expense:', err);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // 🔍 DYNAMIC UNIFIED FILTERING & METRICS ENGINE
  // ─────────────────────────────────────────────────────────────
  const todayStr = new Date().toISOString().split('T')[0];

  const uniqueCategories = useMemo(() => {
    const cats = new Set<string>();
    clients.forEach(c => {
      if (c.event_type && typeof c.event_type === 'string' && c.event_type.trim()) cats.add(c.event_type.trim());
    });
    financeRecords.forEach(r => {
      if (r.client?.event_type && typeof r.client.event_type === 'string' && r.client.event_type.trim()) cats.add(r.client.event_type.trim());
    });
    return Array.from(cats).sort();
  }, [clients, financeRecords]);

  const uniqueLocations = useMemo(() => {
    const locs = new Set<string>();
    clients.forEach(c => {
      const loc = (c as any).city || (c as any).venue;
      if (loc && typeof loc === 'string' && loc.trim()) locs.add(loc.trim());
    });
    financeRecords.forEach(r => {
      const loc = (r.client as any)?.city || (r.client as any)?.venue;
      if (loc && typeof loc === 'string' && loc.trim()) locs.add(loc.trim());
    });
    return Array.from(locs).sort();
  }, [clients, financeRecords]);

  const assignedHandledByList = useMemo(() => {
    const set = new Set<string>();
    financeRecords.forEach((r) => {
      const h = (r as any).handled_by || (r.client as any)?.handled_by;
      if (h && typeof h === 'string') {
        const clean = h.trim();
        if (clean && clean.toLowerCase() !== 'unassigned' && clean.toLowerCase() !== 'none') {
          set.add(clean);
        }
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [financeRecords]);

  // Check active filter count
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (categoryFilter !== 'all') count++;
    if (statusFilter !== 'all') count++;
    if (locationFilter !== 'all') count++;
    if (paymentModeFilter !== 'all') count++;
    if (teamMemberFilter !== 'all') count++;
    if (clientFilter !== 'all') count++;
    if (dateRangePreset !== 'all' || (startDate && endDate)) count++;
    return count;
  }, [categoryFilter, statusFilter, locationFilter, paymentModeFilter, teamMemberFilter, clientFilter, dateRangePreset, startDate, endDate]);

  const resetAllFilters = () => {
    setCategoryFilter('all');
    setStatusFilter('all');
    setLocationFilter('all');
    setPaymentModeFilter('all');
    setTeamMemberFilter('all');
    setClientFilter('all');
    setRevenueTypeFilter('ALL');
    setDateRangePreset('all');
    setStartDate('');
    setEndDate('');
    setSearchQuery('');
  };

  // Helper date & payment parsing functions
  const parseToIsoDate = (rawDate?: string | null): string => {
    if (!rawDate) return '';
    const str = String(rawDate).trim();
    if (!str || str.toLowerCase() === 'undefined' || str.toLowerCase() === 'null') return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    if (str.includes('T')) return str.split('T')[0];

    const MONTHS: Record<string, string> = {
      jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
      jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
    };

    const parts = str.split(/[\s\-\/.]+/);
    if (parts.length === 3) {
      const p0 = parts[0];
      const p1 = parts[1].toLowerCase().slice(0, 3);
      const p2 = parts[2];
      if (MONTHS[p1]) {
        const day = p0.padStart(2, '0');
        const month = MONTHS[p1];
        const year = p2.length === 2 ? `20${p2}` : p2;
        return `${year}-${month}-${day}`;
      }
      const p0m = p0.toLowerCase().slice(0, 3);
      if (MONTHS[p0m]) {
        const month = MONTHS[p0m];
        const day = p1.padStart(2, '0');
        const year = p2.length === 2 ? `20${p2}` : p2;
        return `${year}-${month}-${day}`;
      }
      if (p2.length === 4 && !isNaN(Number(p0)) && !isNaN(Number(parts[1]))) {
        return `${p2}-${parts[1].padStart(2, '0')}-${p0.padStart(2, '0')}`;
      }
      if (p2.length === 2 && !isNaN(Number(p0)) && !isNaN(Number(parts[1]))) {
        return `20${p2}-${parts[1].padStart(2, '0')}-${p0.padStart(2, '0')}`;
      }
    }

    const d = new Date(str);
    if (!isNaN(d.getTime())) return d.toISOString().split('T')[0];
    return '';
  };

  const isInRange = (dStr?: string | null): boolean => {
    if (!dStr) return false;
    const d = parseToIsoDate(dStr);
    if (!d) return false;
    if (startDate && d < startDate) return false;
    if (endDate && d > endDate) return false;
    return true;
  };

  const isMilestonePaid = (m: FinanceMilestoneItem): boolean => {
    return m.status === 'completed' || m.status === 'paid' || (m.status as string) === 'Completed' || Boolean((m as any).paidDate) || Boolean((m as any).paid_date);
  };

  const getFirstStepDate = (r: ClientFinanceRecord): string => {
    const ms = r.milestones || [];
    if (ms.length > 0) {
      const first = ms.find(m => (m as any).step_number === 1 || (m as any).step === 1) || ms[0];
      const raw = first.paid_date || (first as any).paidDate || (first as any).payment_date || first.due_date || (first as any).dueDate || (first as any).date;
      const parsed = parseToIsoDate(raw);
      if (parsed) return parsed;
    }
    if ((r as any).firstStepDate) {
      const parsed = parseToIsoDate((r as any).firstStepDate);
      if (parsed) return parsed;
    }
    if (r.created_at) {
      return parseToIsoDate(r.created_at);
    }
    return '';
  };

  const getLastStepDate = (r: ClientFinanceRecord): string => {
    const ms = r.milestones || [];
    if (ms.length > 0) {
      const paidMs = ms.filter(m => isMilestonePaid(m));
      if (paidMs.length > 0) {
        const lastPaid = paidMs[paidMs.length - 1];
        const raw = lastPaid.paid_date || (lastPaid as any).paidDate || (lastPaid as any).payment_date || lastPaid.due_date;
        const parsed = parseToIsoDate(raw);
        if (parsed) return parsed;
      }
      const last = ms[ms.length - 1];
      const raw = last.paid_date || (last as any).paidDate || (last as any).payment_date || last.due_date;
      const parsed = parseToIsoDate(raw);
      if (parsed) return parsed;
    }
    return parseToIsoDate(r.updated_at || r.created_at);
  };

  const normalizePaymentMode = (mode?: string | null): string => {
    if (!mode) return '';
    const m = mode.trim().toLowerCase();
    if (m.includes('upi') || m.includes('gpay') || m.includes('phonepe') || m.includes('paytm')) return 'upi';
    if (m.includes('bank') || m.includes('neft') || m.includes('imps') || m.includes('rtgs') || m.includes('transfer')) return 'bank transfer';
    if (m.includes('cash')) return 'cash';
    if (m.includes('card') || m.includes('credit') || m.includes('debit')) return 'card';
    if (m.includes('cheque') || m.includes('check')) return 'cheque';
    return m;
  };

  const filteredRecords = useMemo(() => {
    return financeRecords.filter(rec => {
      // Soft-deleted / trashed status check
      const isTrashed = Boolean(
        (rec as any).status === 'trash' ||
        (rec as any).status === 'trashed' ||
        (rec as any).is_deleted === true ||
        (rec as any).deleted_at ||
        (rec.client?.status as string) === 'trash' ||
        (rec.client as any)?.is_deleted === true ||
        (rec.notes && typeof rec.notes === 'string' && rec.notes.includes('[status:trash]'))
      );

      if (statusFilter === 'trash') {
        if (!isTrashed) return false;
      } else {
        if (isTrashed) return false;
      }

      const client = rec.client;
      const clientName = client?.name?.toLowerCase() || '';
      const eventType = client?.event_type || '';
      const phone = client?.phone?.toLowerCase() || '';
      const city = ((client as any)?.city || (client as any)?.venue || '').toLowerCase();
      const handled = (client as any)?.handled_by || (client as any)?.assigned_team_member_name || (rec as any)?.handled_by || 'Unassigned';
      const query = searchQuery.toLowerCase().trim();

      // Search Query: Smart multi-token matching
      if (query) {
        const queryTokens = query.split(/\s+/).filter(Boolean);
        const searchableText = `${clientName} ${eventType} ${phone} ${city} ${handled} ${rec.notes || ''}`.toLowerCase();
        if (!searchableText.includes(query)) {
          if (queryTokens.length <= 2) {
            if (!queryTokens.every(tok => searchableText.includes(tok))) return false;
          } else {
            const matchedCount = queryTokens.filter(tok => searchableText.includes(tok)).length;
            if (matchedCount < Math.ceil(queryTokens.length * 0.5) && !queryTokens.every(tok => searchableText.includes(tok))) return false;
          }
        }
      }

      // Category
      if (categoryFilter !== 'all') {
        if (eventType.toLowerCase() !== categoryFilter.toLowerCase()) return false;
      }

      // Location
      if (locationFilter !== 'all') {
        const recCity = ((client as any)?.city || '').toLowerCase();
        const recVenue = ((client as any)?.venue || '').toLowerCase();
        const targetLoc = locationFilter.toLowerCase();
        if (recCity !== targetLoc && recVenue !== targetLoc) return false;
      }

      // 👥 Team Member Filter
      if (teamMemberFilter !== 'all') {
        if (teamMemberFilter === 'unassigned') {
          if (handled && handled.toLowerCase() !== 'unassigned') return false;
        } else {
          const targetMember = teamMemberFilter.toLowerCase();
          const hMatch = handled.toLowerCase() === targetMember ||
            ((client as any)?.assigned_team_member_name?.toLowerCase() === targetMember) ||
            ((client as any)?.handled_by?.toLowerCase() === targetMember) ||
            ((rec as any)?.handled_by?.toLowerCase() === targetMember);
          if (!hMatch) return false;
        }
      }

      const milestones = rec.milestones || [];
      const isDateActive = Boolean(dateRangePreset !== 'all' || startDate || endDate);
      const overdueCutoff = startDate ? startDate : todayStr;

      // Payment Mode Filter
      if (paymentModeFilter !== 'all') {
        const targetMode = normalizePaymentMode(paymentModeFilter);
        if (statusFilter === 'received') {
          const matchesMode = milestones.some(m => isMilestonePaid(m) && normalizePaymentMode(m.payment_mode) === targetMode && (!isDateActive || isInRange(m.paid_date || (m as any).paidDate || (m as any).payment_date || m.due_date)));
          if (!matchesMode && !isDateActive) {
            const anyMatch = milestones.some(m => isMilestonePaid(m) && normalizePaymentMode(m.payment_mode) === targetMode) || normalizePaymentMode((rec as any).payment_mode) === targetMode;
            if (!anyMatch) return false;
          } else if (!matchesMode) {
            return false;
          }
        } else {
          const matchesMode = milestones.some(m => normalizePaymentMode(m.payment_mode) === targetMode) || normalizePaymentMode((rec as any).payment_mode) === targetMode;
          if (!matchesMode) return false;
        }
      }

      // Status & Date Criteria
      if (statusFilter === 'trash') {
        return true;
      }

      if (statusFilter === 'overall_turnover') {
        if (isDateActive) {
          const firstDate = getFirstStepDate(rec);
          if (!isInRange(firstDate)) return false;
        }
        return true;
      }

      if (statusFilter === 'new_bookings') {
        if (milestones.length === 0) return false;
        const firstStep = milestones.find(m => (m as any).step_number === 1 || (m as any).step === 1) || milestones[0];
        if (!firstStep || !isMilestonePaid(firstStep)) return false;
        if (isDateActive) {
          const firstPaidDate = firstStep.paid_date || (firstStep as any).paidDate || (firstStep as any).payment_date || firstStep.due_date;
          if (!isInRange(firstPaidDate)) return false;
        }
        return true;
      }

      if (statusFilter === 'paid') {
        const hasUnpaidStep = milestones.some(m => !isMilestonePaid(m));
        const isFullyPaid = !hasUnpaidStep && (
          rec.payment_status === 'paid' || 
          (Number(rec.final_total_amount) > 0 && Number(rec.pending_amount) <= 0) ||
          (milestones.length > 0 && milestones.every(m => isMilestonePaid(m)))
        );
        if (!isFullyPaid) return false;

        if (isDateActive) {
          const lastDate = getLastStepDate(rec);
          if (!isInRange(lastDate)) return false;
        }
        return true;
      }

      if (statusFilter === 'received') {
        const hasPaidMilestones = milestones.some(m => isMilestonePaid(m));
        const hasReceivedAmt = Number(rec.received_amount) > 0;
        if (!hasPaidMilestones && !hasReceivedAmt) return false;

        if (isDateActive) {
          const hasPaymentInRange = milestones.some(m => {
            if (!isMilestonePaid(m)) return false;
            const pDate = m.paid_date || (m as any).paidDate || (m as any).payment_date || m.due_date;
            return isInRange(pDate);
          });
          const firstDate = getFirstStepDate(rec);
          if (!hasPaymentInRange && !(hasReceivedAmt && isInRange(firstDate))) return false;
        }
        return true;
      }

      if (statusFilter === 'pending') {
        if (isDateActive) {
          // STRICT: Must have at least one pending milestone due within the date range!
          const hasDueInRange = milestones.some(m => {
            if (isMilestonePaid(m)) return false;
            return isInRange(m.due_date);
          });
          if (!hasDueInRange) return false;
        } else {
          const hasPendingMilestones = milestones.some(m => !isMilestonePaid(m));
          const hasPendingAmt = Number(rec.pending_amount) > 0;
          if (!hasPendingMilestones && !hasPendingAmt) return false;
        }
        return true;
      }

      if (statusFilter === 'overdue_only') {
        const hasOverdueMilestones = milestones.some(m => {
          if (isMilestonePaid(m)) return false;
          const dNorm = parseToIsoDate(m.due_date);
          return Boolean(dNorm && dNorm < overdueCutoff);
        });
        if (!hasOverdueMilestones) return false;
        return true;
      }

      if (statusFilter === 'partially_paid') {
        const isPartiallyPaid = rec.payment_status === 'partially_paid' || 
          (Number(rec.received_amount) > 0 && Number(rec.pending_amount) > 0);
        if (!isPartiallyPaid) return false;
        if (isDateActive) {
          const firstDate = getFirstStepDate(rec);
          const hasPaidInRange = milestones.some(m => isMilestonePaid(m) && isInRange(m.paid_date || (m as any).paidDate || m.due_date));
          const hasDueInRange = milestones.some(m => !isMilestonePaid(m) && isInRange(m.due_date));
          if (!isInRange(firstDate) && !hasPaidInRange && !hasDueInRange) return false;
        }
        return true;
      }

      // Default: statusFilter === 'all'
      if (isDateActive) {
        const firstDate = getFirstStepDate(rec);
        const hasBookingInRange = isInRange(firstDate);
        const hasPaidInRange = milestones.some(m => isMilestonePaid(m) && isInRange(m.paid_date || (m as any).paidDate || (m as any).payment_date || m.due_date));
        const hasDueInRange = milestones.some(m => !isMilestonePaid(m) && isInRange(m.due_date));
        return hasBookingInRange || hasPaidInRange || hasDueInRange;
      }

      return true;
    });
  }, [financeRecords, searchQuery, categoryFilter, statusFilter, locationFilter, paymentModeFilter, teamMemberFilter, dateRangePreset, startDate, endDate, todayStr]);

  const filteredExpenses = useMemo(() => {
    return expenses.filter(exp => {
      const query = searchQuery.toLowerCase().trim();
      const title = exp.title?.toLowerCase() || '';
      const paidTo = exp.paid_to?.toLowerCase() || '';
      const cat = exp.category?.toLowerCase() || '';
      const clientName = exp.client?.name?.toLowerCase() || '';

      let matchesSearch = true;
      if (query) {
        const queryTokens = query.split(/\s+/).filter(Boolean);
        const searchableText = `${title} ${paidTo} ${cat} ${clientName} ${exp.notes || ''}`.toLowerCase();
        if (searchableText.includes(query)) {
          matchesSearch = true;
        } else if (queryTokens.length <= 2) {
          matchesSearch = queryTokens.every(tok => searchableText.includes(tok));
        } else {
          const matchedCount = queryTokens.filter(tok => searchableText.includes(tok)).length;
          matchesSearch = matchedCount >= Math.ceil(queryTokens.length * 0.5) || queryTokens.every(tok => searchableText.includes(tok));
        }
      }

      // Category matching
      let matchesCategory = true;
      if (categoryFilter !== 'all') {
        const cLower = categoryFilter.toLowerCase();
        const expCat = (exp.category || '').toLowerCase();
        if (cLower === 'crew payout') {
          matchesCategory = expCat.includes('crew') || expCat.includes('shoot') || expCat.includes('photo') || expCat.includes('cinema');
        } else if (cLower === 'post-production payout') {
          matchesCategory = expCat.includes('post') || expCat.includes('edit') || expCat.includes('album');
        } else if (cLower === 'staff salary payout') {
          matchesCategory = expCat.includes('salary') || expCat.includes('payroll');
        } else {
          matchesCategory = expCat === cLower;
        }
      }

      // Mode matching
      const matchesMode = paymentModeFilter === 'all' || normalizePaymentMode(exp.payment_mode) === normalizePaymentMode(paymentModeFilter);

      // Date matching
      let matchesDate = true;
      const expDate = (exp.payment_date || (exp as any).expense_date || '').split('T')[0];
      if (startDate && expDate && expDate < startDate) matchesDate = false;
      if (endDate && expDate && expDate > endDate) matchesDate = false;

      // Team Member matching
      let matchesTeamMember = true;
      if (teamMemberFilter && teamMemberFilter !== 'all') {
        const tmLower = teamMemberFilter.toLowerCase();
        const expMemberId = (exp as any)?.team_member_id || (exp as any)?.member_id;
        const expPaidTo = (exp.paid_to || '').toLowerCase();
        matchesTeamMember = expMemberId === teamMemberFilter || expPaidTo === tmLower || expPaidTo.includes(tmLower);
      }

      // Client matching
      let matchesClient = true;
      if (clientFilter && clientFilter !== 'all') {
        const expClientId = exp.client_id || exp.client?.id;
        const expClientName = (exp.client?.name || '').toLowerCase();
        matchesClient = expClientId === clientFilter || expClientName === clientFilter.toLowerCase() || (exp.notes || '').toLowerCase().includes(clientFilter.toLowerCase());
      }

      return matchesSearch && matchesCategory && matchesMode && matchesDate && matchesTeamMember && matchesClient;
    });
  }, [expenses, searchQuery, categoryFilter, paymentModeFilter, teamMemberFilter, clientFilter, startDate, endDate]);

  // 5 Top KPI Metric Cards calculations (Dynamically synchronized directly with filtered cards below)
  const isDateActive = Boolean(dateRangePreset !== 'all' || startDate || endDate);
  const overdueCutoff = startDate ? startDate : todayStr;

  // 1. GROSS INVOICED
  const totalInvoiced = useMemo(() => {
    if (statusFilter === 'received' || statusFilter === 'pending' || statusFilter === 'overdue_only' || statusFilter === 'trash') {
      return null;
    }
    if (statusFilter === 'overall_turnover' || statusFilter === 'all') {
      if (isDateActive) {
        return Math.round(filteredRecords.reduce((acc, r) => {
          const firstDate = getFirstStepDate(r);
          if (isInRange(firstDate)) {
            return acc + (Number(r.final_total_amount) || 0);
          }
          return acc;
        }, 0));
      }
      return Math.round(filteredRecords.reduce((acc, r) => acc + (Number(r.final_total_amount) || 0), 0));
    }
    return Math.round(filteredRecords.reduce((acc, r) => acc + (Number(r.final_total_amount) || 0), 0));
  }, [filteredRecords, statusFilter, isDateActive, startDate, endDate]);

  // 2. CASH RECEIVED
  const totalReceived = useMemo(() => {
    if (statusFilter === 'overall_turnover' || statusFilter === 'pending' || statusFilter === 'overdue_only' || statusFilter === 'trash') {
      return null;
    }
    if (statusFilter === 'paid') {
      return Math.round(filteredRecords.reduce((acc, r) => acc + (Number(r.received_amount) || Number(r.final_total_amount) || 0), 0));
    }
    if (isDateActive) {
      return Math.round(filteredRecords.reduce((acc, r) => {
        const matchingMilestones = (r.milestones || []).filter(m => {
          if (!isMilestonePaid(m)) return false;
          const pDate = (m.paid_date || (m as any).paidDate || (m as any).payment_date || m.due_date || '').split('T')[0];
          if (!pDate) return false;
          if (startDate && pDate < startDate) return false;
          if (endDate && pDate > endDate) return false;
          return true;
        });
        const milestonesSum = matchingMilestones.reduce((mSum, m) => mSum + (Number(m.amount) || 0), 0);
        if (milestonesSum > 0) return acc + milestonesSum;

        const firstDate = getFirstStepDate(r);
        if (isInRange(firstDate)) {
          return acc + (Number(r.received_amount) || 0);
        }
        return acc;
      }, 0));
    }
    return Math.round(filteredRecords.reduce((acc, r) => acc + (Number(r.received_amount) || 0), 0));
  }, [filteredRecords, statusFilter, isDateActive, startDate, endDate]);

  const receivedPaymentsCount = useMemo(() => {
    let count = 0;
    filteredRecords.forEach(r => {
      (r.milestones || []).forEach(m => {
        if (!isMilestonePaid(m)) return;
        const pDate = (m.paid_date || (m as any).paidDate || (m as any).payment_date || m.due_date || '').split('T')[0];
        if (isDateActive && (startDate || endDate)) {
          if (startDate && pDate < startDate) return;
          if (endDate && pDate > endDate) return;
        }
        count++;
      });
    });
    return count;
  }, [filteredRecords, isDateActive, startDate, endDate]);

  // 3. PENDING DUE
  const totalPending = useMemo(() => {
    if (statusFilter === 'overall_turnover' || statusFilter === 'received' || statusFilter === 'paid' || statusFilter === 'trash') {
      return null;
    }
    if (statusFilter === 'overdue_only') {
      return Math.round(filteredRecords.reduce((acc, r) => {
        const overdueMilestones = (r.milestones || []).filter(m => {
          if (isMilestonePaid(m)) return false;
          const dNorm = parseToIsoDate(m.due_date);
          return Boolean(dNorm && dNorm < overdueCutoff);
        });
        const overdueSum = overdueMilestones.reduce((sum, m) => sum + (Number(m.amount) || 0), 0);
        if (overdueSum > 0) return acc + overdueSum;
        return acc + (Number(r.pending_amount) || 0);
      }, 0));
    }
    if (isDateActive) {
      const periodPending = filteredRecords.reduce((acc, r) => {
        const matchingPending = (r.milestones || []).filter(m => {
          if (isMilestonePaid(m)) return false;
          const dDate = (m.due_date || '').split('T')[0];
          if (!dDate) return false;
          if (startDate && dDate < startDate) return false;
          if (endDate && dDate > endDate) return false;
          return true;
        });
        const pendingMilestonesSum = matchingPending.reduce((mSum, m) => mSum + (Number(m.amount) || 0), 0);
        if (pendingMilestonesSum > 0) return acc + pendingMilestonesSum;

        if (statusFilter !== 'pending') {
          const firstDate = getFirstStepDate(r);
          if (isInRange(firstDate)) {
            return acc + (Number(r.pending_amount) || 0);
          }
        }
        return acc;
      }, 0);
      return Math.round(periodPending);
    }
    return Math.round(filteredRecords.reduce((acc, r) => acc + (Number(r.pending_amount) || 0), 0));
  }, [filteredRecords, statusFilter, isDateActive, startDate, endDate, overdueCutoff]);

  // 4. TEAM & EXPENSES
  const totalExpensesAmount = useMemo(() => {
    if (statusFilter !== 'all') {
      return null;
    }
    return Math.round(filteredExpenses.reduce((acc, e) => acc + (Number(e.amount) || 0), 0));
  }, [filteredExpenses, statusFilter]);

  // 5. NET STUDIO PROFIT
  const netProfit = useMemo(() => {
    if (statusFilter !== 'all' || totalReceived === null || totalExpensesAmount === null) {
      return null;
    }
    return Math.round(totalReceived - totalExpensesAmount);
  }, [statusFilter, totalReceived, totalExpensesAmount]);

  const profitMargin = useMemo(() => {
    if (netProfit === null || totalReceived === null || totalReceived <= 0) return null;
    return Math.round((netProfit / totalReceived) * 100);
  }, [netProfit, totalReceived]);

  const realizedPercent = useMemo(() => {
    if (totalInvoiced === null || totalReceived === null || totalInvoiced <= 0) return null;
    return Math.round((totalReceived / totalInvoiced) * 100);
  }, [totalInvoiced, totalReceived]);

  // Overdue calculations
  const overdueMilestonesList = useMemo(() => {
    const list: Array<{
      milestone: FinanceMilestoneItem;
      client: WorkspaceClient;
      record: ClientFinanceRecord;
      daysOverdue: number;
    }> = [];

    const now = new Date();
    now.setHours(0, 0, 0, 0);

    financeRecords.forEach(rec => {
      if (rec.client && Array.isArray(rec.milestones)) {
        rec.milestones.forEach(ms => {
          const isPaid = ms.status === 'completed' || ms.status === 'paid' || (ms.status as string) === 'Completed';
          if (!isPaid && ms.due_date) {
            const dueDate = new Date(ms.due_date);
            dueDate.setHours(0, 0, 0, 0);
            if (dueDate <= now) {
              const diffDays = Math.floor((now.getTime() - dueDate.getTime()) / (1000 * 60 * 60 * 24));
              list.push({
                milestone: ms,
                client: rec.client!,
                record: rec,
                daysOverdue: Math.max(0, diffDays)
              });
            }
          }
        });
      }
    });

    return list.sort((a, b) => b.daysOverdue - a.daysOverdue);
  }, [financeRecords]);

  // Quotation handler
  const handleOpenQuotationModalForRecord = (record: ClientFinanceRecord) => {
    const leadId = record.client?.lead_id || record.client_id;
    const constructedLead: Lead = {
      id: leadId,
      name: record.client?.name || 'Client',
      phone: record.client?.phone || '',
      email: record.client?.email || '',
      workspace_id: record.workspace_id,
      status: 'closed' as LeadStatus,
      source: 'Manual',
      score: 'High-Value 🔥' as LeadScore,
      score_reason: 'Booked Client in Finance',
      final_quotation_id: record.final_quotation_id || (record.client as any)?.final_quotation_id || undefined,
      raw_payload: {
        event_date: record.client?.event_date,
        event_type: record.client?.event_type,
        city: (record.client as any)?.city,
        venue: (record.client as any)?.venue,
        client_id: record.client_id
      },
      created_at: record.created_at || new Date().toISOString(),
      updated_at: record.updated_at || new Date().toISOString()
    };

    setQuotationModalLead(constructedLead);
    setIsQuotationModalOpen(true);
  };

  // 0. GRANULAR RBAC ACCESS RESTRICTION: Block users without finance access
  if (!isOwner && financeAccess === 'NONE') {
    return (
      <div className="flex min-h-[85vh] w-full items-center justify-center p-4 bg-[#FDFBF7]">
        <div className="max-w-md w-full bg-white rounded-3xl border border-rose-200/80 p-8 text-center shadow-xl space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-rose-50 border border-rose-100 flex items-center justify-center mx-auto text-rose-500">
            <Lock className="w-8 h-8 stroke-[2.5]" />
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-800 tracking-tight">Access Restricted</h2>
            <p className="text-xs font-medium text-slate-500 mt-2 leading-relaxed">
              You do not have permission to view or manage the Finance & Payments ledger for this studio. Please contact your studio administrator to grant you finance access.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // 1. HARD ZERO-DOM SECURITY GATE: If component not mounted or PIN is NOT verified, NEVER render the finance dashboard DOM
  if (!isMounted || !isPinVerified) {
    if (isMounted && isPinRequired) {
      return (
        <div className="flex min-h-[85vh] w-full items-center justify-center p-4 bg-[#FDFBF7]">
          <FinancePinVerificationCard
            securitySettings={securitySettings}
            workspaceId={currentWorkspaceId}
            onSuccess={() => {
              sessionStorage.setItem(`finance_unlocked_${currentWorkspaceId}`, Date.now().toString());
              setIsPinVerified(true);
            }}
          />
        </div>
      );
    }

    return <StudioCoreLiquidLoader label="Verifying Security..." />;
  }

  // 2. ONLY REACHED IF 100% VERIFIED
  return (
    <div className="min-h-screen bg-[#FDFBF7] text-slate-900 pb-28 pt-3 px-4 sm:px-6 lg:px-8 font-sans selection:bg-amber-100 selection:text-amber-900 w-full max-w-full overflow-x-hidden">
      <div className="w-full space-y-4 sm:space-y-5">

        {/* ─────────────────────────────────────────────────────────────
            TOP 5 METRIC CARDS WITH SPARKLINES (APP-GRADE 2-COL MOBILE STRIP)
        ───────────────────────────────────────────────────────────── */}
        <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-5 gap-2 sm:gap-3 lg:gap-4">
          
          {/* Card 1: GROSS INVOICED */}
          <div className="bg-white rounded-xl sm:rounded-2xl p-2.5 sm:p-4 border border-slate-100 shadow-[0_2px_10px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between min-h-[78px] sm:min-h-[128px]">
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-orange-50 text-orange-500 flex items-center justify-center shrink-0 border border-orange-100/60">
                <FileText className="w-3.5 h-3.5 sm:w-5 sm:h-5 stroke-[2.2]" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-slate-400 block truncate">Gross Invoiced</span>
                <p className="text-sm sm:text-2xl font-black text-slate-900 tracking-tight font-sans truncate">
                  {totalInvoiced !== null ? `₹${totalInvoiced.toLocaleString('en-IN')}` : '—'}
                </p>
              </div>
            </div>

            <div className="flex items-end justify-between mt-1 sm:mt-auto">
              <span className="text-[10px] sm:text-[11px] font-medium text-slate-400 truncate">
                {filteredRecords.length} Contracts
              </span>

              {/* Orange Sparkline SVG (Desktop Only) */}
              <svg className="hidden sm:block w-20 h-7 text-orange-500" viewBox="0 0 100 35" fill="none" preserveAspectRatio="none">
                <path d="M0 30 Q 25 15, 50 25 T 100 5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              </svg>
            </div>
          </div>

          {/* Card 2: CASH RECEIVED */}
          <div className="bg-white rounded-xl sm:rounded-2xl p-2.5 sm:p-4 border border-slate-100 shadow-[0_2px_10px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between min-h-[78px] sm:min-h-[128px]">
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0 border border-emerald-100/60">
                <Wallet className="w-3.5 h-3.5 sm:w-5 sm:h-5 stroke-[2.2]" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-slate-400 block truncate">Cash Received</span>
                <p className="text-sm sm:text-2xl font-black text-slate-900 tracking-tight font-sans truncate">
                  {totalReceived !== null ? `₹${totalReceived.toLocaleString('en-IN')}` : '—'}
                </p>
              </div>
            </div>

            <div className="flex items-end justify-between mt-1 sm:mt-auto">
              <span className="text-[10px] sm:text-[11px] font-bold text-emerald-600 flex items-center gap-0.5 truncate">
                {totalReceived !== null && realizedPercent !== null ? (
                  <>{realizedPercent}% Realized <CheckCircle2 className="w-3 h-3 hidden sm:inline" /></>
                ) : (
                  <span className="text-slate-400 font-medium">—</span>
                )}
              </span>

              {/* Green Sparkline SVG (Desktop Only) */}
              <svg className="hidden sm:block w-20 h-7 text-emerald-500" viewBox="0 0 100 35" fill="none" preserveAspectRatio="none">
                <path d="M0 30 Q 25 28, 45 15 T 80 20 T 100 5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              </svg>
            </div>
          </div>

          {/* Card 3: PENDING RECEIVABLES (CLICKABLE DRILL-DOWN) */}
          <div 
            onClick={() => setShowOverdueModal(true)}
            className="bg-white hover:bg-orange-50/20 rounded-xl sm:rounded-2xl p-2.5 sm:p-4 border border-slate-100 shadow-[0_2px_10px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between min-h-[78px] sm:min-h-[128px] cursor-pointer transition"
          >
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-orange-50 text-orange-500 flex items-center justify-center shrink-0 border border-orange-100/60">
                <Clock className="w-3.5 h-3.5 sm:w-5 sm:h-5 stroke-[2.2]" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-slate-400 block truncate">Pending Due</span>
                <p className="text-sm sm:text-2xl font-black text-slate-900 tracking-tight font-sans truncate">
                  {totalPending !== null ? `₹${totalPending.toLocaleString('en-IN')}` : '—'}
                </p>
              </div>
            </div>

            <div className="flex items-end justify-between mt-1 sm:mt-auto">
              <span className="text-[10px] sm:text-[11px] font-medium text-slate-400 truncate">
                Milestones
              </span>

              {/* Orange Sparkline SVG (Desktop Only) */}
              <svg className="hidden sm:block w-20 h-7 text-orange-400" viewBox="0 0 100 35" fill="none" preserveAspectRatio="none">
                <path d="M0 25 Q 30 25, 55 32 T 100 10" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              </svg>
            </div>
          </div>

          {/* Card 4: TEAM & EXPENSES */}
          <div className="bg-white rounded-xl sm:rounded-2xl p-2.5 sm:p-4 border border-slate-100 shadow-[0_2px_10px_rgba(0,0,0,0.02)] relative overflow-hidden flex flex-col justify-between min-h-[78px] sm:min-h-[128px]">
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center shrink-0 border border-rose-100/60">
                <CreditCard className="w-3.5 h-3.5 sm:w-5 sm:h-5 stroke-[2.2]" />
              </div>
              <div className="min-w-0 flex-1">
                <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-slate-400 block truncate">Expenses</span>
                <p className="text-sm sm:text-2xl font-black text-slate-900 tracking-tight font-sans truncate">
                  {totalExpensesAmount !== null ? `₹${totalExpensesAmount.toLocaleString('en-IN')}` : '—'}
                </p>
              </div>
            </div>

            <div className="flex items-end justify-between mt-1 sm:mt-auto">
              <span className="text-[10px] sm:text-[11px] font-medium text-slate-400 truncate">
                {filteredExpenses.length} Payouts
              </span>

              {/* Pink Sparkline SVG (Desktop Only) */}
              <svg className="hidden sm:block w-20 h-7 text-rose-400" viewBox="0 0 100 35" fill="none" preserveAspectRatio="none">
                <path d="M0 32 Q 35 30, 60 22 T 100 8" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              </svg>
            </div>
          </div>

          {/* Card 5: NET STUDIO PROFIT (2-COL MOBILE BANNER) */}
          <div className="col-span-2 md:col-span-1 2xl:col-span-1 bg-gradient-to-r md:bg-white from-purple-50/90 via-indigo-50/90 to-purple-50/90 sm:from-white sm:to-white rounded-xl sm:rounded-2xl p-2.5 sm:p-4 border border-purple-200/80 sm:border-slate-100 shadow-[0_2px_10px_rgba(0,0,0,0.02)] relative overflow-hidden flex items-center sm:flex-col justify-between min-h-[64px] sm:min-h-[128px]">
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="w-7 h-7 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-purple-100 sm:bg-purple-50 text-purple-700 sm:text-purple-600 flex items-center justify-center shrink-0 border border-purple-200/80 sm:border-purple-100/60">
                <TrendingUp className="w-3.5 h-3.5 sm:w-5 sm:h-5 stroke-[2.2]" />
              </div>
              <div>
                <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-purple-900/70 sm:text-slate-400 block truncate">Net Studio Profit</span>
                <p className="text-base sm:text-2xl font-black text-purple-950 sm:text-slate-900 tracking-tight font-sans truncate">
                  {netProfit !== null ? `₹${netProfit.toLocaleString('en-IN')}` : '—'}
                </p>
              </div>
            </div>

            <div className="flex items-center sm:items-end justify-between sm:w-full mt-0 sm:mt-auto">
              <span className="px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-bold bg-purple-200/70 sm:bg-transparent text-purple-900 sm:text-purple-600 flex items-center gap-1">
                {netProfit !== null && profitMargin !== null ? (
                  <>{profitMargin}% Margin <CheckCircle2 className="w-3 h-3 hidden sm:inline" /></>
                ) : (
                  <span className="text-slate-400 font-medium">—</span>
                )}
              </span>

              {/* Purple Sparkline SVG (Desktop Only) */}
              <svg className="hidden sm:block w-20 h-7 text-purple-500" viewBox="0 0 100 35" fill="none" preserveAspectRatio="none">
                <path d="M0 30 Q 30 25, 55 18 T 100 5" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
              </svg>
            </div>
          </div>

        </div>

        {/* ─────────────────────────────────────────────────────────────
            🎛️ STREAMLINED ACTION BAR & CONTROLS (UNIFIED SINGLE-ROW)
        ───────────────────────────────────────────────────────────── */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-2 sm:p-3 shadow-xs space-y-2.5">
          
          {/* Top Segmented Tabs Switcher (Mobile Native Grid + Desktop Underline Tabs) */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-2 md:pb-0">
            
            {/* Mobile 4-Column Segmented Tab Pill (< md) */}
            <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100/90 rounded-2xl md:hidden text-center">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('clients');
                  if (statusFilter === 'trash') setStatusFilter('all');
                }}
                className={`py-1.5 px-1 rounded-xl text-xs font-bold transition truncate ${
                  activeTab === 'clients' && statusFilter !== 'trash'
                    ? 'bg-white text-slate-900 shadow-xs font-black'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Invoices ({statusFilter === 'trash' ? activeFinanceCount : filteredRecords.length})
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('expenses');
                  if (statusFilter === 'trash') setStatusFilter('all');
                }}
                className={`py-1.5 px-1 rounded-xl text-xs font-bold transition truncate ${
                  activeTab === 'expenses'
                    ? 'bg-white text-slate-900 shadow-xs font-black'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Expenses ({filteredExpenses.length})
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('analytics');
                  if (statusFilter === 'trash') setStatusFilter('all');
                }}
                className={`py-1.5 px-1 rounded-xl text-xs font-bold transition truncate ${
                  activeTab === 'analytics'
                    ? 'bg-white text-slate-900 shadow-xs font-black'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Analytics
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('clients');
                  setStatusFilter(statusFilter === 'trash' ? 'all' : 'trash');
                }}
                className={`py-1.5 px-1 rounded-xl text-xs font-bold transition truncate flex items-center justify-center gap-1 ${
                  statusFilter === 'trash'
                    ? 'bg-rose-500 text-white shadow-xs font-black'
                    : 'text-rose-600 hover:text-rose-700'
                }`}
              >
                <Trash2 className="w-3 h-3" />
                <span>Trash ({trashedFinanceCount})</span>
              </button>
            </div>

            {/* Desktop Horizontal Tabs (>= md) */}
            <div className="hidden md:flex items-center gap-6">
              <button
                onClick={() => {
                  setActiveTab('clients');
                  if (statusFilter === 'trash') setStatusFilter('all');
                }}
                className={`flex items-center gap-1.5 pb-2 pt-1 text-xs font-bold transition relative cursor-pointer ${
                  activeTab === 'clients' && statusFilter !== 'trash'
                    ? 'text-amber-800 font-black'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Client Invoices & Milestones ({statusFilter === 'trash' ? activeFinanceCount : filteredRecords.length})</span>
                {activeTab === 'clients' && statusFilter !== 'trash' && (
                  <motion.div 
                    layoutId="tabUnderline" 
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-600 rounded-full"
                  />
                )}
              </button>

              <button
                onClick={() => {
                  setActiveTab('expenses');
                  if (statusFilter === 'trash') setStatusFilter('all');
                }}
                className={`flex items-center gap-1.5 pb-2 pt-1 text-xs font-bold transition relative cursor-pointer ${
                  activeTab === 'expenses'
                    ? 'text-amber-800 font-black'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Team Payouts & Expenses ({filteredExpenses.length})</span>
                {activeTab === 'expenses' && (
                  <motion.div 
                    layoutId="tabUnderline" 
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-600 rounded-full"
                  />
                )}
              </button>

              <button
                onClick={() => {
                  setActiveTab('analytics');
                  if (statusFilter === 'trash') setStatusFilter('all');
                }}
                className={`flex items-center gap-1.5 pb-2 pt-1 text-xs font-bold transition relative cursor-pointer ${
                  activeTab === 'analytics'
                    ? 'text-amber-800 font-black'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <PieChart className="w-3.5 h-3.5" />
                <span>Finance Analytics</span>
                {activeTab === 'analytics' && (
                  <motion.div 
                    layoutId="tabUnderline" 
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-600 rounded-full"
                  />
                )}
              </button>

              {/* Trash View Tab with Badge */}
              <button
                type="button"
                onClick={() => {
                  setActiveTab('clients');
                  setStatusFilter(statusFilter === 'trash' ? 'all' : 'trash');
                }}
                className={`flex items-center gap-1.5 pb-2 pt-1 text-xs font-bold transition relative cursor-pointer ${
                  statusFilter === 'trash'
                    ? 'text-rose-600 font-black'
                    : 'text-slate-500 hover:text-rose-600'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                <span>Trash ({trashedFinanceCount})</span>
                {statusFilter === 'trash' && (
                  <motion.div 
                    layoutId="tabUnderline" 
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-rose-600 rounded-full"
                  />
                )}
              </button>
            </div>

            {/* Desktop Action Icons (>= md) */}
            <div className="hidden md:flex items-center gap-2">
              {/* Notifications Bell */}
              <div className="relative" ref={notificationRef}>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsNotificationDropdownOpen(prev => !prev);
                  }}
                  className="relative p-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100 shadow-2xs transition cursor-pointer"
                  title="Due Date & Payment Alerts"
                >
                  <Bell className="w-4 h-4" />
                  {overdueMilestonesList.length > 0 && (
                    <span className="absolute -top-1 -right-1 px-1.5 py-0.5 rounded-full text-[9px] font-black bg-rose-500 text-white animate-pulse shadow-sm">
                      {overdueMilestonesList.length}
                    </span>
                  )}
                </button>

                <AnimatePresence>
                  {isNotificationDropdownOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 8, scale: 0.95 }}
                      className="hidden md:block absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl border border-slate-200 shadow-2xl p-4 z-50 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-1.5">
                          <Bell className="w-4 h-4 text-rose-500" />
                          <h4 className="text-xs font-black text-slate-900">Overdue & Due Alerts</h4>
                        </div>
                        <span className="text-[10px] font-bold text-slate-500">
                          {overdueMilestonesList.length} pending
                        </span>
                      </div>

                      <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                        {overdueMilestonesList.length === 0 ? (
                          <div className="text-center py-6 text-slate-400 text-xs">
                            <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-1.5" />
                            <span>All milestone payments are up to date! 🎉</span>
                          </div>
                        ) : (
                          overdueMilestonesList.map((item, idx) => (
                            <div key={idx} className="p-2.5 bg-rose-50/60 rounded-xl border border-rose-200/70 space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className="font-extrabold text-slate-900 text-xs truncate max-w-[170px]">
                                  {item.client.name}
                                </span>
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-rose-100 text-rose-800">
                                  {item.daysOverdue > 0 ? `${item.daysOverdue}d Overdue` : 'Due Today'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-slate-600 font-medium">
                                  {item.milestone.step_name || item.milestone.title}
                                </span>
                                <span className="font-mono font-black text-rose-900">
                                  ₹{(Number(item.milestone.amount) || 0).toLocaleString('en-IN')}
                                </span>
                              </div>
                              <div className="flex items-center justify-end gap-2 pt-1 border-t border-rose-100">
                                {item.client.phone && (
                                  <a
                                    href={`https://wa.me/${item.client.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                                      `Hello ${item.client.name}, this is a reminder regarding your pending installment for ${item.milestone.step_name || 'Booking'} of ₹${(item.milestone.amount || 0).toLocaleString('en-IN')}.`
                                    )}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-extrabold text-[10px] rounded-lg border border-emerald-200 flex items-center gap-1"
                                  >
                                    <Send className="w-2.5 h-2.5" /> WhatsApp
                                  </a>
                                )}
                                <button
                                  onClick={() => handleOpenCompletePaymentModal(item.record, item.milestone)}
                                  className="px-2.5 py-1 bg-emerald-600 text-white font-extrabold text-[10px] rounded-lg shadow-xs hover:bg-emerald-700 flex items-center gap-1 cursor-pointer"
                                >
                                  <Check className="w-2.5 h-2.5" /> Mark Paid
                                </button>
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Import Excel */}
              <button
                type="button"
                onClick={() => setIsExcelMigrationModalOpen(true)}
                className="p-2 rounded-xl bg-slate-50 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 border border-slate-200 hover:border-emerald-300 shadow-2xs transition cursor-pointer flex items-center gap-1"
                title="Import Spreadsheets"
              >
                <Upload className="w-4 h-4 text-emerald-700" />
              </button>

              {/* Export Excel */}
              <button
                type="button"
                onClick={() => exportCurrentFinanceToExcel(filteredRecords, clients)}
                className="p-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 shadow-2xs transition cursor-pointer flex items-center gap-1"
                title="Export to Excel"
              >
                <Download className="w-4 h-4 text-slate-600" />
              </button>

              {/* Lock Vault */}
              {isPinRequired && (
                <button
                  type="button"
                  onClick={handleLockVault}
                  className="p-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs transition cursor-pointer"
                  title="Lock Vault"
                >
                  <Lock className="w-4 h-4 text-amber-700" />
                </button>
              )}

              {/* Audit Logs */}
              <button
                type="button"
                onClick={() => setIsAuditDrawerOpen(true)}
                className="p-2 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 hover:bg-slate-100 shadow-2xs transition cursor-pointer"
                title="Audit Logs"
              >
                <Clock className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Unified Action Row (Search + Filter + Mobile Action Icons) */}
          <div className="flex items-center gap-2">
            
            {/* Search Input */}
            <div className="relative flex-1 min-w-[120px] h-8 flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search client, event, member..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-8 pl-8 pr-3 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-700 placeholder:text-slate-400 focus:outline-none focus:border-amber-500 shadow-2xs transition"
              />
            </div>

            {/* Filter Trigger Button */}
            <div className="relative" ref={filterDropdownRef}>
              <button
                type="button"
                onClick={() => setIsFilterDropdownOpen(prev => !prev)}
                className={`h-8 px-2.5 sm:px-3 rounded-xl border text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer ${
                  activeFiltersCount > 0
                    ? 'bg-orange-50 text-orange-700 border-orange-200 font-black'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-orange-600" />
                <span className="hidden sm:inline">Filters</span>
                {activeFiltersCount > 0 && (
                  <span className="w-4 h-4 rounded-full bg-orange-600 text-white text-[10px] font-black flex items-center justify-center">
                    {activeFiltersCount}
                  </span>
                )}
              </button>

              {/* Master Filters Dropdown Panel */}
              <FinanceFiltersModal
                isOpen={isFilterDropdownOpen}
                onClose={() => setIsFilterDropdownOpen(false)}
                activeTab={activeTab}
                activeFiltersCount={activeFiltersCount}
                resetAllFilters={resetAllFilters}
                dateRangePreset={dateRangePreset}
                setDateRangePreset={setDateRangePreset}
                startDate={startDate}
                setStartDate={setStartDate}
                endDate={endDate}
                setEndDate={setEndDate}
                teamMemberFilter={teamMemberFilter}
                setTeamMemberFilter={setTeamMemberFilter}
                teamMembersDetailed={workspaceMembers as any}
                teamMembersList={effectiveTeamMembers}
                handledByList={assignedHandledByList}
                statusFilter={statusFilter}
                setStatusFilter={setStatusFilter}
                categoryFilter={categoryFilter}
                setCategoryFilter={setCategoryFilter}
                uniqueCategories={uniqueCategories}
                expenseCategories={expenseCategories}
                clientFilter={clientFilter}
                setClientFilter={setClientFilter}
                clientsList={clients.map(c => ({ id: c.id, name: c.name }))}
                locationFilter={locationFilter}
                setLocationFilter={setLocationFilter}
                uniqueLocations={uniqueLocations}
                paymentModeFilter={paymentModeFilter}
                setPaymentModeFilter={setPaymentModeFilter}
                revenueTypeFilter={revenueTypeFilter}
                setRevenueTypeFilter={setRevenueTypeFilter}
              />
            </div>

            {/* Mobile Only Action Icons (< md) */}
            <div className="flex md:hidden items-center gap-1.5">
              {/* Notification Bell */}
              <div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsNotificationDropdownOpen(prev => !prev);
                  }}
                  className="h-8 w-8 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 flex items-center justify-center relative cursor-pointer"
                  title="Due Date Alerts"
                >
                  <Bell className="w-4 h-4" />
                  {overdueMilestonesList.length > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center">
                      {overdueMilestonesList.length}
                    </span>
                  )}
                </button>
              </div>

              {/* Audit Log */}
              <button
                type="button"
                onClick={() => setIsAuditDrawerOpen(true)}
                className="h-8 w-8 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
                title="Audit Logs"
              >
                <Clock className="w-4 h-4" />
              </button>

              {/* Lock Vault */}
              {isPinRequired && (
                <button
                  type="button"
                  onClick={handleLockVault}
                  className="h-8 w-8 rounded-xl bg-amber-50 border border-amber-300 text-amber-800 flex items-center justify-center cursor-pointer"
                  title="Lock Vault"
                >
                  <Lock className="w-4 h-4 text-amber-700" />
                </button>
              )}

              {/* Mobile More Actions (•••) Dropdown */}
              <div className="relative" ref={moreMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsMoreMenuOpen(prev => !prev)}
                  className="h-8 w-8 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
                  title="More Tools"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                <AnimatePresence>
                  {isMoreMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95, y: 5 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.95, y: 5 }}
                      className="absolute right-0 mt-1 w-48 bg-white rounded-2xl border border-slate-200 shadow-xl py-1.5 z-40 space-y-0.5 text-xs font-bold font-sans"
                    >
                      <button
                        onClick={() => {
                          setIsMoreMenuOpen(false);
                          exportCurrentFinanceToExcel(filteredRecords, clients);
                        }}
                        className="w-full px-3 py-2 text-left text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-slate-500" />
                        <span>Export Excel (.xlsx)</span>
                      </button>

                      <button
                        onClick={() => {
                          setIsMoreMenuOpen(false);
                          setIsExcelMigrationModalOpen(true);
                        }}
                        className="w-full px-3 py-2 text-left text-emerald-800 hover:bg-emerald-50 flex items-center gap-2 cursor-pointer font-black"
                      >
                        <Upload className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Import Excel / CSV</span>
                      </button>

                      {activeTab === 'expenses' && (
                        <button
                          onClick={() => {
                            setIsMoreMenuOpen(false);
                            setShowAddExpenseModal(true);
                          }}
                          className="w-full px-3 py-2 text-left text-orange-700 hover:bg-orange-50 flex items-center gap-2 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 text-orange-600" />
                          <span>Log New Expense</span>
                        </button>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

            </div>

          </div>

          {/* Active Payment Status Filter Pills on Top */}
          <div className="flex flex-wrap items-center gap-2 pt-1 pb-0.5">
            {statusFilter === 'trash' && (
              <div className="w-full bg-rose-50/90 border border-rose-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                    <Trash2 className="w-5 h-5 text-rose-600" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-rose-950 flex items-center gap-2">
                      Finance Trash ({filteredRecords.length})
                    </h4>
                    <p className="text-xs text-rose-700 font-medium">
                      Soft-deleted finance records. Click <strong>Restore Record</strong> to return them to active ledger.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className="px-3.5 py-1.5 bg-white hover:bg-rose-100 text-rose-800 border border-rose-300 rounded-xl text-xs font-black transition cursor-pointer self-start sm:self-auto shrink-0 shadow-2xs"
                >
                  Exit Trash
                </button>
              </div>
            )}

            {statusFilter === 'overall_turnover' && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs font-bold shadow-xs">
                <span className="flex h-2 w-2 relative">
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                </span>
                <span>
                  Status:{' '}
                  <span className="font-extrabold text-amber-900">
                    Overall Turnover
                  </span>
                  {(startDate || endDate) && (
                    <>
                      {' '}(<span className="font-mono text-amber-800 font-bold">{startDate || 'Start'} ➔ {endDate || 'End'}</span>)
                    </>
                  )}
                  {' '}— <span className="text-amber-800 font-black">₹{(totalInvoiced || 0).toLocaleString('en-IN')}</span> ({filteredRecords.length} {filteredRecords.length === 1 ? 'deal' : 'deals'})
                </span>
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className="ml-1.5 px-2 py-0.5 rounded-lg bg-amber-200/80 hover:bg-amber-300 text-amber-900 text-[10px] font-black uppercase transition cursor-pointer flex items-center gap-1 shadow-2xs"
                >
                  <span>Clear Filter</span>
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
            
            {statusFilter === 'paid' && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-purple-50 border border-purple-300 text-purple-950 text-xs font-bold shadow-xs">
                <span className="flex h-2 w-2 relative">
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-purple-500"></span>
                </span>
                <span>
                  Status:{' '}
                  <span className="font-extrabold text-purple-900">
                    Full Paid
                  </span>
                  {(startDate || endDate) && (
                    <>
                      {' '}(<span className="font-mono text-purple-800 font-bold">{startDate || 'Start'} ➔ {endDate || 'End'}</span>)
                    </>
                  )}
                  {' '}— <span className="text-purple-700 font-black">₹{(totalReceived || 0).toLocaleString('en-IN')}</span> ({filteredRecords.length} {filteredRecords.length === 1 ? 'client' : 'clients'})
                </span>
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className="ml-1.5 px-2 py-0.5 rounded-lg bg-purple-200/80 hover:bg-purple-300 text-purple-900 text-[10px] font-black uppercase transition cursor-pointer flex items-center gap-1 shadow-2xs"
                >
                  <span>Clear Filter</span>
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {statusFilter === 'received' && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs font-bold shadow-xs">
                <span className="flex h-2 w-2 relative">
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                </span>
                <span>
                  Status:{' '}
                  <span className="font-extrabold text-emerald-900">
                    Payment Received
                  </span>
                  {(startDate || endDate) && (
                    <>
                      {' '}(<span className="font-mono text-emerald-800 font-bold">{startDate || 'Start'} ➔ {endDate || 'End'}</span>)
                    </>
                  )}
                  {' '}— <span className="text-emerald-700 font-black">₹{(totalReceived || 0).toLocaleString('en-IN')}</span> ({filteredRecords.length} {filteredRecords.length === 1 ? 'client' : 'clients'} • {receivedPaymentsCount} {receivedPaymentsCount === 1 ? 'payment received' : 'payments received'})
                </span>
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className="ml-1.5 px-2 py-0.5 rounded-lg bg-emerald-200/80 hover:bg-emerald-300 text-emerald-900 text-[10px] font-black uppercase transition cursor-pointer flex items-center gap-1 shadow-2xs"
                >
                  <span>Clear Filter</span>
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {statusFilter === 'pending' && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-orange-50 border border-orange-300 text-orange-950 text-xs font-bold shadow-xs">
                <span className="flex h-2 w-2 relative">
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-orange-500"></span>
                </span>
                <span>
                  Status:{' '}
                  <span className="font-extrabold text-orange-900">
                    Pending Due
                  </span>
                  {(startDate || endDate) && (
                    <>
                      {' '}(<span className="font-mono text-orange-800 font-bold">{startDate || 'Start'} ➔ {endDate || 'End'}</span>)
                    </>
                  )}
                  {' '}— <span className="text-orange-700 font-black">₹{(totalPending || 0).toLocaleString('en-IN')}</span> ({filteredRecords.length} {filteredRecords.length === 1 ? 'client' : 'clients'})
                </span>
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className="ml-1.5 px-2 py-0.5 rounded-lg bg-orange-200/80 hover:bg-orange-300 text-orange-900 text-[10px] font-black uppercase transition cursor-pointer flex items-center gap-1 shadow-2xs"
                >
                  <span>Clear Filter</span>
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {statusFilter === 'overdue_only' && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-300 text-rose-950 text-xs font-bold shadow-xs">
                <span className="flex h-2 w-2 relative">
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
                </span>
                <span>
                  Status:{' '}
                  <span className="font-extrabold text-rose-900">
                    Overdue Dues Only
                  </span>
                  {' '}(<span className="font-mono text-rose-800 font-bold">Due before {startDate || 'Today'}</span>)
                  {' '}— <span className="text-rose-700 font-black">₹{(totalPending || 0).toLocaleString('en-IN')}</span> ({filteredRecords.length} {filteredRecords.length === 1 ? 'client' : 'clients'})
                </span>
                <button
                  type="button"
                  onClick={() => setStatusFilter('all')}
                  className="ml-1.5 px-2 py-0.5 rounded-lg bg-rose-200/80 hover:bg-rose-300 text-rose-900 text-[10px] font-black uppercase transition cursor-pointer flex items-center gap-1 shadow-2xs"
                >
                  <span>Clear Filter</span>
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}
          </div>

        </div>

        {/* ─────────────────────────────────────────────────────────────
            TAB 1: CLIENT INVOICES & MILESTONES
        ───────────────────────────────────────────────────────────── */}
        {activeTab === 'clients' && (
          <div className="space-y-4">
            {loading && financeRecords.length === 0 ? (
              <StudioCoreLiquidLoader label="Loading Finance & Accounts..." fullscreen={false} />
            ) : filteredRecords.length === 0 ? (
              <div className="text-center py-16 bg-white rounded-3xl border border-slate-100 space-y-3">
                {statusFilter === 'trash' ? (
                  <>
                    <Trash2 className="w-10 h-10 text-rose-300 mx-auto" />
                    <h3 className="text-base font-black text-slate-800">Trash is Empty</h3>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      No deleted client finance records found in trash. Deleted records can be restored anytime from here.
                    </p>
                  </>
                ) : (
                  <>
                    <Receipt className="w-10 h-10 text-slate-300 mx-auto" />
                    <h3 className="text-base font-black text-slate-800">No matching client records</h3>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto">
                      No clients match your filter criteria. Try clearing search, team member, or date filters.
                    </p>
                    {activeFiltersCount > 0 && (
                      <button
                        onClick={resetAllFilters}
                        className="px-4 py-2 bg-orange-500 text-white font-bold text-xs rounded-xl shadow-xs"
                      >
                        Clear All Filters
                      </button>
                    )}
                  </>
                )}
              </div>
            ) : (
              filteredRecords.map((record) => (
                <ClientFinanceCard
                  key={record.id}
                  record={record}
                  isExpanded={expandedCards.has(record.id)}
                  onToggle={() => toggleCard(record.id)}
                  todayStr={todayStr}
                  teamMembersList={effectiveTeamMembers}
                  financeTeamMembers={financeTeamMembers}
                  paymentMilestoneTemplates={paymentMilestoneTemplates}
                  isReadOnly={isReadOnly}
                  onAssignTeamMember={handleAssignTeamMember}
                  onAddNewTeamMember={handleAddNewTeamMember}
                  onOpenPricingEditModal={handleOpenPricingEditModal}
                  onOpenHistory={(rec) => setHistoryModalRecord(rec)}
                  onOpenRecordPayment={(rec) => setShowRecordPaymentModal({ open: true, client: rec.client || undefined, financeRecord: rec })}
                  onOpenInvoiceModal={(rec) => setShowInvoiceModal({ open: true, client: rec.client || undefined, financeRecord: rec })}
                  onOpenCompletePaymentModal={handleOpenCompletePaymentModal}
                  onOpenEditMilestone={handleOpenEditMilestone}
                  onDeleteMilestone={handleDeleteMilestone}
                  onMilestoneChange={handleMilestoneStepChange}
                  onAddMilestoneStep={(recordId) => setShowAddStepModal({ open: true, recordId })}
                  onSaveNewTemplate={handleSaveNewMilestoneTemplate}
                  statusFilter={statusFilter}
                  startDate={startDate}
                  endDate={endDate}
                  revenueTypeFilter={revenueTypeFilter}
                  isDateActive={isDateActive}
                  onDeleteRecord={setRecordToDelete}
                  onRestoreRecord={handleRestoreFinanceRecord}
                  onPermanentDelete={handlePermanentDeleteFinanceRecord}
                />
              ))
            )}
          </div>
        )}

        {/* ─────────────────────────────────────────────────────────────
            TAB 2: TEAM PAYOUTS & EXPENSES
        ───────────────────────────────────────────────────────────── */}
        {activeTab === 'expenses' && (
          <div className="space-y-4">
            <div className="bg-white rounded-3xl border border-slate-100 p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-black text-slate-900">Logged Studio Expenses & Team Payouts</h3>
                  <p className="text-xs text-slate-500 font-medium">Direct edit, delete, and real-time P&L recalculation</p>
                </div>
                {!isReadOnly && (
                  <button
                    onClick={() => setShowAddExpenseModal(true)}
                    className="px-4 py-2 bg-orange-500 hover:bg-orange-600 font-black text-white rounded-xl text-xs shadow-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> Log Expense
                  </button>
                )}
              </div>

              {filteredExpenses.length === 0 ? (
                <div className="text-center py-16 text-slate-400 text-xs space-y-2">
                  <CreditCard className="w-10 h-10 mx-auto text-slate-300" />
                  <p className="font-bold text-slate-700">No expenses or team payouts logged yet.</p>
                  <p className="text-[11px] text-slate-400">Click "+ Log Expense" above to record crew payouts or travel expenses.</p>
                </div>
              ) : (
                <>
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                          <th className="pb-3 px-2">Client Name</th>
                          <th className="pb-3 px-2">Category</th>
                          <th className="pb-3 px-2">Title / Description</th>
                          <th className="pb-3 px-2">Paid To</th>
                          <th className="pb-3 px-2">Date</th>
                          <th className="pb-3 px-2">Mode</th>
                          <th className="pb-3 px-2 text-right">Amount (₹)</th>
                          <th className="pb-3 px-2 text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredExpenses.map((exp) => (
                          <tr key={exp.id} className="hover:bg-slate-50/80 transition">
                            <td className="py-3 px-2">
                              {exp.client?.name ? (
                                <span className="inline-flex items-center gap-1 font-bold text-amber-900 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200 text-xs">
                                  📁 {exp.client.name}
                                </span>
                              ) : (
                                <span className="text-slate-400 font-medium">—</span>
                              )}
                            </td>
                            <td className="py-3 px-2">
                              <span className="px-2.5 py-1 rounded-lg text-[10px] font-black bg-orange-50 text-orange-800 border border-orange-200 inline-block">
                                {exp.category}
                              </span>
                            </td>
                            <td className="py-3 px-2">
                              <div className="font-bold text-slate-900">{exp.title}</div>
                              {exp.notes && (
                                <div className="text-[10px] text-slate-400 font-medium line-clamp-1 mt-0.5">{exp.notes}</div>
                              )}
                            </td>
                            <td className="py-3 px-2 text-slate-700 font-semibold">{exp.paid_to || '—'}</td>
                            <td className="py-3 px-2 text-slate-500 font-mono">
                              {exp.payment_date ? new Date(exp.payment_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                            </td>
                            <td className="py-3 px-2">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                                {exp.payment_mode || 'UPI'}
                              </span>
                            </td>
                            <td className="py-3 px-2 text-right font-mono font-black text-slate-900 text-sm">
                              ₹{(Number(exp.amount) || 0).toLocaleString('en-IN')}
                            </td>
                            <td className="py-3 px-2 text-center">
                              <div className="flex items-center justify-center gap-1.5">
                                <button
                                  onClick={() => handleOpenEditExpense(exp)}
                                  className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition cursor-pointer"
                                  title="Edit Expense"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => setDeleteConfirmExpenseId(exp.id)}
                                  className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg transition cursor-pointer"
                                  title="Delete Expense"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Stacked Expense Cards (< md) */}
                  <div className="block md:hidden space-y-2.5">
                    {filteredExpenses.map((exp) => (
                      <div key={exp.id} className="p-3 bg-slate-50/80 rounded-2xl border border-slate-200/80 space-y-2 text-xs">
                        {/* 1. Client Name Badge Prominent at Top */}
                        <div className="flex items-center justify-between gap-2">
                          {exp.client?.name ? (
                            <span className="inline-flex items-center gap-1 font-bold text-amber-900 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200 text-[10px] truncate max-w-[200px]">
                              📁 Client: {exp.client.name}
                            </span>
                          ) : (
                            <span className="text-slate-400 font-medium text-[10px]">No Client Linked</span>
                          )}
                          <span className="font-mono font-black text-slate-900 text-sm">
                            ₹{(Number(exp.amount) || 0).toLocaleString('en-IN')}
                          </span>
                        </div>

                        {/* 2. Category & Title */}
                        <div className="space-y-1">
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-black bg-orange-50 text-orange-800 border border-orange-200 inline-block">
                            {exp.category}
                          </span>
                          <div className="font-bold text-slate-900">{exp.title}</div>
                        </div>

                        {/* 3. Paid To */}
                        <div className="text-[11px] text-slate-600 font-medium">
                          Paid to: <strong className="text-slate-900 font-bold">{exp.paid_to || '—'}</strong>
                        </div>

                        {exp.notes && (
                          <div className="text-[10px] text-slate-400 font-medium line-clamp-1">{exp.notes}</div>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/60 text-[11px] text-slate-500">
                          <div className="flex items-center gap-2">
                            <span className="font-mono">
                              {exp.payment_date ? new Date(exp.payment_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 font-bold uppercase text-[9px]">
                              {exp.payment_mode || 'UPI'}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => handleOpenEditExpense(exp)}
                              className="p-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg transition"
                              title="Edit Expense"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setDeleteConfirmExpenseId(exp.id)}
                              className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-lg transition"
                              title="Delete Expense"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* ─────────────────────────────────────────────────────────────
            TAB 3: FINANCE ANALYTICS & INTERACTIVE DASHBOARD
        ───────────────────────────────────────────────────────────── */}
        {activeTab === 'analytics' && (
          <FinanceAnalyticsView
            records={filteredRecords as any}
            expenses={filteredExpenses as any}
            clients={clients}
            workspaceId={currentWorkspaceId}
            todayStr={todayStr}
            onOpenCompletePaymentModal={handleOpenCompletePaymentModal as any}
            onOpenRecordPayment={(rec: any) => setShowRecordPaymentModal({ open: true, client: rec.client || undefined, financeRecord: rec })}
            onOpenInvoice={(rec: any) => setShowInvoiceModal({ open: true, client: rec.client || undefined, financeRecord: rec })}
          />
        )}

      </div>

      {/* ─────────────────────────────────────────────────────────────
          ✏️ MODAL: PRICING BREAKDOWN EDIT CONFIRMATION MODAL
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showPricingEditModal.open && showPricingEditModal.record && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 max-w-md w-full border border-slate-200 shadow-2xl space-y-3.5 font-sans max-h-[92vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900">Edit Pricing Breakdown</h3>
                  <p className="text-[11px] sm:text-xs text-slate-500 font-medium truncate max-w-[240px]">
                    Client: {showPricingEditModal.record.client?.name}
                  </p>
                </div>
                <button 
                  onClick={() => setShowPricingEditModal({ open: false })} 
                  className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Dynamic Subtotal & Total Preview */}
              {(() => {
                const b = Math.max(0, Math.round(parseFloat(pricingEditFormData.base_package_price) || 0));
                const d = Math.max(0, Math.round(parseFloat(pricingEditFormData.discount_amount) || 0));
                const ac = Math.max(0, Math.round(parseFloat(pricingEditFormData.accommodation_charges) || 0));
                const tr = Math.max(0, Math.round(parseFloat(pricingEditFormData.travel_charges) || 0));
                const ad = Math.max(0, Math.round(parseFloat(pricingEditFormData.additional_charges) || 0));
                const sub = Math.max(0, b - d + ac + tr + ad);
                const gst = Math.round((sub * Number(pricingEditFormData.gst_rate || 0)) / 100);
                const tot = sub + gst;

                return (
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">Base Package (₹)</label>
                        <input
                          type="number"
                          value={pricingEditFormData.base_package_price}
                          onChange={(e) => setPricingEditFormData(prev => ({ ...prev, base_package_price: e.target.value }))}
                          className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono font-bold text-slate-900 text-xs sm:text-sm focus:outline-none focus:bg-white focus:border-amber-500 transition"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] font-semibold text-rose-600 block mb-1">Discount (₹)</label>
                        <input
                          type="number"
                          value={pricingEditFormData.discount_amount}
                          onChange={(e) => setPricingEditFormData(prev => ({ ...prev, discount_amount: e.target.value }))}
                          className="w-full h-9 px-2.5 bg-rose-50/50 border border-rose-200 rounded-lg font-mono font-bold text-rose-600 text-xs sm:text-sm focus:outline-none focus:bg-white focus:border-rose-500 transition"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">Accommodation (₹)</label>
                        <input
                          type="number"
                          value={pricingEditFormData.accommodation_charges}
                          onChange={(e) => setPricingEditFormData(prev => ({ ...prev, accommodation_charges: e.target.value }))}
                          className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono font-bold text-slate-900 text-xs sm:text-sm focus:outline-none focus:bg-white focus:border-amber-500 transition"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">Travel Charges (₹)</label>
                        <input
                          type="number"
                          value={pricingEditFormData.travel_charges}
                          onChange={(e) => setPricingEditFormData(prev => ({ ...prev, travel_charges: e.target.value }))}
                          className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono font-bold text-slate-900 text-xs sm:text-sm focus:outline-none focus:bg-white focus:border-amber-500 transition"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">Additional (₹)</label>
                        <input
                          type="number"
                          value={pricingEditFormData.additional_charges}
                          onChange={(e) => setPricingEditFormData(prev => ({ ...prev, additional_charges: e.target.value }))}
                          className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono font-bold text-slate-900 text-xs sm:text-sm focus:outline-none focus:bg-white focus:border-amber-500 transition"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] font-semibold text-slate-600 block mb-1">GST Rate</label>
                        <select
                          value={pricingEditFormData.gst_rate}
                          onChange={(e) => setPricingEditFormData(prev => ({ ...prev, gst_rate: Number(e.target.value) }))}
                          className="w-full h-9 px-2 bg-slate-50 border border-slate-200 rounded-lg font-bold text-slate-800 text-xs sm:text-sm focus:outline-none focus:bg-white focus:border-amber-500 transition"
                        >
                          <option value={0}>0% (No GST)</option>
                          <option value={5}>5% GST</option>
                          <option value={12}>12% GST</option>
                          <option value={18}>18% GST (Standard)</option>
                          <option value={28}>28% GST</option>
                        </select>
                      </div>
                    </div>

                    {/* Live Calculated Highlight Card */}
                    <div className="p-3 bg-orange-50/80 border border-orange-200/80 rounded-xl space-y-1 mt-1 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span className="font-medium">Subtotal:</span>
                        <span className="font-mono font-bold text-slate-900">₹{sub.toLocaleString('en-IN')}</span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span className="font-medium">GST Amount ({pricingEditFormData.gst_rate}%):</span>
                        <span className="font-mono font-bold text-slate-900">₹{gst.toLocaleString('en-IN')}</span>
                      </div>
                      <div className="flex justify-between text-orange-950 font-black text-xs sm:text-sm pt-1 border-t border-orange-200">
                        <span>Final Net Investment:</span>
                        <span className="font-mono text-orange-700">₹{tot.toLocaleString('en-IN')}</span>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setShowPricingEditModal({ open: false })}
                        className="flex-1 h-9 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleSavePricingBreakdown}
                        className="flex-1 h-9 bg-orange-500 hover:bg-orange-600 font-black text-white text-xs rounded-xl shadow-xs transition cursor-pointer"
                      >
                        Save Pricing Changes
                      </button>
                    </div>
                  </div>
                );
              })()}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          💳 MODAL: RECORD PAYMENT COMPLETION
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showCompletePaymentModal.open && showCompletePaymentModal.milestone && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full border border-slate-100 shadow-2xl space-y-4 font-sans"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900">Record Payment Completion</h3>
                    <p className="text-xs text-slate-500 font-medium">{showCompletePaymentModal.clientName}</p>
                  </div>
                </div>
                <button onClick={() => setShowCompletePaymentModal({ open: false, recordId: '', clientName: '', milestone: null })} className="p-1 text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 font-bold text-slate-800">
                  Milestone: <span className="text-slate-900">{showCompletePaymentModal.milestone.step_name || showCompletePaymentModal.milestone.title}</span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Amount Received (₹)</label>
                    <input
                      type="number"
                      value={completePaymentFormData.amount}
                      onChange={(e) => setCompletePaymentFormData(prev => ({ ...prev, amount: e.target.value }))}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono font-bold text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Status</label>
                    <select
                      value={completePaymentFormData.status}
                      onChange={(e) => setCompletePaymentFormData(prev => ({ ...prev, status: e.target.value as any }))}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900"
                    >
                      <option value="completed">Completed / Paid</option>
                      <option value="pending">Pending / Due</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 flex items-center justify-between mb-1">
                      <span>Payment Received Date</span>
                      {completePaymentFormData.payment_date && /^\d{4}-\d{2}-\d{2}/.test(completePaymentFormData.payment_date) && (
                        <span className="text-[10px] font-mono font-bold text-amber-700">
                          {completePaymentFormData.payment_date.split('T')[0].split('-').reverse().join('-')}
                        </span>
                      )}
                    </label>
                    <input
                      type="date"
                      value={completePaymentFormData.payment_date}
                      onChange={(e) => setCompletePaymentFormData(prev => ({ ...prev, payment_date: e.target.value }))}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Payment Mode Channel</label>
                    <select
                      value={completePaymentFormData.payment_mode}
                      onChange={(e) => setCompletePaymentFormData(prev => ({ ...prev, payment_mode: e.target.value }))}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900"
                    >
                      <option value="UPI">UPI (GPay / PhonePe)</option>
                      <option value="Bank Transfer">Bank Transfer (NEFT/IMPS)</option>
                      <option value="Cash">Cash</option>
                      <option value="Card">Card</option>
                      <option value="Cheque">Cheque</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">UTR / Transaction Ref (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. UPI/2938102938"
                    value={completePaymentFormData.reference_id}
                    onChange={(e) => setCompletePaymentFormData(prev => ({ ...prev, reference_id: e.target.value }))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-mono text-slate-900"
                  />
                </div>

                <PaymentProofUploader
                  value={completePaymentFormData.proof_image_urls}
                  onChange={(urls) => setCompletePaymentFormData(prev => ({ ...prev, proof_image_urls: urls }))}
                  maxImages={5}
                  folder="finance-receipts"
                  label="Upload Photo (Optional)"
                />

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    onClick={() => setShowCompletePaymentModal({ open: false, recordId: '', clientName: '', milestone: null })}
                    className="px-4 py-2 bg-slate-100 text-slate-600 font-bold rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveCompletePaymentModal}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 font-black text-white rounded-xl shadow-xs cursor-pointer"
                  >
                    Save & Update Milestone
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          📜 REAL-TIME AUDIT LOG DRAWER
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {isAuditDrawerOpen && (
          <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-sm">
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="bg-white w-full max-w-lg h-full shadow-2xl p-6 border-l border-slate-200 flex flex-col justify-between"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-orange-100 text-orange-800 flex items-center justify-center">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-slate-900">Finance Audit Logs</h3>
                      <p className="text-[11px] text-slate-500">Live immutable activity stream</p>
                    </div>
                  </div>
                  <button onClick={() => setIsAuditDrawerOpen(false)} className="p-1 text-slate-400 hover:text-slate-600">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Filter Tabs */}
                <div className="flex gap-2">
                  <button
                    onClick={() => setAuditLogFilter('all')}
                    className={`px-3 py-1 text-xs font-bold rounded-lg transition ${auditLogFilter === 'all' ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-600'}`}
                  >
                    All ({auditLogs.length})
                  </button>
                  <button
                    onClick={() => setAuditLogFilter('INCOME')}
                    className={`px-3 py-1 text-xs font-bold rounded-lg transition ${auditLogFilter === 'INCOME' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}
                  >
                    🟢 Income Only
                  </button>
                  <button
                    onClick={() => setAuditLogFilter('EXPENSE')}
                    className={`px-3 py-1 text-xs font-bold rounded-lg transition ${auditLogFilter === 'EXPENSE' ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-600'}`}
                  >
                    🔴 Expenses Only
                  </button>
                </div>

                {/* Log Entries List */}
                <div className="space-y-2.5 max-h-[70vh] overflow-y-auto pr-1">
                  {auditLogs
                    .filter(l => auditLogFilter === 'all' || l.log_type === auditLogFilter)
                    .map((log) => {
                      const isIncome = log.log_type === 'INCOME';
                      const isExpense = log.log_type === 'EXPENSE';

                      return (
                        <div
                          key={log.id}
                          className={`p-3 rounded-2xl border text-xs space-y-1 ${
                            isIncome
                              ? 'bg-emerald-50/50 border-emerald-200'
                              : isExpense
                              ? 'bg-rose-50/50 border-rose-200'
                              : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className={`font-black text-[11px] ${isIncome ? 'text-emerald-800' : isExpense ? 'text-rose-800' : 'text-slate-700'}`}>
                              {isIncome ? '🟢 Money In (Income)' : isExpense ? '🔴 Money Out (Expense)' : '⚙️ Adjustment'}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {log.created_at ? new Date(log.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: 'short' }) : ''}
                            </span>
                          </div>

                          <p className="font-bold text-slate-900">{log.description}</p>

                          <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                            <span>Actor: <strong className="text-slate-700">{log.actor_name}</strong></span>
                            <span className={`font-mono font-black ${isIncome ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {isIncome ? '+' : '-'}₹{(Number(log.amount) || 0).toLocaleString('en-IN')}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100">
                <button
                  onClick={() => setIsAuditDrawerOpen(false)}
                  className="w-full py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl"
                >
                  Close Drawer
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          📊 MODAL: OVERDUE PAYMENTS DRILL-DOWN
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showOverdueModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl p-6 sm:p-7 max-w-2xl w-full border border-slate-100 shadow-2xl space-y-4 max-h-[85vh] flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center">
                      <Clock className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-slate-900">Overdue & Pending Milestone List</h3>
                      <p className="text-xs text-slate-500 font-medium">Sorted by urgency & scheduled due dates</p>
                    </div>
                  </div>
                  <button onClick={() => setShowOverdueModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="max-h-[55vh] overflow-y-auto space-y-2.5 pr-1">
                  {overdueMilestonesList.length === 0 ? (
                    <div className="text-center py-12 text-slate-400 text-xs">
                      <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                      <p className="font-bold text-slate-700">No overdue payments!</p>
                    </div>
                  ) : (
                    overdueMilestonesList.map((item, idx) => (
                      <div key={idx} className="p-3.5 bg-white rounded-2xl border border-orange-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-black text-slate-900 text-xs">{item.client.name}</span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-800">
                              {item.daysOverdue > 0 ? `${item.daysOverdue} Days Overdue` : 'Due Today'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-0.5">
                            {item.milestone.step_name || item.milestone.title} • Due: {item.milestone.due_date}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-mono font-black text-sm text-rose-800">
                            ₹{(Number(item.milestone.amount) || 0).toLocaleString('en-IN')}
                          </span>

                          {item.client.phone && (
                            <a
                              href={`https://wa.me/${item.client.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                                `Hello ${item.client.name}, gentle reminder regarding pending installment for ${item.milestone.step_name || 'Booking'} of ₹${(item.milestone.amount || 0).toLocaleString('en-IN')}.`
                              )}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-extrabold text-xs rounded-xl border border-emerald-200 flex items-center gap-1"
                            >
                              <Send className="w-3 h-3" /> Remind
                            </a>
                          )}

                          <button
                            onClick={() => handleOpenCompletePaymentModal(item.record, item.milestone)}
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs rounded-xl shadow-xs cursor-pointer"
                          >
                            Mark Paid
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 flex justify-end">
                <button
                  onClick={() => setShowOverdueModal(false)}
                  className="px-5 py-2 bg-slate-100 text-slate-700 font-bold text-xs rounded-xl"
                >
                  Close List
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          ✏️ MODAL: FLEXIBLE INSTALLMENT QUICK EDIT
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showEditMilestoneModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full border border-slate-100 shadow-2xl space-y-4 font-sans"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-base font-black text-slate-900">Edit Payment Milestone</h3>
                <button onClick={() => setShowEditMilestoneModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Step Name</label>
                  <MilestoneStepDropdown
                    value={editingMilestoneData.step_name}
                    onChange={(newVal) => setEditingMilestoneData(prev => ({ ...prev, step_name: newVal }))}
                    templates={paymentMilestoneTemplates}
                    onAddTemplate={handleSaveNewMilestoneTemplate}
                    placeholder="Select Milestone"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Amount (₹)</label>
                    <input
                      type="number"
                      value={editingMilestoneData.amount}
                      onChange={(e) => setEditingMilestoneData(prev => ({ ...prev, amount: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-mono font-bold text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Payment Status</label>
                    <select
                      value={editingMilestoneData.status}
                      onChange={(e) => setEditingMilestoneData(prev => ({ ...prev, status: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-slate-900"
                    >
                      <option value="pending">Pending</option>
                      <option value="completed">Completed</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Due Date</label>
                    <input
                      type="date"
                      value={editingMilestoneData.due_date}
                      onChange={(e) => setEditingMilestoneData(prev => ({ ...prev, due_date: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-medium text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Payment Mode</label>
                    <select
                      value={editingMilestoneData.payment_mode}
                      onChange={(e) => setEditingMilestoneData(prev => ({ ...prev, payment_mode: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold text-slate-900"
                    >
                      <option value="UPI">UPI (GPay/PhonePe)</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Cash">Cash</option>
                      <option value="Card">Card</option>
                      <option value="Cheque">Cheque</option>
                    </select>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    onClick={() => setShowEditMilestoneModal(false)}
                    className="px-4 py-2 bg-slate-100 text-slate-600 font-bold rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveEditedMilestone}
                    className="px-4 py-2 bg-orange-500 hover:bg-orange-600 font-black text-white rounded-xl shadow-xs cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          MODAL: RECORD PAYMENT
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showRecordPaymentModal.open && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full border border-slate-100 shadow-2xl space-y-4 font-sans"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Record Client Payment</h3>
                    <p className="text-[11px] text-slate-500">{showRecordPaymentModal.client?.name}</p>
                  </div>
                </div>
                <button onClick={() => setShowRecordPaymentModal({ open: false })} className="p-1 text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Payment Amount (₹)</label>
                  <input
                    type="number"
                    placeholder="e.g. 50000"
                    value={paymentFormData.amount}
                    onChange={(e) => setPaymentFormData(prev => ({ ...prev, amount: e.target.value }))}
                    className="w-full px-3.5 py-2 text-sm font-bold bg-white border border-slate-200 rounded-xl font-mono"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Payment Mode</label>
                    <select
                      value={paymentFormData.payment_mode}
                      onChange={(e) => setPaymentFormData(prev => ({ ...prev, payment_mode: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-bold"
                    >
                      <option value="UPI">UPI (GPay / PhonePe)</option>
                      <option value="Bank Transfer">Bank Transfer (NEFT/IMPS)</option>
                      <option value="Cash">Cash Deposit</option>
                      <option value="Card">Credit / Debit Card</option>
                      <option value="Cheque">Cheque</option>
                    </select>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Payment Date</label>
                    <input
                      type="date"
                      value={paymentFormData.payment_date}
                      onChange={(e) => setPaymentFormData(prev => ({ ...prev, payment_date: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-semibold"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    onClick={() => setShowRecordPaymentModal({ open: false })}
                    className="px-4 py-2 bg-slate-100 text-slate-600 font-bold rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveRecordedPayment}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 font-black text-white rounded-xl shadow-xs cursor-pointer"
                  >
                    Save Payment
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          MODAL: ADD NEW STEP
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showAddStepModal.open && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full border border-slate-100 shadow-2xl space-y-4 font-sans"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-base font-black text-slate-900">Add Installment Step</h3>
                <button onClick={() => setShowAddStepModal({ open: false })} className="p-1 text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Step Name</label>
                  <MilestoneStepDropdown
                    value={stepFormData.step_name}
                    onChange={(newVal) => setStepFormData(prev => ({ ...prev, step_name: newVal }))}
                    templates={paymentMilestoneTemplates}
                    onAddTemplate={handleSaveNewMilestoneTemplate}
                    placeholder="Select Milestone"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Due Date</label>
                    <input
                      type="date"
                      value={stepFormData.due_date}
                      onChange={(e) => setStepFormData(prev => ({ ...prev, due_date: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-semibold"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Amount (₹)</label>
                    <input
                      type="number"
                      placeholder="25000"
                      value={stepFormData.amount}
                      onChange={(e) => setStepFormData(prev => ({ ...prev, amount: e.target.value }))}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl font-mono font-bold"
                    />
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    onClick={() => setShowAddStepModal({ open: false })}
                    className="px-4 py-2 bg-slate-100 text-slate-600 font-bold rounded-xl cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleSaveNewStep}
                    className="px-4 py-2 bg-orange-500 hover:bg-orange-600 font-black text-white rounded-xl shadow-xs cursor-pointer"
                  >
                    Save Step
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          MODAL: ADD NEW EXPENSE (3D LUXURY CREAM MODAL)
      ───────────────────────────────────────────────────────────── */}
      <RecordExpenseModal
        isOpen={showAddExpenseModal}
        mode="add"
        clients={clients}
        teamMembers={workspaceMembers}
        teamMembersList={effectiveTeamMembers}
        currentWorkspaceId={currentWorkspaceId}
        categories={expenseCategories}
        onCategoryCreated={(newCat) => setExpenseCategories(prev => Array.from(new Set([...prev, newCat])))}
        onClose={() => setShowAddExpenseModal(false)}
        onSave={handleSaveExpense}
      />

      {/* ─────────────────────────────────────────────────────────────
          MODAL: EDIT LOGGED EXPENSE (3D LUXURY CREAM MODAL)
      ───────────────────────────────────────────────────────────── */}
      <RecordExpenseModal
        isOpen={showEditExpenseModal}
        mode="edit"
        initialData={expenseEditFormData}
        clients={clients}
        teamMembers={workspaceMembers}
        teamMembersList={effectiveTeamMembers}
        currentWorkspaceId={currentWorkspaceId}
        categories={expenseCategories}
        onCategoryCreated={(newCat) => setExpenseCategories(prev => Array.from(new Set([...prev, newCat])))}
        onClose={() => setShowEditExpenseModal(false)}
        onSave={handleSaveEditedExpense}
      />

      {/* ─────────────────────────────────────────────────────────────
          MODAL: DELETE EXPENSE CONFIRMATION
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {deleteConfirmExpenseId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl p-6 max-w-sm w-full border border-slate-100 shadow-2xl space-y-4 text-center font-sans"
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Delete Expense Record?</h3>
                <p className="text-xs text-slate-500 mt-1">
                  This will remove the expense from studio totals and update profit in real time.
                </p>
              </div>
              <div className="flex justify-center gap-3 pt-2">
                <button
                  onClick={() => setDeleteConfirmExpenseId(null)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 font-bold text-xs rounded-xl"
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleDeleteExpense(deleteConfirmExpenseId)}
                  className="px-4 py-2 bg-rose-600 text-white font-black text-xs rounded-xl shadow-xs"
                >
                  Yes, Delete
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 📱 Mobile & Tablet Due Date Alert Centered Modal (< 768px / md:hidden) */}
      <AnimatePresence>
        {isNotificationDropdownOpen && (
          <div 
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4 md:hidden"
            onClick={() => setIsNotificationDropdownOpen(false)}
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="w-full max-w-sm bg-white rounded-2xl p-4 shadow-2xl max-h-[80vh] overflow-y-auto space-y-3 font-sans" 
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-2 border-b border-slate-100 mb-3">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center">
                    <Bell className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-black text-slate-800">Due Date Alerts</h4>
                    <p className="text-[10px] text-slate-500 font-medium">
                      {overdueMilestonesList.length} pending installment{overdueMilestonesList.length === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                <button 
                  type="button" 
                  onClick={() => setIsNotificationDropdownOpen(false)} 
                  className="text-slate-400 hover:text-slate-600 p-1 text-xs cursor-pointer rounded-lg hover:bg-slate-100 transition"
                >
                  ✕
                </button>
              </div>

              <div className="space-y-2">
                {overdueMilestonesList.length === 0 ? (
                  <div className="text-center py-6 text-slate-400 text-xs">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto mb-1.5" />
                    <span>All milestone payments are up to date! 🎉</span>
                  </div>
                ) : (
                  overdueMilestonesList.map((item, idx) => (
                    <div key={idx} className="p-2.5 bg-rose-50/60 rounded-xl border border-rose-200/70 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-slate-900 text-xs truncate max-w-[170px]">
                          {item.client.name}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-rose-100 text-rose-800">
                          {item.daysOverdue > 0 ? `${item.daysOverdue}d Overdue` : 'Due Today'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-600 font-medium truncate max-w-[170px]">
                          {item.milestone.step_name || item.milestone.title}
                        </span>
                        <span className="font-mono font-black text-rose-900">
                          ₹{(Number(item.milestone.amount) || 0).toLocaleString('en-IN')}
                        </span>
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1 border-t border-rose-100">
                        {item.client.phone && (
                          <a
                            href={`https://wa.me/${item.client.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                              `Hello ${item.client.name}, this is a reminder regarding your pending installment for ${item.milestone.step_name || 'Booking'} of ₹${(item.milestone.amount || 0).toLocaleString('en-IN')}.`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 font-extrabold text-[10px] rounded-lg border border-emerald-200 flex items-center gap-1"
                          >
                            <Send className="w-2.5 h-2.5" /> WhatsApp
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setIsNotificationDropdownOpen(false);
                            handleOpenCompletePaymentModal(item.record, item.milestone);
                          }}
                          className="px-2.5 py-1 bg-emerald-600 text-white font-extrabold text-[10px] rounded-lg shadow-xs hover:bg-emerald-700 flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-2.5 h-2.5" /> Mark Paid
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          INVOICE & QUOTATION MODAL DIALOGS
      ───────────────────────────────────────────────────────────── */}
      <ExcelMigrationModal
        isOpen={isExcelMigrationModalOpen}
        onClose={() => setIsExcelMigrationModalOpen(false)}
        workspaceId={currentWorkspaceId || (typeof window !== 'undefined' ? (sessionStorage.getItem('workspace_id') || '00000000-0000-0000-0000-000000000000') : '00000000-0000-0000-0000-000000000000')}
        onSuccess={async () => {
          await fetchFinanceData();
        }}
      />

      {showInvoiceModal.open && (
        <InvoiceModalDialog
          isOpen={showInvoiceModal.open}
          onClose={() => setShowInvoiceModal({ open: false })}
          client={showInvoiceModal.client || null}
          financeRecord={showInvoiceModal.financeRecord || null}
          defaultQuotationTemplate={defaultQuotationTemplate}
          workspaceId={activeWsId}
          isReadOnly={isReadOnly}
        />
      )}

      {isQuotationModalOpen && quotationModalLead && (
        <LeadQuotationModal
          isOpen={isQuotationModalOpen}
          isReadOnly={isReadOnly}
          onClose={() => {
            setIsQuotationModalOpen(false);
            setQuotationModalLead(null);
            fetchFinanceData();
          }}
          lead={quotationModalLead}
          onFinalSet={async () => {
            await fetchFinanceData();
          }}
        />
      )}

      {/* ─────────────────────────────────────────────────────────────
          DELETE / MOVE TO TRASH CONFIRMATION MODAL
      ───────────────────────────────────────────────────────────── */}
      {recordToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Move to Trash?</h3>
                <p className="text-xs text-slate-500">
                  {recordToDelete.client?.name || 'This client'} finance record will be moved to trash and removed from revenue totals.
                </p>
              </div>
            </div>

            <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200/80 text-xs text-amber-800 space-y-1">
              <div className="flex justify-between font-bold">
                <span>Contract Total:</span>
                <span>₹{(Number(recordToDelete.final_total_amount) || 0).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between font-medium text-amber-700">
                <span>Received:</span>
                <span>₹{(Number(recordToDelete.received_amount) || 0).toLocaleString('en-IN')}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setRecordToDelete(null)}
                disabled={isDeletingRecord}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteRecord}
                disabled={isDeletingRecord}
                className="px-5 py-2 text-xs font-black text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-md transition cursor-pointer flex items-center gap-2"
              >
                {isDeletingRecord ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Moving to Trash...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Yes, Move to Trash</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─────────────────────────────────────────────────────────────
          PERMANENT DELETE FROM TRASH CONFIRMATION MODAL
      ───────────────────────────────────────────────────────────── */}
      {recordToPermanentlyDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl border border-rose-100 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0 border border-rose-200">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Permanently Delete Record?</h3>
                <p className="text-xs text-slate-500">
                  This action cannot be undone.
                </p>
              </div>
            </div>

            <div className="p-3.5 bg-rose-50 rounded-2xl border border-rose-200 text-xs text-rose-900 space-y-2">
              <p className="font-semibold text-rose-800">
                Are you sure you want to permanently delete the finance record for <strong className="font-black text-rose-950">"{recordToPermanentlyDelete.client?.name || 'this client'}"</strong>?
              </p>
              <p className="text-[11px] text-rose-700 leading-relaxed">
                This will permanently erase all associated payments, installments, and trash data from the database. It cannot be recovered.
              </p>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setRecordToPermanentlyDelete(null)}
                disabled={isPermanentlyDeleting}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executePermanentDeleteFinanceRecord}
                disabled={isPermanentlyDeleting}
                className="px-5 py-2 text-xs font-black text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-md transition cursor-pointer flex items-center gap-2"
              >
                {isPermanentlyDeleting ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Permanently Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Yes, Permanently Delete</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}


      {/* Per-Card Point-to-Point Finance History Modal */}
      {historyModalRecord && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs" onClick={() => setHistoryModalRecord(null)}>
          <div className="w-full max-w-2xl bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div>
                <h3 className="text-sm sm:text-base font-black text-slate-900">
                  Finance History — {historyModalRecord.client?.name || 'Client'}
                </h3>
                <p className="text-[11px] text-slate-500 font-medium">
                  Point-to-point audit trail of every payment, pricing, step, date &amp; handler change
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModalRecord(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 sm:p-5 overflow-y-auto space-y-2.5 flex-1">
              {(() => {
                const cardLogs = auditLogs.filter(
                  (l) =>
                    (l.client_id && l.client_id === historyModalRecord.client_id) ||
                    (l.client_name &&
                      historyModalRecord.client?.name &&
                      l.client_name.toLowerCase() === historyModalRecord.client.name.toLowerCase())
                );
                if (cardLogs.length === 0) {
                  return (
                    <div className="py-12 text-center text-xs text-slate-400 font-medium">
                      No history entries recorded for this card yet. Future edits (amounts, dates, status, steps, handler) will appear here automatically.
                    </div>
                  );
                }
                return cardLogs.map((l) => (
                  <div key={l.id} className="p-3 rounded-2xl border border-slate-200/80 bg-slate-50/50 flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                          l.log_type === 'INCOME'
                            ? 'bg-emerald-100 text-emerald-800'
                            : l.log_type === 'EXPENSE'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}>
                          {l.log_type}
                        </span>
                        <span className="text-[11px] font-bold text-slate-600">{l.actor_name || 'Studio Admin'}</span>
                        {l.payment_mode && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-500 font-bold">
                            {l.payment_mode}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-semibold text-slate-800 leading-relaxed">{l.description}</p>
                    </div>
                    <div className="text-right shrink-0">
                      {Number(l.amount || 0) > 0 && (
                        <div className="text-xs font-black font-mono text-slate-900">
                          ₹{Number(l.amount).toLocaleString('en-IN')}
                        </div>
                      )}
                      <div className="text-[10px] text-slate-400 font-medium mt-0.5">
                        {l.created_at ? new Date(l.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                      </div>
                    </div>
                  </div>
                ));
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
