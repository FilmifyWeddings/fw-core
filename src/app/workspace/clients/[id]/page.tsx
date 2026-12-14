'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useParams, useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  User, Phone, Mail, Calendar, DollarSign, Clock, CheckCircle2, 
  AlertTriangle, ExternalLink, Share2, Copy, Check, X, Plus, 
  Trash2, Edit3, MessageSquare, Send, Bell, Film, BookOpen, 
  Camera, Layers, Lock, ShieldCheck, Sparkles, MapPin, Users, Users as UsersIcon,
  FileText, Download, Printer, RefreshCw, Key, MessageCircle, Link2,
  ArrowLeft, CheckSquare, Play, ChevronRight, ChevronLeft, Hash, Crown, Eye, Pencil, CheckCheck,
  Heart, Package, Upload, History, List, LayoutGrid
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getMediaUrl } from '@/lib/r2-storage';
import AiMicButton from '@/components/AiMicButton';
import Searchable3DCreamSelect, { Searchable3DCreamSelectOption } from '@/components/ui/Searchable3DCreamSelect';
import UnifiedTeamAssignDropdown from '@/components/team/UnifiedTeamAssignDropdown';
import { fetchWorkspaceEventTypes, DEFAULT_EVENT_TYPES } from '@/lib/workspace-settings';
import { extractFinanceMembers, isPlaceholderName } from '@/app/workspace/finance/components/HandledByMultiSelect';
import { useWorkspaceData } from '@/context/WorkspaceDataContext';
import { useWorkspace } from '@/lib/context/BhamstraContext';
import type { PostProductionProjectData } from '@/app/workspace/post-production/components/PostProductionCard';
import type { PostProductionDeliverable } from '@/app/workspace/post-production/components/DeliverableCategorySection';
import { logClientAudit } from '@/lib/client-audit';
import { 
  parseClientExtended, serializeClientExtended, sanitizeWhatsappLink, deriveSixDigitPin,
  type ClientExtendedData, type StudioCommentItem 
} from '@/components/clients/client-insider-modal';
import { fetchWorkspaceTeamMembers, isInHouseMember, getGroupedTeamMembers, getMemberInitials, type WorkspaceMemberOption } from '@/lib/team-helpers';
import { ProjectManagerAssignModal } from '@/components/modals/ProjectManagerAssignModal';
import PhoneInputWithCountry from '@/components/ui/PhoneInputWithCountry';
import { extractFinancialsFromQuotation, normalizeSubEventTitle } from '@/lib/quotation-finance-sync';
import type { 
  WorkspaceClient, PostProductionProject, DeliverableItem, ClientFinanceRecord, DeliverableStatus, DeliverableComment, FinanceMilestoneItem
} from '@/types';
import ClientStatusDropdown from '@/app/workspace/clients/components/ClientStatusDropdown';
import { compressMoodboardImage } from '@/lib/compressor';
import { parseQuotationDeliverables, isDemoDeliverables, persistDeliverablesDecoupled, mergeDeliverablesNonDestructive } from '@/lib/services/postProductionSyncService';

const InvoiceModalDialog = dynamic(
  () => import('@/components/finance/invoice-modal-dialog').then((m) => m.InvoiceModalDialog),
  { ssr: false }
);
const ClientFinanceCard = dynamic(() => import('@/app/workspace/finance/components/ClientFinanceCard'), { ssr: false });
const PricingEditModal = dynamic(() => import('@/app/workspace/finance/components/PricingEditModal'), { ssr: false });
const PostProductionCard = dynamic(() => import('@/app/workspace/post-production/components/PostProductionCard'), { ssr: false });
const DeliverableCommentDrawer = dynamic(() => import('@/app/workspace/post-production/components/DeliverableCommentDrawer'), { ssr: false });
const ClientHistoryDrawer = dynamic(() => import('../components/ClientHistoryDrawer'), { ssr: false });
const ClientBookingEventsSection = dynamic(() => import('../components/ClientBookingEventsSection'), { ssr: false });

// Helper to compute initials from client name
function getClientInitials(name: string): string {
  if (!name) return 'CL';
  const clean = name.replace(/&/g, ' ').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// Helper to format due date and time cleanly: 14 Mar '26, 04:30 PM
function formatTaskDueDateTime(dueDate?: string, dueTime?: string): string {
  if (!dueDate) return '';
  try {
    let dateObj: Date;
    if (dueDate.includes('T')) {
      dateObj = new Date(dueDate);
    } else {
      dateObj = new Date(`${dueDate}T00:00:00`);
    }
    if (isNaN(dateObj.getTime())) return dueDate;

    const day = dateObj.toLocaleDateString('en-GB', { day: '2-digit' });
    const month = dateObj.toLocaleDateString('en-GB', { month: 'short' });
    const year = dateObj.toLocaleDateString('en-GB', { year: '2-digit' });
    const formattedDate = `${day} ${month} '${year}`;

    if (dueTime) {
      if (dueTime.includes('AM') || dueTime.includes('PM')) {
        return `${formattedDate}, ${dueTime}`;
      }
      const [hStr, mStr] = dueTime.split(':');
      let hours = parseInt(hStr, 10);
      const minutes = parseInt(mStr || '0', 10);
      if (!isNaN(hours)) {
        const ampm = hours >= 12 ? 'PM' : 'AM';
        hours = hours % 12;
        hours = hours ? hours : 12;
        const strH = hours < 10 ? `0${hours}` : `${hours}`;
        const strM = minutes < 10 ? `0${minutes}` : `${minutes}`;
        return `${formattedDate}, ${strH}:${strM} ${ampm}`;
      }
    } else if (dueDate.includes('T')) {
      const hours = dateObj.getHours();
      const minutes = dateObj.getMinutes();
      if (hours !== 0 || minutes !== 0) {
        const ampm = hours >= 12 ? 'PM' : 'AM';
        const h12 = hours % 12 || 12;
        const strH = h12 < 10 ? `0${h12}` : `${h12}`;
        const strM = minutes < 10 ? `0${minutes}` : `${minutes}`;
        return `${formattedDate}, ${strH}:${strM} ${ampm}`;
      }
    }

    return formattedDate;
  } catch {
    return dueDate;
  }
}

function hydrateClientFromBrowserCache(idOrCode: string, preferredWsId?: string | null): WorkspaceClient | null {
  if (typeof window === 'undefined' || !idOrCode) return null;
  const target = idOrCode.trim();
  const targetLower = target.toLowerCase();

  try {
    const snapRaw = sessionStorage.getItem(`sc_client_snapshot_${target}`);
    if (snapRaw) {
      const snap = JSON.parse(snapRaw);
      if (snap && (snap.id === target || snap.id)) {
        return snap;
      }
    }
  } catch (_) {}

  const candidateKeys: string[] = [];
  if (preferredWsId) candidateKeys.push(`sc_cached_clients_${preferredWsId}`);
  candidateKeys.push('sc_cached_clients');
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('sc_cached_clients_') && !candidateKeys.includes(k)) {
        candidateKeys.push(k);
      }
    }
  } catch (_) {}

  for (const key of candidateKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed: WorkspaceClient[] = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      const match = parsed.find((c) => {
        if (!c) return false;
        if (c.id === target) return true;
        try {
          return parseClientExtended(c).client_code.toLowerCase() === targetLower;
        } catch {
          return false;
        }
      });
      if (match) return match;
    } catch (_) {}
  }
  return null;
}

function syncClientBrowserCache(updated: WorkspaceClient, preferredWsId?: string | null): void {
  if (typeof window === 'undefined' || !updated?.id) return;
  try {
    sessionStorage.setItem(`sc_client_snapshot_${updated.id}`, JSON.stringify(updated));
    const code = parseClientExtended(updated).client_code;
    if (code) {
      sessionStorage.setItem(`sc_client_snapshot_${code}`, JSON.stringify(updated));
    }
  } catch (_) {}

  const keys = new Set<string>(['sc_cached_clients']);
  const ws = preferredWsId || updated.workspace_id || (updated as any).user_id;
  if (ws) keys.add(`sc_cached_clients_${ws}`);
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('sc_cached_clients_')) keys.add(k);
    }
  } catch (_) {}

  for (const key of keys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      let changed = false;
      const next = parsed.map((c: any) => {
        if (c?.id === updated.id) {
          changed = true;
          return { ...c, ...updated };
        }
        return c;
      });
      if (changed) {
        localStorage.setItem(key, JSON.stringify(next));
      }
    } catch (_) {}
  }
}

interface ClientSubModuleBundle {
  clientId?: string;
  quotationDocs?: any[];
  moodboards?: any[];
  fwProject?: any;
  crewRoles?: any[];
  postProductionProject?: any;
  financeRecord?: any;
  tasks?: any[];
  updatedAt?: number;
}

function hydrateClientBundleFromBrowserCache(idOrCode: string): ClientSubModuleBundle | null {
  if (typeof window === 'undefined' || !idOrCode) return null;
  const target = idOrCode.trim();
  try {
    const raw = sessionStorage.getItem(`sc_client_bundle_${target}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function syncClientBundleBrowserCache(
  keys: Array<string | null | undefined>,
  patch: Partial<ClientSubModuleBundle>
): void {
  if (typeof window === 'undefined') return;
  const uniqueKeys = Array.from(new Set(keys.map((k) => (k || '').trim()).filter(Boolean)));
  if (uniqueKeys.length === 0) return;

  for (const key of uniqueKeys) {
    try {
      const storageKey = `sc_client_bundle_${key}`;
      const existingRaw = sessionStorage.getItem(storageKey);
      const existing = existingRaw ? JSON.parse(existingRaw) : {};
      const next: ClientSubModuleBundle = {
        ...existing,
        ...patch,
        updatedAt: Date.now(),
      };
      sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch (_) {}
  }
}

interface TabErrorBoundaryProps {
  children: React.ReactNode;
  moduleName: string;
}

interface TabErrorBoundaryState {
  hasError: boolean;
  error: any;
}

class TabErrorBoundary extends React.Component<TabErrorBoundaryProps, TabErrorBoundaryState> {
  constructor(props: TabErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }
  componentDidCatch(error: any, errorInfo: any) {
    console.error(`[TabErrorBoundary] Error in ${this.props.moduleName}:`, error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-8 bg-[#FFFDF9] rounded-3xl border border-amber-200 text-center space-y-4 max-w-lg mx-auto shadow-xs my-6">
          <div className="w-12 h-12 bg-amber-100 text-amber-800 rounded-2xl flex items-center justify-center mx-auto">
            <Film className="w-6 h-6 text-amber-600" />
          </div>
          <div>
            <h4 className="text-sm font-black text-slate-900">{this.props.moduleName} Notice</h4>
            <p className="text-xs text-slate-500 mt-1">
              {this.state.error?.message || 'Deliverables data was temporarily unavailable.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, error: null })}
            className="px-4 py-2 bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-xs rounded-xl shadow-xs transition cursor-pointer"
          >
            Retry Loading
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface QuotationVersionItem {
  id?: string;
  template_id: string;
  lead_id?: string;
  version: number;
  version_label?: string;
  title: string;
  is_final?: boolean;
  updated_at: string;
  created_at: string;
  public_token?: string;
  total_amount?: number;
  financials?: {
    total_amount?: number;
  };
  content_json?: any;
}

export default function ClientWorkspaceDetailPage() {
  const params = useParams();
  const router = useRouter();
  const clientIdOrCode = (params?.id as string) || '';

  const [isMounted, setIsMounted] = useState(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [client, setClient] = useState<WorkspaceClient | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [teamMembers, setTeamMembers] = useState<WorkspaceMemberOption[]>([]);

  const { workspaceMembers } = useWorkspaceData();
  const { userName, isOwner, userEmail, userId, permissions, activeWorkspace, workspaceId: currentWsId } = useWorkspace();

  // Client Directory RBAC & Sub-Module Visibility
  const clientsAccess = isOwner ? 'ALL_MANAGE' : (permissions?.clients_access || (activeWorkspace?.permissions as any)?.clients_access || 'NONE');
  const isReadOnly = !isOwner && (clientsAccess === 'ASSIGNED_VIEW' || clientsAccess === 'ALL_VIEW');
  const isAssignedOnly = !isOwner && (clientsAccess === 'ASSIGNED_VIEW' || clientsAccess === 'ASSIGNED_EDIT');
  const rawModules = permissions?.client_modules_access || (activeWorkspace?.permissions as any)?.client_modules_access;
  const allowedModules = useMemo(() => {
    if (isOwner) {
      return ['overview', 'quotations', 'events', 'moodboard', 'tasks', 'post_production', 'finance'];
    }
    let list: any = rawModules;
    if (typeof list === 'string') {
      try { list = JSON.parse(list); } catch (_) {}
    }
    if (Array.isArray(list)) {
      return list;
    }
    return ['overview', 'quotations', 'events', 'moodboard', 'tasks', 'post_production', 'finance'];
  }, [isOwner, rawModules]);

  // Client Audit History Drawer State
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);

  // Active Tab
  const [activeTab, setActiveTab] = useState<'overview' | 'quotations' | 'events' | 'post_production' | 'finance' | 'moodboard' | 'tasks'>('overview');

  // Permitted Visible Tabs
  const visibleTabs = useMemo(() => {
    const allTabs = [
      { id: 'overview', label: 'Overview & Profile', icon: User },
      { id: 'quotations', label: 'Quotations & Versions', icon: FileText },
      { id: 'events', label: 'Events & Bookings', icon: Calendar },
      { id: 'moodboard', label: 'Mood Board', icon: Sparkles },
      { id: 'tasks', label: 'Tasks', icon: CheckSquare },
      { id: 'post_production', label: 'Post-Production', icon: Film },
      { id: 'finance', label: 'Finance & Invoices', icon: DollarSign },
    ];
    return allTabs.filter(tab => allowedModules.includes(tab.id));
  }, [allowedModules]);

  // Ensure activeTab is always within permitted tabs
  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id as any);
    }
  }, [visibleTabs, activeTab]);


  // ── Tab: Tasks State (Default List View) ──
  const [clientTasks, setClientTasks] = useState<any[]>([]);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [isSyncingPipeline, setIsSyncingPipeline] = useState(false);
  const [taskFilter, setTaskFilter] = useState<'all' | 'pending' | 'completed' | 'overdue'>('all');
  const [taskViewMode, setTaskViewMode] = useState<'list' | 'card'>('list');
  const [editingTask, setEditingTask] = useState<any | null>(null);
  const [copiedMbId, setCopiedMbId] = useState<string | null>(null);
  const [showClientTaskModal, setShowClientTaskModal] = useState(false);
  const [newClientTaskTitle, setNewClientTaskTitle] = useState('');
  const [newClientTaskCategory, setNewClientTaskCategory] = useState('POST_PRODUCTION');
  const [newClientTaskPriority, setNewClientTaskPriority] = useState('medium');
  const [newClientTaskDueDate, setNewClientTaskDueDate] = useState('');
  const [newClientTaskDueTime, setNewClientTaskDueTime] = useState('');
  const [newClientTaskAssignee, setNewClientTaskAssignee] = useState('');
  const [newClientTaskDesc, setNewClientTaskDesc] = useState('');
  const [isSubmittingTask, setIsSubmittingTask] = useState(false);
  const [customTaskCategories, setCustomTaskCategories] = useState<string[]>([]);
  const [isAddingCustomCategory, setIsAddingCustomCategory] = useState(false);
  const [newCustomCategoryName, setNewCustomCategoryName] = useState('');

  // Overview: Salesperson ("Booked By") & PM Assign Modal state
  const [salespersonId, setSalespersonId] = useState<string>('');
  const [salespersonName, setSalespersonName] = useState<string>('');
  const [showPmAssignModal, setShowPmAssignModal] = useState<boolean>(false);

  const formatDateTime = (dateStr?: string | null) => {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch (_) {
      return String(dateStr);
    }
  };

  // Extended fields state
  const [extended, setExtended] = useState<ClientExtendedData>({
    client_code: '',
    whatsapp_group_link: '',
    whatsapp_group_id: '',
    portal_token: '',
    portal_pin: '',
    portal_enabled: true,
    events: [],
    plain_notes: ''
  });

  // Profile Edit & PM fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [eventType, setEventType] = useState('Wedding');
  const [eventDate, setEventDate] = useState('');
  const [status, setStatus] = useState<'active' | 'completed' | 'archived'>('active');
  const [projectManagerId, setProjectManagerId] = useState('');
  const [projectManagerName, setProjectManagerName] = useState('');
  const [projectManagerEmail, setProjectManagerEmail] = useState('');
  const [projectManagerPhone, setProjectManagerPhone] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [isEditingPin, setIsEditingPin] = useState(false);
  const [isEditingSharePin, setIsEditingSharePin] = useState(false);
  const [draftPortalPin, setDraftPortalPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [pinSavedNotice, setPinSavedNotice] = useState<string | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Tab 2: Quotations & Versions (Synced with Leads CRM)
  const [quotationDocs, setQuotationDocs] = useState<QuotationVersionItem[]>([]);
  const [loadingQuotes, setLoadingQuotes] = useState(false);
  const [quotesResolved, setQuotesResolved] = useState(false);
  const [settingFinalId, setSettingFinalId] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState<string | null>(null);
  const [generatingLink, setGeneratingLink] = useState<string | null>(null);
  const quotesCheckedClientIdRef = useRef<string | null>(null);
  const inFlightFullFetchRef = useRef<Promise<void> | null>(null);
  const inFlightQuotesFetchRef = useRef<Promise<void> | null>(null);
  const suppressNextGlobalSyncRef = useRef<boolean>(false);

  // Tab 3: Events & Bookings (Synced with fw_projects / fw_sub_events / fw_assignments)
  const [fwProject, setFwProject] = useState<any>(null);
  const [crewRoles, setCrewRoles] = useState<any[]>([]);

  // Tab 4: Post-Production
  const [postProductionProject, setPostProductionProject] = useState<PostProductionProject | null>(null);
  const [loadingPostProd, setLoadingPostProd] = useState(false);

  // Tab 5: Finance & Milestones
  const [financeRecord, setFinanceRecord] = useState<ClientFinanceRecord | null>(null);
  const [loadingFinance, setLoadingFinance] = useState(false);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showPricingEditModal, setShowPricingEditModal] = useState<{
    open: boolean;
    record: ClientFinanceRecord | null;
  }>({ open: false, record: null });
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('UPI');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().split('T')[0]);

  // Complete Payment Modal State (Ported from Finance with Partial Rollover)
  const [showCompletePaymentModal, setShowCompletePaymentModal] = useState<{
    open: boolean;
    recordId: string;
    clientName: string;
    milestone: FinanceMilestoneItem | null;
  }>({
    open: false,
    recordId: '',
    clientName: '',
    milestone: null
  });
  const [completePaymentFormData, setCompletePaymentFormData] = useState({
    amount: '',
    payment_date: new Date().toISOString().split('T')[0],
    payment_mode: 'UPI',
    reference_id: '',
    status: 'completed' as 'completed' | 'pending',
    notes: ''
  });

  // ── Dynamic 3D Settings Event Types ──
  const [eventTypes, setEventTypes] = useState<string[]>(DEFAULT_EVENT_TYPES.map(e => e.name));

  // ── Studio Notes & Timeline Comments ──
  const [newCommentText, setNewCommentText] = useState('');
  const [isAddingComment, setIsAddingComment] = useState(false);

  // ── Tab 4: Post-Production Active Segment & Drawer ──
  const [activePostProdSegment, setActivePostProdSegment] = useState<string>('All');
  const [activeDrawerDeliverable, setActiveDrawerDeliverable] = useState<PostProductionDeliverable | null>(null);
  const [drawerInitialTab, setDrawerInitialTab] = useState<'comments' | 'links'>('comments');

  // ── Tab 5: Finance Accordion State ──
  const [isFinanceExpanded, setIsFinanceExpanded] = useState<boolean>(true);

  // ── Team Members Grouped for Project Manager Selection (In-House & Freelancers) ──
  const { inHouse: inHouseMembers, freelancers: freelancerMembers, allDeduped: allDedupedMembers } = useMemo(() => {
    return getGroupedTeamMembers(teamMembers);
  }, [teamMembers]);

  const inHouseTeamMembers = inHouseMembers;

  const pmOptions: Searchable3DCreamSelectOption[] = useMemo(() => {
    const opts: Searchable3DCreamSelectOption[] = [
      {
        value: '',
        label: 'Unassigned (No PM)',
        badge: 'NONE',
        badgeClassName: 'bg-stone-100 text-stone-500',
      }
    ];

    inHouseMembers.forEach(m => {
      opts.push({
        value: m.id,
        label: m.name,
        roleTag: m.role || 'In-House Team',
        badge: 'IN-HOUSE',
        badgeClassName: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
        initials: (m.name || 'TM').slice(0, 2).toUpperCase(),
        subLabel: m.role || 'In-House Team'
      });
    });

    freelancerMembers.forEach(m => {
      opts.push({
        value: m.id,
        label: m.name,
        roleTag: m.role || 'Freelancer',
        badge: 'FREELANCER',
        badgeClassName: 'bg-amber-50 text-amber-700 border border-amber-200',
        initials: (m.name || 'FL').slice(0, 2).toUpperCase(),
        subLabel: m.role || 'Freelancer / External'
      });
    });

    return opts;
  }, [inHouseMembers, freelancerMembers]);

  // ── Robust PM Option Resolver to ensure dropdown highlights the correct person ──
  const resolvedPmValue = useMemo(() => {
    // 1. Direct match by projectManagerId
    if (projectManagerId && pmOptions.some(opt => opt.value === projectManagerId)) {
      return projectManagerId;
    }
    // 2. Match by projectManagerName or extended.project_manager_name
    const nameToMatch = (projectManagerName || extended.project_manager_name || '').toLowerCase().trim();
    if (nameToMatch) {
      const matchedOpt = pmOptions.find(opt => opt.value !== '' && opt.label.toLowerCase().trim() === nameToMatch);
      if (matchedOpt) {
        return matchedOpt.value;
      }
    }
    // 3. Match extended.project_manager_id
    if (extended.project_manager_id && pmOptions.some(opt => opt.value === extended.project_manager_id)) {
      return extended.project_manager_id;
    }
    return '';
  }, [projectManagerId, projectManagerName, extended.project_manager_name, extended.project_manager_id, pmOptions]);

  // 👥 Filter Studio Owner + team members with Finance Access strictly matching finance page
  const financeTeamMembers = useMemo(() => {
    const baseSource = workspaceMembers && workspaceMembers.length > 0 ? workspaceMembers : teamMembers;
    const members = extractFinanceMembers(
      baseSource,
      userName,
      userEmail,
      isOwner,
      client?.workspace_id || currentWsId
    ).map(m => {
      const tm = teamMembers.find(
        (t: any) =>
          (m.id && t.id === m.id) ||
          (m.email && t.email && m.email.toLowerCase().trim() === t.email.toLowerCase().trim()) ||
          (m.name && t.name && m.name.toLowerCase().trim() === t.name.toLowerCase().trim())
      ) as any;
      if (!tm) return m;
      const pType = String(tm.primary_type || tm.member_type || tm.type || '').toUpperCase().trim();
      const typesArr = Array.isArray(tm.member_types) ? tm.member_types.map((x: any) => String(x).toUpperCase().trim()) : [];
      const isVendor = pType.includes('VENDOR') || pType.includes('PARTNER') || pType.includes('LAB') || typesArr.some((x: string) => x.includes('VENDOR') || x.includes('PARTNER') || x.includes('LAB'));
      const isFreelancer = !isVendor && (pType === 'FREELANCER' || typesArr.includes('FREELANCER'));
      return {
        ...m,
        avatar_url: m.avatar_url || tm.avatar_url || undefined,
        primary_role: m.primary_role && m.primary_role !== 'Team Member' ? m.primary_role : (tm.primary_role || tm.role || m.primary_role),
        member_type: m.isOwner ? 'IN_HOUSE' : (isVendor ? 'VENDOR' : isFreelancer ? 'FREELANCER' : (m.member_type || 'IN_HOUSE')),
      } as any;
    });

    teamMembers.forEach((tm: any) => {
      if (tm.name && !isPlaceholderName(tm.name) && !members.some(m => m.name.toLowerCase().trim() === tm.name.toLowerCase().trim())) {
        const pType = String(tm.primary_type || tm.member_type || tm.type || '').toUpperCase().trim();
        const typesArr = Array.isArray(tm.member_types) ? tm.member_types.map((x: any) => String(x).toUpperCase().trim()) : [];
        const isVendor = pType.includes('VENDOR') || pType.includes('PARTNER') || pType.includes('LAB') || typesArr.some((x: string) => x.includes('VENDOR') || x.includes('PARTNER') || x.includes('LAB'));
        const isFreelancer = !isVendor && (pType === 'FREELANCER' || typesArr.includes('FREELANCER'));
        members.push({
          id: tm.id,
          name: tm.name.trim(),
          email: tm.email,
          role: tm.role || 'member',
          primary_role: tm.primary_role || tm.role || 'Team Member',
          avatar_url: tm.avatar_url || undefined,
          member_type: isVendor ? 'VENDOR' : isFreelancer ? 'FREELANCER' : 'IN_HOUSE',
        });
      }
    });
    return members;
  }, [workspaceMembers, teamMembers, userName, userEmail, isOwner, client?.workspace_id, currentWsId]);

  // ── Event Types 3D Options ──
  const eventTypeOptions: Searchable3DCreamSelectOption[] = useMemo(() => {
    const combined = Array.from(new Set([
      ...(eventType ? [eventType] : []),
      ...eventTypes
    ])).filter(Boolean);

    return combined.map(t => ({
      value: t,
      label: t,
      icon: <Sparkles className="w-3.5 h-3.5 text-amber-600" />
    }));
  }, [eventTypes, eventType]);

  // ── Synced Final Quotation Doc ──
  const finalQuotationDoc = useMemo(() => {
    return quotationDocs.find(q => q.is_final) || null;
  }, [quotationDocs]);

  // ── Synced Multi-Day Events from Quotation / Extended ──
  const displayedEvents = useMemo(() => {
    const expandReqsToRoles = (reqs: any): string[] => {
      if (!Array.isArray(reqs)) return [];
      const out: string[] = [];
      reqs.forEach((req: any) => {
        if (!req) return;
        if (typeof req === 'string') {
          req.split(/[,+\n]/).map((s) => s.trim()).filter(Boolean).forEach((s) => out.push(s));
          return;
        }
        const rName = String(req.name || req.role || '').trim();
        if (!rName) return;
        const qty = Math.max(1, Number(req.qty ?? req.quantity ?? req.count ?? 1) || 1);
        if (rName.includes(',') && qty === 1) {
          rName.split(/[,+\n]/).map((s) => s.trim()).filter(Boolean).forEach((s) => out.push(s));
        } else {
          for (let i = 0; i < qty; i++) out.push(rName);
        }
      });
      return out;
    };

    const quoteEvents: any[] = [];

    // 1. Check functionsPage items
    const quoteItems = finalQuotationDoc?.content_json?.functionsPage?.items;
    if (Array.isArray(quoteItems) && quoteItems.length > 0) {
      quoteItems.forEach((item: any, idx: number) => {
        const reqs = Array.isArray(item.requirements) ? item.requirements : [];
        quoteEvents.push({
          id: item.id || `quote_event_${idx}`,
          name: normalizeSubEventTitle(item.name || `Ceremony ${idx + 1}`),
          date: item.date || 'Date TBD',
          time_start: item.startTime || '',
          time_end: item.endTime || '',
          duration: item.durationSlot || '',
          venue: item.location || '',
          requirements: reqs,
          roles: expandReqsToRoles(reqs),
          notes: item.notes || '',
          source: 'quotation' as const,
        });
      });
    }

    // 2. Check shootDetails (Pre-Wedding Shoot)
    const shoot = finalQuotationDoc?.content_json?.shootDetails;
    if (shoot && shoot.enabled !== false && shoot.visible !== false && (shoot.heading || shoot.daysText || shoot.location || shoot.crewText)) {
      const shootTitle = normalizeSubEventTitle(shoot.heading || 'Pre-Wedding Shoot');
      const alreadyHasShoot = quoteEvents.some(e => e.name.toLowerCase() === shootTitle.toLowerCase());
      if (!alreadyHasShoot) {
        const shootReqs = shoot.crewText ? [{ name: shoot.crewText, qty: 1 }] : [];
        quoteEvents.unshift({
          id: 'quote_shootDetails',
          name: shootTitle,
          date: shoot.date || shoot.eventDate || shoot.shootDate || 'Date TBD',
          time_start: '09:00 AM',
          time_end: '06:00 PM',
          duration: shoot.daysText || '1 Day Shoot',
          venue: shoot.location || shoot.venue || '',
          requirements: shootReqs,
          roles: shoot.crewText ? String(shoot.crewText).split(/[,+\n]/).map((s: string) => s.trim()).filter(Boolean) : [],
          notes: shoot.notes || shoot.description || '',
          source: 'quotation' as const,
        });
      }
    }

    if (quoteEvents.length > 0) {
      return quoteEvents;
    }

    return (extended.events || []).map((e: any) => ({
      id: e.id,
      name: normalizeSubEventTitle(e.name),
      date: e.date || 'Date TBD',
      time_start: e.time_start,
      time_end: e.time_end,
      duration: '',
      venue: [e.venue, e.city].filter(Boolean).join(', '),
      requirements: e.assigned_crew ? [{ name: e.assigned_crew, qty: 1 }] : [],
      roles: e.assigned_crew ? String(e.assigned_crew).split(/[,+\n]/).map((s: string) => s.trim()).filter(Boolean) : [],
      notes: '',
      source: 'manual' as const,
    }));
  }, [finalQuotationDoc, extended.events]);

  // ── Effective ClientFinanceRecord for ClientFinanceCard (100% Master Copy) ──
  const effectiveFinanceRecord: ClientFinanceRecord = useMemo(() => {
    const existing = (financeRecord || {}) as any;
    const quoteFinancials = finalQuotationDoc?.content_json ? extractFinancialsFromQuotation(finalQuotationDoc.content_json, client?.event_date || eventDate) : null;
    const hasFinalQuote = Boolean(finalQuotationDoc && quoteFinancials && quoteFinancials.final_total_amount > 0);

    // When final quotation is selected, quotation is the SINGLE SOURCE OF TRUTH for pricing breakdown!
    const rawBase = hasFinalQuote
      ? (quoteFinancials!.base_package_price || quoteFinancials!.subtotal_amount)
      : (Number(existing.base_package_price) > 0 ? Math.max(0, Math.round(Number(existing.base_package_price))) : 0);
    const discount = hasFinalQuote
      ? (quoteFinancials!.discount_amount || 0)
      : (Number(existing.discount_amount) > 0 ? Math.max(0, Math.round(Number(existing.discount_amount))) : 0);
    const accommodation = hasFinalQuote
      ? (quoteFinancials!.accommodation_charges || 0)
      : (Number(existing.accommodation_charges) > 0 ? Math.max(0, Math.round(Number(existing.accommodation_charges))) : 0);
    const travel = hasFinalQuote
      ? (quoteFinancials!.travel_charges || 0)
      : (Number(existing.travel_charges) > 0 ? Math.max(0, Math.round(Number(existing.travel_charges))) : 0);
    const additional = hasFinalQuote
      ? (quoteFinancials!.additional_charges || 0)
      : (Number(existing.additional_charges) > 0 ? Math.max(0, Math.round(Number(existing.additional_charges))) : 0);
    const subtotal = Math.max(0, rawBase - discount + accommodation + travel + additional);
    const gstRate = hasFinalQuote
      ? (quoteFinancials!.gst_rate || 0)
      : (Number(existing.gst_rate) > 0 ? Number(existing.gst_rate) : 0);
    const gstAmount = Math.round((subtotal * gstRate) / 100);
    const finalTotal = hasFinalQuote
      ? quoteFinancials!.final_total_amount
      : (Number(existing.final_total_amount) > 0 ? Number(existing.final_total_amount) : (subtotal + gstAmount));

    // When final quotation is selected, quotation is the SINGLE SOURCE OF TRUTH for milestones (all steps: paid + pending)!
    let mergedMilestones: FinanceMilestoneItem[] = [];
    if (hasFinalQuote && Array.isArray(quoteFinancials?.milestones) && quoteFinancials.milestones.length > 0) {
      const existingCompletedMap = new Map<string, any>();
      if (Array.isArray(existing.milestones)) {
        existing.milestones.forEach((m: any, idx: number) => {
          if (m.status === 'completed' || m.status === 'paid') {
            const keyName = String(m.step_name || m.title || '').trim().toLowerCase();
            if (keyName) existingCompletedMap.set(keyName, m);
            existingCompletedMap.set(`idx_${idx}`, m);
          }
        });
      }

      mergedMilestones = quoteFinancials.milestones.map((qm, idx) => {
        const qKey = String(qm.step_name || qm.title || '').trim().toLowerCase();
        const existingDone = existingCompletedMap.get(qKey) || existingCompletedMap.get(`idx_${idx}`);
        if (existingDone) {
          return {
            ...qm,
            status: 'completed' as const,
            paid_date: existingDone.paid_date || qm.paid_date || new Date().toISOString().split('T')[0],
            payment_mode: existingDone.payment_mode || qm.payment_mode || 'UPI'
          };
        }
        return qm;
      });
    } else if (Array.isArray(existing.milestones) && existing.milestones.length > 0) {
      mergedMilestones = existing.milestones;
    }

    const calculatedCompletedTotal = mergedMilestones
      .filter(m => m.status === 'completed')
      .reduce((sum, m) => sum + (Number(m.amount) || 0), 0);
    const received = Math.max(0, Math.round(
      calculatedCompletedTotal > 0
        ? calculatedCompletedTotal
        : (Number(existing.received_amount) || Number(client?.paid_amount) || (hasFinalQuote ? quoteFinancials!.received_amount : 0) || 0)
    ));
    const pending = Math.max(0, finalTotal - received);

    // Resolve handled_by matching finance page rules (never placeholder defaults like 'Studio PM'!)
    const resolvedHandledBy = (() => {
      let h = (client as any)?.handled_by || (existing as any)?.handled_by;
      if (!h && (existing as any)?.custom_data?.handled_by) h = (existing as any).custom_data.handled_by;
      if (!h && (client as any)?.custom_data?.handled_by) h = (client as any).custom_data.handled_by;
      if (!h && client?.notes && typeof client.notes === 'string') {
        const match = client.notes.match(/handled_by:\s*([^\n\r,]+)/i);
        if (match && match[1]) h = match[1].trim();
      }
      if (!h && projectManagerName && !isPlaceholderName(projectManagerName)) {
        h = projectManagerName;
      }
      return (h && !isPlaceholderName(h)) ? h : 'Unassigned';
    })();

    return {
      ...existing,
      id: existing.id || `fin_${client?.id || 'temp'}`,
      client_id: client?.id || '',
      workspace_id: client?.workspace_id || '',
      client: {
        id: client?.id,
        name: client?.name || name,
        event_type: client?.event_type || eventType,
        event_date: client?.event_date || eventDate,
        handled_by: resolvedHandledBy,
        phone: client?.phone || phone,
        email: client?.email || email
      } as any,
      has_final_quotation: Boolean(finalQuotationDoc || existing.has_final_quotation),
      final_quotation_version: finalQuotationDoc?.version || existing.final_quotation_version,
      final_quotation_id: finalQuotationDoc?.template_id || existing.final_quotation_id,
      available_quotations: quotationDocs,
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
      payment_status: (!Boolean(finalQuotationDoc || existing.has_final_quotation) && finalTotal === 0 && received === 0) ? 'unsettled' : (existing.payment_status || (received >= finalTotal && finalTotal > 0 ? 'paid' : received > 0 ? 'partially_paid' : 'pending')),
      milestones: mergedMilestones,
      created_at: existing.created_at || client?.created_at || new Date().toISOString(),
      updated_at: existing.updated_at || new Date().toISOString()
    } as any;
  }, [financeRecord, client, projectManagerName, name, eventType, eventDate, phone, email, finalQuotationDoc, quotationDocs]);

  // ── Effective PostProductionProjectData for PostProductionCard ──
  const postProdProjectData: PostProductionProjectData = useMemo(() => {
    let clientDelivs: any[] = Array.isArray(postProductionProject?.deliverables) ? (postProductionProject.deliverables as any[]) : [];
    if (finalQuotationDoc) {
      const parsed = parseQuotationDeliverables(finalQuotationDoc);
      if (parsed.deliverables.length > 0) {
        if (clientDelivs.length === 0 || isDemoDeliverables(clientDelivs)) {
          clientDelivs = parsed.deliverables;
        } else {
          const deletedTitles = (postProductionProject as any)?.disabled_categories?.__deleted_titles__ || [];
          const { merged } = mergeDeliverablesNonDestructive(clientDelivs, parsed.deliverables, deletedTitles);
          clientDelivs = merged;
        }
      }
    }
    const normalizedDelivs = (clientDelivs || []).filter(Boolean).map((d: any) => ({
      ...d,
      segment: d.segment ? String(d.segment).trim() : 'Wedding',
      category: d.category ? (String(d.category).trim().charAt(0).toUpperCase() + String(d.category).trim().slice(1)) : 'Photos',
      title: d.title || d.name || 'Deliverable',
      specs: d.specs || d.count || '',
      status: d.status || 'Upcoming'
    }));

    const segmentsSet = new Set<string>();
    if (Array.isArray((postProductionProject as any)?.enabled_segments)) {
      (postProductionProject as any).enabled_segments.forEach((s: string) => {
        if (s) segmentsSet.add(String(s).trim());
      });
    }
    if (finalQuotationDoc) {
      const parsed = parseQuotationDeliverables(finalQuotationDoc);
      parsed.enabledSegments?.forEach((s: string) => {
        if (s) segmentsSet.add(String(s).trim());
      });
    }
    if (segmentsSet.size === 0) segmentsSet.add('Wedding');
    normalizedDelivs.forEach(d => {
      if (d.segment) segmentsSet.add(d.segment);
    });

    const exactTid = finalQuotationDoc?.template_id ? encodeURIComponent(finalQuotationDoc.template_id) : '';
    const finalViewUrl = exactTid
      ? `/workspace/quotations/builder/templet/${exactTid}?preview=public&token=${exactTid}&internal=true`
      : finalQuotationDoc?.id
      ? `/p/quotation/${finalQuotationDoc.public_token || finalQuotationDoc.id}?internal=true`
      : null;

    const resolvedSpName =
      salespersonName ||
      (financeRecord as any)?.handled_by ||
      (client as any)?.handled_by ||
      null;

    return {
      id: postProductionProject?.id || `pp_${client?.id || 'temp'}`,
      project_id: (postProductionProject as any)?.project_id,
      workspace_id: client?.workspace_id,
      client_id: client?.id || '',
      client_name: client?.name || name || 'Client',
      couple_names: client?.name || name,
      event_date: client?.event_date || eventDate,
      event_type: client?.event_type || eventType,
      project_manager_id: projectManagerId || null,
      project_manager_name: projectManagerName || null,
      salesperson_id: salespersonId || null,
      salesperson_name: resolvedSpName,
      overall_status: (postProductionProject?.overall_status as any) || 'active',
      deliverables: normalizedDelivs,
      quotation_id: finalQuotationDoc?.template_id || finalQuotationDoc?.id || null,
      quotation_title:
        finalQuotationDoc?.title ||
        finalQuotationDoc?.content_json?.meta?.project_name ||
        finalQuotationDoc?.template_id ||
        null,
      quotation_version: finalQuotationDoc?.lead_version || finalQuotationDoc?.version || null,
      quotation_view_url: finalViewUrl,
      enabled_segments: Array.from(segmentsSet),
      disabled_categories: (postProductionProject as any)?.disabled_categories || {}
    };
  }, [client, postProductionProject, projectManagerId, projectManagerName, salespersonId, salespersonName, financeRecord, finalQuotationDoc, name, eventDate, eventType]);

  // ── Instant 1-Click Header PM Assignment ──
  const handleQuickAssignPM = async (newPmId: string) => {
    const m = teamMembers.find(mem => mem.id === newPmId);
    const pmN = m?.name || '';
    const pmE = m?.email || '';
    const pmP = m?.phone || '';

    setProjectManagerId(newPmId || '');
    setProjectManagerName(pmN);
    setProjectManagerEmail(pmE);
    setProjectManagerPhone(pmP);

    if (client) {
      const updatedExtended: ClientExtendedData = {
        ...extended,
        project_manager_id: newPmId || undefined,
        project_manager_name: pmN || undefined,
        project_manager_email: pmE || undefined,
        project_manager_phone: pmP || undefined,
      };
      setExtended(updatedExtended);

      const serializedNotes = serializeClientExtended(updatedExtended);

      const nextClientSnapshot: WorkspaceClient = {
        ...client,
        project_manager_id: newPmId || null,
        project_manager_name: pmN || null,
        project_manager_email: pmE || null,
        project_manager_phone: pmP || null,
        handled_by: pmN || null,
        notes: serializedNotes
      } as WorkspaceClient;

      // Keep local client state in sync
      setClient(prev => prev ? {
        ...prev,
        project_manager_id: newPmId || null,
        project_manager_name: pmN || null,
        project_manager_email: pmE || null,
        project_manager_phone: pmP || null,
        handled_by: pmN || null,
        notes: serializedNotes
      } : prev);

      // 1. Immediately update workspace-scoped caches + sessionStorage so directory & reload update in 0 ms!
      if (typeof window !== 'undefined') {
        try {
          syncClientBrowserCache(nextClientSnapshot, activeWorkspace?.workspaceId || currentWsId);
          localStorage.setItem('sc_booking_sync_event', Date.now().toString());
        } catch (_) {}

        // Dispatch ALL sync events across tabs and modules
        window.dispatchEvent(new CustomEvent('client_updated', { detail: { clientId: client.id, pmId: newPmId || null, pmName: pmN || null } }));
        window.dispatchEvent(new CustomEvent('workspace_client_updated', { detail: { clientId: client.id, pmId: newPmId || null, pmName: pmN || null } }));
        window.dispatchEvent(new CustomEvent('post_production_updated', { detail: { clientId: client.id, pmId: newPmId || null, pmName: pmN || null } }));
        window.dispatchEvent(new CustomEvent('team_events_updated', { detail: { clientId: client.id, pmId: newPmId || null, pmName: pmN || null } }));
      }

      // 2. Call /api/workspace/sync-card to persist across DB (workspace_clients, fw_projects, modules)
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const workspaceId = session?.user?.id || client.workspace_id || currentWsId;

        const res = await fetch('/api/workspace/sync-card', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'assign_pm',
            clientId: client.id,
            projectId: (client as any).project_id || client.id,
            leadId: (client as any).lead_id,
            clientName: client.name,
            pmId: newPmId || null,
            pmName: pmN || null,
            pmEmail: pmE || null,
            pmPhone: pmP || null,
            modules: {
              all: true,
              clientDirectory: true,
              bookingsEvents: true,
              postProduction: true
            },
            workspaceId
          })
        });

        const syncJson = await res.json();
        if (!syncJson.success) {
          throw new Error(syncJson.error || 'Server sync failed');
        }
      } catch (syncErr) {
        console.warn('[handleQuickAssignPM] sync-card notice, running direct update:', syncErr);
        try {
          await supabase
            .from('workspace_clients')
            .update({
              project_manager_id: newPmId || null,
              project_manager_name: pmN || null,
              project_manager_email: pmE || null,
              project_manager_phone: pmP || null,
              handled_by: pmN || null,
              notes: serializedNotes,
              updated_at: new Date().toISOString()
            })
            .eq('id', client.id);
        } catch (dbErr) {
          console.error('[handleQuickAssignPM] direct DB update error:', dbErr);
        }
      }

      logClientAudit({
        clientId: client.id,
        workspaceId: currentWsId,
        actorName: userName || userEmail || 'Studio Member',
        actorEmail: userEmail,
        module: 'overview',
        actionType: 'ASSIGN',
        title: pmN ? `Project Manager assigned: ${pmN}` : 'Project Manager removed',
        description: pmN ? `Assigned Project Manager ${pmN} (${pmE || 'no email'}) to manage client deliverables and shoot events.` : 'Unassigned Project Manager from client.',
        oldValue: projectManagerName || 'None',
        newValue: pmN || 'None'
      });
    }
  };

  // ── Timeline Studio Notes Handlers ──
  const handleAddStudioComment = async (textToAdd?: string, isAi = false) => {
    const commentBody = (textToAdd !== undefined ? textToAdd : newCommentText).trim();
    if (!commentBody || !client) return;

    setIsAddingComment(true);
    const newComment: StudioCommentItem = {
      id: `comm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: commentBody,
      created_at: new Date().toISOString(),
      author_name: projectManagerName || 'Studio Team',
      is_ai: isAi
    };

    const currentComments = extended.studio_comments || [];
    const updatedComments = [newComment, ...currentComments];

    const updatedExtended: ClientExtendedData = {
      ...extended,
      plain_notes: commentBody,
      studio_comments: updatedComments
    };

    setExtended(updatedExtended);
    setNewCommentText('');

    try {
      await supabase
        .from('workspace_clients')
        .update({
          notes: serializeClientExtended(updatedExtended),
          updated_at: new Date().toISOString()
        })
        .eq('id', client.id);

      logClientAudit({
        clientId: client.id,
        workspaceId: currentWsId || client.workspace_id,
        actorId: userId || undefined,
        actorName: userName || userEmail || 'Studio Team',
        actorEmail: userEmail || undefined,
        module: 'overview',
        actionType: 'CREATE',
        title: isAi ? 'Added AI Voice Note' : 'Added Studio Note',
        description: commentBody.slice(0, 180),
        newValue: commentBody.slice(0, 120),
      });
    } catch (err) {
      console.error('Error adding studio comment:', err);
    } finally {
      setIsAddingComment(false);
    }
  };

  const handleDeleteStudioComment = async (commentId: string) => {
    if (!client) return;
    const currentComments = extended.studio_comments || [];
    const removedComment = currentComments.find(c => c.id === commentId);
    const updatedComments = currentComments.filter(c => c.id !== commentId);

    const updatedExtended: ClientExtendedData = {
      ...extended,
      studio_comments: updatedComments
    };
    setExtended(updatedExtended);

    try {
      await supabase
        .from('workspace_clients')
        .update({
          notes: serializeClientExtended(updatedExtended),
          updated_at: new Date().toISOString()
        })
        .eq('id', client.id);

      if (removedComment) {
        logClientAudit({
          clientId: client.id,
          workspaceId: currentWsId || client.workspace_id,
          actorId: userId || undefined,
          actorName: userName || userEmail || 'Studio Team',
          actorEmail: userEmail || undefined,
          module: 'overview',
          actionType: 'DELETE',
          title: 'Deleted Studio Note',
          description: removedComment.text?.slice(0, 140),
          oldValue: removedComment.text?.slice(0, 120),
        });
      }
    } catch (err) {
      console.error('Error deleting studio comment:', err);
    }
  };

  // Tab 6: Multi-Event Mood Boards & Vision Prep
  const [moodboards, setMoodboards] = useState<any[]>([]);
  const [selectedMoodboardId, setSelectedMoodboardId] = useState<string>('');
  const [loadingMoodboard, setLoadingMoodboard] = useState(false);
  const [copiedMoodboardLink, setCopiedMoodboardLink] = useState(false);
  const [updatingMbStatus, setUpdatingMbStatus] = useState(false);
  const [showAddMoodboardModal, setShowAddMoodboardModal] = useState(false);
  const [newMbEventType, setNewMbEventType] = useState('Pre-Wedding');
  const [newMbTitle, setNewMbTitle] = useState('');
  const [isCreatingMb, setIsCreatingMb] = useState(false);
  const [isDeletingMb, setIsDeletingMb] = useState(false);
  const [uploadingMbPhoto, setUploadingMbPhoto] = useState<string | null>(null);

  const currentMoodboard = useMemo(() => {
    if (!moodboards || moodboards.length === 0) return null;
    if (selectedMoodboardId) {
      const found = moodboards.find(m => m.id === selectedMoodboardId);
      if (found) return found;
    }
    return moodboards[0];
  }, [moodboards, selectedMoodboardId]);

  // Full-Screen Image Lightbox / Modal for Moodboard
  const [lightbox, setLightbox] = useState<{
    isOpen: boolean;
    items: Array<{ url: string; title?: string; subtitle?: string; notes?: string }>;
    currentIndex: number;
  }>({
    isOpen: false,
    items: [],
    currentIndex: 0,
  });

  const openLightbox = (
    items: Array<{ url: string; title?: string; subtitle?: string; notes?: string }>,
    index: number = 0
  ) => {
    setLightbox({
      isOpen: true,
      items,
      currentIndex: index,
    });
  };

  // Helper date/time formatters
  const formatEventDate = (dateStr?: string) => {
    if (!dateStr) return 'Date TBD';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      const day = d.getDate().toString().padStart(2, '0');
      const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
      return `${day} ${months[d.getMonth()]} ${d.getFullYear()}`;
    } catch {
      return dateStr;
    }
  };

  const formatEventTime = (timeStr?: string) => {
    if (!timeStr) return '';
    try {
      const parts = timeStr.trim().split(':');
      if (parts.length >= 2) {
        let hours = parseInt(parts[0], 10);
        const mins = parts[1].slice(0, 2);
        if (isNaN(hours)) return timeStr;
        const ampm = hours >= 12 ? 'PM' : 'AM';
        hours = hours % 12;
        if (hours === 0) hours = 12;
        return `${hours.toString().padStart(2, '0')}:${mins} ${ampm}`;
      }
      return timeStr;
    } catch {
      return timeStr;
    }
  };

  const computeMoodboardProgress = (mb: any): number => {
    if (!mb) return 0;
    const isPreWed = Boolean(
      (mb.event_type || mb.title || client?.event_type || '').toLowerCase().includes('pre-wedding') ||
      (mb.event_type || mb.title || client?.event_type || '').toLowerCase().includes('pre wedding')
    );
    if (isPreWed) {
      let score = 0;
      if (Array.isArray(mb.couple_photos) && mb.couple_photos.some((p: any) => p && typeof p.url === 'string' && p.url.trim())) score += 20;
      const coord = mb.shoot_coordination || {};
      const bCoord = coord.bride_coordinator || mb.bride_coordinator;
      const gCoord = coord.groom_coordinator || mb.groom_coordinator;
      if ((bCoord && (bCoord.name?.trim() || bCoord.phone?.trim())) || (gCoord && (gCoord.name?.trim() || gCoord.phone?.trim()))) score += 20;
      if (Array.isArray(mb.shoot_places) && mb.shoot_places.some((p: any) =>
        Boolean(
          p.couple_photo_url?.trim() ||
          p.bride_photo_url?.trim() ||
          p.groom_photo_url?.trim() ||
          p.location_notes?.trim() ||
          p.comments?.trim() ||
          (p.place_name?.trim() && !p.place_name.trim().match(/^Location \d+$/i))
        )
      )) score += 30;
      const inspos = Array.isArray(mb.photo_references) ? mb.photo_references : (Array.isArray(mb.inspiration_links) ? mb.inspiration_links : []);
      if (inspos.some((r: any) => r && (r.url?.trim() || r.pinterest_url?.trim()))) score += 15;
      if (Array.isArray(mb.video_references) && mb.video_references.some((v: any) => v && v.url?.trim())) score += 15;
      return Math.min(100, score);
    } else {
      let score = 0;
      if (Array.isArray(mb.couple_photos) && mb.couple_photos.some((p: any) => p && typeof p.url === 'string' && p.url.trim())) score += 15;
      if (mb.bride_instagram?.trim() || mb.groom_instagram?.trim() || mb.couple_instagram?.trim()) score += 10;
      const bCoords = Array.isArray(mb.bride_coordinator)
        ? mb.bride_coordinator
        : (Array.isArray(mb.bride_coordinators) ? mb.bride_coordinators : (mb.bride_coordinator ? [mb.bride_coordinator] : []));
      const gCoords = Array.isArray(mb.groom_coordinator)
        ? mb.groom_coordinator
        : (Array.isArray(mb.groom_coordinators) ? mb.groom_coordinators : (mb.groom_coordinator ? [mb.groom_coordinator] : []));
      if (bCoords.some((c: any) => c?.name?.trim() || c?.phone?.trim()) || gCoords.some((c: any) => c?.name?.trim() || c?.phone?.trim())) score += 15;
      if (Array.isArray(mb.close_family_photos) && mb.close_family_photos.some((f: any) => f && f.url?.trim())) score += 15;
      const inspos = Array.isArray(mb.photo_references) ? mb.photo_references : (Array.isArray(mb.inspiration_links) ? mb.inspiration_links : []);
      if (inspos.some((r: any) => r && (r.url?.trim() || r.pinterest_url?.trim()))) score += 15;
      if (Array.isArray(mb.video_references) && mb.video_references.some((v: any) => v && v.url?.trim())) score += 10;
      if (Array.isArray(mb.itinerary_schedule) && mb.itinerary_schedule.some((it: any) =>
        it && it.event_name?.trim() && Boolean(
          it.date?.trim() || it.venue_name?.trim() || it.start_time?.trim() || it.rituals_notes?.trim() || it.bride_outfit_url?.trim() || it.groom_outfit_url?.trim()
        )
      )) score += 15;
      const pContacts = Array.isArray(mb.payment_contact)
        ? mb.payment_contact
        : (Array.isArray(mb.payment_contacts) ? mb.payment_contacts : (mb.payment_contact ? [mb.payment_contact] : []));
      if (pContacts.some((c: any) => c?.name?.trim() || c?.phone?.trim())) score += 5;
      return Math.min(100, score);
    }
  };

  // ClientFinanceCard Milestones Handlers (Bi-directional Real-Time Sync)
  const handleMilestoneChange = async (recordId: string, milestoneId: string, field: string, value: any) => {
    if (!financeRecord || !client) return;
    const updatedMilestones = (financeRecord.milestones || []).map(m => {
      if (m.id === milestoneId) {
        return { ...m, [field]: value };
      }
      return m;
    });

    const totalReceived = updatedMilestones
      .filter(m => m.status === 'completed' || m.status === 'paid' || (m.status as string) === 'Completed')
      .reduce((sum, m) => sum + (Number(m.amount) || 0), 0);

    const totalPkg = financeRecord.final_total_amount || client.total_package_amount || 0;
    const newPending = Math.max(0, totalPkg - totalReceived);
    const newPaymentStatus = totalReceived >= totalPkg && totalPkg > 0 ? 'paid' : totalReceived > 0 ? 'partially_paid' : 'unpaid';

    const updatedRecord: ClientFinanceRecord = {
      ...financeRecord,
      milestones: updatedMilestones,
      received_amount: totalReceived,
      pending_amount: newPending,
      payment_status: newPaymentStatus as any,
      updated_at: new Date().toISOString()
    };

    setFinanceRecord(updatedRecord);
    setClient(prev => prev ? ({ ...prev, paid_amount: totalReceived }) : null);

    try {
      const { data: updatedRows } = await supabase
        .from('client_finance_records')
        .update({
          milestones: updatedMilestones,
          received_amount: totalReceived,
          pending_amount: newPending,
          payment_status: newPaymentStatus,
          updated_at: new Date().toISOString()
        })
        .eq('client_id', client.id)
        .select();

      if (!updatedRows || updatedRows.length === 0) {
        const { data: { session } } = await supabase.auth.getSession();
        const wsId = session?.user?.id || client.workspace_id;
        await supabase
          .from('client_finance_records')
          .upsert({
            ...(financeRecord || {}),
            client_id: client.id,
            workspace_id: wsId,
            user_id: wsId,
            final_total_amount: totalPkg,
            milestones: updatedMilestones,
            received_amount: totalReceived,
            pending_amount: newPending,
            payment_status: newPaymentStatus,
            updated_at: new Date().toISOString()
          }, { onConflict: 'client_id' });
      }

      await supabase.from('workspace_clients').update({
        paid_amount: totalReceived,
        updated_at: new Date().toISOString()
      }).eq('id', client.id);

      if (typeof window !== 'undefined') {
        localStorage.setItem('finance_updated', Date.now().toString());
        localStorage.setItem('sc_booking_sync_event', Date.now().toString());
        window.dispatchEvent(new CustomEvent('finance_updated', { detail: { clientId: client.id } }));
        window.dispatchEvent(new CustomEvent('client_updated', { detail: { clientId: client.id } }));
      }
      logClientAudit({
        clientId: client.id,
        workspaceId: currentWsId || client.workspace_id,
        actorId: userId || undefined,
        actorName: userName || userEmail || 'Studio Member',
        actorEmail: userEmail || undefined,
        module: 'finance',
        actionType: 'UPDATE',
        title: `Updated Payment Milestone (${field})`,
        description: `Updated "${updatedMilestones.find(m => m.id === milestoneId)?.step_name || 'Milestone'}" ${field} to "${String(value)}".`,
        newValue: String(value),
      });
    } catch (err) {
      console.error('Error updating milestone:', err);
    }
  };

  const handleDeleteMilestone = async (recordId: string, milestoneId: string) => {
    if (!financeRecord || !client) return;
    const removedMs = (financeRecord.milestones || []).find(m => m.id === milestoneId);
    const updatedMilestones = (financeRecord.milestones || []).filter(m => m.id !== milestoneId);
    const totalReceived = updatedMilestones
      .filter(m => m.status === 'completed' || m.status === 'paid' || (m.status as string) === 'Completed')
      .reduce((sum, m) => sum + (Number(m.amount) || 0), 0);
    const totalPkg = financeRecord.final_total_amount || client.total_package_amount || 0;
    const newPending = Math.max(0, totalPkg - totalReceived);
    const newPaymentStatus = totalReceived >= totalPkg && totalPkg > 0 ? 'paid' : totalReceived > 0 ? 'partially_paid' : 'unpaid';

    const updatedRecord: ClientFinanceRecord = {
      ...financeRecord,
      milestones: updatedMilestones,
      received_amount: totalReceived,
      pending_amount: newPending,
      payment_status: newPaymentStatus as any,
      updated_at: new Date().toISOString()
    };

    setFinanceRecord(updatedRecord);
    try {
      const { data: updatedRows } = await supabase
        .from('client_finance_records')
        .update({
          milestones: updatedMilestones,
          received_amount: totalReceived,
          pending_amount: newPending,
          payment_status: newPaymentStatus,
          updated_at: new Date().toISOString()
        })
        .eq('client_id', client.id)
        .select();

      if (!updatedRows || updatedRows.length === 0) {
        const { data: { session } } = await supabase.auth.getSession();
        const wsId = session?.user?.id || client.workspace_id;
        await supabase
          .from('client_finance_records')
          .upsert({
            ...(financeRecord || {}),
            client_id: client.id,
            workspace_id: wsId,
            user_id: wsId,
            final_total_amount: totalPkg,
            milestones: updatedMilestones,
            received_amount: totalReceived,
            pending_amount: newPending,
            payment_status: newPaymentStatus,
            updated_at: new Date().toISOString()
          }, { onConflict: 'client_id' });
      }

      await supabase.from('workspace_clients').update({
        paid_amount: totalReceived,
        updated_at: new Date().toISOString()
      }).eq('id', client.id);

      if (typeof window !== 'undefined') {
        localStorage.setItem('finance_updated', Date.now().toString());
        localStorage.setItem('sc_booking_sync_event', Date.now().toString());
        window.dispatchEvent(new CustomEvent('finance_updated', { detail: { clientId: client.id } }));
        window.dispatchEvent(new CustomEvent('client_updated', { detail: { clientId: client.id } }));
      }
      logClientAudit({
        clientId: client.id,
        workspaceId: currentWsId || client.workspace_id,
        actorId: userId || undefined,
        actorName: userName || userEmail || 'Studio Member',
        actorEmail: userEmail || undefined,
        module: 'finance',
        actionType: 'DELETE',
        title: `Deleted Payment Milestone: ${removedMs?.step_name || 'Milestone'}`,
        oldValue: removedMs?.amount ? `₹${Number(removedMs.amount).toLocaleString('en-IN')}` : removedMs?.step_name,
      });
    } catch (err) {
      console.error('Error deleting milestone:', err);
    }
  };

  const handleAddMilestoneStep = async (recordId: string) => {
    if (!financeRecord || !client) return;
    const existing = financeRecord.milestones || [];
    const newMs: any = {
      id: `ms_${Date.now()}`,
      step_name: `Milestone ${existing.length + 1}`,
      amount: 0,
      percentage: 0,
      due_date: new Date().toISOString().split('T')[0],
      status: 'pending'
    };
    const updatedMilestones = [...existing, newMs];
    const totalPkg = financeRecord.final_total_amount || client.total_package_amount || 0;
    const updatedRecord: ClientFinanceRecord = { ...financeRecord, milestones: updatedMilestones };
    setFinanceRecord(updatedRecord);
    try {
      const { data: updatedRows } = await supabase
        .from('client_finance_records')
        .update({
          milestones: updatedMilestones,
          updated_at: new Date().toISOString()
        })
        .eq('client_id', client.id)
        .select();

      if (!updatedRows || updatedRows.length === 0) {
        const { data: { session } } = await supabase.auth.getSession();
        const wsId = session?.user?.id || client.workspace_id;
        await supabase
          .from('client_finance_records')
          .upsert({
            ...(financeRecord || {}),
            client_id: client.id,
            workspace_id: wsId,
            user_id: wsId,
            final_total_amount: totalPkg,
            milestones: updatedMilestones,
            updated_at: new Date().toISOString()
          }, { onConflict: 'client_id' });
      }

      if (typeof window !== 'undefined') {
        localStorage.setItem('finance_updated', Date.now().toString());
        localStorage.setItem('sc_booking_sync_event', Date.now().toString());
        window.dispatchEvent(new CustomEvent('finance_updated', { detail: { clientId: client.id } }));
      }
      logClientAudit({
        clientId: client.id,
        workspaceId: currentWsId || client.workspace_id,
        actorId: userId || undefined,
        actorName: userName || userEmail || 'Studio Member',
        actorEmail: userEmail || undefined,
        module: 'finance',
        actionType: 'CREATE',
        title: `Added Milestone: ${newMs.step_name}`,
        description: `Added new payment milestone step (${newMs.step_name}).`,
      });
    } catch (err) {
      console.error('Error adding milestone step:', err);
    }
  };

  // Open Record Payment Completion Modal
  const handleOpenCompletePaymentModal = (rec: ClientFinanceRecord, milestone: FinanceMilestoneItem) => {
    setCompletePaymentFormData({
      amount: String(milestone.amount || 0),
      payment_date: milestone.paid_date || new Date().toISOString().split('T')[0],
      payment_mode: milestone.payment_mode || 'UPI',
      reference_id: milestone.reference_id || '',
      status: (milestone.status === 'completed' || milestone.status === 'paid') ? 'completed' : 'completed',
      notes: milestone.notes || ''
    });
    setShowCompletePaymentModal({
      open: true,
      recordId: rec.id,
      clientName: rec.client?.name || name || 'Client',
      milestone
    });
  };

  // Save Payment Completion with Automatic Milestone Rollover
  const handleSaveCompletePaymentModal = async () => {
    const { recordId, milestone } = showCompletePaymentModal;
    if (!recordId || !milestone) return;

    const numAmt = Math.round(parseFloat(completePaymentFormData.amount) || 0);
    const isComp = completePaymentFormData.status === 'completed';

    if (financeRecord && client) {
      const updatedMilestones = [...(financeRecord.milestones || [])];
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
          notes: completePaymentFormData.notes || null
        };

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

        const totalReceived = updatedMilestones
          .filter(m => m.status === 'completed' || m.status === 'paid' || (m.status as string) === 'Completed')
          .reduce((sum, m) => sum + (Number(m.amount) || 0), 0);

        const totalPkg = financeRecord.final_total_amount || client?.total_package_amount || 0;
        const newPending = Math.max(0, totalPkg - totalReceived);
        const newPaymentStatus = totalReceived >= totalPkg && totalPkg > 0 ? 'paid' : totalReceived > 0 ? 'partially_paid' : 'unpaid';

        const updatedRecord: ClientFinanceRecord = {
          ...financeRecord,
          milestones: updatedMilestones,
          received_amount: totalReceived,
          pending_amount: newPending,
          payment_status: newPaymentStatus as any,
          updated_at: new Date().toISOString()
        };

        setFinanceRecord(updatedRecord);
        setClient(prev => prev ? ({ ...prev, paid_amount: totalReceived }) : null);

        try {
          const { data: updatedRows } = await supabase
            .from('client_finance_records')
            .update({
              milestones: updatedMilestones,
              received_amount: totalReceived,
              pending_amount: newPending,
              payment_status: newPaymentStatus,
              updated_at: new Date().toISOString()
            })
            .eq('client_id', client.id)
            .select();

          if (!updatedRows || updatedRows.length === 0) {
            const { data: { session } } = await supabase.auth.getSession();
            const wsId = session?.user?.id || client.workspace_id;
            await supabase
              .from('client_finance_records')
              .upsert({
                ...(financeRecord || {}),
                client_id: client.id,
                workspace_id: wsId,
                user_id: wsId,
                final_total_amount: totalPkg,
                milestones: updatedMilestones,
                received_amount: totalReceived,
                pending_amount: newPending,
                payment_status: newPaymentStatus,
                updated_at: new Date().toISOString()
              }, { onConflict: 'client_id' });
          }

          await supabase.from('workspace_clients').update({
            paid_amount: totalReceived,
            updated_at: new Date().toISOString()
          }).eq('id', client.id);

          if (typeof window !== 'undefined') {
            localStorage.setItem('finance_updated', Date.now().toString());
            localStorage.setItem('sc_booking_sync_event', Date.now().toString());
            window.dispatchEvent(new CustomEvent('finance_updated', { detail: { clientId: client?.id } }));
            window.dispatchEvent(new CustomEvent('client_updated', { detail: { clientId: client?.id } }));
          }
          logClientAudit({
            clientId: client.id,
            workspaceId: currentWsId || client.workspace_id,
            actorId: userId || undefined,
            actorName: userName || userEmail || 'Studio Member',
            actorEmail: userEmail || undefined,
            module: 'finance',
            actionType: 'UPDATE',
            title: `${isComp ? 'Completed' : 'Updated'} Milestone: ${milestone.step_name || 'Payment'} (₹${numAmt.toLocaleString('en-IN')})`,
            description: `Mode: ${completePaymentFormData.payment_mode} • Status: ${completePaymentFormData.status}`,
            newValue: `₹${numAmt.toLocaleString('en-IN')} (${completePaymentFormData.status})`,
            metadata: { amount: numAmt },
          });
        } catch (err) {
          console.error('Error updating payment completion in DB:', err);
        }
      }
    }

    setShowCompletePaymentModal({ open: false, recordId: '', clientName: '', milestone: null });
  };

  // ─────────────────────────────────────────────────────────────
  // 👥 FINANCE TEAM ATTRIBUTION: HANDLE ASSIGN MEMBER TO CLIENT
  // ─────────────────────────────────────────────────────────────
  const handleAssignFinanceTeamMember = async (clientId: string, memberName: string) => {
    if (!clientId) return;

    const cleanMemberName = isPlaceholderName(memberName) ? 'Unassigned' : memberName.trim();

    // 1. Optimistically update local financeRecord & client
    setFinanceRecord(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        handled_by: cleanMemberName,
        client: {
          ...(prev.client || {}),
          handled_by: cleanMemberName
        } as any
      };
    });

    setClient(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        handled_by: cleanMemberName,
        custom_data: {
          ...((prev as any).custom_data || {}),
          handled_by: cleanMemberName
        }
      } as any;
    });

    try {
      // 2. Fetch current client to preserve custom_data
      const { data: currentClient } = await supabase
        .from('workspace_clients')
        .select('*')
        .eq('id', clientId)
        .maybeSingle();

      const existingCustom = (currentClient?.custom_data as any) || {};
      const updatedCustom = { ...existingCustom, handled_by: cleanMemberName };

      // Update workspace_clients with handled_by ONLY (strictly isolated from project_manager_*)
      await supabase
        .from('workspace_clients')
        .update({
          handled_by: cleanMemberName,
          custom_data: updatedCustom,
          updated_at: new Date().toISOString()
        })
        .eq('id', clientId);

      // Also update client_finance_records
      await supabase
        .from('client_finance_records')
        .update({
          handled_by: cleanMemberName,
          updated_at: new Date().toISOString()
        })
        .eq('client_id', clientId);

      if (typeof window !== 'undefined') {
        localStorage.setItem('finance_updated', Date.now().toString());
        window.dispatchEvent(new CustomEvent('finance_updated', { detail: { clientId } }));
      }
      logClientAudit({
        clientId,
        workspaceId: currentWsId || client?.workspace_id,
        actorId: userId || undefined,
        actorName: userName || userEmail || 'Studio Member',
        actorEmail: userEmail || undefined,
        module: 'finance',
        actionType: 'ASSIGN',
        title: `Finance Handled By: ${cleanMemberName}`,
        description: `Updated finance point-of-contact to "${cleanMemberName}".`,
        newValue: cleanMemberName,
      });
    } catch (err) {
      console.warn('Error saving team member assignment in client directory:', err);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // ✏️ FINANCE PRICING BREAKDOWN SAVE HANDLER (100% FINANCE MIRROR)
  // ─────────────────────────────────────────────────────────────
  const handleSavePricingEdit = async (updatedValues: {
    base_package_price: number;
    discount_amount: number;
    accommodation_charges: number;
    travel_charges: number;
    additional_charges: number;
    gst_rate: number;
  }) => {
    if (!client) return;

    const base = Math.max(0, Math.round(Number(updatedValues.base_package_price) || 0));
    const discount = Math.max(0, Math.round(Number(updatedValues.discount_amount) || 0));
    const accom = Math.max(0, Math.round(Number(updatedValues.accommodation_charges) || 0));
    const travel = Math.max(0, Math.round(Number(updatedValues.travel_charges) || 0));
    const addl = Math.max(0, Math.round(Number(updatedValues.additional_charges) || 0));
    const gstRate = Math.max(0, Number(updatedValues.gst_rate || 0));

    const subtotal = Math.max(0, base - discount + accom + travel + addl);
    const gstAmount = Math.round((subtotal * gstRate) / 100);
    const finalTotal = subtotal + gstAmount;

    const currentReceived = Math.max(0, Math.round(
      financeRecord?.milestones && financeRecord.milestones.length > 0
        ? financeRecord.milestones
            .filter(m => m && (m.status === 'completed' || m.status === 'paid' || (m as any).status === 'Completed' || (m as any).status === 'PAID'))
            .reduce((sum, m) => sum + (Math.round(Number(m.amount)) || 0), 0)
        : Number(financeRecord?.received_amount || client.paid_amount || 0)
    ));
    const pending = Math.max(0, finalTotal - currentReceived);
    const paymentStatus = pending === 0 && finalTotal > 0 ? 'paid' : (currentReceived > 0 ? 'partially_paid' : 'pending');

    const updatedRec: ClientFinanceRecord = {
      ...(financeRecord || {} as any),
      id: financeRecord?.id || `fin_${client.id}`,
      client_id: client.id,
      workspace_id: client.workspace_id,
      base_package_price: base,
      discount_amount: discount,
      accommodation_charges: accom,
      travel_charges: travel,
      additional_charges: addl,
      subtotal_amount: subtotal,
      gst_rate: gstRate,
      gst_amount: gstAmount,
      final_total_amount: finalTotal,
      received_amount: currentReceived,
      pending_amount: pending,
      payment_status: paymentStatus as any,
      updated_at: new Date().toISOString()
    };

    setFinanceRecord(updatedRec);
    setClient(prev => prev ? ({ ...prev, total_package_amount: finalTotal }) : null);
    setShowPricingEditModal({ open: false, record: null });

    try {
      await supabase.from('client_finance_records').upsert({
        id: updatedRec.id,
        client_id: client.id,
        workspace_id: client.workspace_id,
        base_package_price: base,
        discount_amount: discount,
        accommodation_charges: accom,
        travel_charges: travel,
        additional_charges: addl,
        subtotal_amount: subtotal,
        gst_rate: gstRate,
        gst_amount: gstAmount,
        final_total_amount: finalTotal,
        received_amount: currentReceived,
        pending_amount: pending,
        payment_status: paymentStatus,
        updated_at: new Date().toISOString()
      }, { onConflict: 'client_id' });

      await supabase.from('workspace_clients').update({
        total_package_amount: finalTotal,
        updated_at: new Date().toISOString()
      }).eq('id', client.id);

      if (typeof window !== 'undefined') {
        localStorage.setItem('finance_updated', Date.now().toString());
        window.dispatchEvent(new CustomEvent('finance_updated', { detail: { clientId: client.id } }));
      }
      logClientAudit({
        clientId: client.id,
        workspaceId: currentWsId || client.workspace_id,
        actorId: userId || undefined,
        actorName: userName || userEmail || 'Studio Member',
        actorEmail: userEmail || undefined,
        module: 'finance',
        actionType: 'UPDATE',
        title: `Updated Package Pricing (₹${finalTotal.toLocaleString('en-IN')})`,
        description: `Base: ₹${base.toLocaleString('en-IN')} • Discount: ₹${discount.toLocaleString('en-IN')} • GST: ${gstRate}% • Final: ₹${finalTotal.toLocaleString('en-IN')}`,
        oldValue: financeRecord?.final_total_amount ? `₹${Number(financeRecord.final_total_amount).toLocaleString('en-IN')}` : undefined,
        newValue: `₹${finalTotal.toLocaleString('en-IN')}`,
        metadata: { amount: finalTotal },
      });
    } catch (err) {
      console.error('Error saving pricing edit in client directory:', err);
    }
  };

  // Post-Production Project Update Handler
  const handleUpdatePostProdProject = async (projectId: string, updated: Partial<PostProductionProjectData>) => {
    if (!client) return;
    const updatedProj = { ...postProductionProject, ...updated } as any;
    setPostProductionProject(updatedProj);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const workspaceId = session?.user?.id || 'ws_demo';

      await supabase
        .from('post_production_projects')
        .upsert({
          client_id: client.id,
          user_id: workspaceId,
          workspace_id: client.workspace_id || workspaceId,
          project_manager_id: updated.project_manager_id ?? projectManagerId,
          project_manager_name: updated.project_manager_name ?? projectManagerName,
          overall_status: updated.overall_status ?? postProductionProject?.overall_status ?? 'active',
          deliverables: updated.deliverables ?? postProductionProject?.deliverables ?? [],
          enabled_segments: updated.enabled_segments ?? (postProductionProject as any)?.enabled_segments,
          disabled_categories: updated.disabled_categories ?? (postProductionProject as any)?.disabled_categories,
          updated_at: new Date().toISOString()
        }, { onConflict: 'client_id' });

      // Persist deliverables to post_production_deliverables table
      if (updated.deliverables) {
        persistDeliverablesDecoupled({
          workspaceId,
          clientId: client.id,
          projectId: (postProductionProject as any)?.project_id || client.id,
          deliverables: updated.deliverables,
          projectManagerId: updated.project_manager_id ?? projectManagerId,
          projectManagerName: updated.project_manager_name ?? projectManagerName,
          overallStatus: updated.overall_status ?? postProductionProject?.overall_status ?? 'active',
        });
      }

      // Persist enabled_segments configuration
      if (updated.enabled_segments) {
        const configIds = [client.id, client.lead_id, (postProductionProject as any)?.project_id].filter(Boolean) as string[];
        for (const pid of configIds) {
          await supabase
            .from('post_production_project_config')
            .upsert({
              project_id: pid,
              enabled_segments: updated.enabled_segments,
              updated_at: new Date().toISOString()
            }, { onConflict: 'project_id' });
        }
      }

      if (updated.salesperson_name !== undefined || updated.salesperson_id !== undefined) {
        const nextSpName = updated.salesperson_name ?? null;
        const nextSpId = updated.salesperson_id ?? null;
        setSalespersonName(nextSpName || '');
        setSalespersonId(nextSpId || '');
        try {
          await supabase
            .from('workspace_clients')
            .update({ handled_by: nextSpName, updated_at: new Date().toISOString() })
            .eq('id', client.id);
          await supabase
            .from('client_finance_records')
            .update({ handled_by: nextSpName, updated_at: new Date().toISOString() })
            .eq('client_id', client.id);
        } catch (_) {}
      }

      if (typeof window !== 'undefined') {
        localStorage.setItem('post_production_updated', Date.now().toString());
        window.dispatchEvent(new CustomEvent('post_production_updated', { detail: { clientId: client.id } }));
      }
      logClientAudit({
        clientId: client.id,
        workspaceId: currentWsId || client.workspace_id,
        actorId: userId || undefined,
        actorName: userName || userEmail || 'Studio Member',
        actorEmail: userEmail || undefined,
        module: 'post_production',
        actionType: 'UPDATE',
        title: updated.overall_status ? `Post-Production Status: ${updated.overall_status}` : 'Updated Post-Production Deliverables',
        description: `Updated post-production project details${updated.enabled_segments ? ` (Segments: ${updated.enabled_segments.join(', ')})` : ''}.`,
        newValue: updated.overall_status || `${(updated.deliverables || []).length} deliverables`,
      });
    } catch (err) {
      console.error('Error saving post production project:', err);
    }
  };

  // Listen for event types settings updates
  useEffect(() => {
    const handleEventTypesUpdated = () => {
      if (client?.workspace_id) {
        fetchWorkspaceEventTypes(client.workspace_id).then(evs => {
          if (evs && evs.length > 0) setEventTypes(evs.map(e => e.name));
        });
      }
    };
    window.addEventListener('workspace_event_types_updated', handleEventTypesUpdated);
    return () => window.removeEventListener('workspace_event_types_updated', handleEventTypesUpdated);
  }, [client?.workspace_id]);

  // Listen for global sync events (Post-Production, Finance, Quotations)
  useEffect(() => {
    const handleGlobalSync = (e: Event) => {
      if (suppressNextGlobalSyncRef.current) return;
      const detail = (e as CustomEvent)?.detail;
      if (detail?.clientId && client?.id && detail.clientId !== client.id) return;
      fetchClientFullData();
    };
    window.addEventListener('post_production_updated', handleGlobalSync);
    window.addEventListener('finance_updated', handleGlobalSync);
    window.addEventListener('quotation_finalized', handleGlobalSync);
    window.addEventListener('client_updated', handleGlobalSync);
    return () => {
      window.removeEventListener('post_production_updated', handleGlobalSync);
      window.removeEventListener('finance_updated', handleGlobalSync);
      window.removeEventListener('quotation_finalized', handleGlobalSync);
      window.removeEventListener('client_updated', handleGlobalSync);
    };
  }, [clientIdOrCode, client?.id]);

  // Fast dedicated quotation fetcher (<100ms, ~5-15KB)
  const fetchFastQuotations = async (targetId: string, wsIdOverride?: string) => {
    if (!targetId) return;
    if (inFlightQuotesFetchRef.current) return inFlightQuotesFetchRef.current;

    const run = (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token || '';
        const effectiveWsId = wsIdOverride || activeWorkspace?.workspaceId || currentWsId || session?.user?.id || 'ws_demo';

        const res = await fetch(
          `/api/workspace/clients/${encodeURIComponent(targetId)}/quotations?workspace_id=${encodeURIComponent(effectiveWsId)}`,
          { headers: token ? { 'Authorization': `Bearer ${token}` } : undefined }
        );
        if (res.ok) {
          const data = await res.json();
          if (data.success && Array.isArray(data.quotationDocs)) {
            setQuotationDocs(data.quotationDocs);
            setQuotesResolved(true);
            const resolvedCid = data.clientId || targetId;
            quotesCheckedClientIdRef.current = resolvedCid;
            syncClientBundleBrowserCache([clientIdOrCode, resolvedCid], {
              quotationDocs: data.quotationDocs,
            });
          }
        }
      } catch (_) {
      } finally {
        setLoadingQuotes(false);
        inFlightQuotesFetchRef.current = null;
      }
    })();

    inFlightQuotesFetchRef.current = run;
    return run;
  };

  // Load client data by ID or Code with instant synchronous snapshot/workspace bundle hydration
  useEffect(() => {
    setIsMounted(true);
    quotesCheckedClientIdRef.current = null;
    inFlightFullFetchRef.current = null;
    inFlightQuotesFetchRef.current = null;
    setQuotesResolved(false);

    const cachedMatch = hydrateClientFromBrowserCache(
      clientIdOrCode,
      activeWorkspace?.workspaceId || currentWsId
    );
    const cachedBundle =
      hydrateClientBundleFromBrowserCache(clientIdOrCode) ||
      (cachedMatch?.id ? hydrateClientBundleFromBrowserCache(cachedMatch.id) : null);

    if (cachedBundle) {
      if (Array.isArray(cachedBundle.quotationDocs)) {
        setQuotationDocs(cachedBundle.quotationDocs);
        setQuotesResolved(true);
        if (cachedMatch?.id) quotesCheckedClientIdRef.current = cachedMatch.id;
      }
      if (Array.isArray(cachedBundle.moodboards)) {
        setMoodboards(cachedBundle.moodboards);
        if (cachedBundle.moodboards.length > 0) {
          setSelectedMoodboardId(prev =>
            prev && cachedBundle.moodboards!.some((m: any) => m.id === prev) ? prev : cachedBundle.moodboards![0].id
          );
        }
      }
      if ('fwProject' in cachedBundle && cachedBundle.fwProject) setFwProject(cachedBundle.fwProject);
      if (Array.isArray(cachedBundle.crewRoles) && cachedBundle.crewRoles.length > 0) setCrewRoles(cachedBundle.crewRoles);
      if (cachedBundle.postProductionProject) setPostProductionProject(cachedBundle.postProductionProject);
      if (cachedBundle.financeRecord) setFinanceRecord(cachedBundle.financeRecord);
      if (Array.isArray(cachedBundle.tasks)) setClientTasks(cachedBundle.tasks);
    }

    if (cachedMatch) {
      setClient(cachedMatch);
      const ext = parseClientExtended(cachedMatch);
      setExtended(ext);
      setName(cachedMatch.name || '');
      setPhone(cachedMatch.phone || '');
      setEmail(cachedMatch.email || '');
      setEventType(cachedMatch.event_type || 'Wedding');
      setEventDate(cachedMatch.event_date || '');
      setStatus((cachedMatch.status as any) || 'active');
      setProjectManagerId(cachedMatch.project_manager_id || ext.project_manager_id || '');
      setProjectManagerName(cachedMatch.project_manager_name || ext.project_manager_name || '');
      setProjectManagerEmail(cachedMatch.project_manager_email || ext.project_manager_email || '');
      setProjectManagerPhone(cachedMatch.project_manager_phone || ext.project_manager_phone || '');
      setLoading(false);
    }

    // Fire fast quotation hydration immediately in parallel with full client bundle
    fetchFastQuotations(cachedMatch?.id || clientIdOrCode);
    fetchClientFullData();
  }, [clientIdOrCode]);

  // If workspace context resolves slightly after initial mount on direct deep-link, retry once when client is not yet loaded
  useEffect(() => {
    if (isMounted && !client && !inFlightFullFetchRef.current && (activeWorkspace?.workspaceId || currentWsId)) {
      fetchClientFullData();
    }
  }, [activeWorkspace?.workspaceId, currentWsId]);

  const fetchClientFullData = async () => {
    if (inFlightFullFetchRef.current) return inFlightFullFetchRef.current;

    if (!client && !hydrateClientFromBrowserCache(clientIdOrCode, activeWorkspace?.workspaceId || currentWsId)) {
      setLoading(true);
    }
    setErrorMsg(null);

    if (!clientIdOrCode) {
      setErrorMsg('Client identifier missing.');
      setLoading(false);
      return;
    }

    const run = (async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const workspaceId = session?.user?.id || 'ws_demo';
      const effectiveWsId = activeWorkspace?.workspaceId || currentWsId || workspaceId;
      const token = session?.access_token || '';

      // 1. Fetch complete client workspace data through server endpoint (bypasses RLS blockers)
      let foundClient: any = null;
      let apiSucceeded = false;
      let apiProvidedQuotes = false;
      let apiProvidedTeamMembers = false;

      try {
        const res = await fetch(`/api/workspace/clients/${encodeURIComponent(clientIdOrCode)}?workspace_id=${encodeURIComponent(effectiveWsId)}`, {
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { 'Authorization': `Bearer ${token}` } : {})
          }
        });

        if (res.ok) {
          const apiData = await res.json();
          if (apiData.success && apiData.client) {
            foundClient = apiData.client;
            apiSucceeded = true;
            if (Array.isArray(apiData.quotationDocs)) {
              setQuotationDocs(apiData.quotationDocs);
              apiProvidedQuotes = true;
              setQuotesResolved(true);
              quotesCheckedClientIdRef.current = apiData.client.id;
            }
            if ('fwProject' in apiData) {
              setFwProject(apiData.fwProject || null);
            }
            if (Array.isArray(apiData.crewRoles)) {
              setCrewRoles(apiData.crewRoles);
            }
            if (apiData.postProductionProject) setPostProductionProject(apiData.postProductionProject);
            if (apiData.financeRecord) setFinanceRecord(apiData.financeRecord);
            if (Array.isArray(apiData.moodboards)) {
              setMoodboards(apiData.moodboards);
              if (apiData.moodboards.length > 0) {
                setSelectedMoodboardId(prev =>
                  prev && apiData.moodboards.some((m: any) => m.id === prev) ? prev : apiData.moodboards[0].id
                );
              }
            }
            if (Array.isArray(apiData.tasks)) setClientTasks(apiData.tasks);
            if (Array.isArray(apiData.teamMembers) && apiData.teamMembers.length > 0) {
              setTeamMembers(apiData.teamMembers);
              apiProvidedTeamMembers = true;
            }

            try {
              const apiExt = parseClientExtended(apiData.client);
              syncClientBundleBrowserCache([clientIdOrCode, apiData.client.id, apiExt.client_code], {
                clientId: apiData.client.id,
                quotationDocs: Array.isArray(apiData.quotationDocs) ? apiData.quotationDocs : undefined,
                moodboards: Array.isArray(apiData.moodboards) ? apiData.moodboards : undefined,
                fwProject: apiData.fwProject || null,
                crewRoles: Array.isArray(apiData.crewRoles) ? apiData.crewRoles : undefined,
                postProductionProject: apiData.postProductionProject || null,
                financeRecord: apiData.financeRecord || null,
                tasks: Array.isArray(apiData.tasks) ? apiData.tasks : undefined,
              });
            } catch (_) {}
          }
        }
      } catch (apiErr) {
        console.warn('[fetchClientFullData] API fetch fallback to direct query:', apiErr);
      }

      // 2. Direct browser fallback query only if API did not succeed
      if (!foundClient) {
        const { data: directClient } = await supabase
          .from('workspace_clients')
          .select('*')
          .eq('id', clientIdOrCode)
          .maybeSingle();

        if (directClient) {
          foundClient = directClient;
        } else {
          let query = supabase.from('workspace_clients').select('*');
          if (effectiveWsId !== 'ws_demo') {
            query = query.or(`workspace_id.eq.${effectiveWsId},user_id.eq.${effectiveWsId}`);
          }
          const { data: allClients } = await query;
          if (allClients) {
            const match = allClients.find(c => {
              const ext = parseClientExtended(c);
              return ext.client_code.toLowerCase() === clientIdOrCode.toLowerCase() || c.id === clientIdOrCode;
            });
            if (match) foundClient = match;
          }
        }
      }

      if (!foundClient) {
        setErrorMsg('Client record not found in workspace.');
        setLoading(false);
        return;
      }

      const ext = parseClientExtended(foundClient);
      const resolvedSpName = String(
        (foundClient as any)?.custom_data?.salesperson_name ||
        (foundClient as any)?.salesperson_name ||
        (ext as any)?.salesperson_name ||
        ''
      ).trim();
      const resolvedSpId = String(
        (foundClient as any)?.custom_data?.salesperson_id ||
        (foundClient as any)?.salesperson_id ||
        (ext as any)?.salesperson_id ||
        ''
      ).trim();
      setSalespersonName(resolvedSpName);
      setSalespersonId(resolvedSpId);
      if (typeof window !== 'undefined') {
        try {
          const rawCats = localStorage.getItem(`sc_task_custom_categories_${effectiveWsId}`);
          if (rawCats) {
            const parsedCats = JSON.parse(rawCats);
            if (Array.isArray(parsedCats)) setCustomTaskCategories(parsedCats);
          }
        } catch (_) {}
      }

      // Strict Granular RBAC Check: If ASSIGNED_VIEW or ASSIGNED_EDIT, restrict to PM only
      if (isAssignedOnly) {
        const myMemberId = String(activeWorkspace?.memberId || '').toLowerCase().trim();
        const myUserId = String(userId || '').toLowerCase().trim();
        const myEmail = String(userEmail || (activeWorkspace as any)?.memberEmail || '').toLowerCase().trim();
        const myName = String(userName || (activeWorkspace as any)?.memberName || '').toLowerCase().trim();

        const isNameMatch = (cand?: string | null) => {
          if (!cand || !myName) return false;
          const c = cand.toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
          const m = myName.toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
          if (!c || !m) return false;
          if (c === m || c.includes(m) || m.includes(c)) return true;
          const cParts = c.split(' ').filter(Boolean);
          const mParts = m.split(' ').filter(Boolean);
          return cParts.some(cp => mParts.some(mp => cp.length > 2 && cp === mp));
        };

        const cPmId = String(foundClient.project_manager_id || ext.project_manager_id || '').toLowerCase().trim();
        const cPmEmail = String(foundClient.project_manager_email || ext.project_manager_email || '').toLowerCase().trim();
        const cPmName = String(foundClient.project_manager_name || ext.project_manager_name || '');
        const handledBy = String((foundClient as any).handled_by || (foundClient as any).custom_data?.handled_by || '');

        const isClientPM = 
          (cPmId && (cPmId === myMemberId || cPmId === myUserId)) ||
          (cPmEmail && myEmail && cPmEmail === myEmail) ||
          isNameMatch(cPmName) ||
          (handledBy && isNameMatch(handledBy));

        if (!isClientPM) {
          setErrorMsg('Access Restricted: You are only permitted to view clients where you are assigned as the Project Manager.');
          setLoading(false);
          return;
        }
      }

      setClient(foundClient);
      syncClientBrowserCache(foundClient, effectiveWsId);

      setExtended(ext);
      setName(foundClient.name || '');
      setPhone(foundClient.phone || '');
      setEmail(foundClient.email || '');
      setEventType(foundClient.event_type || 'Wedding');
      setEventDate(foundClient.event_date || '');
      setStatus(foundClient.status || 'active');

      const pmId = foundClient.project_manager_id || ext.project_manager_id || '';
      const pmName = foundClient.project_manager_name || ext.project_manager_name || '';
      const pmEmail = foundClient.project_manager_email || ext.project_manager_email || '';
      const pmPhone = foundClient.project_manager_phone || ext.project_manager_phone || '';

      setProjectManagerId(pmId);
      setProjectManagerName(pmName);
      setProjectManagerEmail(pmEmail);
      setProjectManagerPhone(pmPhone);

      // Unblock UI immediately now that primary client profile is ready
      setLoading(false);

      // Non-blocking background enrichment for team members & event types
      if (!apiProvidedTeamMembers) {
        fetchWorkspaceTeamMembers(foundClient.workspace_id || effectiveWsId)
          .then((members) => {
            if (members && members.length > 0) setTeamMembers(members);
          })
          .catch(() => {});
      }

      fetchWorkspaceEventTypes(foundClient.workspace_id || effectiveWsId)
        .then((evs) => {
          if (evs && evs.length > 0) {
            setEventTypes(evs.map(e => e.name));
          }
        })
        .catch(() => {});

      // Fetch quotation versions only if API didn't already resolve them
      if (!apiProvidedQuotes) {
        fetchLeadQuotationVersions(foundClient, { skipClientApi: apiSucceeded });
      }

      // If API did not hydrate all sub-modules, fallback to granular fetchers
      if (!apiSucceeded) {
        await Promise.all([
          fetchPostProduction(foundClient),
          fetchFinanceAndSyncMilestones(foundClient),
          fetchMoodboards(foundClient),
          fetchClientTasks(foundClient)
        ]);
      }

    } catch (e) {
      console.error('Error fetching client workspace data:', e);
      setErrorMsg('Failed to load client details.');
    } finally {
      setLoading(false);
      inFlightFullFetchRef.current = null;
    }
    })();

    inFlightFullFetchRef.current = run;
    return run;
  };

  // ─────────────────────────────────────────────────────────────
  // 1. FETCH QUOTATION VERSIONS (ULTRA-FAST DEDICATED ENDPOINT)
  // ─────────────────────────────────────────────────────────────
  const fetchLeadQuotationVersions = async (c: WorkspaceClient, options?: { skipClientApi?: boolean }) => {
    if (inFlightQuotesFetchRef.current) return inFlightQuotesFetchRef.current;
    const hasExistingQuotes = quotationDocs.length > 0 || quotesResolved;
    if (!hasExistingQuotes) setLoadingQuotes(true);

    const run = (async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';
      const effectiveWsId = activeWorkspace?.workspaceId || currentWsId || c.workspace_id || '';

      // 1. Fast dedicated quotations endpoint (<100ms, ~5-15KB)
      if (!options?.skipClientApi) {
        try {
          const clientApiRes = await fetch(
            `/api/workspace/clients/${encodeURIComponent(c.id)}/quotations?workspace_id=${encodeURIComponent(effectiveWsId)}`,
            { headers: token ? { 'Authorization': `Bearer ${token}` } : undefined }
          );
          if (clientApiRes.ok) {
            const clientApiJson = await clientApiRes.json();
            if (clientApiJson.success && Array.isArray(clientApiJson.quotationDocs)) {
              setQuotationDocs(clientApiJson.quotationDocs);
              syncClientBundleBrowserCache([clientIdOrCode, c.id, parseClientExtended(c).client_code], {
                quotationDocs: clientApiJson.quotationDocs,
              });
              return;
            }
          }
        } catch (_) {}
      }

      const targetLeadId = (c as any).linkedLeadId || c.lead_id;

      if (targetLeadId) {
        // Fetch through identical Leads CRM endpoint
        const res = await fetch(`/api/leads/${targetLeadId}/quotations`, {
          headers: token ? { 'Authorization': `Bearer ${token}` } : undefined
        });
        const text = await res.text();
        const json = text ? JSON.parse(text) : {};

        if (json.success && Array.isArray(json.quotations) && json.quotations.length > 0) {
          setQuotationDocs(json.quotations);
          syncClientBundleBrowserCache([clientIdOrCode, c.id, parseClientExtended(c).client_code], {
            quotationDocs: json.quotations,
          });
          return;
        }
      }

      // Fallback: Direct database query on quotation_documents & quotations
      let docsQuery = supabase.from('quotation_documents').select('*').order('created_at', { ascending: true });
      if (targetLeadId) {
        docsQuery = docsQuery.or(`client_id.eq.${c.id},lead_id.eq.${targetLeadId},template_id.ilike.%${String(targetLeadId).slice(0, 8)}%`);
      } else {
        docsQuery = docsQuery.eq('client_id', c.id);
      }

      const { data: docs } = await docsQuery;
      const { data: qRows } = targetLeadId
        ? await supabase.from('quotations').select('*').or(`client_id.eq.${c.id},client_id.eq.${targetLeadId}`).order('created_at', { ascending: true })
        : await supabase.from('quotations').select('*').eq('client_id', c.id).order('created_at', { ascending: true });

      const combinedFallback: QuotationVersionItem[] = [];
      const seenFallbackIds = new Set<string>();

      if (docs && docs.length > 0) {
        docs.forEach((d, idx) => {
          const tid = d.template_id || d.id;
          const tidUpper = String(tid).toUpperCase();
          if (seenFallbackIds.has(tidUpper)) return;
          seenFallbackIds.add(tidUpper);
          const matchedQ = (qRows || []).find((q: any) => q.id === tid || (q.quotation_number && q.quotation_number === tid) || q.id === d.id);
          combinedFallback.push({
            id: d.id,
            template_id: tid,
            lead_id: d.lead_id,
            version: d.lead_version || d.version || (idx + 1),
            version_label: `Version ${d.lead_version || d.version || (idx + 1)}`,
            title: d.title || d.content_json?.heroPage?.coupleNames || `Quotation Version ${d.lead_version || d.version || (idx + 1)}`,
            is_final: Boolean(d.is_final || d.content_json?.is_final === true || matchedQ?.is_final === true || matchedQ?.status === 'accepted'),
            updated_at: d.updated_at || d.created_at,
            created_at: d.created_at,
            public_token: d.public_token || matchedQ?.public_token,
            total_amount: d.content_json?.pricingPage?.finalAmount || d.content_json?.pricing?.finalAmount || matchedQ?.total_amount || c.total_package_amount,
            content_json: d.content_json
          });
        });
      }

      if (qRows && qRows.length > 0) {
        qRows.forEach((q, idx) => {
          const tid = q.quotation_number || q.id;
          const tidUpper = String(tid).toUpperCase();
          if (seenFallbackIds.has(tidUpper) || seenFallbackIds.has(String(q.id).toUpperCase())) return;
          seenFallbackIds.add(tidUpper);
          combinedFallback.push({
            id: q.id,
            template_id: tid,
            version: combinedFallback.length + idx + 1,
            version_label: `Version ${combinedFallback.length + idx + 1}`,
            title: q.title || `Quotation ${q.quotation_number || combinedFallback.length + idx + 1}`,
            is_final: q.is_final === true || q.status === 'accepted' || q.status === 'final',
            updated_at: q.updated_at || q.created_at,
            created_at: q.created_at,
            public_token: q.public_token,
            total_amount: q.total_amount || c.total_package_amount,
            content_json: q.canvas_data || q.content_json || undefined,
          });
        });
      }

      setQuotationDocs(combinedFallback);
      syncClientBundleBrowserCache([clientIdOrCode, c.id, parseClientExtended(c).client_code], { quotationDocs: combinedFallback });
    } catch (e) {
      console.error('Error fetching quotation versions:', e);
    } finally {
      quotesCheckedClientIdRef.current = c.id;
      setQuotesResolved(true);
      setLoadingQuotes(false);
      inFlightQuotesFetchRef.current = null;
    }
    })();

    inFlightQuotesFetchRef.current = run;
    return run;
  };

  // Auto-fetch quotation versions on tab open once per client (avoids infinite loop when client truly has 0 quotations)
  useEffect(() => {
    if (
      activeTab === 'quotations' &&
      client &&
      quotesCheckedClientIdRef.current !== client.id &&
      !loadingQuotes
    ) {
      fetchLeadQuotationVersions(client);
    }
  }, [activeTab, client?.id, loadingQuotes]);

  // ─────────────────────────────────────────────────────────────
  // 2. SET FINAL QUOTATION (TWO-WAY SYNC WITH LEADS CRM)
  // ─────────────────────────────────────────────────────────────
  const handleSetFinalQuotation = async (q: QuotationVersionItem) => {
    if (!client || settingFinalId) return;
    setSettingFinalId(q.template_id);

    // 0ms Optimistic UI & Browser Cache update so FINAL APPROVED QUOTATION badge flips immediately
    const updatedQuotesList = quotationDocs.map(item => ({
      ...item,
      is_final: item.template_id === q.template_id
    }));
    setQuotationDocs(updatedQuotesList);
    setClient(prev => prev ? ({ ...prev, final_quotation_id: q.template_id }) : null);
    setExtended(prev => ({ ...prev, final_quotation_id: q.template_id }));
    syncClientBundleBrowserCache([clientIdOrCode, client.id, extended.client_code], {
      quotationDocs: updatedQuotesList,
    });

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      const resolvedLead = (client as any).linkedLeadId || client.lead_id;
      const targetLeadId = resolvedLead || client.id;

      // 1. Call standard set-final API + direct DB updates in parallel
      await Promise.all([
        fetch('/api/quotations/set-final', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({
            quotationId: q.template_id,
            leadId: targetLeadId,
            reSyncCards: true
          })
        }),
        supabase
          .from('quotation_documents')
          .update({ is_final: false })
          .or(`client_id.eq.${client.id},lead_id.eq.${targetLeadId}`)
          .then(() =>
            supabase
              .from('quotation_documents')
              .update({ is_final: true, updated_at: new Date().toISOString() })
              .eq('template_id', q.template_id)
          ),
        resolvedLead
          ? supabase
              .from('leads')
              .update({ final_quotation_id: q.template_id, updated_at: new Date().toISOString() })
              .eq('id', resolvedLead)
          : Promise.resolve(),
        supabase
          .from('clients')
          .update({ final_quotation_id: q.template_id, updated_at: new Date().toISOString() })
          .eq('id', client.id),
      ]);

      logClientAudit({
        clientId: client.id,
        workspaceId: currentWsId || client.workspace_id,
        actorId: userId || undefined,
        actorName: userName || userEmail || 'Studio Member',
        actorEmail: userEmail || undefined,
        module: 'quotations',
        actionType: 'STATUS_CHANGE',
        title: `Marked Quotation V${q.version || 1} as Final`,
        description: `Finalized "${q.title || q.template_id}" (Package: ₹${Number(q.total_amount || client.total_package_amount || 0).toLocaleString('en-IN')}).`,
        newValue: q.title || q.template_id,
        metadata: { amount: q.total_amount || client.total_package_amount || 0 },
      });

      // Sync finance and post production without triggering duplicate full-page reloads
      suppressNextGlobalSyncRef.current = true;
      fetchFinanceAndSyncMilestones(client);
      fetchPostProduction(client);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('quotation_finalized', { detail: { clientId: client.id, quotationId: q.template_id } }));
        window.dispatchEvent(new CustomEvent('finance_updated', { detail: { clientId: client.id } }));
        window.dispatchEvent(new CustomEvent('post_production_updated', { detail: { clientId: client.id } }));
        localStorage.setItem('post_production_updated', Date.now().toString());
        localStorage.setItem('finance_updated', Date.now().toString());
      }
      setTimeout(() => {
        suppressNextGlobalSyncRef.current = false;
      }, 500);
    } catch (e) {
      console.error('Error setting final quotation:', e);
    } finally {
      setSettingFinalId(null);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // ─────────────────────────────────────────────────────────────
  // 3. FETCH POST-PRODUCTION
  // ─────────────────────────────────────────────────────────────
  const fetchPostProduction = async (c: WorkspaceClient) => {
    setLoadingPostProd(true);
    try {
      // 1. Fetch post_production_projects for this client
      const { data: pppData } = await supabase
        .from('post_production_projects')
        .select('*')
        .eq('client_id', c.id)
        .maybeSingle();

      // 2. Fetch target project_id from fw_projects if available
      let targetProjectId = (pppData as any)?.project_id || (pppData as any)?.id;
      if (!targetProjectId) {
        const { data: fwProj } = await supabase
          .from('fw_projects')
          .select('id')
          .eq('client_id', c.id)
          .limit(1)
          .maybeSingle();
        if (fwProj?.id) targetProjectId = fwProj.id;
      }

      // 3. Fetch post_production_project_config for enabled_segments
      const configIds = [c.id, c.lead_id, targetProjectId, (pppData as any)?.id, (pppData as any)?.project_id].filter(Boolean) as string[];
      let enabledSegments: string[] = ['Wedding'];
      if (configIds.length > 0) {
        const { data: cfg } = await supabase
          .from('post_production_project_config')
          .select('enabled_segments')
          .in('project_id', configIds)
          .maybeSingle();
        if (cfg?.enabled_segments && Array.isArray(cfg.enabled_segments)) {
          enabledSegments = cfg.enabled_segments;
        }
      }

      // 4. Fetch post_production_deliverables if present
      let deliverables = Array.isArray(pppData?.deliverables) ? pppData.deliverables : [];
      if (configIds.length > 0) {
        const { data: delivRows } = await supabase
          .from('post_production_deliverables')
          .select('*')
          .in('project_id', configIds)
          .order('created_at', { ascending: true });
        if (delivRows && delivRows.length > 0) {
          deliverables = delivRows;
        }
      }

      // 5. Auto-sync deliverables from quotation if missing, empty, or missing Pre-Wedding shoot
      const targetLeadId = c.lead_id || c.id;
      const leadShort = targetLeadId ? targetLeadId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) : '';
      const { data: quoteDocs } = await supabase
        .from('quotation_documents')
        .select('*')
        .or(`lead_id.eq.${targetLeadId},client_id.eq.${c.id},template_id.ilike.%${leadShort}%`)
        .order('created_at', { ascending: false });

      const finalQuote = quoteDocs?.find((q: any) => q.is_final === true || q.content_json?.is_final === true || ['accepted', 'approved', 'finalized'].includes((q.status || '').toLowerCase())) || null;
      if (finalQuote) {
        const parsed = parseQuotationDeliverables(finalQuote);
        if (!pppData || deliverables.length === 0 || isDemoDeliverables(deliverables)) {
          deliverables = parsed.deliverables;
          enabledSegments = parsed.enabledSegments;
        } else {
          // If quotation has Pre-Wedding shoot deliverables, make sure they are present in deliverables!
          const hasPreWeddingInDelivs = deliverables.some((d: any) => (d.segment || '').toLowerCase().includes('pre-wedding'));
          const hasPreWeddingInQuote = parsed.enabledSegments.some((s: string) => s.toLowerCase().includes('pre-wedding'));
          if (!hasPreWeddingInDelivs && hasPreWeddingInQuote) {
            const preWedItems = parsed.deliverables.filter((d: any) => (d.segment || '').toLowerCase().includes('pre-wedding'));
            deliverables = [...preWedItems, ...deliverables];
            if (!enabledSegments.includes('Pre-Wedding')) {
              enabledSegments.push('Pre-Wedding');
            }
          }
        }
      } else {
        // If NO quotation exists for this client, purge any demo deliverables so client remains 100% clean
        if (isDemoDeliverables(deliverables)) {
          deliverables = [];
        }
      }

      // Ensure every segment found in deliverables is in enabledSegments
      deliverables.forEach((d: any) => {
        if (d.segment && !enabledSegments.includes(d.segment)) {
          enabledSegments.push(d.segment);
        }
      });

      setPostProductionProject({
        ...(pppData || {}),
        id: pppData?.id || `pp_${c.id}`,
        client_id: c.id,
        project_id: targetProjectId,
        deliverables: deliverables,
        enabled_segments: enabledSegments,
        overall_status: pppData?.overall_status || 'active'
      } as any);
    } catch (e) {
      console.error('Error fetching post production:', e);
    } finally {
      setLoadingPostProd(false);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // 4. FETCH FINANCE & SYNC MILESTONES (PREVENT MISMATCH)
  // ─────────────────────────────────────────────────────────────
  const fetchFinanceAndSyncMilestones = async (c: WorkspaceClient) => {
    setLoadingFinance(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const workspaceId = session?.user?.id || 'ws_demo';

      // 1. Fetch from client_finance_records
      let { data: finRow } = await supabase
        .from('client_finance_records')
        .select('*')
        .eq('client_id', c.id)
        .maybeSingle();

      const totalPkg = Number(c.total_package_amount) || 0;
      const totalPaid = Number(c.paid_amount) || 0;

      // If no finance record exists or milestones empty, check quotation documents first!
      if (!finRow || !finRow.milestones || finRow.milestones.length === 0 || Number(finRow.base_package_price) === 0) {
        const targetLeadId = c.lead_id || c.id;
        const leadShort = targetLeadId ? targetLeadId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) : '';

        let docsQuery = supabase
          .from('quotation_documents')
          .select('*')
          .order('created_at', { ascending: false });

        if (targetLeadId) {
          docsQuery = docsQuery.or(`lead_id.eq.${targetLeadId},client_id.eq.${c.id},template_id.ilike.%${leadShort}%`);
        } else {
          docsQuery = docsQuery.eq('client_id', c.id);
        }

        const { data: quoteDocs } = await docsQuery;
        const selectedQuoteDoc = quoteDocs?.find((d: any) => d.is_final === true || d.content_json?.is_final === true || ['accepted', 'approved', 'finalized'].includes((d.status || '').toLowerCase())) || null;

        if (selectedQuoteDoc?.content_json) {
          const financials = extractFinancialsFromQuotation(selectedQuoteDoc.content_json, c.event_date);
          const newRec = {
            user_id: workspaceId,
            workspace_id: workspaceId,
            client_id: c.id,
            base_package_price: financials.base_package_price,
            discount_amount: financials.discount_amount,
            accommodation_charges: financials.accommodation_charges,
            travel_charges: financials.travel_charges,
            additional_charges: financials.additional_charges,
            subtotal_amount: financials.subtotal_amount,
            gst_rate: financials.gst_rate,
            gst_amount: financials.gst_amount,
            final_total_amount: financials.final_total_amount,
            received_amount: financials.received_amount ?? totalPaid ?? 0,
            pending_amount: Math.max(0, financials.final_total_amount - (financials.received_amount ?? totalPaid ?? 0)),
            payment_status: financials.payment_status,
            milestones: financials.milestones,
            updated_at: new Date().toISOString()
          };

          if (workspaceId !== 'ws_demo') {
            const { data: savedRec } = await supabase
              .from('client_finance_records')
              .upsert([newRec], { onConflict: 'client_id' })
              .select('*')
              .maybeSingle();

            if (savedRec) finRow = savedRec;
            else finRow = newRec as any;

            await supabase
              .from('workspace_clients')
              .update({
                total_package_amount: financials.final_total_amount,
                paid_amount: financials.received_amount ?? totalPaid ?? 0,
                event_type: financials.event_type || c.event_type || undefined,
                updated_at: new Date().toISOString()
              })
              .eq('id', c.id);
          } else {
            finRow = newRec as any;
          }
        } else {
          // If no quotation document, do NOT invent 150000 or fake percentages!
          // Only create an initial milestone if client actually has advance/paid amount recorded
          const milestones: any[] = [];
          if (totalPaid > 0) {
            const payDate = c.event_date ? new Date(c.event_date).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
            milestones.push({
              id: `m_1_${c.id.slice(0, 6)}`,
              step_name: totalPaid >= totalPkg && totalPkg > 0 ? 'Full Payment' : 'Token / Advance Payment',
              amount: totalPaid,
              due_date: payDate,
              status: 'completed',
              payment_mode: 'UPI',
              paid_date: payDate
            });
          }

          const newRec = {
            user_id: workspaceId,
            workspace_id: workspaceId,
            client_id: c.id,
            base_package_price: totalPkg,
            discount_amount: 0,
            accommodation_charges: 0,
            travel_charges: 0,
            additional_charges: 0,
            subtotal_amount: totalPkg,
            gst_rate: 0,
            gst_amount: 0,
            final_total_amount: totalPkg,
            received_amount: totalPaid,
            pending_amount: Math.max(0, totalPkg - totalPaid),
            payment_status: totalPaid >= totalPkg && totalPkg > 0 ? 'paid' : totalPaid > 0 ? 'partially_paid' : 'unpaid',
            milestones: milestones,
            updated_at: new Date().toISOString()
          };

          if (workspaceId !== 'ws_demo') {
            const { data: savedRec } = await supabase
              .from('client_finance_records')
              .upsert([newRec], { onConflict: 'client_id' })
              .select('*')
              .maybeSingle();

            if (savedRec) finRow = savedRec;
            else finRow = newRec as any;
          } else {
            finRow = newRec as any;
          }
        }
      }

      setFinanceRecord(finRow);
    } catch (e) {
      console.error('Error fetching finance:', e);
    } finally {
      setLoadingFinance(false);
    }
  };

  // Toggle Milestone Paid/Pending Status
  const handleToggleMilestone = async (milestoneId: string, currentStatus: string) => {
    if (!client || !financeRecord) return;
    const newStatus = currentStatus === 'completed' || currentStatus === 'paid' ? 'pending' : 'completed';

    const updatedMilestones = (financeRecord.milestones || []).map(m => {
      if (m.id === milestoneId) {
        return {
          ...m,
          status: newStatus,
          paid_date: newStatus === 'completed' ? new Date().toISOString().split('T')[0] : null
        };
      }
      return m;
    });

    // Recompute total received from completed milestones
    const totalReceived = updatedMilestones
      .filter(m => m.status === 'completed' || m.status === 'paid')
      .reduce((sum, m) => sum + (Number(m.amount) || 0), 0);

    const totalPkg = financeRecord.final_total_amount || client.total_package_amount || 0;
    const newPending = Math.max(0, totalPkg - totalReceived);
    const newPaymentStatus = totalReceived >= totalPkg && totalPkg > 0 ? 'paid' : totalReceived > 0 ? 'partially_paid' : 'unpaid';

    const updatedRecord = {
      ...financeRecord,
      received_amount: totalReceived,
      pending_amount: newPending,
      payment_status: newPaymentStatus,
      milestones: updatedMilestones,
      updated_at: new Date().toISOString()
    };

    setFinanceRecord(updatedRecord);
    setClient(prev => prev ? ({ ...prev, paid_amount: totalReceived }) : null);

    // Sync to Supabase
    try {
      await supabase
        .from('client_finance_records')
        .update({
          received_amount: totalReceived,
          pending_amount: newPending,
          payment_status: newPaymentStatus,
          milestones: updatedMilestones,
          updated_at: new Date().toISOString()
        })
        .eq('client_id', client.id);

      await supabase
        .from('workspace_clients')
        .update({
          paid_amount: totalReceived,
          updated_at: new Date().toISOString()
        })
        .eq('id', client.id);

      const toggledMs = updatedMilestones.find(m => m.id === milestoneId);
      logClientAudit({
        clientId: client.id,
        workspaceId: currentWsId || client.workspace_id,
        actorId: userId || undefined,
        actorName: userName || userEmail || 'Studio Member',
        actorEmail: userEmail || undefined,
        module: 'finance',
        actionType: 'STATUS_CHANGE',
        title: `Milestone ${newStatus === 'completed' ? 'Marked Paid' : 'Marked Pending'}: ${toggledMs?.step_name || 'Installment'}`,
        oldValue: currentStatus,
        newValue: newStatus,
        metadata: { amount: toggledMs?.amount },
      });
    } catch (e) {
      console.error('Error updating milestone status:', e);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // 6. FETCH MULTI-EVENT MOOD BOARDS & PREP
  // ─────────────────────────────────────────────────────────────
  const fetchMoodboards = async (c: WorkspaceClient) => {
    setLoadingMoodboard(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';
      const res = await fetch(`/api/moodboard/client/${c.id}`, {
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        }
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const list = Array.isArray(data.moodboards) ? data.moodboards : data.moodboard ? [data.moodboard] : [];
        setMoodboards(list);
        if (list.length > 0) {
          setSelectedMoodboardId(prev => (prev && list.some((m: any) => m.id === prev) ? prev : list[0].id));
        }
      }
    } catch (e) {
      console.error('Error fetching moodboards:', e);
    } finally {
      setLoadingMoodboard(false);
    }
  };

  const handleCreateMoodboard = async () => {
    if (!client) return;
    setIsCreatingMb(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';
      const res = await fetch(`/api/moodboard/client/${client.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          action: 'create',
          event_type: newMbEventType,
          title: newMbTitle.trim() || `${newMbEventType} Moodboard`,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.moodboard) {
        const nextMbs = [...moodboards, data.moodboard];
        setMoodboards(nextMbs);
        setSelectedMoodboardId(data.moodboard.id);
        setShowAddMoodboardModal(false);
        setNewMbTitle('');
        syncClientBundleBrowserCache([clientIdOrCode, client.id, extended.client_code], { moodboards: nextMbs });
        logClientAudit({
          clientId: client.id,
          workspaceId: currentWsId || client.workspace_id,
          actorId: userId || undefined,
          actorName: userName || userEmail || 'Studio Member',
          actorEmail: userEmail || undefined,
          module: 'moodboard',
          actionType: 'CREATE',
          title: `Created Moodboard: ${data.moodboard.title || newMbEventType}`,
          description: `Created ${newMbEventType} moodboard for client vision prep.`,
          newValue: data.moodboard.title || newMbEventType,
        });
      }
    } catch (e) {
      console.error('Error creating moodboard:', e);
    } finally {
      setIsCreatingMb(false);
    }
  };

  const handleDeleteMoodboard = async (mbId: string) => {
    if (!client || moodboards.length <= 1) {
      alert('You must have at least one event moodboard for this client.');
      return;
    }
    if (!confirm('Are you sure you want to delete this event moodboard?')) return;
    setIsDeletingMb(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';
      const res = await fetch(`/api/moodboard/client/${client.id}?id=${mbId}`, {
        method: 'DELETE',
        headers: {
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const removed = moodboards.find(m => m.id === mbId);
        const remaining = moodboards.filter(m => m.id !== mbId);
        setMoodboards(remaining);
        if (remaining.length > 0) {
          setSelectedMoodboardId(remaining[0].id);
        }
        syncClientBundleBrowserCache([clientIdOrCode, client.id, extended.client_code], { moodboards: remaining });
        logClientAudit({
          clientId: client.id,
          workspaceId: currentWsId || client.workspace_id,
          actorId: userId || undefined,
          actorName: userName || userEmail || 'Studio Member',
          actorEmail: userEmail || undefined,
          module: 'moodboard',
          actionType: 'DELETE',
          title: `Deleted Moodboard: ${removed?.title || 'Moodboard'}`,
          oldValue: removed?.title || mbId,
        });
      }
    } catch (e) {
      console.error('Error deleting moodboard:', e);
    } finally {
      setIsDeletingMb(false);
    }
  };

  const handleUpdateMoodboardStatus = async (newStatus: string) => {
    if (!client || !currentMoodboard) return;
    setUpdatingMbStatus(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';
      const res = await fetch(`/api/moodboard/client/${client.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          id: currentMoodboard.id,
          status: newStatus,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.moodboard) {
        const prevStatus = currentMoodboard.status || 'DRAFT';
        const nextMbs = moodboards.map(m => m.id === data.moodboard.id ? data.moodboard : m);
        setMoodboards(nextMbs);
        syncClientBundleBrowserCache([clientIdOrCode, client.id, extended.client_code], { moodboards: nextMbs });
        if (newStatus && newStatus !== prevStatus) {
          logClientAudit({
            clientId: client.id,
            workspaceId: currentWsId || client.workspace_id,
            actorId: userId || undefined,
            actorName: userName || userEmail || 'Studio Member',
            actorEmail: userEmail || undefined,
            module: 'moodboard',
            actionType: 'STATUS_CHANGE',
            title: `Moodboard Status: ${newStatus}`,
            description: `Updated "${currentMoodboard.title || currentMoodboard.event_type || 'Moodboard'}" review status from ${prevStatus} to ${newStatus}.`,
            oldValue: prevStatus,
            newValue: newStatus,
          });
        }
      }
    } catch (e) {
      console.error('Error updating moodboard status:', e);
    } finally {
      setUpdatingMbStatus(false);
    }
  };

  const handleCopyMbMagicLink = (mb: any) => {
    if (!mb?.token) return;
    const url = `${window.location.origin}/p/moodboard/${mb.token}`;
    navigator.clipboard.writeText(url);
    setCopiedMbId(mb.id);
    setTimeout(() => setCopiedMbId(null), 2500);
  };

  const handleShareMbWhatsApp = (mb: any) => {
    if (!mb?.token) return;
    const cleanPhone = (phone || '').replace(/[^0-9]/g, '');
    const publicUrl = `${window.location.origin}/p/moodboard/${mb.token}`;
    const coupleName = name || 'there';
    const mbTitle = mb.title || `${mb.event_type || 'Event'} Moodboard`;
    const text = `Hi ${coupleName}! ✨\n\nHere is your private *${mbTitle}* portal from our studio:\n🔗 ${publicUrl}\n\nPlease add your couple portraits, shoot locations, coordinators, and inspiration photos so our team can prepare your shot lists perfectly!\n\nLooking forward to capturing your celebrations! 📸`;

    if (cleanPhone) {
      window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`, '_blank');
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    }
  };

  const copyMoodboardLink = () => {
    if (!currentMoodboard?.token) return;
    const url = `${window.location.origin}/p/moodboard/${currentMoodboard.token}`;
    navigator.clipboard.writeText(url);
    setCopiedMoodboardLink(true);
    setTimeout(() => setCopiedMoodboardLink(false), 2500);
  };

  const shareMoodboardOnWhatsApp = () => {
    if (!currentMoodboard?.token) return;
    const cleanPhone = (phone || '').replace(/[^0-9]/g, '');
    const publicUrl = `${window.location.origin}/p/moodboard/${currentMoodboard.token}`;
    const coupleName = name || 'there';
    const mbTitle = currentMoodboard.title || `${currentMoodboard.event_type || 'Event'} Moodboard`;
    const text = `Hi ${coupleName}! ✨\n\nHere is your private *${mbTitle}* portal from our studio:\n🔗 ${publicUrl}\n\nPlease add your couple portraits, shoot locations, coordinators, and inspiration photos so our team can prepare your shot lists perfectly!\n\nLooking forward to capturing your celebrations! 📸`;

    if (cleanPhone) {
      window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`, '_blank');
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    }
  };

  const handleStudioUploadMbPhoto = async (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'couple' | 'place',
    placeId?: string,
    photoField?: 'couple_photo_url' | 'bride_photo_url' | 'groom_photo_url'
  ) => {
    if (!currentMoodboard || !e.target.files?.length) return;
    const file = e.target.files[0];
    try {
      setUploadingMbPhoto(placeId ? `${placeId}-${photoField}` : 'couple');
      const compressed = await compressMoodboardImage(file, 1080, 0.68);
      const formData = new FormData();
      formData.append('file', compressed, compressed instanceof File ? compressed.name : 'photo.webp');
      formData.append('token', currentMoodboard.token || '');
      formData.append('section', type === 'place' ? 'shoot-place' : 'studio-couple');
      if (client?.id) formData.append('clientId', client.id);
      const wsId = activeWorkspace?.workspaceId || currentWsId || client?.workspace_id || '';
      if (wsId) formData.append('workspaceId', wsId);

      const uploadRes = await fetch('/api/upload/moodboard', {
        method: 'POST',
        body: formData,
      });
      const uploadData = await uploadRes.json();
      if (!uploadRes.ok || !uploadData.success) {
        throw new Error(uploadData.error || 'Upload failed');
      }

      const uploadedUrl = uploadData.url;

      if (type === 'couple') {
        const nextPhotos = [...(currentMoodboard.couple_photos || []), { url: uploadedUrl, caption: '' }];
        await handleSaveMoodboardFields({ couple_photos: nextPhotos });
        if (client) {
          logClientAudit({
            clientId: client.id,
            workspaceId: currentWsId || client.workspace_id,
            actorId: userId || undefined,
            actorName: userName || userEmail || 'Studio Member',
            actorEmail: userEmail || undefined,
            module: 'moodboard',
            actionType: 'CREATE',
            title: `Uploaded Couple Portrait to ${currentMoodboard.title || 'Moodboard'}`,
            description: `Uploaded new reference photo (${file.name}).`,
          });
        }
      } else if (type === 'place' && placeId && photoField) {
        const nextPlaces = (currentMoodboard.shoot_places || []).map((p: any) =>
          p.id === placeId ? { ...p, [photoField]: uploadedUrl } : p
        );
        await handleSaveMoodboardFields({ shoot_places: nextPlaces });
        if (client) {
          logClientAudit({
            clientId: client.id,
            workspaceId: currentWsId || client.workspace_id,
            actorId: userId || undefined,
            actorName: userName || userEmail || 'Studio Member',
            actorEmail: userEmail || undefined,
            module: 'moodboard',
            actionType: 'UPDATE',
            title: `Updated Shoot Place Reference Photo`,
            description: `Uploaded reference photo (${file.name}) for moodboard location.`,
          });
        }
      }
    } catch (err: any) {
      console.error('Upload error:', err);
      alert('Upload failed: ' + (err.message || 'Error uploading image'));
    } finally {
      setUploadingMbPhoto(null);
      e.target.value = '';
    }
  };

  const handleSaveMoodboardFields = async (fields: Record<string, any>) => {
    if (!client || !currentMoodboard) return;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';
      const res = await fetch(`/api/moodboard/client/${client.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          id: currentMoodboard.id,
          ...fields,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success && data.moodboard) {
        const prevStatus = currentMoodboard.status || 'DRAFT';
        const nextStatus = typeof fields.status === 'string' ? fields.status : null;
        const nextMbs = moodboards.map(m => m.id === data.moodboard.id ? data.moodboard : m);
        setMoodboards(nextMbs);
        syncClientBundleBrowserCache([clientIdOrCode, client.id, extended.client_code], { moodboards: nextMbs });
        if (nextStatus && nextStatus !== prevStatus) {
          logClientAudit({
            clientId: client.id,
            workspaceId: currentWsId || client.workspace_id,
            actorId: userId || undefined,
            actorName: userName || userEmail || 'Studio Member',
            actorEmail: userEmail || undefined,
            module: 'moodboard',
            actionType: 'STATUS_CHANGE',
            title: `Moodboard Status: ${nextStatus}`,
            description: `Updated "${currentMoodboard.title || currentMoodboard.event_type || 'Moodboard'}" review status from ${prevStatus} to ${nextStatus}.`,
            oldValue: prevStatus,
            newValue: nextStatus,
          });
        }
      }
    } catch (e) {
      console.error('Error updating moodboard:', e);
    }
  };

  // Immediately persist 6-digit Security PIN toggle or PIN edit to DB & browser cache
  const persistPortalSecuritySettings = async (opts: {
    portalEnabled?: boolean;
    portalPin?: string;
  }) => {
    if (!client || isReadOnly) return false;
    const nextEnabled = opts.portalEnabled !== undefined ? opts.portalEnabled : extended.portal_enabled !== false;
    const nextPin = (opts.portalPin !== undefined ? opts.portalPin : extended.portal_pin || '').replace(/\D/g, '').slice(0, 6);

    if (nextEnabled && !/^\d{6}$/.test(nextPin)) {
      alert('Please enter a valid 6-digit numeric Security PIN.');
      return false;
    }

    const finalPin = nextPin || extended.portal_pin || deriveSixDigitPin({ id: client.id, phone });
    const prevEnabled = extended.portal_enabled !== false;
    const prevPin = extended.portal_pin;

    const updatedExtended: ClientExtendedData = {
      ...extended,
      portal_enabled: nextEnabled,
      portal_pin: finalPin,
    };

    const serializedNotes = serializeClientExtended(updatedExtended);
    setExtended(updatedExtended);
    setSavingPin(true);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';
      const effectiveWsId = activeWorkspace?.workspaceId || currentWsId || client.workspace_id || '';

      try {
        await fetch(`/api/workspace/clients/${client.id}?workspace_id=${encodeURIComponent(effectiveWsId)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            clientUpdate: { notes: serializedNotes },
          }),
        });
      } catch (_) {}

      await supabase
        .from('workspace_clients')
        .update({ notes: serializedNotes, updated_at: new Date().toISOString() })
        .eq('id', client.id);

      const updatedClientObj: WorkspaceClient = {
        ...client,
        notes: serializedNotes,
      };
      setClient(updatedClientObj);
      syncClientBrowserCache(updatedClientObj, activeWorkspace?.workspaceId || currentWsId);

      if (opts.portalPin !== undefined && opts.portalPin !== prevPin) {
        logClientAudit({
          clientId: client.id,
          workspaceId: currentWsId || client.workspace_id,
          actorId: userId || undefined,
          actorName: userName || userEmail || 'Studio Member',
          actorEmail: userEmail || undefined,
          module: 'overview',
          actionType: 'UPDATE',
          title: 'Updated Client Portal 6-Digit Security PIN',
          description: `Changed Client Portal access PIN.`,
          oldValue: prevPin,
          newValue: finalPin,
        });
      }
      if (opts.portalEnabled !== undefined && opts.portalEnabled !== prevEnabled) {
        logClientAudit({
          clientId: client.id,
          workspaceId: currentWsId || client.workspace_id,
          actorId: userId || undefined,
          actorName: userName || userEmail || 'Studio Member',
          actorEmail: userEmail || undefined,
          module: 'overview',
          actionType: 'STATUS_CHANGE',
          title: `Portal PIN Protection ${nextEnabled ? 'Enabled' : 'Disabled'}`,
          oldValue: prevEnabled ? 'ON' : 'OFF',
          newValue: nextEnabled ? 'ON' : 'OFF',
        });
      }

      setPinSavedNotice('Saved');
      setTimeout(() => setPinSavedNotice(null), 2000);
      return true;
    } catch (e) {
      console.error('Error saving portal PIN settings:', e);
      alert('Failed to update portal PIN settings.');
      return false;
    } finally {
      setSavingPin(false);
    }
  };

  // Save Client Details & PM Assignment with 4-Way Cross-Module Sync
  const handleSaveClientDetails = async () => {
    if (!client) return;
    const cleanPin = (extended.portal_pin || '').trim();
    if (extended.portal_enabled !== false && !/^\d{6}$/.test(cleanPin)) {
      alert('Please enter a valid 6-digit numeric Security PIN (or turn PIN protection OFF).');
      return;
    }

    setIsSaving(true);
    try {
      const assignedPm = teamMembers.find(m => m.id === projectManagerId);
      const updatedPmName = assignedPm ? assignedPm.name : (projectManagerId ? projectManagerName : '');
      const updatedPmEmail = assignedPm ? (assignedPm.email || '') : (projectManagerId ? projectManagerEmail : '');
      const updatedPmPhone = assignedPm ? (assignedPm.phone || '') : (projectManagerId ? projectManagerPhone : '');

      const updatedExtended = {
        ...extended,
        portal_pin: cleanPin || deriveSixDigitPin({ id: client.id, phone }),
        whatsapp_group_link: sanitizeWhatsappLink(extended.whatsapp_group_link),
        whatsapp_group_id: (extended.whatsapp_group_id || '').trim(),
        project_manager_id: projectManagerId || undefined,
        project_manager_name: updatedPmName || undefined,
        project_manager_email: updatedPmEmail || undefined,
        project_manager_phone: updatedPmPhone || undefined,
      };

      const serializedNotes = serializeClientExtended(updatedExtended);
      const updatedFields: any = {
        name: name.trim(),
        phone,
        email: email.trim() || null,
        event_type: eventType,
        event_date: eventDate || null,
        status,
        project_manager_id: projectManagerId || null,
        project_manager_name: updatedPmName || null,
        project_manager_email: updatedPmEmail || null,
        project_manager_phone: updatedPmPhone || null,
        notes: serializedNotes,
        updated_at: new Date().toISOString()
      };

      // 1. Server-side API update with supabaseAdmin (safely bypasses RLS for authorized members)
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token || '';
        const effectiveWsId = activeWorkspace?.workspaceId || currentWsId || client.workspace_id;
        await fetch(`/api/workspace/clients/${client.id}?workspace_id=${encodeURIComponent(effectiveWsId)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { 'Authorization': `Bearer ${token}` } : {})
          },
          body: JSON.stringify({
            clientUpdate: updatedFields
          })
        });
      } catch (patchErr) {
        console.warn('Error patching client via API:', patchErr);
      }

      // Fallback direct update on workspace_clients
      try {
        const { error } = await supabase
          .from('workspace_clients')
          .update(updatedFields)
          .eq('id', client.id);

        if (error) {
          delete updatedFields.project_manager_id;
          delete updatedFields.project_manager_name;
          delete updatedFields.project_manager_email;
          delete updatedFields.project_manager_phone;
          await supabase
            .from('workspace_clients')
            .update({ ...updatedFields, notes: serializedNotes })
            .eq('id', client.id);
        }
      } catch (_) {}

      // 2. Synchronize Couple Name if changed (instant millisecond 4-way sync)
      const oldCoupleName = client.name?.trim() || '';
      const newCoupleName = name.trim();
      if (newCoupleName && oldCoupleName && newCoupleName !== oldCoupleName) {
        try {
          await fetch('/api/workspace/sync-card', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'rename_couple',
              clientId: client.id,
              leadId: client.lead_id,
              oldName: oldCoupleName,
              newName: newCoupleName
            })
          });
        } catch (syncErr) {
          console.warn('[handleSaveClientDetails] Couple rename sync warning:', syncErr);
        }
      }

      // 3. Synchronize Project Manager assignment across all modules via server endpoint
      try {
        await fetch('/api/workspace/sync-card', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'assign_pm',
            clientId: client.id,
            leadId: client.lead_id,
            clientName: newCoupleName,
            pmId: projectManagerId || null,
            pmName: updatedPmName || null,
            pmEmail: updatedPmEmail || null,
            pmPhone: updatedPmPhone || null,
            modules: { clientDirectory: true, bookingsEvents: true, postProduction: true }
          })
        });
      } catch (pmSyncErr) {
        console.warn('[handleSaveClientDetails] PM sync warning:', pmSyncErr);
      }

      // 4. Dispatch global window events & sync workspace-scoped caches + sessionStorage snapshot
      const updatedClientObj: WorkspaceClient = {
        ...client,
        ...updatedFields,
        name: newCoupleName,
        project_manager_id: projectManagerId || null,
        project_manager_name: updatedPmName || null,
        project_manager_email: updatedPmEmail || null,
        project_manager_phone: updatedPmPhone || null,
        handled_by: updatedPmName || null,
        notes: serializedNotes
      };
      if (typeof window !== 'undefined') {
        try {
          syncClientBrowserCache(updatedClientObj, activeWorkspace?.workspaceId || currentWsId);
          localStorage.setItem('sc_booking_sync_event', Date.now().toString());
        } catch (_) {}
      }
      window.dispatchEvent(new CustomEvent('client_updated', { detail: { newName: newCoupleName, pmId: projectManagerId, pmName: updatedPmName } }));
      window.dispatchEvent(new CustomEvent('team_events_updated', { detail: { newName: newCoupleName, pmId: projectManagerId, pmName: updatedPmName } }));
      window.dispatchEvent(new CustomEvent('post_production_updated', { detail: { newName: newCoupleName, pmId: projectManagerId, pmName: updatedPmName } }));
      window.dispatchEvent(new CustomEvent('finance_updated', { detail: { newName: newCoupleName } }));

      setExtended(updatedExtended);
      setClient(updatedClientObj);
      setProjectManagerName(updatedPmName);
      setProjectManagerEmail(updatedPmEmail);
      setProjectManagerPhone(updatedPmPhone);

      const changedFields: string[] = [];
      if (client.name !== newCoupleName) changedFields.push(`Name (${newCoupleName})`);
      if (client.phone !== phone) changedFields.push('Phone');
      if ((client.email || '') !== email.trim()) changedFields.push('Email');
      if ((client.event_type || '') !== eventType) changedFields.push(`Event Type (${eventType})`);
      if ((client.event_date || '') !== eventDate) changedFields.push(`Date (${eventDate || 'TBD'})`);
      if (extended.portal_enabled !== parseClientExtended(client).portal_enabled || extended.portal_pin !== parseClientExtended(client).portal_pin) {
        changedFields.push(extended.portal_enabled !== false ? 'Portal 6-Digit PIN' : 'Portal PIN OFF');
      }
      if ((extended.whatsapp_group_link || '') !== parseClientExtended(client).whatsapp_group_link) {
        changedFields.push('WhatsApp Group Link');
      }

      logClientAudit({
        clientId: client.id,
        workspaceId: currentWsId || client.workspace_id,
        actorId: userId || undefined,
        actorName: userName || userEmail || 'Studio Member',
        actorEmail: userEmail || undefined,
        module: 'overview',
        actionType: 'UPDATE',
        title: 'Saved Client Overview & Portal Settings',
        description: changedFields.length > 0 ? `Updated: ${changedFields.join(', ')}` : 'Updated client profile & portal details.',
        newValue: changedFields.length > 0 ? changedFields.join(', ') : newCoupleName,
      });

      alert('Client details & Project Manager assignment saved successfully!');
    } catch (e: any) {
      console.error('Error saving client details:', e);
      alert(`Failed to save: ${e.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  // ─── 🗑️ CASCADE SAFE DELETE CLIENT (DB LEVEL PURGE) ───
  const handleCascadeDeleteClient = async () => {
    if (!client) return;
    setIsDeleting(true);
    try {
      const clientId = client.id;
      const leadId = client.lead_id;

      // 1. Delete client finance record
      await supabase.from('client_finance_records').delete().eq('client_id', clientId);

      // 2. Delete finance audit logs
      await supabase.from('finance_audit_logs').delete().eq('client_id', clientId);

      // 3. Delete post-production project
      await supabase.from('post_production_projects').delete().eq('client_id', clientId);

      // 4. Delete quotation documents
      if (leadId) {
        await supabase.from('quotation_documents').delete().eq('lead_id', leadId);
      }
      await supabase.from('quotation_documents').delete().eq('lead_id', clientId);

      // 5. Delete workspace_clients record
      const { error: delErr } = await supabase.from('workspace_clients').delete().eq('id', clientId);
      if (delErr) throw delErr;

      setShowDeleteModal(false);
      router.push('/workspace/clients');
    } catch (err: any) {
      console.error('Cascade delete error:', err);
      alert(`Failed to delete client: ${err.message || 'Database error'}`);
    } finally {
      setIsDeleting(false);
    }
  };

  // Deliverable Update in Post-Production
  const handleDeliverableUpdate = (deliverableId: string, field: keyof DeliverableItem, value: any) => {
    if (!postProductionProject || !client) return;

    const updatedDeliverables = postProductionProject.deliverables.map(d => {
      if (d.id === deliverableId) return { ...d, [field]: value };
      return d;
    });

    const updatedProj = { ...postProductionProject, deliverables: updatedDeliverables };
    setPostProductionProject(updatedProj);

    supabase
      .from('post_production_projects')
      .update({ deliverables: updatedDeliverables, updated_at: new Date().toISOString() })
      .eq('id', postProductionProject.id)
      .then();

    const changedDeliv = postProductionProject.deliverables.find(d => d.id === deliverableId);
    logClientAudit({
      clientId: client.id,
      workspaceId: currentWsId || client.workspace_id,
      actorId: userId || undefined,
      actorName: userName || userEmail || 'Studio Member',
      actorEmail: userEmail || undefined,
      module: 'post_production',
      actionType: 'UPDATE',
      title: `Updated Deliverable: ${changedDeliv?.title || 'Deliverable'}`,
      description: `Changed ${String(field)} on "${changedDeliv?.title || 'Deliverable'}" to "${String(value)}".`,
      oldValue: changedDeliv ? (changedDeliv as any)[field] : undefined,
      newValue: String(value),
      metadata: { deliverable_title: changedDeliv?.title },
    });
  };

  // Record Payment
  const handleRecordPayment = async () => {
    if (!client) return;
    const numAmt = parseFloat(payAmount) || 0;
    if (numAmt <= 0) return;

    const newPaid = (client.paid_amount || 0) + numAmt;
    const totalPkg = client.total_package_amount || 0;
    const newPaymentStatus = newPaid >= totalPkg ? 'paid' : 'partially_paid';

    try {
      await supabase
        .from('workspace_clients')
        .update({ paid_amount: newPaid, updated_at: new Date().toISOString() })
        .eq('id', client.id);

      if (financeRecord) {
        const newPending = Math.max(0, (financeRecord.final_total_amount || totalPkg) - newPaid);
        
        // Update milestone status based on new paid amount
        let cumulative = 0;
        const updatedMilestones = (financeRecord.milestones || []).map(m => {
          cumulative += Number(m.amount) || 0;
          const isDone = newPaid >= cumulative;
          return {
            ...m,
            status: isDone ? 'completed' : m.status === 'completed' ? 'completed' : 'pending',
            paid_date: isDone && !m.paid_date ? payDate : m.paid_date
          };
        });

        await supabase
          .from('client_finance_records')
          .update({
            received_amount: newPaid,
            pending_amount: newPending,
            payment_status: newPaymentStatus,
            milestones: updatedMilestones,
            updated_at: new Date().toISOString()
          })
          .eq('client_id', client.id);
      }

      setClient({ ...client, paid_amount: newPaid });
      setShowPaymentModal(false);
      setPayAmount('');
      setPayRef('');
      fetchFinanceAndSyncMilestones(client);

      logClientAudit({
        clientId: client.id,
        workspaceId: currentWsId || client.workspace_id,
        actorId: userId || undefined,
        actorName: userName || userEmail || 'Studio Member',
        actorEmail: userEmail || undefined,
        module: 'finance',
        actionType: 'CREATE',
        title: `Recorded Payment: ₹${numAmt.toLocaleString('en-IN')}`,
        description: `Recorded ${payMode} installment of ₹${numAmt.toLocaleString('en-IN')} on ${payDate}${payRef ? ` (Ref: ${payRef})` : ''}.`,
        oldValue: `₹${(client.paid_amount || 0).toLocaleString('en-IN')}`,
        newValue: `₹${newPaid.toLocaleString('en-IN')}`,
        metadata: { amount: numAmt },
      });
    } catch (e) {
      console.error('Error recording payment:', e);
      alert('Error recording payment.');
    }
  };

  // ─────────────────────────────────────────────────────────────
  // 6. TASKS & WORKFLOW MANAGEMENT (LUXURY CREAM TASK SYNC)
  // ─────────────────────────────────────────────────────────────
  const fetchClientTasks = async (targetClient?: WorkspaceClient) => {
    const c = targetClient || client;
    if (!c) return;
    setLoadingTasks(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id || '';
      const wsId = c.workspace_id || currentWsId || activeWorkspace?.workspaceId || '';
      const res = await fetch(`/api/workspace/tasks?workspaceId=${encodeURIComponent(wsId)}&clientId=${encodeURIComponent(c.id)}&userId=${encodeURIComponent(userId)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.tasks)) {
        setClientTasks(data.tasks);
      }
    } catch (err) {
      console.error('Error fetching client tasks:', err);
    } finally {
      setLoadingTasks(false);
    }
  };

  const handleGeneratePipeline = async () => {
    if (!client || isSyncingPipeline) return;
    setIsSyncingPipeline(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id || '';
      const res = await fetch('/api/workspace/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sync_client_pipeline',
          clientId: client.id,
          projectId: postProductionProject?.id || null,
          workspaceId: client.workspace_id,
          userId,
        }),
      });
      const data = await res.json();
      if (data.success) {
        await fetchClientTasks();
        logClientAudit({
          clientId: client.id,
          workspaceId: currentWsId || client.workspace_id,
          actorId: userId || undefined,
          actorName: userName || userEmail || 'Studio Member',
          actorEmail: userEmail || undefined,
          module: 'tasks',
          actionType: 'CREATE',
          title: 'Auto-Generated Post-Production Task Pipeline',
          description: 'Synchronized 7-stage wedding post-production task pipeline for this client.',
        });
      }
    } catch (err) {
      console.error('Error generating pipeline:', err);
    } finally {
      setIsSyncingPipeline(false);
    }
  };

  const handleToggleClientTask = async (taskId: string, currentStatus: string) => {
    const isCompleted = currentStatus !== 'completed';
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id || '';
    const nowIso = new Date().toISOString();
    
    // Optimistic update
    const toggledTask = clientTasks.find(t => t.id === taskId);
    setClientTasks(prev => prev.map(t => t.id === taskId ? { 
      ...t, 
      status: isCompleted ? 'completed' : 'todo',
      is_completed: isCompleted,
      completed_at: isCompleted ? nowIso : null 
    } : t));
    try {
      await fetch('/api/workspace/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'toggle_completion',
          taskId,
          isCompleted,
          userId,
        }),
      });
      if (client && toggledTask) {
        logClientAudit({
          clientId: client.id,
          workspaceId: currentWsId || client.workspace_id,
          actorId: userId || undefined,
          actorName: userName || userEmail || 'Studio Member',
          actorEmail: userEmail || undefined,
          module: 'tasks',
          actionType: 'STATUS_CHANGE',
          title: `${isCompleted ? 'Completed' : 'Reopened'} Task: ${toggledTask.title}`,
          oldValue: currentStatus,
          newValue: isCompleted ? 'completed' : 'todo',
        });
      }
    } catch (err) {
      console.error('Error toggling task:', err);
      fetchClientTasks();
    }
  };

  const handleToggleClientChecklistItem = async (taskId: string, itemId: string, completed: boolean) => {
    const task = clientTasks.find(t => t.id === taskId);
    if (!task) return;
    const updatedChecklist = (task.checklist_items || []).map((ci: any) =>
      ci.id === itemId ? { ...ci, is_completed: completed } : ci
    );
    // Optimistic update
    setClientTasks(prev => prev.map(t => t.id === taskId ? { ...t, checklist_items: updatedChecklist } : t));
    try {
      await fetch('/api/workspace/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_checklist',
          taskId,
          checklistItems: updatedChecklist,
        }),
      });
    } catch (err) {
      console.error('Error updating checklist:', err);
      fetchClientTasks();
    }
  };

  const handleOpenEditTask = (task: any) => {
    setEditingTask(task);
    setNewClientTaskTitle(task.title || '');
    setNewClientTaskDesc(task.description || '');
    setNewClientTaskCategory(task.category || 'POST_PRODUCTION');
    setNewClientTaskPriority(task.priority || 'medium');
    setNewClientTaskDueDate(task.due_date ? String(task.due_date).split('T')[0] : '');
    setNewClientTaskDueTime(task.due_time || '');
    setNewClientTaskAssignee(task.assigned_to || '');
    setShowClientTaskModal(true);
  };

  const handleSaveClientTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingTask || !client || !newClientTaskTitle.trim()) return;
    setIsSubmittingTask(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id || '';
      const wsId = client.workspace_id || currentWsId || activeWorkspace?.workspaceId || '';
      const taskTitle = newClientTaskTitle.trim();

      if (editingTask) {
        // Edit existing task via PATCH
        const res = await fetch('/api/workspace/tasks', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'task',
            id: editingTask.id,
            updates: {
              title: taskTitle,
              description: newClientTaskDesc.trim() || null,
              category: newClientTaskCategory,
              priority: newClientTaskPriority,
              due_date: newClientTaskDueDate || null,
              due_time: newClientTaskDueTime || null,
              assigned_to: newClientTaskAssignee || null,
            },
            actorName: userName || userEmail || 'Studio Member',
            actorEmail: userEmail || null,
            userId,
          }),
        });
        const data = await res.json();
        if (data.success) {
          setClientTasks(prev => prev.map(t => t.id === editingTask.id ? { 
            ...t, 
            ...data.task, 
            title: taskTitle, 
            description: newClientTaskDesc.trim() || null, 
            category: newClientTaskCategory, 
            priority: newClientTaskPriority, 
            due_date: newClientTaskDueDate || null, 
            due_time: newClientTaskDueTime || null, 
            assigned_to: newClientTaskAssignee || null 
          } : t));
          setShowClientTaskModal(false);
          setEditingTask(null);
          setNewClientTaskTitle('');
          setNewClientTaskDesc('');
          setNewClientTaskDueDate('');
          setNewClientTaskDueTime('');
          setNewClientTaskAssignee('');
          fetchClientTasks();
          logClientAudit({
            clientId: client.id,
            workspaceId: currentWsId || client.workspace_id,
            actorId: userId || undefined,
            actorName: userName || userEmail || 'Studio Member',
            actorEmail: userEmail || undefined,
            module: 'tasks',
            actionType: 'UPDATE',
            title: `Updated Task: ${taskTitle}`,
            description: `Category: ${newClientTaskCategory} • Priority: ${newClientTaskPriority}${newClientTaskDueDate ? ` • Due: ${newClientTaskDueDate}` : ''}`,
            newValue: taskTitle,
          });
        }
      } else {
        // Create new task
        const res = await fetch('/api/workspace/tasks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'create_task',
            taskData: {
              workspace_id: wsId,
              client_id: client.id,
              created_by: userId,
              title: taskTitle,
              description: newClientTaskDesc.trim() || undefined,
              category: newClientTaskCategory,
              priority: newClientTaskPriority,
              due_date: newClientTaskDueDate || undefined,
              due_time: newClientTaskDueTime || undefined,
              assigned_to: newClientTaskAssignee || undefined,
              is_personal: false,
            },
          }),
        });
        const data = await res.json();
        if (data.success) {
          if (data.task) {
            setClientTasks(prev => [data.task, ...prev.filter(t => t.id !== data.task.id)]);
          }
          setShowClientTaskModal(false);
          setNewClientTaskTitle('');
          setNewClientTaskDesc('');
          setNewClientTaskDueDate('');
          setNewClientTaskDueTime('');
          setNewClientTaskAssignee('');
          fetchClientTasks();
          logClientAudit({
            clientId: client.id,
            workspaceId: currentWsId || client.workspace_id,
            actorId: userId || undefined,
            actorName: userName || userEmail || 'Studio Member',
            actorEmail: userEmail || undefined,
            module: 'tasks',
            actionType: 'CREATE',
            title: `Created Task: ${taskTitle}`,
            description: `Category: ${newClientTaskCategory} • Priority: ${newClientTaskPriority}${newClientTaskDueDate ? ` • Due: ${newClientTaskDueDate}` : ''}`,
            newValue: taskTitle,
          });
        }
      }
    } catch (err) {
      console.error('Error saving task:', err);
    } finally {
      setIsSubmittingTask(false);
    }
  };

  const handleDeleteClientTask = async (taskId: string) => {
    if (!confirm('Are you sure you want to delete this task?')) return;
    const removedTask = clientTasks.find(t => t.id === taskId);
    setClientTasks(prev => prev.filter(t => t.id !== taskId));
    try {
      await fetch(`/api/workspace/tasks?type=task&id=${taskId}`, { method: 'DELETE' });
      if (client && removedTask) {
        logClientAudit({
          clientId: client.id,
          workspaceId: currentWsId || client.workspace_id,
          actorId: userId || undefined,
          actorName: userName || userEmail || 'Studio Member',
          actorEmail: userEmail || undefined,
          module: 'tasks',
          actionType: 'DELETE',
          title: `Deleted Task: ${removedTask.title}`,
          oldValue: removedTask.title,
        });
      }
    } catch (err) {
      console.error('Error deleting task:', err);
      fetchClientTasks();
    }
  };

  const portalUrl = typeof window !== 'undefined' ? `${window.location.origin}/p/client/${extended.portal_token}` : `/p/client/${extended.portal_token}`;

  const copyPortalLink = () => {
    navigator.clipboard.writeText(portalUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const copyClientCode = () => {
    if (extended.client_code) {
      navigator.clipboard.writeText(extended.client_code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    }
  };

  const shareOnWhatsApp = () => {
    const pinSection = extended.portal_enabled !== false
      ? `🔐 *Access PIN:* ${extended.portal_pin}\n\nPlease enter your 6-digit PIN to access your wedding space anytime!`
      : `✨ PIN protection is currently turned off — tap the link to open your wedding space directly!`;
    const msg = `Namaste ${name} Ji! 🙏\nHere is your personal StudioCore Wedding Portal to access your Event Schedule, Quotations, Post-Production status & Google Drive delivery links:\n\n🔗 *Portal Link:* ${portalUrl}\n${pinSection}`;
    const cleanPhone = phone.replace(/[^0-9]/g, '');
    const waUrl = cleanPhone 
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}` 
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
    window.open(waUrl, '_blank');
  };

  // Loading View (Fast Cream Skeleton matching route loading.tsx)
  if (!isMounted || (loading && !client)) {
    return (
      <div className="min-h-screen bg-[#FAF9F5] pb-24 pt-2 px-4 sm:px-6 lg:px-8 animate-pulse">
        <div className="w-full space-y-6">
          <div className="flex items-center justify-between">
            <div className="h-9 w-44 rounded-xl bg-[#EAE5DA]/60" />
            <div className="h-4 w-36 rounded-lg bg-[#EAE5DA]/50" />
          </div>
          <div className="bg-[#FFFDF9] rounded-3xl p-6 sm:p-7 border border-[#EAE5DA] flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex items-center gap-4 sm:gap-5">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl bg-amber-200/60 shrink-0" />
              <div className="space-y-2.5">
                <div className="h-7 w-56 rounded-xl bg-stone-200/80" />
                <div className="h-4 w-40 rounded-lg bg-stone-200/60" />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="h-11 w-52 rounded-2xl bg-[#EAE5DA]/60" />
              <div className="h-11 w-28 rounded-2xl bg-[#EAE5DA]/60" />
            </div>
          </div>
          <div className="flex gap-2 overflow-hidden">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-10 w-36 rounded-2xl bg-[#FFFDF9] border border-[#EAE5DA] shrink-0" />
            ))}
          </div>
          <div className="bg-[#FFFDF9] rounded-3xl p-6 border border-[#EAE5DA] grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="h-40 rounded-2xl bg-stone-100/80" />
            <div className="h-40 rounded-2xl bg-stone-100/80" />
            <div className="h-40 rounded-2xl bg-stone-100/80" />
          </div>
        </div>
      </div>
    );
  }

  // Error View
  if (errorMsg || !client) {
    return (
      <div className="min-h-screen bg-[#FAF9F5] p-12 text-center text-slate-900 space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 mx-auto flex items-center justify-center">
          <AlertTriangle className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-black text-slate-900">Client Workspace Not Found</h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto">{errorMsg || 'Please return to Clients Directory.'}</p>
        <Link
          href="/workspace/clients"
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-amber-400 hover:bg-amber-500 font-black text-xs text-slate-900 rounded-xl shadow-xs transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Clients Directory
        </Link>
      </div>
    );
  }

  const clientInitials = getClientInitials(name);

  // Group deliverables by category
  const photoDeliverables = Array.isArray(postProductionProject?.deliverables) ? postProductionProject.deliverables.filter(d => d.category === 'photos') : [];
  const videoDeliverables = Array.isArray(postProductionProject?.deliverables) ? postProductionProject.deliverables.filter(d => d.category === 'videos') : [];
  const albumDeliverables = Array.isArray(postProductionProject?.deliverables) ? postProductionProject.deliverables.filter(d => d.category === 'albums') : [];
  const customDeliverables = Array.isArray(postProductionProject?.deliverables) ? postProductionProject.deliverables.filter(d => !['photos', 'videos', 'albums'].includes(d.category)) : [];

  return (
    <div className="min-h-screen bg-[#FAF9F5] text-slate-900 pb-24 pt-2 px-4 sm:px-6 lg:px-8">
      <div className="w-full space-y-6">

        {/* ── BREADCRUMB & BACK BUTTON ── */}
        <div className="flex items-center justify-between">
          <Link
            href="/workspace/clients"
            className="inline-flex items-center gap-2 text-xs font-black text-slate-600 hover:text-amber-900 bg-white hover:bg-amber-50/70 border border-[#EAE5DA] px-3.5 py-2 rounded-xl transition shadow-2xs"
          >
            <ArrowLeft className="w-4 h-4 text-amber-600" />
            Back to Clients Directory
          </Link>

          <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
            <span>Clients</span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-slate-900 font-black">{name}</span>
          </div>
        </div>

        {/* ── CLIENT HERO PROFILE CARD (INITIALS AVATAR - NO HEX CODE) ── */}
        <div className="bg-[#FFFDF9] rounded-3xl p-6 sm:p-7 border border-[#EAE5DA] shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-center gap-4 sm:gap-5">
            {/* INITIALS GRADIENT AVATAR */}
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl bg-gradient-to-br from-amber-400 via-yellow-500 to-amber-600 text-slate-950 flex items-center justify-center font-black text-2xl sm:text-3xl shrink-0 shadow-md border border-amber-300 select-none tracking-wider">
              {clientInitials}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">{name}</h1>
              </div>

              <div className="flex flex-wrap items-center gap-y-1 gap-x-4 text-xs text-slate-600 font-medium">
                <span className="flex items-center gap-1.5 text-slate-900 font-bold">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                  {eventType}
                </span>
                {phone && (
                  <>
                    <span className="text-slate-300">•</span>
                    <span className="flex items-center gap-1.5 text-slate-700 font-bold">
                      <Phone className="w-3.5 h-3.5 text-slate-400" />
                      {phone}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Right Action: [Status] -> [Salesperson] -> [Project Manager] -> [History] -> [Share] (Compact Single Line with Tiny Labels) */}
          <div className="flex flex-wrap items-end gap-2 shrink-0">
            {/* 1. Status Dropdown */}
            <div className="flex items-center">
              <ClientStatusDropdown
                status={status}
                clientId={client?.id}
                size="sm"
                disabled={isReadOnly}
                onStatusChange={async (newStatus) => {
                  const prevStatus = status;
                  setStatus(newStatus);
                  if (client) {
                    const updatedSnap = { ...client, status: newStatus };
                    setClient(prev => prev ? { ...prev, status: newStatus } : null);
                    syncClientBrowserCache(updatedSnap as WorkspaceClient, activeWorkspace?.workspaceId || currentWsId);
                    try {
                      await supabase
                        .from('workspace_clients')
                        .update({ status: newStatus, updated_at: new Date().toISOString() })
                        .eq('id', client.id);
                      if (typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('workspace_client_updated', { detail: { clientId: client.id, status: newStatus } }));
                      }
                      logClientAudit({
                        clientId: client.id,
                        workspaceId: currentWsId,
                        actorName: userName || userEmail || 'Studio Member',
                        actorEmail: userEmail,
                        module: 'overview',
                        actionType: 'STATUS_CHANGE',
                        title: `Client status changed to ${newStatus.toUpperCase()}`,
                        description: `Updated client lifecycle status from ${prevStatus} to ${newStatus}.`,
                        oldValue: prevStatus,
                        newValue: newStatus,
                      });
                    } catch (err) {
                      console.error('Error updating status:', err);
                    }
                  }
                }}
              />
            </div>

            {/* 2. Salesperson ("Booked By") Compact Single-Line Dropdown */}
            <div className="w-[175px] sm:w-[195px]">
              <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-400 leading-none mb-1 pl-0.5">
                Salesperson
              </div>
              <UnifiedTeamAssignDropdown
                selectedId={salespersonId}
                selectedName={salespersonName}
                teamMembers={teamMembers}
                hideRoleInTrigger={true}
                triggerClassName="h-9 py-1.5 rounded-xl"
                onSelect={async (mem) => {
                  if (isReadOnly || !client) return;
                  const nextSpId = mem.id || '';
                  const nextSpName = mem.name || '';
                  const prevSpName = salespersonName || 'Unassigned';
                  setSalespersonId(nextSpId);
                  setSalespersonName(nextSpName);

                  const nextCustomData = {
                    ...((client as any).custom_data || {}),
                    salesperson_id: nextSpId || null,
                    salesperson_name: nextSpName || null,
                  };
                  const updatedSnap = {
                    ...client,
                    custom_data: nextCustomData,
                    salesperson_id: nextSpId,
                    salesperson_name: nextSpName,
                  };
                  setClient(prev => prev ? { ...prev, ...updatedSnap } : null);
                  syncClientBrowserCache(updatedSnap as any, activeWorkspace?.workspaceId || currentWsId);

                  try {
                    const { authFetchJson } = await import('@/lib/client-auth-fetch');
                    await authFetchJson(`/api/workspace/clients/${encodeURIComponent(client.id)}?workspace_id=${encodeURIComponent(currentWsId || '')}`, {
                      method: 'PATCH',
                      body: JSON.stringify({
                        clientUpdate: {
                          handled_by: nextSpName || null,
                          custom_data: { ...nextCustomData, handled_by: nextSpName || null },
                        },
                      }),
                    });
                    await authFetchJson('/api/workspace/finance', {
                      method: 'POST',
                      body: JSON.stringify({
                        action: 'assign_team',
                        workspace_id: currentWsId || activeWorkspace?.workspaceId,
                        clientId: client.id,
                        memberName: nextSpName || 'Unassigned',
                      }),
                    }).catch(() => {});
                    logClientAudit({
                      clientId: client.id,
                      workspaceId: currentWsId,
                      actorName: userName || userEmail || 'Studio Member',
                      actorEmail: userEmail,
                      module: 'overview',
                      actionType: 'ASSIGN',
                      title: nextSpName ? `Salesperson assigned: ${nextSpName}` : 'Salesperson cleared',
                      description: `Booked By / Salesperson updated from "${prevSpName}" to "${nextSpName || 'Unassigned'}".`,
                      oldValue: prevSpName,
                      newValue: nextSpName || 'Unassigned',
                    });
                  } catch (err) {
                    console.error('Error saving salesperson:', err);
                  }
                }}
                placeholder={isReadOnly ? (salespersonName || 'No Salesperson') : 'Salesperson...'}
                searchPlaceholder="Search salesperson..."
                disabled={isReadOnly}
                variant="select-input"
                allowClear
              />
            </div>

            {/* 3. Project Manager Compact Single-Line Button */}
            <div className="w-[175px] sm:w-[195px]">
              <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-400 leading-none mb-1 pl-0.5">
                Project Manager
              </div>
              {(() => {
                const activePmName = projectManagerName || extended.project_manager_name || '';
                const pmMember = teamMembers.find((m: any) =>
                  (resolvedPmValue && m.id === resolvedPmValue) ||
                  (activePmName && m.name?.toLowerCase().trim() === activePmName.toLowerCase().trim())
                );
                return (
                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => !isReadOnly && setShowPmAssignModal(true)}
                    title={activePmName ? `Project Manager: ${activePmName}` : 'Assign Project Manager'}
                    className={`w-full h-9 px-2.5 rounded-xl border border-[#EAE5DA] bg-white hover:bg-amber-50/40 hover:border-amber-300 transition flex items-center justify-between gap-2 text-left shadow-xs ${
                      isReadOnly ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {activePmName ? (
                        <>
                          {pmMember?.avatar_url ? (
                            <img
                              src={pmMember.avatar_url}
                              alt={activePmName}
                              className="w-5 h-5 rounded-full object-cover shrink-0 border border-amber-300"
                            />
                          ) : (
                            <span className="w-5 h-5 rounded-full bg-gradient-to-br from-amber-500 to-amber-600 text-white text-[9px] font-black flex items-center justify-center shrink-0">
                              {getMemberInitials(activePmName)}
                            </span>
                          )}
                          <span className="text-xs font-black text-slate-900 truncate">{activePmName}</span>
                        </>
                      ) : (
                        <span className="text-xs font-bold text-slate-400 truncate">Assign PM...</span>
                      )}
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </button>
                );
              })()}
            </div>

            {/* 3. History Button & 4. Share Client Portal Button */}
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowHistoryDrawer(true)}
                title="Audit History"
                aria-label="Audit History"
                className="w-[42px] h-[42px] text-slate-700 bg-white hover:bg-slate-50 border border-[#EAE5DA] rounded-2xl shadow-xs transition flex items-center justify-center cursor-pointer shrink-0"
              >
                <History className="w-4 h-4 text-amber-600" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsEditingSharePin(false);
                  setDraftPortalPin(extended.portal_pin || '');
                  setShowShareModal(true);
                }}
                title="Share Client Portal & PIN"
                aria-label="Share Client Portal & PIN"
                className="w-[42px] h-[42px] text-xs font-black text-slate-900 bg-amber-400 hover:bg-amber-500 rounded-2xl shadow-xs transition flex items-center justify-center cursor-pointer shrink-0"
              >
                <Share2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* ── CLIENT WORKSPACE TABS NAVIGATION (FILTERED BY RBAC CLIENT_MODULES) ── */}
        <div className="flex border-b border-[#EAE5DA] bg-[#FAF8F2] p-1.5 rounded-2xl gap-1 overflow-x-auto shadow-2xs">
          {visibleTabs.map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id as any);
                  if (tab.id === 'tasks' && clientTasks.length === 0) {
                    fetchClientTasks();
                  }
                }}
                className={`flex-1 py-3 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                  active 
                    ? 'bg-amber-400 text-slate-900 shadow-xs' 
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* ─────────────────────────────────────────────────────────────
            TAB 1: OVERVIEW & PROFILE
        ───────────────────────────────────────────────────────────── */}
        {activeTab === 'overview' && allowedModules.includes('overview') && (
          <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Basic Contact Info Card */}
              <div className="bg-[#FFFDF9] p-6 rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4">
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
                  <User className="w-4 h-4 text-amber-600" />
                  Client Profile & Contact Information
                </h3>

                <div className="space-y-3.5 text-xs">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Client / Couple Name</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-white border border-[#EAE5DA] rounded-xl font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 disabled:bg-slate-50 disabled:text-slate-600"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3.5">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Contact Phone</label>
                      <PhoneInputWithCountry
                        value={phone}
                        onChange={(val) => setPhone(val)}
                        disabled={isReadOnly}
                        placeholder="98765 43210"
                      />
                    </div>

                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Email ID</label>
                      <input
                        type="email"
                        disabled={isReadOnly}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="client@gmail.com"
                        className="w-full px-3.5 py-2.5 bg-white border border-[#EAE5DA] rounded-xl font-semibold text-slate-900 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3.5">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Event Type</label>
                      <Searchable3DCreamSelect
                        options={eventTypeOptions}
                        value={eventType}
                        onChange={(val) => !isReadOnly && setEventType(val)}
                        placeholder="Select Event Type..."
                        searchPlaceholder="Search event type..."
                        disabled={isReadOnly}
                      />
                    </div>

                    <div>
                      <label className="font-bold text-slate-700 block mb-1">Main Event Date</label>
                      <input
                        type="date"
                        disabled={isReadOnly}
                        value={eventDate}
                        onChange={(e) => setEventDate(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-white border border-[#EAE5DA] rounded-xl font-bold text-slate-900 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Client Code / ID</label>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-[#EAE5DA] rounded-xl font-mono text-xs font-bold text-slate-800 select-all flex items-center justify-between">
                        <span>{extended.client_code || 'CL-N/A'}</span>
                        <span className="text-[10px] text-slate-400 font-sans font-medium">Permanent Record</span>
                      </div>
                      <button
                        type="button"
                        onClick={copyClientCode}
                        className="px-3.5 py-2.5 bg-white border border-[#EAE5DA] hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-bold transition shadow-2xs shrink-0 flex items-center gap-1.5 cursor-pointer"
                        title="Copy Client Code"
                      >
                        {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
                        <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* WhatsApp Group & Portal Access Card */}
              <div className="bg-[#FFFDF9] p-6 rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4 flex flex-col justify-between">
                <div className="space-y-4">
                  <h3 className="text-sm font-black text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-3">
                    <MessageCircle className="w-4 h-4 text-emerald-600" />
                    WhatsApp Group & Client Portal
                  </h3>

                  <div className="space-y-3 text-xs">
                    <div>
                      <label className="font-bold text-slate-700 block mb-1">WhatsApp Group Invite Link</label>
                      <div className="flex gap-2">
                        <input
                          type="url"
                          disabled={isReadOnly}
                          placeholder="https://chat.whatsapp.com/..."
                          value={extended.whatsapp_group_link}
                          onChange={(e) => setExtended(prev => ({ ...prev, whatsapp_group_link: e.target.value }))}
                          className="flex-1 px-3.5 py-2.5 bg-white border border-[#EAE5DA] rounded-xl font-mono text-xs text-slate-900 focus:outline-none disabled:bg-slate-50 disabled:text-slate-600"
                        />
                        {extended.whatsapp_group_link && (
                          <a
                            href={extended.whatsapp_group_link}
                            target="_blank"
                            rel="noreferrer"
                            className="px-4 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white font-bold rounded-xl flex items-center gap-1 transition"
                          >
                            Open <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div>
                        <label className="font-bold text-slate-700 block mb-1">WhatsApp Group ID (JID)</label>
                        <input
                          type="text"
                          disabled={isReadOnly}
                          placeholder="1203630...@g.us"
                          value={extended.whatsapp_group_id}
                          onChange={(e) => setExtended(prev => ({ ...prev, whatsapp_group_id: e.target.value }))}
                          className="w-full px-3.5 py-2.5 bg-white border border-[#EAE5DA] rounded-xl font-mono text-xs text-slate-900 disabled:bg-slate-50 disabled:text-slate-600"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <label className="font-bold text-slate-700 flex items-center gap-1.5">
                            <span>6-Digit Security PIN</span>
                            {pinSavedNotice && (
                              <span className="text-[10px] font-black text-emerald-600">{pinSavedNotice}</span>
                            )}
                          </label>
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] font-black ${
                              extended.portal_enabled !== false ? 'text-emerald-700' : 'text-slate-400'
                            }`}>
                              {extended.portal_enabled !== false ? 'ON' : 'OFF'}
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={extended.portal_enabled !== false}
                              aria-label="Toggle 6-Digit Security PIN"
                              disabled={isReadOnly || savingPin}
                              onClick={async () => {
                                const nextState = extended.portal_enabled === false;
                                if (!nextState) setIsEditingPin(false);
                                await persistPortalSecuritySettings({ portalEnabled: nextState });
                              }}
                              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none ${
                                isReadOnly || savingPin ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                              } ${
                                extended.portal_enabled !== false ? 'bg-emerald-500' : 'bg-slate-300'
                              }`}
                            >
                              <span
                                className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                                  extended.portal_enabled !== false ? 'translate-x-4' : 'translate-x-0'
                                }`}
                              />
                            </button>
                          </div>
                        </div>

                        {isEditingPin && !isReadOnly ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              inputMode="numeric"
                              autoFocus
                              maxLength={6}
                              placeholder="6-digit PIN"
                              value={draftPortalPin}
                              onChange={(e) => setDraftPortalPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              onKeyDown={async (e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const ok = await persistPortalSecuritySettings({ portalPin: draftPortalPin });
                                  if (ok) setIsEditingPin(false);
                                } else if (e.key === 'Escape') {
                                  setIsEditingPin(false);
                                  setDraftPortalPin(extended.portal_pin || '');
                                }
                              }}
                              className="w-full px-3.5 py-2.5 bg-white border border-amber-400 rounded-xl font-mono font-black tracking-widest text-sm text-amber-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                            />
                            <button
                              type="button"
                              disabled={savingPin}
                              onClick={async () => {
                                const ok = await persistPortalSecuritySettings({ portalPin: draftPortalPin });
                                if (ok) setIsEditingPin(false);
                              }}
                              title="Save PIN"
                              className="p-2.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl transition cursor-pointer shrink-0 disabled:opacity-50"
                            >
                              {savingPin ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                            </button>
                            <button
                              type="button"
                              disabled={savingPin}
                              onClick={() => {
                                setIsEditingPin(false);
                                setDraftPortalPin(extended.portal_pin || '');
                              }}
                              title="Cancel"
                              className="p-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl transition cursor-pointer shrink-0"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2">
                            <div
                              className={`flex-1 px-3.5 py-2.5 border border-[#EAE5DA] rounded-xl font-mono font-black tracking-widest text-sm flex items-center justify-between ${
                                extended.portal_enabled === false
                                  ? 'bg-slate-50 text-slate-400'
                                  : 'bg-slate-50 text-amber-900'
                              }`}
                            >
                              <span>{extended.portal_enabled === false ? 'PIN OFF' : (extended.portal_pin || '------')}</span>
                              <Lock className={`w-3.5 h-3.5 ${extended.portal_enabled === false ? 'text-slate-300' : 'text-amber-600'}`} />
                            </div>
                            {!isReadOnly && (
                              <button
                                type="button"
                                disabled={extended.portal_enabled === false}
                                onClick={() => {
                                  setDraftPortalPin(extended.portal_pin || '');
                                  setIsEditingPin(true);
                                }}
                                title="Edit 6-Digit Security PIN"
                                aria-label="Edit 6-Digit Security PIN"
                                className={`p-2.5 rounded-xl border border-[#EAE5DA] transition shrink-0 ${
                                  extended.portal_enabled === false
                                    ? 'bg-slate-50 text-slate-300 cursor-not-allowed'
                                    : 'bg-white hover:bg-amber-50 text-slate-700 hover:text-amber-800 cursor-pointer shadow-2xs'
                                }`}
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-2xl flex items-center justify-between">
                      <div>
                        <p className="font-black text-amber-900 text-xs">Public Client Portal</p>
                        <p className="text-[11px] text-amber-700 font-mono truncate max-w-[260px]">{portalUrl}</p>
                      </div>
                      <button
                        onClick={copyPortalLink}
                        className="px-3.5 py-2 bg-white hover:bg-amber-100 border border-amber-300 rounded-xl text-xs font-bold text-amber-900 flex items-center gap-1 cursor-pointer"
                      >
                        {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedLink ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                </div>

                {!isReadOnly && (
                  <div className="pt-3 flex justify-end">
                    <button
                      onClick={handleSaveClientDetails}
                      disabled={isSaving}
                      className="px-6 py-2.5 bg-amber-400 hover:bg-amber-500 font-black text-xs text-slate-900 rounded-xl shadow-xs transition flex items-center gap-2 cursor-pointer"
                    >
                      {isSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                      Save Client Details
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* ─── INTERACTIVE STUDIO NOTES & TIMELINE COMMENTS ─── */}
            <div className="bg-[#FFFDF9] p-6 rounded-3xl border border-[#EAE5DA] shadow-xs space-y-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-900 flex items-center justify-center font-bold shadow-2xs">
                    <MessageSquare className="w-4 h-4 text-amber-700" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900">
                      Internal Studio Notes & Timeline Comments
                    </h3>
                    <p className="text-[11px] text-slate-500 font-medium">
                      Private studio records, voice memos, client requests, and production logs.
                    </p>
                  </div>
                </div>
              </div>

              {/* Add New Comment Box */}
              {!isReadOnly && (
                <div className="p-4 bg-[#FAF8F2] rounded-2xl border border-[#EAE5DA] space-y-3 shadow-2xs">
                  <textarea
                    rows={2}
                    value={newCommentText}
                    onChange={(e) => setNewCommentText(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                        e.preventDefault();
                        handleAddStudioComment();
                      }
                    }}
                    placeholder="Add internal studio note, special instruction, or client update... (Press Ctrl+Enter to submit)"
                    className="w-full px-3.5 py-2.5 bg-white border border-[#EAE5DA] rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 resize-none"
                  />

                  <div className="flex items-center justify-between pt-1">
                    <div className="text-[11px] text-slate-500 flex items-center gap-1.5 font-medium">
                      <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                      <span>Posting as: <strong className="text-slate-800 font-bold">{projectManagerName || 'Studio Team'}</strong></span>
                      <span className="text-slate-400 text-[10px] hidden sm:inline">(Ctrl + Enter to send)</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <AiMicButton
                        size="sm"
                        buttonText="AI Voice"
                        showTrailingIcon={false}
                        onInsertComment={(transcribedText) => {
                          if (transcribedText) {
                            handleAddStudioComment(transcribedText, true);
                          }
                        }}
                      />

                      <button
                        type="button"
                        onClick={() => handleAddStudioComment()}
                        disabled={isAddingComment || !newCommentText.trim()}
                        title="Post Studio Note (Ctrl + Enter)"
                        aria-label="Post Note"
                        className="h-8 px-3.5 bg-amber-400 hover:bg-amber-500 disabled:opacity-40 text-slate-900 font-black text-xs rounded-xl shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                      >
                        {isAddingComment ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                        <span>Post Note</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Timeline Stream of Comments */}
              <div className="space-y-3 pt-1">
                {(!extended.studio_comments || extended.studio_comments.length === 0) ? (
                  <div className="p-6 text-center rounded-2xl border border-dashed border-[#EAE5DA] text-slate-400 text-xs">
                    No internal notes recorded yet. Use the box above or Voice AI to log your first studio note.
                  </div>
                ) : (
                  extended.studio_comments.map((comment) => {
                    const d = new Date(comment.created_at);
                    const formattedDate = !isNaN(d.getTime())
                      ? d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
                      : '';
                    const formattedTime = !isNaN(d.getTime())
                      ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })
                      : '';

                    return (
                      <div
                        key={comment.id}
                        className={`p-4 rounded-2xl border transition-all ${
                          comment.is_ai
                            ? 'bg-gradient-to-r from-amber-50/50 via-[#FFFDF9] to-amber-50/20 border-amber-200 shadow-2xs'
                            : 'bg-white border-[#EAE5DA] shadow-2xs'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                              {comment.is_ai ? (
                                <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                              ) : (
                                <User className="w-3.5 h-3.5 text-slate-500" />
                              )}
                              {comment.author_name || 'Studio Team'}
                            </span>

                            {comment.is_ai && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300">
                                🎙️ Voice AI
                              </span>
                            )}

                            <span className="text-slate-300">•</span>

                            <span className="text-[11px] text-slate-500 font-medium">
                              {formattedDate} at {formattedTime}
                            </span>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(comment.text);
                              }}
                              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition"
                              title="Copy Note"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            {!isReadOnly && (
                              <button
                                type="button"
                                onClick={() => handleDeleteStudioComment(comment.id)}
                                className="p-1.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                                title="Delete Note"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">
                          {comment.text}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* ─── 🗑️ DANGER ZONE: SAFE DELETE CLIENT (OWNER ONLY) ─── */}
            {isOwner && (
              <div className="bg-rose-50/50 rounded-3xl border border-rose-200/80 p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h4 className="text-xs font-black text-rose-900 flex items-center gap-1.5">
                    <Trash2 className="w-4 h-4 text-rose-600" />
                    Danger Zone: Delete Client Workspace
                  </h4>
                  <p className="text-[11px] text-rose-700 font-medium max-w-lg">
                    Permanently delete <strong className="font-black text-rose-950">{name || client.name}</strong> and remove all associated finance cards, milestone schedules, quotations, deliverables, and invoices.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowDeleteModal(true)}
                  className="px-4 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black flex items-center gap-2 shadow-sm transition active:scale-95 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Delete Client</span>
                </button>
              </div>
            )}
          </motion.div>
        )}

        {/* ─────────────────────────────────────────────────────────────
            TAB 2: QUOTATIONS & VERSIONS (TWO-WAY SYNCED WITH LEADS CRM)
        ───────────────────────────────────────────────────────────── */}
        {activeTab === 'quotations' && allowedModules.includes('quotations') && (
          <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900">Quotation Proposal Versions</h3>
                <p className="text-xs text-slate-500 font-medium">All proposal versions from CRM. The Final accepted quotation is highlighted in emerald green.</p>
              </div>
              <button
                onClick={() => {
                  quotesCheckedClientIdRef.current = null;
                  fetchLeadQuotationVersions(client);
                }}
                className="px-3.5 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-[#EAE5DA] rounded-xl transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingQuotes ? 'animate-spin text-amber-600' : ''}`} />
                Sync Versions
              </button>
            </div>

            {(quotationDocs.length === 0 && loadingQuotes && !quotesResolved) ? (
              <div className="space-y-4">
                {[1, 2].map((skeletonIdx) => (
                  <div
                    key={skeletonIdx}
                    className="p-5 rounded-3xl border border-[#EAE5DA] bg-[#FFFDF9] flex flex-col md:flex-row md:items-center justify-between gap-5 animate-pulse"
                  >
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-2xl bg-amber-100/80 shrink-0" />
                      <div className="space-y-2">
                        <div className="h-4 w-48 bg-slate-200/80 rounded-lg" />
                        <div className="h-3 w-64 bg-slate-100 rounded-lg" />
                      </div>
                    </div>
                    <div className="flex items-center gap-2 ml-auto">
                      <div className="h-9 w-28 bg-slate-100 rounded-xl" />
                      <div className="h-9 w-28 bg-amber-100/80 rounded-xl" />
                    </div>
                  </div>
                ))}
              </div>
            ) : quotationDocs.length === 0 ? (
              <div className="p-10 text-center bg-[#FFFDF9] rounded-3xl border border-dashed border-[#EAE5DA] space-y-3 shadow-xs">
                <FileText className="w-10 h-10 mx-auto text-amber-500" />
                <h4 className="text-sm font-black text-slate-900">Not Quoted Yet</h4>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  No quotation proposals have been created for this client yet. Quotations created in the Leads CRM will appear here automatically.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {quotationDocs.map((doc, idx) => {
                  const isFinal = Boolean(
                    doc.is_final === true ||
                    doc.content_json?.is_final === true ||
                    ((client as any)?.final_quotation_id && ((client as any).final_quotation_id === doc.template_id || (client as any).final_quotation_id === doc.id)) ||
                    ((extended as any)?.final_quotation_id && ((extended as any).final_quotation_id === doc.template_id || (extended as any).final_quotation_id === doc.id)) ||
                    (finalQuotationDoc && (finalQuotationDoc.template_id === doc.template_id || finalQuotationDoc.id === doc.id))
                  );
                  const qNum = doc.template_id || `Q-${idx + 1}`;
                  const totalAmt = doc.total_amount || doc.financials?.total_amount || doc.content_json?.pricingPage?.finalAmount || client.total_package_amount || 0;

                  return (
                    <div
                      key={doc.template_id || doc.id || idx}
                      className={`p-5 rounded-3xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-5 ${
                        isFinal 
                          ? 'bg-gradient-to-r from-emerald-50/90 via-[#FFFDF9] to-emerald-50/50 border-emerald-400 ring-2 ring-emerald-400/50 shadow-md' 
                          : 'bg-[#FFFDF9] border-[#EAE5DA] hover:border-amber-300'
                      }`}
                    >
                      <div className="flex items-center gap-4">
                        {/* Version Emblem */}
                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-black text-sm shadow-2xs shrink-0 ${
                          isFinal ? 'bg-emerald-500 text-white' : 'bg-amber-100 text-amber-900'
                        }`}>
                          V{doc.version || (idx + 1)}
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <h4 className="text-sm font-black text-slate-900">{doc.title || `Quotation Version ${doc.version || (idx + 1)}`}</h4>
                            {isFinal ? (
                              <span className="px-3 py-1 rounded-full text-xs font-black bg-emerald-500 text-white shadow-xs flex items-center gap-1.5">
                                <Crown className="w-3.5 h-3.5 text-amber-200" />
                                FINAL APPROVED QUOTATION
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                Draft Version
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-slate-600 font-medium">
                            Created / Updated: <span className="font-semibold text-slate-800">{formatDateTime(doc.updated_at || doc.created_at)}</span> • Package Amount: <span className="font-black text-slate-900 font-mono">₹{totalAmt.toLocaleString('en-IN')}</span>
                          </p>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-2.5 ml-auto flex-wrap">
                        {!isFinal ? (
                          !isReadOnly && (
                            <button
                              onClick={() => handleSetFinalQuotation(doc)}
                              disabled={settingFinalId === doc.template_id}
                              className="px-3.5 py-2 text-xs font-black text-slate-800 bg-[#FAF8F5] hover:bg-amber-50 border border-[#D8D0C2] hover:border-amber-400 rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-2xs active:scale-95"
                            >
                              {settingFinalId === doc.template_id ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-600" />
                              ) : (
                                <Crown className="w-3.5 h-3.5 text-amber-600" />
                              )}
                              Finalize Quotation
                            </button>
                          )
                        ) : (
                          <span className="px-3 py-1.5 text-xs font-black text-emerald-800 bg-emerald-100 border border-emerald-300 rounded-xl flex items-center gap-1.5">
                            <CheckCheck className="w-4 h-4 text-emerald-600" /> Approved Final
                          </span>
                        )}

                        {/* Client Preview (Icon only with tooltip) */}
                        <button
                          type="button"
                          onClick={() => {
                            const exactTid = doc.template_id ? encodeURIComponent(doc.template_id) : '';
                            const clientUrl = exactTid
                              ? `/workspace/quotations/builder/templet/${exactTid}?preview=public&token=${exactTid}&internal=true`
                              : `/p/quotation/${doc.public_token || doc.id}?internal=true`;
                            window.open(clientUrl, '_blank');
                          }}
                          title="Client Preview"
                          aria-label="Client Preview"
                          className="w-9 h-9 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-[#EAE5DA] transition flex items-center justify-center shadow-2xs cursor-pointer"
                        >
                          <Eye className="w-4 h-4 text-amber-600" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}

        {/* ─────────────────────────────────────────────────────────────
            TAB 3: EVENTS & BOOKINGS (EXACT BOOKING EVENTS CARD UI)
        ───────────────────────────────────────────────────────────── */}
        {activeTab === 'events' && allowedModules.includes('events') && (
          <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
            <ClientBookingEventsSection
              client={client}
              initialProject={fwProject}
              fallbackEvents={displayedEvents}
              teamMembers={teamMembers as any}
              crewRoles={crewRoles}
              workspaceId={activeWorkspace?.workspaceId || currentWsId || client.workspace_id || ''}
              studioName={activeWorkspace?.studioName || 'Filmify Weddings'}
              isReadOnly={isReadOnly}
              canManage={!isReadOnly}
              hasSyncedFinalQuote={Boolean(finalQuotationDoc)}
              onClientPmUpdated={(pmId, pmName) => {
                setProjectManagerId(pmId || '');
                setProjectManagerName(pmName || '');
                setClient(prev => {
                  if (!prev) return null;
                  const next = {
                    ...prev,
                    project_manager_id: pmId || null,
                    project_manager_name: pmName || null,
                    handled_by: pmName || null,
                  };
                  syncClientBrowserCache(next as WorkspaceClient, activeWorkspace?.workspaceId || currentWsId);
                  return next;
                });
              }}
              onCoupleRenamed={(newName) => {
                setName(newName);
                setClient(prev => {
                  if (!prev) return null;
                  const next = { ...prev, name: newName };
                  syncClientBrowserCache(next as WorkspaceClient, activeWorkspace?.workspaceId || currentWsId);
                  return next;
                });
              }}
              onRefreshParent={() => fetchClientFullData()}
            />
          </motion.div>
        )}

        {/* ─────────────────────────────────────────────────────────────
            TAB: TASKS (DEFAULT LIST VIEW & CARD VIEW SWITCHER, EDITABLE)
        ───────────────────────────────────────────────────────────── */}
        {activeTab === 'tasks' && allowedModules.includes('tasks') && (() => {
          const now = new Date();
          now.setHours(0, 0, 0, 0);

          const total = clientTasks.length;
          const completed = clientTasks.filter(t => t.status === 'completed' || t.is_completed).length;
          const pending = total - completed;
          const overdue = clientTasks.filter(t => t.due_date && t.status !== 'completed' && !t.is_completed && new Date(t.due_date) < now).length;

          const filtered = clientTasks.filter(t => {
            const isDone = t.status === 'completed' || t.is_completed;
            const isOverdue = t.due_date && !isDone && new Date(t.due_date) < now;
            if (taskFilter === 'pending') return !isDone;
            if (taskFilter === 'completed') return isDone;
            if (taskFilter === 'overdue') return isOverdue;
            return true;
          });

          return (
            <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
              {/* Header & Controls */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                    <CheckSquare className="w-5 h-5 text-amber-600" />
                    <span>Tasks</span>
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Track production milestones, checklists, and team deliverables for this client.
                  </p>
                </div>

                <div className="flex items-center gap-2.5 flex-wrap">
                  {/* View Switcher: List View (Default) vs Card View */}
                  <div className="flex items-center gap-1 bg-[#FFFDF9] border border-[#EAE5DA] p-1 rounded-2xl shadow-2xs">
                    <button
                      type="button"
                      onClick={() => setTaskViewMode('list')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer ${
                        taskViewMode === 'list'
                          ? 'bg-amber-400 text-slate-950 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                      title="Switch to List View (Default)"
                    >
                      <List className="w-3.5 h-3.5" />
                      <span>List View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTaskViewMode('card')}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 transition cursor-pointer ${
                        taskViewMode === 'card'
                          ? 'bg-amber-400 text-slate-950 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                      }`}
                      title="Switch to Card View"
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>Card View</span>
                    </button>
                  </div>

                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTask(null);
                        setNewClientTaskTitle('');
                        setNewClientTaskDesc('');
                        setNewClientTaskCategory('POST_PRODUCTION');
                        setNewClientTaskPriority('medium');
                        setNewClientTaskDueDate('');
                        setNewClientTaskDueTime('');
                        setNewClientTaskAssignee('');
                        setShowClientTaskModal(true);
                      }}
                      className="px-4 py-2 text-xs font-black text-slate-900 bg-amber-400 hover:bg-amber-500 border border-amber-300 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4 text-slate-900" />
                      <span>New Task</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Summary Metrics Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 bg-[#FFFDF9] rounded-2xl border border-[#EAE5DA] shadow-2xs">
                  <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Tasks</div>
                  <div className="text-2xl font-black text-slate-900 font-mono mt-1">{total}</div>
                </div>

                <div className="p-4 bg-[#FFFDF9] rounded-2xl border border-[#EAE5DA] shadow-2xs">
                  <div className="text-[11px] font-bold text-amber-800 uppercase tracking-wider">Pending</div>
                  <div className="text-2xl font-black text-amber-800 font-mono mt-1">{pending}</div>
                </div>

                <div className="p-4 bg-[#FFFDF9] rounded-2xl border border-[#EAE5DA] shadow-2xs">
                  <div className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">Completed</div>
                  <div className="text-2xl font-black text-emerald-700 font-mono mt-1">{completed}</div>
                </div>

                <div className={`p-4 rounded-2xl border shadow-2xs ${
                  overdue > 0 ? 'bg-rose-50 border-rose-200' : 'bg-[#FFFDF9] border-[#EAE5DA]'
                }`}>
                  <div className={`text-[11px] font-bold uppercase tracking-wider ${
                    overdue > 0 ? 'text-rose-700 font-black' : 'text-slate-500'
                  }`}>
                    {overdue > 0 ? '⚠️ Overdue' : 'Overdue'}
                  </div>
                  <div className={`text-2xl font-black font-mono mt-1 ${
                    overdue > 0 ? 'text-rose-700' : 'text-slate-900'
                  }`}>
                    {overdue}
                  </div>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="flex items-center gap-2 border-b border-[#EAE5DA] pb-3">
                {[
                  { id: 'all', label: `All (${total})` },
                  { id: 'pending', label: `Pending (${pending})` },
                  { id: 'completed', label: `Completed (${completed})` },
                  { id: 'overdue', label: `Overdue (${overdue})` },
                ].map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTaskFilter(f.id as any)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                      taskFilter === f.id
                        ? 'bg-amber-400 text-slate-900 shadow-2xs'
                        : 'bg-white hover:bg-slate-50 text-slate-600 border border-[#EAE5DA]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Tasks Content: List View (Default) or Card View */}
              {loadingTasks ? (
                <div className="py-16 text-center text-slate-400 space-y-2">
                  <RefreshCw className="w-6 h-6 mx-auto animate-spin text-amber-600" />
                  <p className="text-xs font-bold">Loading tasks...</p>
                </div>
              ) : filtered.length === 0 ? (
                <div className="p-12 text-center bg-[#FFFDF9] rounded-3xl border border-dashed border-[#EAE5DA] space-y-4 max-w-md mx-auto shadow-xs">
                  <div className="w-16 h-16 bg-amber-100 text-amber-800 rounded-3xl flex items-center justify-center mx-auto shadow-2xs">
                    <CheckSquare className="w-8 h-8 text-amber-600" />
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-slate-900">No Tasks in this View</h4>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                      No tasks recorded for this client yet. Create production tasks or milestones to keep team deliverables on schedule.
                    </p>
                  </div>
                  {!isReadOnly && (
                    <div className="flex items-center justify-center gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTask(null);
                          setNewClientTaskTitle('');
                          setNewClientTaskDesc('');
                          setNewClientTaskCategory('POST_PRODUCTION');
                          setNewClientTaskPriority('medium');
                          setNewClientTaskDueDate('');
                          setNewClientTaskDueTime('');
                          setNewClientTaskAssignee('');
                          setShowClientTaskModal(true);
                        }}
                        className="px-4 py-2.5 bg-amber-400 hover:bg-amber-500 text-slate-900 font-black text-xs rounded-xl shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Plus className="w-4 h-4 text-slate-900" />
                        <span>Add New Task</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : taskViewMode === 'list' ? (
                /* ── DEFAULT: CLEAN HIGH-DENSITY LIST VIEW ── */
                <div className="space-y-2.5">
                  {filtered.map((task) => {
                    const isDone = task.status === 'completed' || task.is_completed;
                    const isOverdue = task.due_date && !isDone && new Date(task.due_date) < now;
                    const diffDays = isOverdue
                      ? Math.max(1, Math.floor((now.getTime() - new Date(task.due_date).getTime()) / (1000 * 60 * 60 * 24)))
                      : 0;

                    const checklist = Array.isArray(task.checklist_items) ? task.checklist_items : [];
                    const clCompleted = checklist.filter((ci: any) => ci.is_completed).length;
                    const clTotal = checklist.length;

                    const assigneeId = task.assigned_to;
                    const assignee = assigneeId
                      ? teamMembers.find(m => m.id === assigneeId || (m.name && m.name.toLowerCase() === assigneeId.toLowerCase()))
                      : null;
                    const displayName = assignee?.name || task.assigned_to || null;
                    const avatar = assignee?.avatar_url;

                    return (
                      <div
                        key={task.id}
                        className={`p-4 sm:p-4.5 rounded-2xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                          isDone
                            ? 'bg-[#FAF8F5]/80 border-[#EAE5DA] opacity-85'
                            : isOverdue
                            ? 'bg-[#FFFDF9] border-rose-300 ring-1 ring-rose-300/40 shadow-xs'
                            : 'bg-[#FFFDF9] border-[#EAE5DA] hover:border-amber-300 shadow-2xs'
                        }`}
                      >
                        {/* Left: Checkbox + Title + Description + Badges + Timestamps */}
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <button
                            type="button"
                            disabled={isReadOnly}
                            onClick={() => !isReadOnly && handleToggleClientTask(task.id, task.status)}
                            className={`w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 transition ${
                              isReadOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                            } ${
                              isDone
                                ? 'bg-emerald-500 border-emerald-500 text-white'
                                : 'border-slate-300 hover:border-amber-500 bg-white'
                            }`}
                          >
                            {isDone && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </button>

                          <div className="space-y-1.5 min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className={`text-sm font-black text-slate-900 leading-snug ${
                                isDone ? 'line-through text-slate-400' : ''
                              }`}>
                                {task.title}
                              </h4>

                              <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-200">
                                {task.category?.replace(/_/g, ' ') || 'GENERAL'}
                              </span>

                              {task.priority === 'urgent' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-100 text-rose-800 border border-rose-200">
                                  Urgent
                                </span>
                              )}
                              {task.priority === 'high' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-900 border border-amber-300">
                                  High
                                </span>
                              )}
                              {isOverdue && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-50 text-rose-700 border border-rose-200 animate-pulse flex items-center gap-1">
                                  ⚠️ Overdue {diffDays}d
                                </span>
                              )}
                            </div>

                            {task.description && (
                              <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                                {task.description}
                              </p>
                            )}

                            {/* Checklist count if present */}
                            {clTotal > 0 && (
                              <div className="text-[11px] font-bold text-slate-500 flex items-center gap-2 pt-0.5">
                                <span>Checklist: {clCompleted}/{clTotal} ({Math.round((clCompleted / clTotal) * 100)}%)</span>
                              </div>
                            )}

                            {/* Created Date & Time and Completed Date & Time */}
                            <div className="flex items-center gap-3 text-[11px] text-slate-500 font-medium flex-wrap pt-0.5">
                              {task.created_at && (
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                  <span>Created: <strong className="text-slate-700 font-semibold">{formatDateTime(task.created_at)}</strong></span>
                                </span>
                              )}
                              {isDone && (task.completed_at || task.updated_at) && (
                                <span className="flex items-center gap-1 text-emerald-700">
                                  <CheckCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>Completed: <strong className="text-emerald-800 font-semibold">{formatDateTime(task.completed_at || task.updated_at)}</strong></span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Right: Deadline, Assignee, Status, Edit & Delete */}
                        <div className="flex items-center gap-2.5 shrink-0 self-end md:self-center flex-wrap">
                          {/* Due date */}
                          {task.due_date ? (
                            <span className="flex items-center gap-1 font-mono text-[11px] font-semibold text-slate-700 bg-white border border-[#EAE5DA] px-2.5 py-1 rounded-xl shadow-2xs">
                              <Calendar className="w-3 h-3 text-amber-600 shrink-0" />
                              <span>{formatTaskDueDateTime(task.due_date, task.due_time)}</span>
                            </span>
                          ) : (
                            <span className="text-slate-400 text-[11px] italic">No deadline</span>
                          )}

                          {/* Assignee */}
                          {displayName && (
                            <div className="flex items-center gap-1.5 bg-amber-50/80 border border-amber-200/80 px-2 py-1 rounded-xl shadow-2xs" title={`Assigned to: ${displayName}`}>
                              {avatar ? (
                                <img src={avatar} alt="" className="w-4 h-4 rounded-full object-cover shrink-0" />
                              ) : (
                                <div className="w-4 h-4 rounded-full bg-amber-500 text-white text-[9px] font-black flex items-center justify-center shrink-0">
                                  {displayName.slice(0, 1).toUpperCase()}
                                </div>
                              )}
                              <span className="text-[11px] font-bold text-slate-800 max-w-[100px] truncate">
                                {displayName}
                              </span>
                            </div>
                          )}

                          {/* Status Badge */}
                          <span className={`px-2.5 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider border shadow-2xs ${
                            isDone 
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300' 
                              : isOverdue 
                              ? 'bg-rose-100 text-rose-800 border-rose-300' 
                              : 'bg-amber-100 text-amber-900 border-amber-200'
                          }`}>
                            {isDone ? 'Completed' : 'In Progress'}
                          </span>

                          {/* Actions: Edit & Delete */}
                          {!isReadOnly && (
                            <div className="flex items-center gap-1 border-l border-[#EAE5DA] pl-2">
                              <button
                                type="button"
                                onClick={() => handleOpenEditTask(task)}
                                className="p-1.5 text-slate-400 hover:text-amber-700 hover:bg-amber-50 rounded-xl transition cursor-pointer"
                                title="Edit Task"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteClientTask(task.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition cursor-pointer"
                                title="Delete Task"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* ── CARD VIEW ── */
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filtered.map((task) => {
                    const isDone = task.status === 'completed' || task.is_completed;
                    const isOverdue = task.due_date && !isDone && new Date(task.due_date) < now;
                    const diffDays = isOverdue
                      ? Math.max(1, Math.floor((now.getTime() - new Date(task.due_date).getTime()) / (1000 * 60 * 60 * 24)))
                      : 0;

                    const checklist = Array.isArray(task.checklist_items) ? task.checklist_items : [];
                    const clCompleted = checklist.filter((ci: any) => ci.is_completed).length;
                    const clTotal = checklist.length;

                    return (
                      <div
                        key={task.id}
                        className={`p-5 rounded-3xl border transition-all space-y-3.5 flex flex-col justify-between ${
                          isDone
                            ? 'bg-[#FAF8F5]/80 border-[#EAE5DA] opacity-80'
                            : isOverdue
                            ? 'bg-[#FFFDF9] border-rose-300 ring-1 ring-rose-300/40 shadow-xs'
                            : 'bg-[#FFFDF9] border-[#EAE5DA] hover:border-amber-300 shadow-xs'
                        }`}
                      >
                        <div className="space-y-3">
                          {/* Badges Row */}
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-200">
                                {task.category?.replace(/_/g, ' ') || 'GENERAL'}
                              </span>

                              {task.priority === 'urgent' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-100 text-rose-800 border border-rose-200">
                                  Urgent
                                </span>
                              )}
                              {task.priority === 'high' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-900 border border-amber-300">
                                  High
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1">
                              {isOverdue && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-50 text-rose-700 border border-rose-200 animate-pulse flex items-center gap-1">
                                  ⚠️ Overdue {diffDays}d
                                </span>
                              )}

                              {!isReadOnly && (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditTask(task)}
                                    className="p-1 text-slate-400 hover:text-amber-700 rounded-lg transition cursor-pointer"
                                    title="Edit Task"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteClientTask(task.id)}
                                    className="p-1 text-slate-400 hover:text-rose-600 rounded-lg transition cursor-pointer"
                                    title="Delete Task"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          {/* Task Title & Completion Checkbox */}
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              disabled={isReadOnly}
                              onClick={() => !isReadOnly && handleToggleClientTask(task.id, task.status)}
                              className={`w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 transition ${
                                isReadOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                              } ${
                                isDone
                                  ? 'bg-emerald-500 border-emerald-500 text-white'
                                  : 'border-slate-300 hover:border-amber-500 bg-white'
                              }`}
                            >
                              {isDone && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                            </button>

                            <div className="flex-1 min-w-0">
                              <h4 className={`text-sm font-black text-slate-900 leading-snug ${
                                isDone ? 'line-through text-slate-400' : ''
                              }`}>
                                {task.title}
                              </h4>
                              {task.description && (
                                <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                                  {task.description}
                                </p>
                              )}
                            </div>
                          </div>

                          {/* Interactive Checklist */}
                          {clTotal > 0 && (
                            <div className="p-3 bg-[#FAF8F2] rounded-2xl border border-[#EAE5DA] space-y-2">
                              <div className="flex items-center justify-between text-[10px] font-bold text-slate-600">
                                <span>Checklist ({clCompleted}/{clTotal})</span>
                                <span className="font-mono">{Math.round((clCompleted / clTotal) * 100)}%</span>
                              </div>
                              <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-amber-500 transition-all duration-300"
                                  style={{ width: `${(clCompleted / clTotal) * 100}%` }}
                                />
                              </div>

                              <div className="space-y-1.5 pt-1">
                                {checklist.map((ci: any) => (
                                  <label
                                    key={ci.id}
                                    className={`flex items-center gap-2 text-xs text-slate-700 select-none group ${isReadOnly ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={isReadOnly}
                                      checked={!!ci.is_completed}
                                      onChange={(e) => !isReadOnly && handleToggleClientChecklistItem(task.id, ci.id, e.target.checked)}
                                      className={`rounded text-amber-500 focus:ring-amber-400 w-3.5 h-3.5 border-slate-300 ${isReadOnly ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                                    />
                                    <span className={`text-[11px] group-hover:text-slate-900 ${
                                      ci.is_completed ? 'line-through text-slate-400' : ''
                                    }`}>
                                      {ci.title}
                                    </span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Created & Completed Timestamps in Card */}
                          <div className="text-[11px] text-slate-500 space-y-1 pt-1 border-t border-slate-100">
                            {task.created_at && (
                              <div className="flex items-center gap-1.5">
                                <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                                <span>Created: <strong className="text-slate-700 font-semibold">{formatDateTime(task.created_at)}</strong></span>
                              </div>
                            )}
                            {isDone && (task.completed_at || task.updated_at) && (
                              <div className="flex items-center gap-1.5 text-emerald-700">
                                <CheckCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>Completed: <strong className="text-emerald-800 font-semibold">{formatDateTime(task.completed_at || task.updated_at)}</strong></span>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Footer Details */}
                        <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px] text-slate-500 gap-2 flex-wrap">
                          <div className="flex items-center gap-2 min-w-0 flex-wrap">
                            {task.due_date ? (
                              <span className="flex items-center gap-1 font-mono text-[11px] font-semibold text-slate-700">
                                <Calendar className="w-3 h-3 text-amber-600 shrink-0" />
                                <span>{formatTaskDueDateTime(task.due_date, task.due_time)}</span>
                              </span>
                            ) : (
                              <span className="text-slate-400 text-[11px]">No deadline</span>
                            )}

                            {/* Assigned Member Avatar Pill */}
                            {(() => {
                              const assigneeId = task.assigned_to;
                              const assignee = assigneeId
                                ? teamMembers.find(m => m.id === assigneeId || (m.name && m.name.toLowerCase() === assigneeId.toLowerCase()))
                                : null;
                              if (!assignee && !task.assigned_to) return null;
                              const displayName = assignee?.name || task.assigned_to || 'Assigned';
                              const avatar = assignee?.avatar_url;
                              return (
                                <div className="flex items-center gap-1 bg-amber-50/70 border border-amber-200/80 px-1.5 py-0.5 rounded-full" title={`Assigned to: ${displayName}`}>
                                  {avatar ? (
                                    <img src={avatar} alt="" className="w-3.5 h-3.5 rounded-full object-cover shrink-0" />
                                  ) : (
                                    <div className="w-3.5 h-3.5 rounded-full bg-amber-500 text-white text-[8px] font-black flex items-center justify-center shrink-0">
                                      {displayName.slice(0, 1).toUpperCase()}
                                    </div>
                                  )}
                                  <span className="text-[10px] font-bold text-slate-700 truncate max-w-[80px]">
                                    {displayName}
                                  </span>
                                </div>
                              );
                            })()}
                          </div>

                          <span className={`font-bold text-[11px] shrink-0 ${isDone ? 'text-emerald-600' : 'text-amber-800'}`}>
                            {isDone ? 'Completed' : 'In Progress'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          );
        })()}

        {/* ─────────────────────────────────────────────────────────────
            TAB 4: POST-PRODUCTION CHECKLIST (FULL FEATURE ENGINE)
        ───────────────────────────────────────────────────────────── */}
        {activeTab === 'post_production' && allowedModules.includes('post_production') && (
          <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900">Post-Production Deliverables Card</h3>
                <p className="text-xs text-slate-500 font-medium">
                  Segments (Pre-Wedding, Wedding, Reception), categories (Photos, Videos, Albums), deliverables, live status badges, and drive links.
                </p>
              </div>
              <Link
                href="/workspace/post-production"
                className="px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-amber-50 border border-[#EAE5DA] rounded-xl transition flex items-center gap-1.5 shadow-2xs"
              >
                <Film className="w-3.5 h-3.5 text-amber-600" />
                Open Master Post-Prod Board
              </Link>
            </div>

            {loadingPostProd ? (
              <div className="py-12 text-center text-slate-400 space-y-2">
                <RefreshCw className="w-6 h-6 mx-auto animate-spin text-amber-600" />
                <p className="text-xs font-bold">Loading deliverables...</p>
              </div>
            ) : (
              <TabErrorBoundary moduleName="Post-Production">
                <div className="space-y-4 [&_button[title*='History']_span]:hidden [&_button[title*='History']]:px-2.5 [&_button[title*='History']]:gap-0">
                  <PostProductionCard
                    project={postProdProjectData}
                    teamMembers={teamMembers.map(m => ({
                      ...m,
                      isInHouse: isInHouseMember(m),
                      hasPMAccess: true
                    }))}
                    quotations={quotationDocs}
                    eventTypes={eventTypes.map(t => ({ name: t }))}
                    isExpanded={true}
                    isReadOnly={isReadOnly}
                    isOwner={isOwner}
                    isAssignedView={false}
                    isAllView={true}
                    canManage={!isReadOnly}
                    currentUser={{ id: userId || undefined, name: userName || userEmail || '', role: isOwner ? 'Studio Owner' : 'Team Member' }}
                    currentMemberId={(activeWorkspace as any)?.memberId || userId || null}
                    onToggleExpand={() => {}}
                    onUpdateProject={handleUpdatePostProdProject}
                    onOpenComments={(itemId, title) => {
                      const matched = postProdProjectData?.deliverables?.find(d => d.id === itemId);
                      if (matched) {
                        setActiveDrawerDeliverable(matched);
                        setDrawerInitialTab('comments');
                      }
                    }}
                    onOpenDrive={(itemId, currentLink) => {
                      const matched = postProdProjectData?.deliverables?.find(d => d.id === itemId);
                      if (matched) {
                        setActiveDrawerDeliverable(matched);
                        setDrawerInitialTab('links');
                      }
                    }}
                  />

                  {activeDrawerDeliverable && (
                    <DeliverableCommentDrawer
                      isOpen={!!activeDrawerDeliverable}
                      onClose={() => setActiveDrawerDeliverable(null)}
                      deliverable={activeDrawerDeliverable}
                      projectId={postProdProjectData.id}
                      clientId={client?.id}
                      workspaceId={client?.workspace_id || workspaceId || undefined}
                      onUpdateDeliverable={(delivId, updates) => {
                        const updatedDelivs = postProdProjectData.deliverables.map(d => {
                          if (d.id === delivId) {
                            return { ...d, ...updates };
                          }
                          return d;
                        });
                        handleUpdatePostProdProject(postProdProjectData.id, { deliverables: updatedDelivs });
                        setActiveDrawerDeliverable(prev => prev ? ({ ...prev, ...updates }) : null);
                      }}
                      initialTab={drawerInitialTab}
                    />
                  )}
                </div>
              </TabErrorBoundary>
            )}
          </motion.div>
        )}

        {/* ─────────────────────────────────────────────────────────────
            TAB 5: FINANCE & INVOICES (STANDARD WORKSPACE COMPONENT)
        ───────────────────────────────────────────────────────────── */}
        {activeTab === 'finance' && allowedModules.includes('finance') && (
          <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-black text-slate-900">Client Finance & Milestone Billing</h3>
                <p className="text-xs text-slate-500 font-medium">
                  Complete milestone schedule, payment statuses, GST calculation, and tax invoice generation.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPaymentModal(true)}
                  className="px-4 py-2 text-xs font-black text-slate-900 bg-amber-400 hover:bg-amber-500 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Record Payment</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowInvoiceModal(true)}
                  className="px-4 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 border border-[#EAE5DA] rounded-xl transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-500" />
                  View / Print Invoice
                </button>
              </div>
            </div>

            {loadingFinance ? (
              <div className="py-12 text-center text-slate-400 space-y-2">
                <RefreshCw className="w-6 h-6 mx-auto animate-spin text-amber-600" />
                <p className="text-xs font-bold">Loading client finance & milestones...</p>
              </div>
            ) : (
              <ClientFinanceCard
                record={effectiveFinanceRecord}
                isExpanded={isFinanceExpanded}
                isReadOnly={isReadOnly}
                onToggle={() => setIsFinanceExpanded(prev => !prev)}
                todayStr={new Date().toISOString().split('T')[0]}
                teamMembersList={inHouseTeamMembers.map(m => m.name)}
                financeTeamMembers={financeTeamMembers}
                paymentMilestoneTemplates={[
                  'Standard 3-Step (20-60-20)',
                  'Advance + Delivery (50-50)',
                  'Equal 4-Part Schedule'
                ]}
                onAssignTeamMember={(cId, memberName) => {
                  handleAssignFinanceTeamMember(cId || client?.id || '', memberName);
                }}
                onAddNewTeamMember={() => {}}
                onOpenPricingEditModal={(rec) => setShowPricingEditModal({ open: true, record: rec })}
                onOpenRecordPayment={() => setShowPaymentModal(true)}
                onOpenInvoiceModal={() => setShowInvoiceModal(true)}
                onOpenCompletePaymentModal={(rec, milestone) => {
                  handleOpenCompletePaymentModal(rec, milestone);
                }}
                onOpenEditMilestone={(recId, milestone) => {
                  handleToggleMilestone(milestone.id, milestone.status);
                }}
                onDeleteMilestone={(recId, milestoneId) => {
                  handleDeleteMilestone(recId, milestoneId);
                }}
                onMilestoneChange={(recId, milestoneId, field, value) => {
                  handleMilestoneChange(recId, milestoneId, field, value);
                }}
                onAddMilestoneStep={(recId) => {
                  handleAddMilestoneStep(recId);
                }}
              />
            )}
          </motion.div>
        )}

        {/* ─────────────────────────────────────────────────────────────
            TAB 6: CLIENT MOOD BOARD & WEDDING PREP PORTAL (MULTI-EVENT)
        ───────────────────────────────────────────────────────────── */}
        {activeTab === 'moodboard' && allowedModules.includes('moodboard') && (
          <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
            {loadingMoodboard && moodboards.length === 0 ? (
              <div className="p-16 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] flex flex-col items-center justify-center text-center">
                <RefreshCw className="w-8 h-8 text-amber-500 animate-spin mb-3" />
                <p className="text-sm font-bold text-slate-700">Loading Client Mood Boards & Vision...</p>
              </div>
            ) : !currentMoodboard ? (
              <div className="p-12 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] text-center space-y-4 max-w-md mx-auto shadow-xs">
                <div className="w-16 h-16 bg-amber-100 text-amber-800 rounded-3xl flex items-center justify-center mx-auto shadow-xs">
                  <Sparkles className="w-8 h-8 text-amber-600" />
                </div>
                <h3 className="text-lg font-black text-slate-900">No Event Moodboards Yet</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Create an event moodboard (Pre-Wedding, Wedding, Reception, etc.) to collaborate with the couple on outfits, locations, and pose inspiration.
                </p>
                {!isReadOnly && (
                  <button
                    onClick={() => setShowAddMoodboardModal(true)}
                    className="px-6 py-3 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-slate-950 font-black text-xs rounded-2xl shadow-sm hover:shadow-md transition cursor-pointer inline-flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Event Moodboard</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-6">
                {/* ── HEADER & ADD EVENT MOODBOARD BUTTON ── */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-[#EAE5DA]">
                  <div>
                    <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-amber-600" />
                      <span>Event Mood Boards & Shoot Vision</span>
                    </h3>
                    <p className="text-xs text-slate-500 font-medium mt-0.5">
                      Client inspiration portals for couple portraits, shoot locations, coordinators, and outfit moodboards.
                    </p>
                  </div>
                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => setShowAddMoodboardModal(true)}
                      className="px-4 py-2 text-xs font-black text-slate-900 bg-amber-400 hover:bg-amber-500 border border-amber-300 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
                    >
                      <Plus className="w-4 h-4 text-slate-900" />
                      <span>Add Event Moodboard</span>
                    </button>
                  )}
                </div>

                {/* ── MINIMALIST MOODBOARD CARDS GRID ── */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {moodboards.map((mb) => {
                    const isSelected = currentMoodboard && mb.id === currentMoodboard.id;
                    const mbProgress = computeMoodboardProgress(mb);
                    const mbTitle = mb.title || `${mb.event_type || 'Event'} Moodboard`;
                    const statusStr = mb.status || 'DRAFT';
                    const isCopied = copiedMbId === mb.id;

                    const statusBadgeStyle = (() => {
                      switch (String(statusStr).toUpperCase()) {
                        case 'APPROVED':
                          return 'bg-emerald-50 text-emerald-700 border-emerald-200';
                        case 'SUBMITTED':
                          return 'bg-teal-50 text-teal-700 border-teal-200';
                        case 'IN_REVIEW':
                          return 'bg-blue-50 text-blue-700 border-blue-200';
                        default:
                          return 'bg-stone-100 text-stone-700 border-stone-200';
                      }
                    })();

                    return (
                      <div
                        key={mb.id}
                        onClick={() => setSelectedMoodboardId(mb.id)}
                        className={`p-4 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                          isSelected
                            ? 'bg-[#FFFDF9] border-amber-400 ring-2 ring-amber-400/30 shadow-sm'
                            : 'bg-[#FFFDF9] border-[#EAE5DA] hover:border-amber-300 hover:shadow-2xs'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 block">
                              {mb.event_type || 'Shoot Vision'}
                            </span>
                            <h4 className="text-sm font-black text-slate-900 truncate mt-0.5">
                              {mbTitle}
                            </h4>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border shrink-0 ${statusBadgeStyle}`}>
                            {statusStr}
                          </span>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500">
                            <span>{formatDateTime(mb.created_at)}</span>
                            <span className="font-black text-slate-700">{mbProgress}%</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-amber-400 transition-all duration-300"
                              style={{ width: `${mbProgress}%` }}
                            />
                          </div>
                        </div>

                        {/* 3 Action Buttons on Card */}
                        <div className="pt-3 border-t border-[#EAE5DA] flex items-center gap-2 flex-wrap" onClick={(e) => e.stopPropagation()}>
                          {/* 1. Copy Magic Link */}
                          <button
                            type="button"
                            onClick={() => handleCopyMbMagicLink(mb)}
                            className="flex-1 min-w-[100px] py-1.5 px-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 font-bold text-[11px] rounded-xl shadow-2xs transition flex items-center justify-center gap-1 cursor-pointer"
                            title="Copy Magic Link"
                          >
                            {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-amber-600" />}
                            <span>{isCopied ? 'Copied!' : 'Copy Magic Link'}</span>
                          </button>

                          {/* 2. Share on WhatsApp */}
                          <button
                            type="button"
                            onClick={() => handleShareMbWhatsApp(mb)}
                            className="py-1.5 px-2.5 bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-[11px] rounded-xl shadow-2xs transition flex items-center justify-center gap-1 cursor-pointer"
                            title="Share on WhatsApp"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </button>

                          {/* 3. Open Client Portal */}
                          <a
                            href={`/p/moodboard/${mb.token}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="py-1.5 px-2.5 bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-[11px] rounded-xl shadow-2xs transition flex items-center justify-center gap-1"
                            title="Open Client Portal"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Portal</span>
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* ── CURRENT MOODBOARD HEADER & SHARE LINKS ── */}
                <div className="p-6 sm:p-7 bg-gradient-to-r from-amber-50 via-[#FFFDF9] to-amber-50/50 rounded-3xl border border-amber-200/80 shadow-sm space-y-5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#EAE5DA]">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 font-sans">
                          {currentMoodboard.title || `${currentMoodboard.event_type || 'Event'} Moodboard`}
                        </h2>
                        <span className="px-3 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-900 font-bold text-xs">
                          {currentMoodboard.event_type || 'Shoot Vision'}
                        </span>
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${
                          currentMoodboard.status === 'SUBMITTED'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : currentMoodboard.status === 'IN_REVIEW'
                            ? 'bg-blue-100 text-blue-800 border border-blue-300'
                            : 'bg-slate-100 text-slate-700 border border-slate-300'
                        }`}>
                          {currentMoodboard.status || 'DRAFT'} ({computeMoodboardProgress(currentMoodboard)}%)
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        Private client portal for couple portraits, shoot locations, coordinators, and pose inspiration.
                      </p>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Copy Link */}
                      <button
                        onClick={copyMoodboardLink}
                        className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 font-bold text-xs rounded-xl shadow-2xs transition flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedMoodboardLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4 text-amber-600" />}
                        <span>{copiedMoodboardLink ? 'Link Copied!' : 'Copy Magic Link'}</span>
                      </button>

                      {/* WhatsApp Share */}
                      <button
                        onClick={shareMoodboardOnWhatsApp}
                        className="px-3.5 py-2 bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>Share WhatsApp</span>
                      </button>

                      {/* Open Portal Preview */}
                      <a
                        href={`/p/moodboard/${currentMoodboard.token}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 bg-amber-400 hover:bg-amber-500 text-slate-900 font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-4 h-4" />
                        <span>Open Client Portal</span>
                      </a>

                      {/* Delete Moodboard Button */}
                      {!isReadOnly && moodboards.length > 1 && (
                        <button
                          onClick={() => handleDeleteMoodboard(currentMoodboard.id)}
                          disabled={isDeletingMb}
                          className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 rounded-xl transition cursor-pointer"
                          title="Delete this event moodboard"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Progress bar & Studio review status switcher */}
                  <div className="pt-2 border-t border-amber-200/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex-1 max-w-md">
                      <div className="flex justify-between text-xs font-bold text-slate-600 mb-1">
                        <span>Shoot Prep Completion</span>
                        <span className="text-amber-800 font-mono font-bold">{computeMoodboardProgress(currentMoodboard)}% Complete</span>
                      </div>
                      <div className="w-full h-2 bg-amber-100 rounded-full overflow-hidden border border-amber-200">
                        <div
                          className="h-full bg-gradient-to-r from-amber-400 to-amber-500 transition-all duration-500"
                          style={{ width: `${computeMoodboardProgress(currentMoodboard)}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-600">Review Status:</span>
                      <select
                        value={currentMoodboard.status || 'DRAFT'}
                        disabled={isReadOnly || updatingMbStatus}
                        onChange={(e) => handleUpdateMoodboardStatus(e.target.value)}
                        className="bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 outline-none cursor-pointer disabled:bg-slate-50 disabled:text-slate-500"
                      >
                        <option value="DRAFT">Draft (Client Can Edit)</option>
                        <option value="IN_REVIEW">In Review (Crew Checking)</option>
                        <option value="SUBMITTED">Submitted (Locked for Client)</option>
                        <option value="APPROVED">Approved for Shoot</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* ── CONDITIONAL STRUCTURED SECTIONS (PRE-WEDDING VS OTHER EVENTS) ── */}
                {(() => {
                  const isPreWedding = Boolean(
                    (currentMoodboard.event_type || currentMoodboard.title || '').toLowerCase().includes('pre-wedding') ||
                    (currentMoodboard.event_type || currentMoodboard.title || '').toLowerCase().includes('pre wedding')
                  );

                  return isPreWedding ? (
                    /* ─────────────────────────────────────────────────────────── */
                    /* PRE-WEDDING MODE (5 CLEAN SECTIONS)                         */
                    /* ─────────────────────────────────────────────────────────── */
                    <div className="space-y-6">
                      {/* 1. COUPLE PORTRAITS / POSTERS */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4">
                        <div className="flex items-center justify-between">
                          <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                            <Camera className="w-4 h-4 text-amber-600" />
                            <span>1. Couple Portraits / Posters</span>
                            <span className="text-xs font-bold px-2 py-0.5 bg-orange-100 text-orange-800 rounded-full">
                              {Array.isArray(currentMoodboard.couple_photos) ? currentMoodboard.couple_photos.length : 0} / 8
                            </span>
                          </h3>

                          {!isReadOnly && (
                            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-xs rounded-xl shadow-2xs transition">
                              <Upload className="w-3.5 h-3.5 text-amber-600" />
                              <span>{uploadingMbPhoto === 'couple' ? 'Uploading...' : 'Studio Upload'}</span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                disabled={uploadingMbPhoto === 'couple'}
                                onChange={(e) => handleStudioUploadMbPhoto(e, 'couple')}
                              />
                            </label>
                          )}
                        </div>

                        {Array.isArray(currentMoodboard.couple_photos) && currentMoodboard.couple_photos.length > 0 ? (
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                            {currentMoodboard.couple_photos.map((photo: any, idx: number) => (
                              <div
                                key={idx}
                                onClick={() =>
                                  openLightbox(
                                    currentMoodboard.couple_photos.map((p: any, i: number) => ({
                                      url: getMediaUrl(p.url),
                                      title: `Couple Portrait ${i + 1}`,
                                      notes: p.caption,
                                    })),
                                    idx
                                  )
                                }
                                className="group rounded-2xl overflow-hidden border border-slate-200 bg-slate-50 flex flex-col cursor-pointer shadow-2xs hover:border-amber-400 transition"
                              >
                                <div className="aspect-[4/5] bg-slate-900 relative overflow-hidden">
                                  <img src={getMediaUrl(photo.url)} alt={`Couple ${idx}`} className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition flex items-center justify-center">
                                    <span className="opacity-0 group-hover:opacity-100 px-2 py-1 bg-black/75 text-white text-[10px] font-bold rounded-lg backdrop-blur-xs">
                                      View Large
                                    </span>
                                  </div>
                                </div>
                                {photo.caption && (
                                  <p className="p-2 text-[11px] text-slate-600 bg-white truncate" title={photo.caption}>
                                    {photo.caption}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 italic py-3">No couple portraits uploaded yet.</p>
                        )}
                      </div>

                      {/* 2. SHOOT DAY COORDINATION (BRIDE & GROOM) */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4">
                        <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                          <Phone className="w-4 h-4 text-amber-600" />
                          <span>2. Shoot-Day Coordinators</span>
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                          {/* Bride Side */}
                          {(() => {
                            const coord = currentMoodboard.shoot_coordination || {};
                            const bride = coord.bride_coordinator || currentMoodboard.bride_coordinator;
                            return (
                              <div className="p-4 bg-rose-50/60 rounded-2xl border border-rose-200 space-y-2.5">
                                <div className="font-bold text-rose-900">👰 Bride Side Coordinator</div>
                                {bride && (bride.name || bride.phone) ? (
                                  <div className="p-2.5 bg-white rounded-xl border border-rose-100 space-y-1">
                                    <div className="font-bold text-slate-900">{bride.name || 'Coordinator'}</div>
                                    <div className="text-[11px] text-slate-500">Relation: {bride.relation || 'Bride Coordinator'}</div>
                                    {bride.phone && (
                                      <div className="pt-1 flex items-center gap-2">
                                        <a
                                          href={`tel:${bride.phone}`}
                                          className="px-2 py-0.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg text-rose-700 font-bold flex items-center gap-1 text-[10px]"
                                        >
                                          <Phone className="w-3 h-3" /> Call
                                        </a>
                                        <a
                                          href={`https://wa.me/${bride.phone.replace(/[^0-9]/g, '')}`}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="px-2 py-0.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg font-bold flex items-center gap-1 text-[10px]"
                                        >
                                          <MessageCircle className="w-3 h-3" /> WhatsApp
                                        </a>
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <p className="text-[11px] text-slate-400 italic">No bride coordinator provided yet.</p>
                                )}
                              </div>
                            );
                          })()}

                          {/* Groom Side */}
                          {(() => {
                            const coord = currentMoodboard.shoot_coordination || {};
                            const groom = coord.groom_coordinator || currentMoodboard.groom_coordinator;
                            return (
                              <div className="p-4 bg-blue-50/60 rounded-2xl border border-blue-200 space-y-2.5">
                                <div className="font-bold text-blue-900">🤵 Groom Side Coordinator</div>
                                {groom && (groom.name || groom.phone) ? (
                                  <div className="p-2.5 bg-white rounded-xl border border-blue-100 space-y-1">
                                    <div className="font-bold text-slate-900">{groom.name || 'Coordinator'}</div>
                                    <div className="text-[11px] text-slate-500">Relation: {groom.relation || 'Groom Coordinator'}</div>
                                    {groom.phone && (
                                      <div className="pt-1 flex items-center gap-2">
                                        <a
                                          href={`tel:${groom.phone}`}
                                          className="px-2 py-0.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg text-blue-700 font-bold flex items-center gap-1 text-[10px]"
                                        >
                                          <Phone className="w-3 h-3" /> Call
                                        </a>
                                        <a
                                          href={`https://wa.me/${groom.phone.replace(/[^0-9]/g, '')}`}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="px-2 py-0.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg font-bold flex items-center gap-1 text-[10px]"
                                        >
                                          <MessageCircle className="w-3 h-3" /> WhatsApp
                                        </a>
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <p className="text-[11px] text-slate-400 italic">No groom coordinator provided yet.</p>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {/* 3. SHOOT PLACES / LOCATIONS (MULTIPLE PLACES SUPPORT) */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-5">
                        <div className="flex items-center justify-between">
                          <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                            <MapPin className="w-4 h-4 text-amber-600" />
                            <span>3. Shoot Places & Locations</span>
                            <span className="text-xs font-bold px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-full">
                              {Array.isArray(currentMoodboard.shoot_places) ? currentMoodboard.shoot_places.length : 0} Spots
                            </span>
                          </h3>
                        </div>

                        {Array.isArray(currentMoodboard.shoot_places) && currentMoodboard.shoot_places.length > 0 ? (
                          <div className="space-y-5">
                            {currentMoodboard.shoot_places.map((place: any, pIdx: number) => (
                              <div key={place.id || pIdx} className="p-5 bg-slate-50 rounded-2xl border border-slate-200 space-y-4">
                                <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                                  <div className="flex items-center gap-2">
                                    <span className="w-6 h-6 rounded-lg bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center">
                                      {pIdx + 1}
                                    </span>
                                    <span className="font-black text-slate-900 text-sm">
                                      {place.place_name || `Location ${pIdx + 1}`}
                                    </span>
                                  </div>
                                  {place.location_notes && (
                                    <span className="text-[11px] text-slate-500 font-medium truncate max-w-xs">
                                      📍 {place.location_notes}
                                    </span>
                                  )}
                                </div>

                                {/* 3 Photos: Bride, Groom, Couple */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                  {/* Bride Photo */}
                                  <div className="p-2.5 bg-white rounded-xl border border-rose-100 space-y-1.5">
                                    <div className="text-[10px] font-bold text-rose-800">👰 Bride Photo</div>
                                    {place.bride_photo_url ? (
                                      <div
                                        onClick={() =>
                                          openLightbox([
                                            {
                                              url: getMediaUrl(place.bride_photo_url),
                                              title: `${place.place_name} • Bride Reference`,
                                              notes: place.comments,
                                            },
                                          ])
                                        }
                                        className="aspect-[4/5] rounded-lg overflow-hidden bg-slate-800 cursor-pointer group relative"
                                      >
                                        <img src={getMediaUrl(place.bride_photo_url)} alt="Bride" className="w-full h-full object-cover group-hover:scale-105 transition" />
                                      </div>
                                    ) : (
                                      <div className="aspect-[4/5] rounded-lg bg-slate-100 flex items-center justify-center text-[10px] text-slate-400">
                                        No photo
                                      </div>
                                    )}
                                  </div>

                                  {/* Groom Photo */}
                                  <div className="p-2.5 bg-white rounded-xl border border-blue-100 space-y-1.5">
                                    <div className="text-[10px] font-bold text-blue-800">🤵 Groom Photo</div>
                                    {place.groom_photo_url ? (
                                      <div
                                        onClick={() =>
                                          openLightbox([
                                            {
                                              url: getMediaUrl(place.groom_photo_url),
                                              title: `${place.place_name} • Groom Reference`,
                                              notes: place.comments,
                                            },
                                          ])
                                        }
                                        className="aspect-[4/5] rounded-lg overflow-hidden bg-slate-800 cursor-pointer group relative"
                                      >
                                        <img src={getMediaUrl(place.groom_photo_url)} alt="Groom" className="w-full h-full object-cover group-hover:scale-105 transition" />
                                      </div>
                                    ) : (
                                      <div className="aspect-[4/5] rounded-lg bg-slate-100 flex items-center justify-center text-[10px] text-slate-400">
                                        No photo
                                      </div>
                                    )}
                                  </div>

                                  {/* Couple Photo */}
                                  <div className="p-2.5 bg-white rounded-xl border border-amber-100 space-y-1.5">
                                    <div className="text-[10px] font-bold text-amber-800">👩‍❤️‍👨 Couple Photo</div>
                                    {place.couple_photo_url ? (
                                      <div
                                        onClick={() =>
                                          openLightbox([
                                            {
                                              url: getMediaUrl(place.couple_photo_url),
                                              title: `${place.place_name} • Couple Reference`,
                                              notes: place.comments,
                                            },
                                          ])
                                        }
                                        className="aspect-[4/5] rounded-lg overflow-hidden bg-slate-800 cursor-pointer group relative"
                                      >
                                        <img src={getMediaUrl(place.couple_photo_url)} alt="Couple" className="w-full h-full object-cover group-hover:scale-105 transition" />
                                      </div>
                                    ) : (
                                      <div className="aspect-[4/5] rounded-lg bg-slate-100 flex items-center justify-center text-[10px] text-slate-400">
                                        No photo
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {/* Place-wise Comments */}
                                {place.comments && (
                                  <div className="p-2.5 bg-white rounded-xl border border-slate-200 text-xs text-slate-700">
                                    <strong>Direction / Notes:</strong> {place.comments}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 italic py-2">No shoot spots added yet.</p>
                        )}
                      </div>

                      {/* 4. INSPIRATION & POSE IDEAS */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4">
                        <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-amber-600" />
                          <span>4. Inspiration & Pose Ideas</span>
                          <span className="text-xs font-bold px-2 py-0.5 bg-rose-100 text-rose-800 rounded-full">
                            {Array.isArray(currentMoodboard.photo_references) ? currentMoodboard.photo_references.length : 0}
                          </span>
                        </h3>

                        {Array.isArray(currentMoodboard.photo_references) && currentMoodboard.photo_references.length > 0 ? (
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                            {currentMoodboard.photo_references.map((inspo: any, idx: number) => {
                              const url = typeof inspo === 'string' ? inspo : inspo.url;
                              const notes = typeof inspo === 'object' ? inspo.notes : '';
                              const isImage =
                                url?.match(/\.(jpeg|jpg|png|webp|gif)/i) ||
                                url?.includes('/api/upload') ||
                                url?.includes('/api/media/') ||
                                url?.includes('backblazeb2.com') ||
                                url?.includes('r2.cloudflarestorage.com') ||
                                url?.includes('studiocore.in');

                              return (
                                <div key={idx} className="p-2 bg-slate-50 rounded-2xl border border-slate-200 space-y-1.5 shadow-2xs">
                                  {isImage ? (
                                    <div
                                      onClick={() =>
                                        openLightbox(
                                          currentMoodboard.photo_references.map((p: any, i: number) => ({
                                            url: getMediaUrl(typeof p === 'string' ? p : p.url),
                                            title: `Inspiration ${i + 1}`,
                                            notes: typeof p === 'object' ? p.notes : '',
                                          })),
                                          idx
                                        )
                                      }
                                      className="aspect-[4/5] rounded-xl overflow-hidden bg-slate-800 cursor-pointer relative group"
                                    >
                                      <img src={getMediaUrl(url)} alt="Inspiration" className="w-full h-full object-cover group-hover:scale-105 transition" />
                                    </div>
                                  ) : (
                                    <div className="aspect-[4/5] bg-amber-50 rounded-xl p-3 flex flex-col justify-between text-xs">
                                      <span className="text-amber-800 font-bold truncate">Link Reference</span>
                                      {url && (
                                        <a
                                          href={url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="px-2 py-1 bg-white border border-amber-200 rounded-lg text-amber-900 font-bold flex items-center justify-center gap-1 text-[10px]"
                                        >
                                          <ExternalLink className="w-3 h-3" /> Open
                                        </a>
                                      )}
                                    </div>
                                  )}
                                  {notes && <p className="text-[11px] text-slate-600 truncate px-1">{notes}</p>}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 italic py-2">No inspiration poses added.</p>
                        )}
                      </div>

                      {/* 5. CINEMATIC VIDEO REFERENCES */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4">
                        <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                          <Film className="w-4 h-4 text-amber-600" />
                          <span>5. Cinematic Video References</span>
                          <span className="text-xs font-bold px-2 py-0.5 bg-blue-100 text-blue-800 rounded-full">
                            {Array.isArray(currentMoodboard.video_references) ? currentMoodboard.video_references.length : 0}
                          </span>
                        </h3>

                        {Array.isArray(currentMoodboard.video_references) && currentMoodboard.video_references.length > 0 ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            {currentMoodboard.video_references.map((vid: any, idx: number) => {
                              const url = typeof vid === 'string' ? vid : vid.url;
                              const notes = typeof vid === 'object' ? vid.notes : '';
                              return (
                                <div key={idx} className="p-3 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between gap-3 shadow-2xs">
                                  <div className="space-y-0.5 min-w-0 flex-1">
                                    <div className="text-slate-900 font-bold truncate">🎬 {notes || url}</div>
                                    {notes && <div className="text-[11px] text-slate-500 truncate break-all">{url}</div>}
                                  </div>
                                  {url && (
                                    <a
                                      href={url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="px-3 py-1.5 bg-blue-500 hover:bg-blue-600 text-white font-bold rounded-xl flex items-center gap-1 shrink-0"
                                    >
                                      <Play className="w-3 h-3" /> Watch
                                    </a>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 italic py-2">No cinematic references added.</p>
                        )}
                      </div>
                    </div>
                  ) : (
                    /* ─────────────────────────────────────────────────────────── */
                    /* WEDDING & OTHER EVENTS MODE (ORIGINAL 8 SECTIONS RESTORED)   */
                    /* ─────────────────────────────────────────────────────────── */
                    <div className="space-y-6">
                      {/* 1. COUPLE PORTRAITS / POSTERS */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4">
                        <div className="flex items-center justify-between">
                          <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                            <Camera className="w-4 h-4 text-amber-600" />
                            <span>1. Couple Portraits / Posters</span>
                            <span className="text-xs font-bold px-2 py-0.5 bg-orange-100 text-orange-800 rounded-full">
                              {Array.isArray(currentMoodboard.couple_photos) ? currentMoodboard.couple_photos.length : 0} / 6
                            </span>
                          </h3>

                          {!isReadOnly && (
                            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-xs rounded-xl shadow-2xs transition">
                              <Upload className="w-3.5 h-3.5 text-amber-600" />
                              <span>{uploadingMbPhoto === 'couple' ? 'Uploading...' : 'Studio Upload'}</span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                disabled={uploadingMbPhoto === 'couple'}
                                onChange={(e) => handleStudioUploadMbPhoto(e, 'couple')}
                              />
                            </label>
                          )}
                        </div>

                        {Array.isArray(currentMoodboard.couple_photos) && currentMoodboard.couple_photos.length > 0 ? (
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                            {currentMoodboard.couple_photos.map((photo: any, idx: number) => (
                              <div
                                key={idx}
                                onClick={() =>
                                  openLightbox(
                                    currentMoodboard.couple_photos.map((p: any, i: number) => ({
                                      url: getMediaUrl(p.url),
                                      title: `Couple Portrait ${i + 1}`,
                                      notes: p.caption,
                                    })),
                                    idx
                                  )
                                }
                                className="group rounded-2xl overflow-hidden border border-slate-200 bg-slate-50 flex flex-col cursor-pointer shadow-2xs hover:border-amber-400 transition"
                              >
                                <div className="aspect-[4/5] bg-slate-900 relative overflow-hidden">
                                  <img src={getMediaUrl(photo.url)} alt={`Couple ${idx}`} className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition flex items-center justify-center">
                                    <span className="opacity-0 group-hover:opacity-100 px-2 py-0.5 bg-black/75 text-white text-[10px] font-bold rounded-lg backdrop-blur-xs">
                                      View Large
                                    </span>
                                  </div>
                                </div>
                                {photo.caption && (
                                  <p className="p-2 text-[11px] text-slate-600 bg-white truncate" title={photo.caption}>
                                    {photo.caption}
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 italic py-3">No couple portraits uploaded yet.</p>
                        )}
                      </div>

                      {/* 2. SOCIAL MEDIA HANDLES & HASHTAG */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4">
                        <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                          <Hash className="w-4 h-4 text-amber-600" />
                          <span>2. Social Handles & Wedding Hashtag</span>
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200">
                            <span className="text-slate-500 font-bold block mb-1">Bride IG</span>
                            {currentMoodboard.bride_instagram ? (
                              <a
                                href={currentMoodboard.bride_instagram.startsWith('http') ? currentMoodboard.bride_instagram : `https://instagram.com/${currentMoodboard.bride_instagram.replace(/^@/, '')}`}
                                target="_blank"
                                rel="noreferrer"
                                className="font-bold text-pink-600 hover:underline flex items-center gap-1 truncate"
                              >
                                <span className="truncate">{currentMoodboard.bride_instagram}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </div>

                          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200">
                            <span className="text-slate-500 font-bold block mb-1">Groom IG</span>
                            {currentMoodboard.groom_instagram ? (
                              <a
                                href={currentMoodboard.groom_instagram.startsWith('http') ? currentMoodboard.groom_instagram : `https://instagram.com/${currentMoodboard.groom_instagram.replace(/^@/, '')}`}
                                target="_blank"
                                rel="noreferrer"
                                className="font-bold text-blue-600 hover:underline flex items-center gap-1 truncate"
                              >
                                <span className="truncate">{currentMoodboard.groom_instagram}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </div>

                          <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200">
                            <span className="text-slate-500 font-bold block mb-1">Hashtag</span>
                            <span className="font-bold text-amber-800 font-mono truncate block">
                              {currentMoodboard.couple_instagram || '—'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* 3. COORDINATION CONTACTS */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4">
                        <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                          <Phone className="w-4 h-4 text-amber-600" />
                          <span>3. Shoot-Day Coordinators</span>
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                          {/* Bride Side */}
                          <div className="p-4 bg-rose-50/60 rounded-2xl border border-rose-200 space-y-2.5">
                            <div className="font-bold text-rose-900">👰 Bride Side Coordinators</div>
                            {(Array.isArray(currentMoodboard.bride_coordinators) && currentMoodboard.bride_coordinators.length > 0
                              ? currentMoodboard.bride_coordinators
                              : currentMoodboard.bride_coordinator?.name
                              ? [currentMoodboard.bride_coordinator]
                              : []
                            ).map((coord: any, idx: number) => (
                              <div key={idx} className="p-2.5 bg-white rounded-xl border border-rose-100 space-y-1">
                                <div className="font-bold text-slate-900">{coord.name || 'Coordinator'}</div>
                                <div className="text-[11px] text-slate-500">Relation: {coord.relation || '—'}</div>
                                {coord.phone && (
                                  <div className="pt-1 flex items-center gap-2">
                                    <a
                                      href={`tel:${coord.phone}`}
                                      className="px-2 py-0.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg text-rose-700 font-bold flex items-center gap-1 text-[10px]"
                                    >
                                      <Phone className="w-3 h-3" /> Call
                                    </a>
                                    <a
                                      href={`https://wa.me/${coord.phone.replace(/[^0-9]/g, '')}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="px-2 py-0.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg font-bold flex items-center gap-1 text-[10px]"
                                    >
                                      <MessageCircle className="w-3 h-3" /> WhatsApp
                                    </a>
                                  </div>
                                )}
                              </div>
                            ))}
                            {(!currentMoodboard.bride_coordinators?.length && !currentMoodboard.bride_coordinator?.name) && (
                              <p className="text-[11px] text-slate-400 italic">No bride coordinators provided.</p>
                            )}
                          </div>

                          {/* Groom Side */}
                          <div className="p-4 bg-blue-50/60 rounded-2xl border border-blue-200 space-y-2.5">
                            <div className="font-bold text-blue-900">🤵 Groom Side Coordinators</div>
                            {(Array.isArray(currentMoodboard.groom_coordinators) && currentMoodboard.groom_coordinators.length > 0
                              ? currentMoodboard.groom_coordinators
                              : Array.isArray(currentMoodboard.groom_coordinator) && currentMoodboard.groom_coordinator.length > 0
                              ? currentMoodboard.groom_coordinator
                              : currentMoodboard.groom_coordinator?.name
                              ? [currentMoodboard.groom_coordinator]
                              : []
                            ).map((coord: any, idx: number) => (
                              <div key={idx} className="p-2.5 bg-white rounded-xl border border-blue-100 space-y-1">
                                <div className="font-bold text-slate-900">{coord.name || 'Coordinator'}</div>
                                <div className="text-[11px] text-slate-500">Relation: {coord.relation || '—'}</div>
                                {coord.phone && (
                                  <div className="pt-1 flex items-center gap-2">
                                    <a
                                      href={`tel:${coord.phone}`}
                                      className="px-2 py-0.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg text-blue-700 font-bold flex items-center gap-1 text-[10px]"
                                    >
                                      <Phone className="w-3 h-3" /> Call
                                    </a>
                                    <a
                                      href={`https://wa.me/${coord.phone.replace(/[^0-9]/g, '')}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="px-2 py-0.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg font-bold flex items-center gap-1 text-[10px]"
                                    >
                                      <MessageCircle className="w-3 h-3" /> WhatsApp
                                    </a>
                                  </div>
                                )}
                              </div>
                            ))}
                            {(!currentMoodboard.groom_coordinators?.length && !currentMoodboard.groom_coordinator?.name && (!Array.isArray(currentMoodboard.groom_coordinator) || currentMoodboard.groom_coordinator.length === 0)) && (
                              <p className="text-[11px] text-slate-400 italic">No groom coordinators provided.</p>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* 4. CLOSE FAMILY PHOTOS (VIP SHOT LIST) */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4">
                        <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                          <Users className="w-4 h-4 text-amber-600" />
                          <span>4. Close Family Photos (VIP Shot List)</span>
                          <span className="text-xs font-bold px-2 py-0.5 bg-purple-100 text-purple-800 rounded-full">
                            {Array.isArray(currentMoodboard.close_family_photos) ? currentMoodboard.close_family_photos.length : 0}
                          </span>
                        </h3>
                        {Array.isArray(currentMoodboard.close_family_photos) && currentMoodboard.close_family_photos.length > 0 ? (
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                            {currentMoodboard.close_family_photos.map((fam: any, idx: number) => (
                              <div key={idx} className="rounded-2xl overflow-hidden border border-slate-200 bg-white flex flex-col shadow-2xs">
                                <div
                                  onClick={() =>
                                    openLightbox(
                                      currentMoodboard.close_family_photos.map((f: any) => ({
                                        url: getMediaUrl(f.url),
                                        title: f.names || 'Family Member',
                                        subtitle: `${f.side} Side • ${f.relation || 'VIP'}`,
                                      })),
                                      idx
                                    )
                                  }
                                  className="aspect-[4/5] bg-slate-900 relative overflow-hidden cursor-pointer group"
                                >
                                  <img src={getMediaUrl(fam.url)} alt={fam.names || 'Family'} className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
                                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition flex items-center justify-center">
                                    <span className="opacity-0 group-hover:opacity-100 px-2 py-0.5 bg-black/75 text-white text-[9px] font-bold rounded backdrop-blur-xs">
                                      View
                                    </span>
                                  </div>
                                </div>
                                <div className="p-2 space-y-0.5 text-xs bg-white">
                                  <span className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                    fam.side === 'Bride' ? 'bg-rose-100 text-rose-800' : fam.side === 'Groom' ? 'bg-blue-100 text-blue-800' : 'bg-amber-100 text-amber-800'
                                  }`}>
                                    {fam.side} • {fam.relation || 'VIP'}
                                  </span>
                                  <div className="font-bold text-slate-800 truncate">{fam.names || 'Family Member'}</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 italic py-3">No family identification photos uploaded.</p>
                        )}
                      </div>

                      {/* 5. INSPIRATION & POSE IDEAS */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4">
                        <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-amber-600" />
                          <span>5. Inspiration & Pose Ideas</span>
                          <span className="text-xs font-bold px-2 py-0.5 bg-rose-100 text-rose-800 rounded-full">
                            {Array.isArray(currentMoodboard.photo_references || currentMoodboard.inspiration_links) ? (currentMoodboard.photo_references || currentMoodboard.inspiration_links).length : 0}
                          </span>
                        </h3>
                        {Array.isArray(currentMoodboard.photo_references || currentMoodboard.inspiration_links) && (currentMoodboard.photo_references || currentMoodboard.inspiration_links).length > 0 ? (
                          <div className="space-y-2.5 text-xs">
                            {(currentMoodboard.photo_references || currentMoodboard.inspiration_links).map((inspo: any, idx: number) => {
                              const url = typeof inspo === 'string' ? inspo : inspo.url || inspo.pinterest_url;
                              const notes = typeof inspo === 'object' ? inspo.notes : '';
                              const isPinterest = url?.includes('pinterest');
                              const isInsta = url?.includes('instagram');
                              return (
                                <div key={idx} className="p-3 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between gap-3 shadow-2xs overflow-hidden">
                                  <div className="flex-1 min-w-0 pr-2">
                                    <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                                        isPinterest ? 'bg-red-100 text-red-700' : isInsta ? 'bg-pink-100 text-pink-700' : 'bg-amber-100 text-amber-800'
                                      }`}>
                                        {isPinterest ? 'Pinterest' : isInsta ? 'Instagram' : 'Link'}
                                      </span>
                                      <span className="truncate">{notes || url}</span>
                                    </div>
                                    {notes && <div className="text-[11px] text-slate-500 truncate mt-0.5 break-all">{url}</div>}
                                  </div>
                                  {url && (
                                    <a
                                      href={url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="px-3 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold rounded-xl flex items-center gap-1 shrink-0"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" /> Open
                                    </a>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 italic py-3">No aesthetic inspiration links uploaded.</p>
                        )}
                      </div>

                      {/* 6. VIDEO & REEL REFERENCES */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4">
                        <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                          <Film className="w-4 h-4 text-amber-600" />
                          <span>6. Cinematic Video References</span>
                          <span className="text-xs font-bold px-2 py-0.5 bg-blue-100 text-blue-800 rounded-full">
                            {Array.isArray(currentMoodboard.video_references) ? currentMoodboard.video_references.length : 0}
                          </span>
                        </h3>
                        {Array.isArray(currentMoodboard.video_references) && currentMoodboard.video_references.length > 0 ? (
                          <div className="space-y-2 text-xs">
                            {currentMoodboard.video_references.map((vid: any, idx: number) => {
                              const url = typeof vid === 'string' ? vid : vid.url;
                              const notes = typeof vid === 'object' ? vid.notes : '';
                              return (
                                <div key={idx} className="p-3 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between gap-3 shadow-2xs overflow-hidden">
                                  <div className="space-y-0.5 flex-1 min-w-0 pr-2">
                                    <div className="text-slate-900 font-bold truncate">🎬 {notes || url}</div>
                                    {notes && <div className="text-[11px] text-slate-500 truncate break-all">{url}</div>}
                                  </div>
                                  {url && (
                                    <a
                                      href={url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="px-3 py-1.5 bg-blue-500 hover:bg-blue-600 text-white font-bold rounded-xl flex items-center gap-1 shrink-0"
                                    >
                                      <Play className="w-3 h-3" /> Watch
                                    </a>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 italic py-3">No video references added.</p>
                        )}
                      </div>

                      {/* 7. EVENT ITINERARY & TIMINGS */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4 col-span-full">
                        <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                          <Calendar className="w-4 h-4 text-amber-600" />
                          <span>7. Event Schedule, Venues, Outfits & Rituals</span>
                          <span className="text-xs font-bold px-2 py-0.5 bg-indigo-100 text-indigo-800 rounded-full">
                            {Array.isArray(currentMoodboard.itinerary_schedule) ? currentMoodboard.itinerary_schedule.length : 0}
                          </span>
                        </h3>
                        {Array.isArray(currentMoodboard.itinerary_schedule) && currentMoodboard.itinerary_schedule.length > 0 ? (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {currentMoodboard.itinerary_schedule.map((item: any, idx: number) => (
                              <div key={idx} className="p-4 bg-slate-50 rounded-3xl border border-slate-200 space-y-3 shadow-2xs">
                                <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                                  <div>
                                    <span className="font-bold text-slate-900 text-sm">{item.event_name || item.event_type}</span>
                                    <div className="text-[11px] text-amber-800 font-bold mt-0.5">
                                      📅 {formatEventDate(item.date)} • ⏰ {formatEventTime(item.start_time)} - {formatEventTime(item.end_time)}
                                    </div>
                                  </div>
                                </div>

                                {/* Venue & Map */}
                                {(item.venue_name || item.maps_url) && (
                                  <div className="text-xs text-slate-700 flex items-center justify-between bg-white p-2.5 rounded-xl border border-slate-200/80">
                                    <div className="truncate pr-2">
                                      <span className="font-bold">📍 {item.venue_name || 'Venue'}</span>
                                    </div>
                                    {item.maps_url && (
                                      <a
                                        href={item.maps_url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="px-2 py-0.5 bg-indigo-50 text-indigo-700 font-bold rounded-lg flex items-center gap-1 text-[10px] shrink-0"
                                      >
                                        <MapPin className="w-3 h-3" /> Map
                                      </a>
                                    )}
                                  </div>
                                )}

                                {/* Bride & Groom Outfits */}
                                <div className="grid grid-cols-2 gap-2">
                                  {item.bride_outfit_url ? (
                                    <div
                                      onClick={() =>
                                        openLightbox([
                                          {
                                            url: getMediaUrl(item.bride_outfit_url),
                                            title: `${item.event_name || 'Ceremony'} • Bride's Outfit`,
                                            notes: item.rituals_notes,
                                          },
                                        ])
                                      }
                                      className="space-y-1 cursor-pointer group"
                                    >
                                      <span className="text-[10px] font-bold text-rose-700">Bride Outfit (Click)</span>
                                      <div className="aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 relative">
                                        <img src={getMediaUrl(item.bride_outfit_url)} alt="Bride" className="w-full h-full object-cover group-hover:scale-105 transition" />
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="aspect-[4/3] rounded-xl bg-slate-200/50 flex items-center justify-center text-[10px] text-slate-400">
                                      No Bride Outfit
                                    </div>
                                  )}
                                  {item.groom_outfit_url ? (
                                    <div
                                      onClick={() =>
                                        openLightbox([
                                          {
                                            url: getMediaUrl(item.groom_outfit_url),
                                            title: `${item.event_name || 'Ceremony'} • Groom's Outfit`,
                                            notes: item.rituals_notes,
                                          },
                                        ])
                                      }
                                      className="space-y-1 cursor-pointer group"
                                    >
                                      <span className="text-[10px] font-bold text-blue-700">Groom Outfit (Click)</span>
                                      <div className="aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 relative">
                                        <img src={getMediaUrl(item.groom_outfit_url)} alt="Groom" className="w-full h-full object-cover group-hover:scale-105 transition" />
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="aspect-[4/3] rounded-xl bg-slate-200/50 flex items-center justify-center text-[10px] text-slate-400">
                                      No Groom Outfit
                                    </div>
                                  )}
                                </div>

                                {item.rituals_notes && (
                                  <div className="text-[11px] text-slate-600 bg-white p-2.5 rounded-xl border border-slate-200/80">
                                    <span className="font-bold text-slate-700 block mb-0.5">Special Moments & Rituals:</span>
                                    {item.rituals_notes}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 italic py-3">No itinerary ceremonies added yet.</p>
                        )}
                      </div>

                      {/* 8. DAY-OF PAYMENT & VENDOR MANAGERS */}
                      <div className="p-6 bg-[#FFFDF9] rounded-3xl border border-[#EAE5DA] shadow-xs space-y-4 col-span-full">
                        <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                          <DollarSign className="w-4 h-4 text-pink-600" />
                          <span>8. Day-of Payment & Vendor Managers</span>
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                          {(Array.isArray(currentMoodboard.payment_contacts) && currentMoodboard.payment_contacts.length > 0
                            ? currentMoodboard.payment_contacts
                            : Array.isArray(currentMoodboard.payment_contact) && currentMoodboard.payment_contact.length > 0
                            ? currentMoodboard.payment_contact
                            : currentMoodboard.payment_contact?.name
                            ? [currentMoodboard.payment_contact]
                            : []
                          ).map((pay: any, idx: number) => (
                            <div key={idx} className="p-3 bg-white rounded-2xl border border-slate-200 space-y-1 shadow-2xs">
                              <div className="font-bold text-slate-900">{pay.name}</div>
                              <div className="text-[11px] text-slate-500">Role: {pay.relation || 'Manager'}</div>
                              {pay.phone && (
                                <div className="pt-1 flex items-center gap-2">
                                  <a
                                    href={`tel:${pay.phone}`}
                                    className="px-2 py-0.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-slate-700 font-bold flex items-center gap-1 text-[10px]"
                                  >
                                    <Phone className="w-3 h-3" /> Call
                                  </a>
                                  <a
                                    href={`https://wa.me/${pay.phone.replace(/[^0-9]/g, '')}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="px-2 py-0.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg font-bold flex items-center gap-1 text-[10px]"
                                  >
                                    <MessageCircle className="w-3 h-3" /> WhatsApp
                                  </a>
                                </div>
                              )}
                            </div>
                          ))}
                          {(!currentMoodboard.payment_contacts?.length && !currentMoodboard.payment_contact?.name && (!Array.isArray(currentMoodboard.payment_contact) || currentMoodboard.payment_contact.length === 0)) && (
                            <p className="text-xs text-slate-400 italic">No payment contacts provided.</p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </motion.div>
        )}

        {/* Fallback Banner for Restricted Sub-Module */}
        {!allowedModules.includes(activeTab) && (
          <div className="bg-white p-12 rounded-3xl border border-[#EAE5DA] text-center space-y-4 max-w-lg mx-auto shadow-sm my-8">
            <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center mx-auto">
              <Lock className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-black text-slate-900">Sub-Module Access Restricted</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              You do not have permission to view or manage this sub-module. Please contact your studio owner to adjust your Client Directory module access permissions.
            </p>
          </div>
        )}

      </div>

      {/* ─────────────────────────────────────────────────────────────
          POPUP: SHARE CLIENT PORTAL & PIN MODAL
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showShareModal && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[#FFFDF9] rounded-3xl p-6 sm:p-7 max-w-md w-full border border-[#EAE5DA] shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[#EAE5DA] pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center">
                    <Share2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900">Share Client Portal</h3>
                    <p className="text-[11px] text-slate-500 font-medium">
                      {extended.portal_enabled !== false
                        ? 'Direct public link with 6-digit PIN security'
                        : 'Direct public open link (PIN protection is OFF)'}
                    </p>
                  </div>
                </div>
                <button onClick={() => setShowShareModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3.5 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Public Portal URL</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      readOnly
                      value={portalUrl}
                      className="w-full px-3 py-2 bg-white border border-[#EAE5DA] rounded-xl font-mono text-[11px] text-slate-800"
                    />
                    <button
                      onClick={copyPortalLink}
                      className="px-3.5 py-2 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-xl font-bold text-amber-900 flex items-center gap-1 cursor-pointer"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="font-bold text-slate-700 flex items-center gap-1.5">
                      <span>6-Digit Security Access PIN</span>
                      {pinSavedNotice && (
                        <span className="text-[10px] font-black text-emerald-600">{pinSavedNotice}</span>
                      )}
                    </label>
                    {!isReadOnly && (
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-black ${
                          extended.portal_enabled !== false ? 'text-emerald-700' : 'text-slate-400'
                        }`}>
                          {extended.portal_enabled !== false ? 'ON' : 'OFF'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={extended.portal_enabled !== false}
                          aria-label="Toggle Security Access PIN"
                          disabled={savingPin}
                          onClick={async () => {
                            const nextState = extended.portal_enabled === false;
                            if (!nextState) setIsEditingSharePin(false);
                            await persistPortalSecuritySettings({ portalEnabled: nextState });
                          }}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none cursor-pointer disabled:opacity-50 ${
                            extended.portal_enabled !== false ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                              extended.portal_enabled !== false ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="p-3.5 bg-amber-50/80 border border-amber-200 rounded-2xl flex items-center justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      {extended.portal_enabled !== false ? (
                        isEditingSharePin && !isReadOnly ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              inputMode="numeric"
                              autoFocus
                              maxLength={6}
                              placeholder="6-digit PIN"
                              value={draftPortalPin}
                              onChange={(e) => setDraftPortalPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              onKeyDown={async (e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const ok = await persistPortalSecuritySettings({ portalPin: draftPortalPin });
                                  if (ok) setIsEditingSharePin(false);
                                } else if (e.key === 'Escape') {
                                  setIsEditingSharePin(false);
                                  setDraftPortalPin(extended.portal_pin || '');
                                }
                              }}
                              className="w-36 px-3 py-1.5 bg-white border border-amber-400 rounded-xl text-lg font-black font-mono text-amber-900 tracking-widest focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                            />
                            <button
                              type="button"
                              disabled={savingPin}
                              onClick={async () => {
                                const ok = await persistPortalSecuritySettings({ portalPin: draftPortalPin });
                                if (ok) setIsEditingSharePin(false);
                              }}
                              title="Save PIN"
                              className="p-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl transition cursor-pointer shrink-0 disabled:opacity-50"
                            >
                              {savingPin ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                            </button>
                            <button
                              type="button"
                              disabled={savingPin}
                              onClick={() => {
                                setIsEditingSharePin(false);
                                setDraftPortalPin(extended.portal_pin || '');
                              }}
                              title="Cancel"
                              className="p-2 bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-xl transition cursor-pointer shrink-0"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className="text-2xl font-black font-mono text-amber-900 tracking-widest">{extended.portal_pin}</span>
                            <p className="text-[10px] text-amber-700 mt-0.5 font-medium">Client enters this 6-digit PIN to unlock the portal</p>
                          </>
                        )
                      ) : (
                        <>
                          <span className="text-sm font-black text-slate-700">PIN Protection OFF — Direct Access</span>
                          <p className="text-[10px] text-slate-500 mt-0.5 font-medium">Turn the green switch ON anytime to enable PIN protection</p>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {!isReadOnly && extended.portal_enabled !== false && !isEditingSharePin && (
                        <button
                          type="button"
                          onClick={() => {
                            setDraftPortalPin(extended.portal_pin || '');
                            setIsEditingSharePin(true);
                          }}
                          title="Edit 6-Digit PIN"
                          aria-label="Edit 6-Digit PIN"
                          className="p-2 bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-xl transition cursor-pointer shadow-2xs"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      )}
                      {(!isEditingSharePin || extended.portal_enabled === false) && (
                        <Key className="w-6 h-6 text-amber-600" />
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex flex-col gap-2">
                  <button
                    onClick={shareOnWhatsApp}
                    className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 text-white font-black rounded-xl shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Share Directly on WhatsApp
                  </button>

                  <button
                    onClick={() => {
                      copyPortalLink();
                      setShowShareModal(false);
                    }}
                    className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition"
                  >
                    Copy Link & Close
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          POPUP: RECORD PAYMENT MODAL
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showPaymentModal && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[#FFFDF9] rounded-3xl p-6 sm:p-7 max-w-md w-full border border-[#EAE5DA] shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[#EAE5DA] pb-3">
                <h3 className="text-base font-black text-slate-900">Record Payment Installment</h3>
                <button onClick={() => setShowPaymentModal(false)} className="p-1 text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Payment Amount (₹)</label>
                  <input
                    type="number"
                    placeholder="e.g. 50000"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-[#EAE5DA] rounded-xl font-mono text-base font-black text-slate-900"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Payment Mode</label>
                    <select
                      value={payMode}
                      onChange={(e) => setPayMode(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-white border border-[#EAE5DA] rounded-xl font-bold text-slate-900"
                    >
                      <option value="UPI">UPI / GooglePay</option>
                      <option value="Bank Transfer">NEFT / Bank Transfer</option>
                      <option value="Cash">Cash</option>
                      <option value="Cheque">Cheque</option>
                    </select>
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Payment Date</label>
                    <input
                      type="date"
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-white border border-[#EAE5DA] rounded-xl font-bold text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Transaction Ref / Cheque No.</label>
                  <input
                    type="text"
                    placeholder="e.g. UPI Ref #492817291"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-[#EAE5DA] rounded-xl font-mono text-xs text-slate-900"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-[#EAE5DA]">
                  <button onClick={() => setShowPaymentModal(false)} className="px-4 py-2 bg-slate-100 text-slate-600 font-bold rounded-xl">
                    Cancel
                  </button>
                  <button
                    onClick={handleRecordPayment}
                    disabled={!payAmount}
                    className="px-4 py-2 bg-amber-400 hover:bg-amber-500 font-black text-slate-900 rounded-xl shadow-xs disabled:opacity-50"
                  >
                    Confirm & Save
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          POPUP: INVOICE PRINT DIALOG
      ───────────────────────────────────────────────────────────── */}
      {/* ─────────────────────────────────────────────────────────────
          🗑️ MODAL: DOUBLE CONFIRMATION DELETE CLIENT (CASCADE)
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showDeleteModal && (
          <div className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md">
            <motion.div
              initial={{ scale: 0.92, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.92, opacity: 0 }}
              className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full border border-rose-200 shadow-2xl space-y-5 text-center font-sans"
            >
              <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto border border-rose-200 shadow-inner">
                <AlertTriangle className="w-7 h-7" />
              </div>

              <div className="space-y-2">
                <h3 className="text-lg font-black text-slate-900">
                  Delete Client & Associated Records?
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Are you sure you want to permanently delete <strong className="text-slate-900 font-black">{name || client?.name}</strong>?
                </p>
                <div className="p-3 bg-rose-50 rounded-xl border border-rose-100 text-left text-[11px] text-rose-800 space-y-1">
                  <p className="font-bold">⚠️ This action will permanently purge:</p>
                  <ul className="list-disc list-inside space-y-0.5 text-rose-700 pl-1 font-medium">
                    <li>Client Workspace & Event Schedules</li>
                    <li>Finance Cards, Installments & Balance Ledgers</li>
                    <li>Associated Quotation Versions & PDFs</li>
                    <li>Post-Production Task Checklists</li>
                  </ul>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  disabled={isDeleting}
                  className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleCascadeDeleteClient}
                  disabled={isDeleting}
                  className="flex-1 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-xl text-xs shadow-md hover:shadow-lg transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {isDeleting ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Deleting...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4" />
                      <span>Yes, Delete Everything</span>
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          FULL-SCREEN IMAGE LIGHTBOX / GALLERY MODAL (WITH NOTES & SWIPE)
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {lightbox.isOpen && lightbox.items.length > 0 && (
          <div className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative max-w-4xl w-full flex flex-col items-center justify-center space-y-3"
            >
              {/* Close Button */}
              <button
                onClick={() => setLightbox((prev) => ({ ...prev, isOpen: false }))}
                className="absolute -top-12 right-0 p-2 text-white/80 hover:text-white bg-white/10 hover:bg-white/20 rounded-full transition cursor-pointer"
              >
                <X className="w-6 h-6" />
              </button>

              {/* Main Image Container */}
              <div className="relative w-full aspect-[4/3] sm:aspect-[16/10] max-h-[75vh] bg-black/50 rounded-3xl overflow-hidden flex items-center justify-center border border-white/10 shadow-2xl">
                <img
                  src={lightbox.items[lightbox.currentIndex]?.url}
                  alt="Enlarged"
                  className="max-w-full max-h-full object-contain"
                />

                {/* Left Arrow */}
                {lightbox.items.length > 1 && (
                  <button
                    onClick={() =>
                      setLightbox((prev) => ({
                        ...prev,
                        currentIndex: (prev.currentIndex - 1 + prev.items.length) % prev.items.length,
                      }))
                    }
                    className="absolute left-3 top-1/2 -translate-y-1/2 p-3 bg-black/60 hover:bg-black/90 text-white rounded-full transition backdrop-blur-xs cursor-pointer shadow-lg active:scale-95"
                    title="Previous Photo"
                  >
                    <ChevronLeft className="w-6 h-6" />
                  </button>
                )}

                {/* Right Arrow */}
                {lightbox.items.length > 1 && (
                  <button
                    onClick={() =>
                      setLightbox((prev) => ({
                        ...prev,
                        currentIndex: (prev.currentIndex + 1) % prev.items.length,
                      }))
                    }
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-3 bg-black/60 hover:bg-black/90 text-white rounded-full transition backdrop-blur-xs cursor-pointer shadow-lg active:scale-95"
                    title="Next Photo"
                  >
                    <ChevronRight className="w-6 h-6" />
                  </button>
                )}
              </div>

              {/* Bottom Details Banner with Notes & Index */}
              <div className="w-full bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/15 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold text-sm text-amber-300">
                    {lightbox.items[lightbox.currentIndex]?.title || 'Photo Preview'}
                  </div>
                  {lightbox.items[lightbox.currentIndex]?.subtitle && (
                    <div className="text-white/90 font-medium">
                      {lightbox.items[lightbox.currentIndex]?.subtitle}
                    </div>
                  )}
                  {lightbox.items[lightbox.currentIndex]?.notes && (
                    <p className="text-white/70 text-[11px] mt-0.5">
                      {lightbox.items[lightbox.currentIndex]?.notes}
                    </p>
                  )}
                </div>

                {lightbox.items.length > 1 && (
                  <span className="font-mono text-white/60 text-xs shrink-0 self-end sm:self-auto">
                    {lightbox.currentIndex + 1} of {lightbox.items.length}
                  </span>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          MODAL: RECORD PAYMENT COMPLETION WITH ROLLOVER
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showCompletePaymentModal.open && showCompletePaymentModal.milestone && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm">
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
                    <label className="font-bold text-slate-700 block mb-1">Payment Received Date</label>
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
          MODAL: ADD NEW EVENT MOODBOARD
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showAddMoodboardModal && (
          <div className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-3xl p-6 sm:p-7 max-w-md w-full border border-amber-200 shadow-2xl space-y-4 font-sans"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-black">
                    <Sparkles className="w-5 h-5 text-amber-600" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900">Add Event Moodboard</h3>
                    <p className="text-[11px] text-slate-500 font-medium">Create a separate portal & magic link for this event</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowAddMoodboardModal(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3.5 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Event Type</label>
                  <select
                    value={newMbEventType}
                    onChange={(e) => {
                      setNewMbEventType(e.target.value);
                      if (!newMbTitle || newMbTitle.endsWith('Moodboard')) {
                        setNewMbTitle(`${e.target.value} Moodboard`);
                      }
                    }}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400/20"
                  >
                    <option value="Pre-Wedding">Pre-Wedding Shoot</option>
                    <option value="Wedding">Wedding Day</option>
                    <option value="Engagement">Engagement / Roka</option>
                    <option value="Reception">Reception</option>
                    <option value="Sangeet">Sangeet & Cocktail</option>
                    <option value="Haldi">Haldi & Mehendi</option>
                    <option value="Post-Wedding">Post-Wedding Shoot</option>
                    <option value="Custom">Custom Event</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Moodboard Title</label>
                  <input
                    type="text"
                    placeholder="e.g. Goa Destination Pre-Wedding"
                    value={newMbTitle}
                    onChange={(e) => setNewMbTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400/20"
                  />
                </div>

                <div className="p-3 bg-amber-50/70 border border-amber-200/80 rounded-2xl text-[11px] text-amber-900 space-y-1">
                  <span className="font-bold block">✨ What happens next:</span>
                  <p className="text-amber-800">
                    A unique magic link will be created for this event moodboard. The couple can upload their location spots, outfit references, and pose inspiration separately for each event.
                  </p>
                </div>

                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setShowAddMoodboardModal(false)}
                    disabled={isCreatingMb}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl cursor-pointer text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateMoodboard}
                    disabled={isCreatingMb}
                    className="px-4 py-2 bg-gradient-to-r from-amber-400 to-amber-500 hover:from-amber-500 hover:to-amber-600 font-black text-slate-950 rounded-xl shadow-xs cursor-pointer text-xs flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isCreatingMb ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Creating...</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5" />
                        <span>Create Moodboard</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ─────────────────────────────────────────────────────────────
          POPUP: CREATE CLIENT TASK MODAL
      ───────────────────────────────────────────────────────────── */}
      <AnimatePresence>
        {showClientTaskModal && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-[#FFFDF9] rounded-3xl p-6 sm:p-7 max-w-lg w-full border border-[#EAE5DA] shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between border-b border-[#EAE5DA] pb-3">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center">
                    <CheckSquare className="w-4 h-4" />
                  </div>
                  <h3 className="text-base font-black text-slate-900">{editingTask ? 'Edit Task' : `New Task for ${name}`}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowClientTaskModal(false);
                    setEditingTask(null);
                  }}
                  className="p-1 text-slate-400 hover:text-slate-600 rounded-lg transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveClientTask} className="space-y-4 text-xs">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Task Title *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Color Grade Wedding Film, Deliver Teaser..."
                    value={newClientTaskTitle}
                    onChange={(e) => setNewClientTaskTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-[#EAE5DA] rounded-xl font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-bold text-slate-700 block">Category</label>
                      <button
                        type="button"
                        onClick={() => setIsAddingCustomCategory(prev => !prev)}
                        className="text-[10px] font-black text-amber-700 hover:text-amber-800 cursor-pointer"
                      >
                        {isAddingCustomCategory ? 'Cancel' : '+ Custom'}
                      </button>
                    </div>
                    {isAddingCustomCategory ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={newCustomCategoryName}
                          onChange={(e) => setNewCustomCategoryName(e.target.value)}
                          placeholder="Custom category..."
                          className="w-full px-2.5 py-2 bg-white border border-amber-300 rounded-xl font-bold text-slate-800 text-xs outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const clean = newCustomCategoryName.trim();
                            if (!clean) return;
                            const updated = Array.from(new Set([...customTaskCategories, clean]));
                            setCustomTaskCategories(updated);
                            setNewClientTaskCategory(clean);
                            setNewCustomCategoryName('');
                            setIsAddingCustomCategory(false);
                            if (typeof window !== 'undefined') {
                              try {
                                localStorage.setItem(`sc_task_custom_categories_${currentWsId || activeWorkspace?.workspaceId || ''}`, JSON.stringify(updated));
                              } catch (_) {}
                            }
                          }}
                          className="px-2.5 py-2 bg-amber-400 hover:bg-amber-500 text-slate-900 font-black rounded-xl text-xs cursor-pointer shrink-0"
                        >
                          Add
                        </button>
                      </div>
                    ) : (
                      <select
                        value={newClientTaskCategory}
                        onChange={(e) => setNewClientTaskCategory(e.target.value)}
                        className="w-full px-3 py-2.5 bg-white border border-[#EAE5DA] rounded-xl font-bold text-slate-800 outline-none"
                      >
                        <option value="QUOTATION">Quotation</option>
                        <option value="SHOOT_EVENTS">Shoot & Events</option>
                        <option value="POST_PRODUCTION">Post-Production</option>
                        <option value="VIDEO_REVIEW">Video Review</option>
                        <option value="STUDIO_STORAGE">Studio Storage</option>
                        <option value="FINANCE">Finance</option>
                        <option value="CLIENT_SERVICING">Client Servicing</option>
                        <option value="DELIVERABLES">Deliverables</option>
                        <option value="GENERAL">General Task</option>
                        {customTaskCategories.map((cat) => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Priority</label>
                    <select
                      value={newClientTaskPriority}
                      onChange={(e) => setNewClientTaskPriority(e.target.value)}
                      className="w-full px-3 py-2.5 bg-white border border-[#EAE5DA] rounded-xl font-bold text-slate-800 outline-none"
                    >
                      <option value="urgent">🔴 Urgent</option>
                      <option value="high">🟡 High</option>
                      <option value="medium">🔵 Medium</option>
                      <option value="low">⚪ Low</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Due Date</label>
                    <input
                      type="date"
                      value={newClientTaskDueDate}
                      onChange={(e) => setNewClientTaskDueDate(e.target.value)}
                      className="w-full px-3.5 py-2 bg-white border border-[#EAE5DA] rounded-xl font-bold text-slate-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Due Time</label>
                    <input
                      type="time"
                      value={newClientTaskDueTime}
                      onChange={(e) => setNewClientTaskDueTime(e.target.value)}
                      className="w-full px-3.5 py-2 bg-white border border-[#EAE5DA] rounded-xl font-bold text-slate-900 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Assign Task To</label>
                  <UnifiedTeamAssignDropdown
                    selectedName={newClientTaskAssignee}
                    teamMembers={teamMembers}
                    onSelect={(m) => setNewClientTaskAssignee(m.name || '')}
                    variant="select-input"
                    placeholder="Unassigned (No Member)"
                    searchPlaceholder="Search team member..."
                    size="md"
                    allowClear
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Description / Notes</label>
                  <textarea
                    rows={3}
                    placeholder="Add any specific guidelines, specs, or instructions..."
                    value={newClientTaskDesc}
                    onChange={(e) => setNewClientTaskDesc(e.target.value)}
                    className="w-full px-3.5 py-2 bg-white border border-[#EAE5DA] rounded-xl text-slate-800 focus:outline-none resize-none"
                  />
                </div>

                <div className="flex justify-end gap-2.5 pt-2 border-t border-[#EAE5DA]">
                  <button
                    type="button"
                    onClick={() => {
                      setShowClientTaskModal(false);
                      setEditingTask(null);
                    }}
                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold rounded-xl transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingTask || !newClientTaskTitle.trim()}
                    className="px-5 py-2.5 bg-amber-400 hover:bg-amber-500 disabled:opacity-50 font-black text-slate-900 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                  >
                    {isSubmittingTask && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>{isSubmittingTask ? (editingTask ? 'Saving...' : 'Creating...') : (editingTask ? 'Save Changes' : 'Create Task')}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {showInvoiceModal && (
        <InvoiceModalDialog
          isOpen={showInvoiceModal}
          onClose={() => setShowInvoiceModal(false)}
          client={client}
          financeRecord={financeRecord}
          totalPackage={financeRecord?.final_total_amount || client.total_package_amount || 0}
          paidAmount={financeRecord?.received_amount || client.paid_amount || 0}
          studioSettings={null}
        />
      )}

      {showPricingEditModal.open && showPricingEditModal.record && (
        <PricingEditModal
          isOpen={showPricingEditModal.open}
          onClose={() => setShowPricingEditModal({ open: false, record: null })}
          record={showPricingEditModal.record}
          onSave={handleSavePricingEdit}
        />
      )}

      {/* Date-wise Client Audit & Activity History Drawer */}
      <ClientHistoryDrawer
        isOpen={showHistoryDrawer}
        onClose={() => setShowHistoryDrawer(false)}
        clientId={client?.id || clientIdOrCode}
        clientName={client?.name || 'Client'}
      />

      {/* Project Manager Multi-Module Assign Modal (Same as Outside Client Directory) */}
      {showPmAssignModal && client && (
        <ProjectManagerAssignModal
          isOpen={showPmAssignModal}
          onClose={() => setShowPmAssignModal(false)}
          client={{
            ...client,
            project_manager_id: projectManagerId || extended.project_manager_id || null,
            project_manager_name: projectManagerName || extended.project_manager_name || null,
          } as any}
          teamMembers={teamMembers.map((m: any) => ({
            id: m.id,
            name: m.name,
            email: m.email || '',
            phone: m.phone_number || m.phone || '',
            role: m.primary_role || m.role || '',
            primary_type: m.primary_type,
            member_types: m.member_types,
            avatar_url: m.avatar_url || '',
            auth_user_id: m.auth_user_id,
          }))}
          onAssigned={(pmData) => {
            const matched = teamMembers.find((m: any) =>
              (pmData.memberId && m.id === pmData.memberId) ||
              (pmData.memberName && m.name?.toLowerCase().trim() === pmData.memberName.toLowerCase().trim())
            );
            const nextId = pmData.memberId || '';
            const nextName = pmData.memberName || '';
            const nextEmail = matched?.email || '';
            const nextPhone = matched?.phone_number || (matched as any)?.phone || '';
            setProjectManagerId(nextId);
            setProjectManagerName(nextName);
            setProjectManagerEmail(nextEmail);
            setProjectManagerPhone(nextPhone);
            setExtended(prev => ({
              ...prev,
              project_manager_id: nextId,
              project_manager_name: nextName,
              project_manager_email: nextEmail,
              project_manager_phone: nextPhone,
            }));
            setClient(prev => prev ? {
              ...prev,
              project_manager_id: nextId || undefined,
              project_manager_name: nextName || undefined,
              project_manager_email: nextEmail || undefined,
              project_manager_phone: nextPhone || undefined,
            } : null);
          }}
        />
      )}

    </div>
  );
}
