'use client';
import OperationsAnalyticsTab from './components/OperationsAnalyticsTab';
import TeamManagerFilterDrawer, { UnifiedFilterState } from './components/TeamManagerFilterDrawer';
import { resolveEventCrewVisibility } from '@/lib/permissions/rbacRules';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { 
  Users, UsersRound, Calendar, Calendar as CalendarIcon, List, Plus, Trash2, RotateCcw, Check, X, 
  Send, AlertCircle, Search, Filter, Loader2, Sparkles, MapPin, 
  Clock, CheckCircle, Info, Trash, ChevronDown, Edit2, TrendingUp, Award, Grid, Menu,
  Database, FileText, Layers, ArrowLeft, SlidersHorizontal, CheckSquare, Folder, Edit3, Pencil, Settings,
  HardDrive, UserPlus, AlertTriangle, Zap, Lock, IndianRupee, Users2, Moon, History
} from 'lucide-react';
import StudioCoreLiquidLoader from '@/components/ui/StudioCoreLiquidLoader';
import { motion, AnimatePresence } from 'framer-motion';
import { createPortal } from 'react-dom';
import { supabase } from '@/lib/supabase';
import { authFetch } from '@/lib/client-auth-fetch';
import { useWorkspace } from '@/lib/context/BhamstraContext';
import { FWProject, FWSubEvent, FWTeamMember, FWAssignment } from '@/types';
import { getMemberDisplayRole, getGroupedTeamMembers, isOwnerMember, getMemberInitials, resolveSubEventAssignments, matchDateQuery, isDateSearchQuery, handleUpdateBookingPM } from '@/lib/team-helpers';
import { parseClientExtended } from '@/components/clients/client-insider-modal';
import { logProjectActivity, logCrewAssignmentChange } from '@/lib/services/projectAuditService';
import ProjectHistoryModal from './components/ProjectHistoryModal';
import TeamManagerAllHistoryModal from './components/TeamManagerAllHistoryModal';
import { isProjectMatch, isSubEventMatch, isPmMatch, checkRoleSlotMatch, getCardHighlightClass, isCardFilterActive as checkIsFilterActive, extractSubEventSlots, isRoleMatching, isSlotAssigned } from './hooks/useTeamManagerFilter';
import AddProjectModal from './components/AddProjectModal';
import AddTeamMemberModal from './components/AddTeamMemberModal';
import TeamSettingsModal from './components/TeamSettingsModal';
import MonthListView from './components/MonthListView';
import Professional3DCalendar from './components/Professional3DCalendar';
import WhatsAppAssignmentModal from './components/WhatsAppAssignmentModal';
import RoleAssignDropdown from './components/RoleAssignDropdown';
import { EventBlockData } from './components/EventBlock';
import { saveOrUpdateEventPayout, batchFetchWorkspaceTeamFinancials, fetchMemberFinancialSummary, fetchWorkspaceMemberRatesMap, TeamFinancialSummary, unassignCrewSlot } from '@/lib/team-finance-sync';
import TeamMemberFinanceDrawer from '../workspace/team/components/TeamMemberFinanceDrawer';
import DeleteMemberWarningModal from '../workspace/team/components/DeleteMemberWarningModal';
import { WorkspaceCrewRole, fetchWorkspaceCrewRoles, fetchWorkspaceEventTypes, saveAllWorkspaceEventTypes, getRoleShortCode, getRoleAbbr, formatRitualNotes } from '@/lib/workspace-settings';
import { useWorkspaceData } from '@/context/WorkspaceDataContext';

// Module-level in-memory cache for instant 0ms transitions (scoped per workspace to prevent cross-contamination)
let memCachedTMProjects: FWProject[] = [];
let memCachedTMTeamMembers: FWTeamMember[] = [];
const memCachedTMProjectsMap: Record<string, FWProject[]> = {};
const memCachedTMTeamMembersMap: Record<string, FWTeamMember[]> = {};
const lastWrittenLsJsonMap: Record<string, string> = {};

// Zero-dependency IndexedDB cache (bypasses 5MB localStorage QuotaExceededError on large studios)
const TM_IDB_NAME = 'sc_team_events_cache_v1';
const TM_IDB_STORE = 'snapshots';

function openTmIdb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(TM_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(TM_IDB_STORE)) {
          db.createObjectStore(TM_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readTmIdbSnapshot(key: string): Promise<any | null> {
  const db = await openTmIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TM_IDB_STORE, 'readonly');
      const req = tx.objectStore(TM_IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeTmIdbSnapshot(key: string, value: any): Promise<void> {
  const db = await openTmIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(TM_IDB_STORE, 'readwrite');
      tx.objectStore(TM_IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function slimMemberAvatar<T extends Record<string, any>>(m: T): T {
  if (!m || typeof m !== 'object') return m;
  if (typeof m.avatar_url === 'string' && m.avatar_url.startsWith('data:') && m.avatar_url.length > 512) {
    return { ...m, avatar_url: '' };
  }
  return m;
}

function slimProjectsForStorage(list: any[]): any[] {
  return (list || []).map((p: any) => ({
    ...p,
    fw_sub_events: Array.isArray(p.fw_sub_events)
      ? p.fw_sub_events.map((se: any) => ({
          ...se,
          fw_assignments: Array.isArray(se.fw_assignments)
            ? se.fw_assignments.map((a: any) => ({
                ...a,
                fw_team_members: a?.fw_team_members ? slimMemberAvatar(a.fw_team_members) : a?.fw_team_members,
              }))
            : se.fw_assignments,
        }))
      : p.fw_sub_events,
  }));
}

// 1. Deterministic Client Gradient Consistency based on Project ID / Name Hash
const getGradientByProjectId = (id: string) => {
  if (!id) return 'bg-gradient-to-b from-purple-700 via-indigo-700 to-indigo-900';
  const hash = id.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
  const gradients = [
    'bg-gradient-to-b from-purple-700 via-indigo-700 to-indigo-900', // Deep Royal Purple
    'bg-gradient-to-b from-amber-500 via-orange-600 to-amber-700',   // Vibrant Sunrise Amber
    'bg-gradient-to-b from-emerald-600 via-teal-700 to-emerald-900', // Ocean Emerald
    'bg-gradient-to-b from-blue-600 via-indigo-600 to-slate-900',    // Cyber Blue
  ];
  return gradients[hash % gradients.length];
};

// 2. Clean Maximum 2-Line Name Justification (No 4-line stacks)
const formatMemberName2Lines = (fullName: string) => {
  if (!fullName) return { line1: '', line2: '' };
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) {
    return { line1: parts[0], line2: '' };
  }
  const line1 = parts[0];
  const line2 = parts.slice(1).join(' ');
  return { line1, line2 };
};

// Helper to extract 2-letter uppercase initials (e.g. "Sushant Nawale" -> "SN")
const getInitials = (name: string): string => {
  if (!name) return 'TM';
  const parts = name.trim().replace(/\.\.\./g, '').split(/\s+/);
  if (parts.length >= 2 && parts[0] && parts[1]) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return parts[0].slice(0, 2).toUpperCase();
};

// 12-Hour AM/PM Time Formatting Utility
const format12HourTime = (timeStr?: string): string => {
  if (!timeStr) return '';
  if (/am|pm/i.test(timeStr)) return timeStr;
  const parts = timeStr.trim().split(':');
  if (parts.length < 2) return timeStr;
  let hours = parseInt(parts[0], 10);
  const minutes = parts[1];
  if (isNaN(hours)) return timeStr;
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  if (hours === 0) hours = 12;
  const formattedHours = hours.toString().padStart(2, '0');
  return `${formattedHours}:${minutes} ${ampm}`;
};

export default function TeamManagerPage() {
  const { workspaceId, workspaceName, isOwner, userRole, permissions, activeWorkspace, availableWorkspaces, userId, userEmail, loading: wsLoading } = useWorkspace();
  const { crewRoles: globalCrewRoles, eventTypesList: globalEventTypesList } = useWorkspaceData();
  const [activeTab, setActiveTab] = useState<'overview' | 'projects' | 'list' | 'calendar' | 'trash'>('projects');
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    if (typeof window !== 'undefined') {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const wsParam = urlParams.get('studio') || urlParams.get('ws');
        const activeUid = wsParam || localStorage.getItem('sc_active_workspace_id') || localStorage.getItem('wg_last_active_user_id') || '';
        const storedP = (activeUid ? localStorage.getItem(`sc_cached_tm_projects_${activeUid}`) : null) || localStorage.getItem('sc_cached_tm_projects');
        if (storedP) {
          const parsed = JSON.parse(storedP);
          if (Array.isArray(parsed) && parsed.length > 0) {
            memCachedTMProjects = parsed;
            setProjects(parsed);
            setLoading(false);
          }
        }
        const storedM = (activeUid ? localStorage.getItem(`sc_cached_tm_members_${activeUid}`) : null) || localStorage.getItem('sc_cached_tm_members');
        if (storedM) {
          const parsed = JSON.parse(storedM);
          if (Array.isArray(parsed) && parsed.length > 0) {
            memCachedTMTeamMembers = parsed;
            setTeamMembers(parsed);
          }
        }
        // Fallback to high-capacity IndexedDB snapshot (<15ms) if localStorage was evicted or exceeded 5MB
        if (!storedP && activeUid) {
          readTmIdbSnapshot(`tm_${activeUid}`).then((snap) => {
            if (snap && Array.isArray(snap.projects) && snap.projects.length > 0) {
              memCachedTMProjects = snap.projects;
              memCachedTMProjectsMap[activeUid] = snap.projects;
              setProjects((prev) => (prev.length > 0 ? prev : snap.projects));
              setLoading(false);
            }
            if (snap && Array.isArray(snap.members) && snap.members.length > 0) {
              memCachedTMTeamMembers = snap.members;
              memCachedTMTeamMembersMap[activeUid] = snap.members;
              setTeamMembers((prev) => (prev.length > 0 ? prev : snap.members));
            }
          }).catch(() => {});
        }
      } catch (_) {}
    }
  }, []);

  // Studio-Scoped URL Synchronization
  useEffect(() => {
    if (typeof window === 'undefined' || !activeWorkspace) return;
    try {
      const url = new URL(window.location.href);
      const targetCode = activeWorkspace.workspaceId === 'all' 
        ? 'all' 
        : (activeWorkspace.studioSlug || activeWorkspace.workspaceId);
      if (url.searchParams.get('studio') !== targetCode) {
        url.searchParams.set('studio', targetCode);
        window.history.replaceState({}, '', url.toString());
      }
    } catch (_) {}
  }, [activeWorkspace]);
  
  // Dynamic Time-Based Greeting & Studio Profile Name
  const greetingInfo = useMemo(() => {
    const hours = new Date().getHours();
    let timeGreeting = 'Good Morning';
    if (hours >= 12 && hours < 17) timeGreeting = 'Good Afternoon';
    else if (hours >= 17) timeGreeting = 'Good Evening';

    return { timeGreeting };
  }, []);

  const studioDisplayName = useMemo(() => {
    if (workspaceName) return workspaceName;
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('fw_studio_name');
      if (saved) return saved;
    }
    return 'Studio Admin';
  }, [workspaceName]);
  
  const tmAccess = isOwner ? 'ALL_MANAGE' : (permissions?.team_manager_access || 'NONE');
  const isTmReadOnly = !isOwner && tmAccess !== 'ALL_MANAGE' && tmAccess !== 'MANAGE_ALL';
  const canManageTeam = !isTmReadOnly;
  const isAssignedCardOnly = !isOwner && (
    tmAccess === 'ASSIGNED_OWN_ROLE' ||
    tmAccess === 'ASSIGNED_FULL_CREW' ||
    tmAccess === 'ASSIGNED_ONLY_VIEW' ||
    tmAccess === 'ASSIGNED_FULL_TEAM_VIEW'
  );
  const isSelfRoleOnly = !isOwner && (
    tmAccess === 'ASSIGNED_OWN_ROLE' ||
    tmAccess === 'ASSIGNED_ONLY_VIEW'
  );

  useEffect(() => {
    if (activeTab === 'trash' && !canManageTeam) {
      setActiveTab('projects');
    }
  }, [activeTab, canManageTeam]);
  
  // Real Data State & Current User Workspace ID (Synchronous 0ms hydration)
  const [currentUserId, setCurrentUserId] = useState<string>(() => userId || '');

  useEffect(() => {
    if (userId) {
      setCurrentUserId(userId);
    } else {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session?.user?.id) {
          setCurrentUserId(session.user.id);
        }
      });
    }
  }, [userId]);

  const [projects, setProjects] = useState<FWProject[]>(() => {
    if (memCachedTMProjects.length > 0) return memCachedTMProjects;
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('sc_cached_tm_projects');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            memCachedTMProjects = parsed;
            return parsed;
          }
        }
      } catch (_) {}
    }
    return [];
  });

  const [teamMembers, setTeamMembers] = useState<FWTeamMember[]>(() => {
    if (memCachedTMTeamMembers.length > 0) return memCachedTMTeamMembers;
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('sc_cached_tm_members');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            memCachedTMTeamMembers = parsed;
            return parsed;
          }
        }
      } catch (_) {}
    }
    return [];
  });

  const currentMember = useMemo(() => {
    return teamMembers.find(m =>
      (activeWorkspace?.memberId && m.id === activeWorkspace.memberId) ||
      (userEmail && m.email?.toLowerCase() === userEmail.toLowerCase()) ||
      (userId && m.user_id === userId)
    );
  }, [teamMembers, activeWorkspace, userEmail, userId]);
  
  // Team & Partner Financial Engine States
  const [memberFinancials, setMemberFinancials] = useState<Record<string, any>>({});
  const [selectedFinanceMember, setSelectedFinanceMember] = useState<any>(null);
  const [isFinanceDrawerOpen, setIsFinanceDrawerOpen] = useState(false);
  const [loading, setLoading] = useState<boolean>(() => {
    if (memCachedTMProjects.length > 0) return false;
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('sc_cached_tm_projects');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) return false;
        }
      } catch (_) {}
    }
    return true;
  });
  const [error, setError] = useState<string | null>(null);


  const loadFinancialSummaries = async (membersList: FWTeamMember[]) => {
    const effectiveWsId = workspaceId || currentUserId;
    if (!effectiveWsId || membersList.length === 0) return;

    try {
      const memberIds = membersList.map(m => m.id).filter(Boolean);
      const summaryMap = await batchFetchWorkspaceTeamFinancials(effectiveWsId, memberIds);
      setMemberFinancials(summaryMap);
    } catch (err) {
      console.error('[TeamManager] Batch financials error:', err);
    }
  };

  // Modals & Popovers State
  const [isAddProjectOpen, setIsAddProjectOpen] = useState<boolean>(false);
  const [editingProject, setEditingProject] = useState<FWProject | null>(null);
  const [memberSearchQuery, setMemberSearchQuery] = useState<string>("");
  const [isAddMemberOpen, setIsAddMemberOpen] = useState<boolean>(false);
  const [editingMember, setEditingMember] = useState<FWTeamMember | null>(null);
  const [dropdownPos, setDropdownPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    openAbove: boolean;
    maxHeight?: number;
  } | null>(null);
  const [duplicateAssignmentConfirm, setDuplicateAssignmentConfirm] = useState<{
    assignmentId: string;
    memberId: string;
    memberName: string;
    existingRole: string;
    newRole: string;
  } | null>(null);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState<boolean>(false);
  const [eventTypesList, setEventTypesList] = useState<string[]>([
    "Wedding Ceremony", "Haldi", "Sangeet", "Mehendi", "Reception", "Pre-Wedding"
  ]);
  const [customCrewRoles, setCustomCrewRoles] = useState<WorkspaceCrewRole[]>([]);
  const [activeAssignmentForMember, setActiveAssignmentForMember] = useState<{
    assignmentId?: string;
    role?: string;
    subEventId?: string;
    projectId?: string;
  } | null>(null);

  // Luxury 3D History Modal Target State
  const [selectedProjectForHistory, setSelectedProjectForHistory] = useState<FWProject | null>(null);
  const [selectedSubEventForHistory, setSelectedSubEventForHistory] = useState<FWSubEvent | null>(null);

  // Workspace-wide All History Modal State
  const [isAllHistoryOpen, setIsAllHistoryOpen] = useState<boolean>(false);

  // Permanent Delete Confirmation Modal Target State
  const [permanentDeleteTarget, setPermanentDeleteTarget] = useState<FWProject | null>(null);

  // Active Dropdown Target: assignmentId -> boolean
  const [activeDropdownId, setActiveDropdownId] = useState<string | null>(null);
  const [activePmDropdownProjectId, setActivePmDropdownProjectId] = useState<string | null>(null);
  const [pmSearchQuery, setPmSearchQuery] = useState<string>('');

  // WhatsApp Assignment Modal State
  const [initialDateForModal, setInitialDateForModal] = useState<string>('');
  const [whatsappModalData, setWhatsappModalData] = useState<{
    isOpen: boolean;
    assignmentId?: string;
    member: FWTeamMember | null;
    role: string;
    project: FWProject | null;
    subEvent: FWSubEvent | null;
    previousMemberName?: string;
    previousRate?: number | string;
  }>({
    isOpen: false,
    assignmentId: undefined,
    member: null,
    role: '',
    project: null,
    subEvent: null,
  });

  // Filter state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedRoleFilter, setSelectedRoleFilter] = useState<string>('All');
  const [instantAlerts, setInstantAlerts] = useState<boolean>(true);
  const [isUnifiedFilterOpen, setIsUnifiedFilterOpen] = useState<boolean>(false);
  const [isCardViewTbdExpanded, setIsCardViewTbdExpanded] = useState<boolean>(false);
  const [studioPermissionsMap, setStudioPermissionsMap] = useState<Map<string, any>>(new Map());
  const [unifiedFilters, setUnifiedFilters] = useState<UnifiedFilterState>({
    monthYear: 'all',
    startDate: '',
    endDate: '',
    eventTypes: [],
    roles: [],
    assignmentStatus: 'all',
    assignmentStatuses: [],
    pmId: 'all',
    pmIds: [],
    studioId: 'all',
    memberId: 'all',
    memberIds: [],
  });
  const studioFilterOptions = useMemo(() => {
    return availableWorkspaces
      .filter(w => w.workspaceId && w.workspaceId !== 'all')
      .map(w => ({
        id: w.workspaceId,
        name: w.studioName || 'Partner Studio',
      }));
  }, [availableWorkspaces]);
  const [memberToDelete, setMemberToDelete] = useState<FWTeamMember | null>(null);
  const [isDeletingMember, setIsDeletingMember] = useState<boolean>(false);


  useEffect(() => {
    const handleFinanceUpdated = () => {
      loadFinancialSummaries(teamMembers);
    };
    window.addEventListener('team_finance_updated', handleFinanceUpdated);
    return () => window.removeEventListener('team_finance_updated', handleFinanceUpdated);
  }, [teamMembers]);

  // Lazy load team financial summaries ONLY when Finance Drawer is actually opened
  useEffect(() => {
    if (isFinanceDrawerOpen && teamMembers.length > 0 && Object.keys(memberFinancials).length === 0) {
      loadFinancialSummaries(teamMembers);
    }
  }, [isFinanceDrawerOpen, teamMembers, memberFinancials]);

  // Real-time synchronization of crew roles & event types from Central Cache
  useEffect(() => {
    if (globalCrewRoles && globalCrewRoles.length > 0) {
      setCustomCrewRoles(globalCrewRoles);
    }
  }, [globalCrewRoles]);

  useEffect(() => {
    if (globalEventTypesList && globalEventTypesList.length > 0) {
      setEventTypesList(globalEventTypesList);
    }
  }, [globalEventTypesList]);

  // Close popovers on outside click
  useEffect(() => {
    const handleGlobalClick = () => {
      if (activePmDropdownProjectId) {
        setActivePmDropdownProjectId(null);
        setPmSearchQuery('');
      }
    };
    window.addEventListener('click', handleGlobalClick);
    return () => window.removeEventListener('click', handleGlobalClick);
  }, [activePmDropdownProjectId]);

  // Handle PM Assignment Update with Bidirectional Dual-Sync
  const handleProjectPMChange = async (projectId: string, memberId: string | null, memberName: string | null) => {
    const targetProject = projects.find(p => p.id === projectId);
    const clientId = targetProject?.client_id || null;
    const clientName = targetProject?.client_name || '';

    // Optimistic UI update
    setProjects(prev => prev.map(p => {
      if (p.id === projectId) {
        return { ...p, project_manager_id: memberId, project_manager_name: memberName };
      }
      return p;
    }));

    try {
      await handleUpdateBookingPM(
        projectId,
        clientId,
        clientName,
        memberId ? { id: memberId, name: memberName } : null
      );

      const targetProject = projects.find(p => p.id === projectId);
      const prevPmName = targetProject?.project_manager_name || 'Unassigned';
      const actorName = currentMember?.name || workspaceName || activeWorkspace?.studioName || 'Admin';
      const actorRole = isOwner ? 'Studio Owner' : (currentMember?.is_sales_person ? 'Sales Person' : 'Project Manager');

      logProjectActivity({
        projectId,
        actorId: currentUserId || undefined,
        actorName,
        actorRole,
        actionType: 'PM_CHANGED',
        description: memberName ? `Reassigned Project Manager to ${memberName}` : 'Cleared Project Manager assignment',
        previousValue: prevPmName,
        newValue: memberName || 'Unassigned',
        metadata: { pmId: memberId, pmName: memberName }
      }).catch(() => {});
    } catch (err: any) {
      console.error('[TeamManager] Error updating PM in Supabase:', err);
      const prevProj = projects.find(p => p.id === projectId);
      setProjects(prev => prev.map(p => p.id === projectId ? {
        ...p,
        project_manager_id: prevProj?.project_manager_id ?? null,
        project_manager_name: prevProj?.project_manager_name ?? null,
      } : p));
      alert('Failed to update Project Manager: ' + (err?.message || 'Please check your connection and try again.'));
    }
  };

  // ─────────────────────────────────────────────────────────────
  // DYNAMIC SCROLL TRACKING & SMART FLIP FOR ASSIGNMENT POPOVER
  // ─────────────────────────────────────────────────────────────
  const calculateDropdownPosition = (rect: DOMRect) => {
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openAbove = spaceBelow < 330 && spaceAbove > spaceBelow;
    const left = Math.max(10, Math.min(rect.left - 60, window.innerWidth - 270));

    if (openAbove) {
      return {
        bottom: window.innerHeight - rect.top + 6,
        left,
        openAbove: true,
        maxHeight: Math.min(380, rect.top - 16),
      };
    } else {
      return {
        top: rect.bottom + 6,
        left,
        openAbove: false,
        maxHeight: Math.min(380, spaceBelow - 16),
      };
    }
  };

  useEffect(() => {
    if (!activeDropdownId) return;

    const updatePosition = () => {
      const el = document.querySelector(`[data-assignment-id="${activeDropdownId}"]`);
      if (!el) {
        setActiveDropdownId(null);
        setDropdownPos(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setActiveDropdownId(null);
        setDropdownPos(null);
      } else {
        setDropdownPos(calculateDropdownPosition(rect));
      }
    };

    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [activeDropdownId]);

  const inFlightFetchMapRef = useRef<Record<string, Promise<void>>>({});
  const workspacesKey = useMemo(
    () => availableWorkspaces.map((w) => `${w.workspaceId}:${(w as any).studioSlug || ''}:${w.memberId || ''}`).join('|'),
    [availableWorkspaces]
  );

  // ─────────────────────────────────────────────────────────────
  // DATA FETCHING & HYDRATION FROM SUPABASE (COALESCED SERVER BUNDLE + MULTI-TAB SAFE)
  // ─────────────────────────────────────────────────────────────
  const fetchAllData = async (targetUid?: string, silent: boolean = false, forceFresh: boolean = true) => {
    const cleanTargetUid = typeof targetUid === 'string' ? targetUid : undefined;
    const uid = cleanTargetUid !== undefined ? cleanTargetUid : (workspaceId || currentUserId || userId || '');
    if (!uid) return;

    const dedupeKey = `${uid}_${forceFresh ? 'fresh' : 'swr'}`;
    if (inFlightFetchMapRef.current[dedupeKey] !== undefined) {
      return inFlightFetchMapRef.current[dedupeKey];
    }

    const runFetch = async () => {
      const hasData = (projects.length > 0) || (memCachedTMProjects.length > 0) || ((memCachedTMProjectsMap[uid]?.length || 0) > 0);
      if (!silent && !hasData) setLoading(true);
      setError(null);

      const isAllStudios = uid === 'all' || workspaceId === 'all';
      const partnerWorkspaces = availableWorkspaces.filter(w => !w.isOwner && w.workspaceId !== 'all');
      const partnerOwnerIds = partnerWorkspaces.map(w => w.workspaceId).filter(Boolean);
      const targetOwnerIds = isAllStudios
        ? (partnerOwnerIds.length > 0 ? partnerOwnerIds : availableWorkspaces.filter(w => w.workspaceId !== 'all').map(w => w.workspaceId))
        : (uid && uid !== 'all' ? [uid] : []);

      const studioNameMap = new Map<string, string>();
      availableWorkspaces.forEach(w => {
        if (w.workspaceId && w.workspaceId !== 'all') {
          studioNameMap.set(w.workspaceId, w.studioName);
        }
      });

      // Hydrate per-studio permission matrix map for dynamic RBAC evaluation
      const permMap = new Map<string, any>();
      availableWorkspaces.forEach(w => {
        if (w.workspaceId && w.workspaceId !== 'all') {
          if (w.isOwner) {
            permMap.set(w.workspaceId, {
              owner_id: w.workspaceId,
              team_manager_access: 'ALL_MANAGE',
            });
          } else if (w.permissions) {
            permMap.set(w.workspaceId, {
              owner_id: w.workspaceId,
              member_id: w.memberId,
              ...w.permissions,
            });
          }
        }
      });

      try {
        const combinedMembers: FWTeamMember[] = [];
        let wsRatesMap: Record<string, any> = {};
        let workspaceMembersList: any[] = [];
        let membersData: any[] | null = null;
        let resolvedProjects: any[] | null = null;
        let clientsData: any[] | null = null;
        let resolvedAuthUid: string = userId || currentUserId || '';
        let loadedFromBundle = false;

        // ⚡ FAST PATH: Single coalesced SWR server bundle (eliminates 12 browser RLS queries & Chrome 6-conn bottleneck)
        if (!isAllStudios && uid && uid !== 'all') {
          try {
            const bundleUrl = `/api/workspace/team-events?workspace_id=${encodeURIComponent(uid)}${forceFresh ? '&fresh=1' : ''}`;
            const bundleRes = await authFetch(bundleUrl);
            if (bundleRes.ok) {
              const bundleJson = await bundleRes.json();
              if (bundleJson?.success) {
                loadedFromBundle = true;
                wsRatesMap = bundleJson.ratesMap || {};
                workspaceMembersList = Array.isArray(bundleJson.workspaceMembers) ? bundleJson.workspaceMembers : [];
                membersData = Array.isArray(bundleJson.fwMembers) ? bundleJson.fwMembers : [];
                resolvedProjects = Array.isArray(bundleJson.projects) ? bundleJson.projects : [];
                clientsData = Array.isArray(bundleJson.clients) ? bundleJson.clients : [];
                if (bundleJson.authUserId) resolvedAuthUid = bundleJson.authUserId;
                if (Array.isArray(bundleJson.memberPermissions)) {
                  bundleJson.memberPermissions.forEach((p: any) => {
                    if (p?.owner_id) permMap.set(p.owner_id, p);
                  });
                }
              }
            }
          } catch (bundleErr) {
            console.warn('[TeamManager] Fast server bundle fallback to direct queries:', bundleErr);
          }
        }

        // Resilient fallback (used for consolidated 'all' studios view or if bundle endpoint unavailable)
        if (!loadedFromBundle) {
          try {
            const memberIds = availableWorkspaces.map(w => w.memberId).filter(Boolean);
            if (memberIds.length > 0) {
              const { data: memberPermissions } = await supabase
                .from('studio_member_permissions')
                .select('*')
                .in('member_id', memberIds);

              if (memberPermissions && memberPermissions.length > 0) {
                memberPermissions.forEach((p: any) => {
                  permMap.set(p.owner_id, p);
                });
              }
            }
          } catch (e) {
            console.warn('[TeamManager] studio_member_permissions fetch warning:', e);
          }

          let membersQuery = supabase
            .from('fw_team_members')
            .select('id, user_id, name, email, phone_number, country_code, primary_role, roles, role_code, member_types, primary_type, default_daily_rate, payout_frequency, default_currency, is_active, is_sales_person, avatar_url')
            .order('name', { ascending: true });

          if (isAllStudios) {
            if (targetOwnerIds.length > 0) {
              membersQuery = membersQuery.in('user_id', targetOwnerIds);
            }
          } else if (uid && uid !== 'all') {
            membersQuery = membersQuery.eq('user_id', uid);
          }

          let projectsQuery = supabase
            .from('fw_projects')
            .select(`
              *,
              fw_sub_events (
                *,
                fw_assignments (*)
              )
            `)
            .neq('status', 'trash')
            .order('created_at', { ascending: false });

          if (isAllStudios) {
            if (targetOwnerIds.length > 0) {
              projectsQuery = projectsQuery.in('user_id', targetOwnerIds);
            }
          } else if (uid && uid !== 'all') {
            projectsQuery = projectsQuery.eq('user_id', uid);
          }

          let clientsQuery = supabase
            .from('workspace_clients')
            .select('id, name, project_manager_id, project_manager_name');
          if (isAllStudios) {
            if (targetOwnerIds.length > 0) {
              clientsQuery = clientsQuery.in('user_id', targetOwnerIds);
            }
          } else if (uid && uid !== 'all') {
            clientsQuery = clientsQuery.eq('user_id', uid);
          }

          const fetchMembersApi = async () => {
            if (!isAllStudios && uid && uid !== 'all') {
              try {
                const res = await authFetch(`/api/workspace/members?workspace_id=${encodeURIComponent(uid)}`);
                const json = await res.json();
                return (json.success && Array.isArray(json.members)) ? json.members : [];
              } catch (_) {}
            }
            return [];
          };

          const [
            fbRatesMap,
            fbWsMembersList,
            { data: fbMembersData, error: membersErr },
            { data: fbProjectsData, error: projectsErr },
            { data: fbClientsData, error: clientsErr }
          ] = await Promise.all([
            fetchWorkspaceMemberRatesMap(uid).catch(() => ({})),
            fetchMembersApi(),
            membersQuery,
            projectsQuery,
            clientsQuery
          ]);

          wsRatesMap = fbRatesMap || {};
          workspaceMembersList = fbWsMembersList || [];
          membersData = fbMembersData;
          resolvedProjects = fbProjectsData;
          clientsData = fbClientsData;

          if (membersErr) console.warn('[TeamManager] fw_team_members error:', membersErr.message);
          if (projectsErr || !resolvedProjects || resolvedProjects.length === 0) {
            if (projectsErr) console.warn('[TeamManager] fw_projects client query error:', projectsErr.message);
            try {
              const apiRes = await authFetch(`/api/workspace/projects?workspace_id=${encodeURIComponent(uid)}`);
              if (apiRes.ok) {
                const apiJson = await apiRes.json();
                if (apiJson.success && Array.isArray(apiJson.projects) && apiJson.projects.length > 0) {
                  resolvedProjects = apiJson.projects;
                }
              }
            } catch (apiErr) {
              console.warn('[TeamManager] Server projects API fallback notice:', apiErr);
            }

            if (!resolvedProjects || resolvedProjects.length === 0) {
              const fallbackCached = (uid ? memCachedTMProjectsMap[uid] : null) || memCachedTMProjects;
              if (fallbackCached && fallbackCached.length > 0) {
                resolvedProjects = fallbackCached;
              }
            }
          }
          if (clientsErr) console.warn('[TeamManager] workspace_clients fetch warning for PM hydration:', clientsErr.message);
        }

        setStudioPermissionsMap(permMap);

        const resolveRateNumber = (memberId: string, fallback: any): number => {
          const entry = wsRatesMap ? (wsRatesMap as any)[memberId] : undefined;
          if (entry != null) {
            return typeof entry === 'object' ? (Number(entry.rate) || 0) : (Number(entry) || 0);
          }
          return Number(fallback) || 0;
        };

        // Populate workspace_members
        if (Array.isArray(workspaceMembersList)) {
          workspaceMembersList.forEach((m: any) => {
            const calculatedRate = resolveRateNumber(m.id, m.default_daily_rate ?? m.daily_rate);
            combinedMembers.push({
              id: m.id,
              user_id: uid,
              name: m.name || 'Team Member',
              primary_role: m.primary_role || 'Crew',
              primary_type: m.primary_type,
              member_types: m.member_types,
              payout_frequency: m.payout_frequency,
              role_code: m.role_code,
              phone_number: m.phone || '',
              email: m.email || '',
              avatar_url: m.avatar_url || '',
              default_daily_rate: calculatedRate,
              default_currency: m.default_currency || 'INR',
              is_active: m.status === 'ACTIVE'
            } as any);
          });
        }

        // Populate fw_team_members
        if (membersData && membersData.length > 0) {
          membersData.forEach((f: any) => {
            const calculatedRate = resolveRateNumber(f.id, f.default_daily_rate);
            const existingIdx = combinedMembers.findIndex(
              c => c.id === f.id || c.name.toLowerCase() === f.name.toLowerCase() || (f.email && c.email?.toLowerCase() === f.email.toLowerCase())
            );
            if (existingIdx >= 0) {
              const hasExplicitWsRate = wsRatesMap && ((wsRatesMap as any)[combinedMembers[existingIdx].id] != null || (wsRatesMap as any)[f.id] != null);
              if (!hasExplicitWsRate && combinedMembers[existingIdx].default_daily_rate == null && calculatedRate > 0) {
                combinedMembers[existingIdx].default_daily_rate = calculatedRate;
              }
              if (!combinedMembers[existingIdx].primary_type && f.primary_type) {
                combinedMembers[existingIdx].primary_type = f.primary_type;
              }
              if (!combinedMembers[existingIdx].member_types?.length && f.member_types?.length) {
                combinedMembers[existingIdx].member_types = f.member_types;
              }
              if (!(combinedMembers[existingIdx] as any).payout_frequency && (f as any).payout_frequency) {
                (combinedMembers[existingIdx] as any).payout_frequency = (f as any).payout_frequency;
              }
              if (!combinedMembers[existingIdx].avatar_url && f.avatar_url) {
                combinedMembers[existingIdx].avatar_url = f.avatar_url;
              }
            } else {
              combinedMembers.push({
                ...f,
                default_daily_rate: calculatedRate,
                default_currency: f.default_currency || 'INR'
              });
            }
          });
        }

        setTeamMembers(combinedMembers);
        if (isFinanceDrawerOpen) {
          loadFinancialSummaries(combinedMembers);
        }

        const clientsForHydration: any[] = clientsData || [];

        let projectsDataToSet: any[] = (resolvedProjects || []).map((proj: any) => {
          let pmId = proj.project_manager_id || null;
          let pmName = proj.project_manager_name || null;
          let matchedClientId = proj.client_id || null;

          if (!pmId || !pmName) {
            const matchedClient = clientsForHydration.find(c =>
              (proj.client_id && c.id === proj.client_id) ||
              (proj.client_name && c.name && c.name.trim().toLowerCase() === proj.client_name.trim().toLowerCase())
            );

            if (matchedClient) {
              if (!matchedClientId) matchedClientId = matchedClient.id;
              let clientPmId = matchedClient.project_manager_id || null;
              let clientPmName = matchedClient.project_manager_name || null;
              if (!clientPmId && matchedClient.notes) {
                try {
                  const ext = parseClientExtended(matchedClient);
                  clientPmId = ext.project_manager_id || null;
                  clientPmName = ext.project_manager_name || null;
                } catch (e) {}
              }
              if (clientPmId && !pmId) pmId = clientPmId;
              if (clientPmName && !pmName) pmName = clientPmName;
            }
          }

          return {
            ...proj,
            client_id: matchedClientId,
            project_manager_id: pmId,
            project_manager_name: pmName,
            studio_name: studioNameMap.get(proj.user_id) || proj.studio_name || '',
            fw_sub_events: (() => {
              const seen = new Set<string>();
              return (proj.fw_sub_events || [])
                .filter((se: any) => {
                  const normTitle = (se.event_title || se.name || '').trim().toLowerCase();
                  const dateStr = se.event_date || '';
                  const key = `${normTitle}_${dateStr}`;
                  if (seen.has(key)) return false;
                  seen.add(key);
                  return true;
                })
                .map((se: any) => ({
                  ...se,
                  fw_assignments: (se.fw_assignments || []).map((a: any) => {
                    const cleanAssigneeName = String(a.assigned_member_name || a.clean_name || a.member_name || (a.fw_team_members as any)?.name || '').trim().toLowerCase();
                    const isPlaceholder = !cleanAssigneeName || ['not fixed', 'tbd', 'unassigned', 'pending', 'date not fixed'].includes(cleanAssigneeName) || cleanAssigneeName.startsWith('not fixed');

                    const matched = a.fw_team_members || (a.assigned_member_id 
                      ? combinedMembers.find(m => m.id === a.assigned_member_id || (!isPlaceholder && m.name.trim().toLowerCase() === cleanAssigneeName)) 
                      : (!isPlaceholder ? combinedMembers.find(m => m.name.trim().toLowerCase() === cleanAssigneeName) : null));
                    return {
                      ...a,
                      fw_team_members: matched || a.fw_team_members || null
                    };
                  })
                }));
            })()
          };
        });

        let currentAuthUid = resolvedAuthUid || userId || currentUserId;
        let authSessionUser: any = null;
        if (!currentAuthUid || (!isOwner && isAssignedCardOnly && !userEmail)) {
          const { data: { session: authSessionCheck } } = await supabase.auth.getSession();
          authSessionUser = authSessionCheck?.user || null;
          if (authSessionUser?.id) currentAuthUid = authSessionUser.id;
        }
        const isActualOwnerOfTarget = isOwner || (Boolean(currentAuthUid) && currentAuthUid === uid);

        if (!isActualOwnerOfTarget && isAssignedCardOnly) {
          const uEmail = (userEmail || authSessionUser?.email || '').trim().toLowerCase();
          const uName = (activeWorkspace?.memberName || authSessionUser?.user_metadata?.full_name || authSessionUser?.user_metadata?.name || '').trim().toLowerCase();
          const uId = currentAuthUid;
          const currentMemberId = activeWorkspace?.memberId;

          const allKnownMemberIds = new Set(
            availableWorkspaces.map(w => w.memberId).filter(Boolean)
          );
          if (currentMemberId) allKnownMemberIds.add(currentMemberId);

          const isMemberMatch = (a: any) => {
            if (a.assigned_member_id && allKnownMemberIds.has(a.assigned_member_id)) {
              return true;
            }
            if (a.member_id && allKnownMemberIds.has(a.member_id)) {
              return true;
            }
            const mem = a.fw_team_members;
            if (!mem) return false;
            const mEmail = (mem.email || '').trim().toLowerCase();
            const mName = (mem.name || '').trim().toLowerCase();
            return (
              (uEmail && mEmail === uEmail) ||
              (uName && mName === uName) ||
              mem.id === uId ||
              mem.user_id === uId ||
              mem.auth_user_id === uId ||
              allKnownMemberIds.has(mem.id)
            );
          };

          projectsDataToSet = projectsDataToSet
            .map((proj: any) => {
              const filteredSubEvents = (proj.fw_sub_events || []).filter((se: any) => {
                const assignments = se.fw_assignments || [];
                return assignments.some((a: any) => isMemberMatch(a));
              });

              if (filteredSubEvents.length === 0) return null;

              return { ...proj, fw_sub_events: filteredSubEvents };
            })
            .filter(Boolean);
        }

        setProjects(projectsDataToSet);
        memCachedTMProjects = projectsDataToSet;
        memCachedTMTeamMembers = combinedMembers;
        if (uid) {
          memCachedTMProjectsMap[uid] = projectsDataToSet;
          memCachedTMTeamMembersMap[uid] = combinedMembers;
        }

        if (typeof window !== 'undefined') {
          const slimProjs = slimProjectsForStorage(projectsDataToSet);
          const slimMems = combinedMembers.map(slimMemberAvatar);

          if (uid && uid !== 'all') {
            writeTmIdbSnapshot(`tm_${uid}`, {
              projects: slimProjs,
              members: slimMems,
              ts: Date.now(),
            }).catch(() => {});
          }

          try {
            const serializedProjects = JSON.stringify(slimProjs);
            const serializedMembers = JSON.stringify(slimMems);
            const cacheScopeKey = uid && uid !== 'all' ? `sc_cached_tm_projects_${uid}` : 'sc_cached_tm_projects';
            // Only write to localStorage when payload actually changed so other open Chrome tabs never receive spurious StorageEvent storms
            if (lastWrittenLsJsonMap[cacheScopeKey] !== serializedProjects) {
              lastWrittenLsJsonMap[cacheScopeKey] = serializedProjects;
              if (uid && uid !== 'all') {
                localStorage.setItem(`sc_cached_tm_projects_${uid}`, serializedProjects);
                localStorage.setItem(`sc_cached_tm_members_${uid}`, serializedMembers);
              }
              localStorage.setItem('sc_cached_tm_projects', serializedProjects);
              localStorage.setItem('sc_cached_tm_members', serializedMembers);
            }
          } catch (_) {
            // If 5MB localStorage quota is full, remove duplicate legacy cache keys so IndexedDB handles large snapshots cleanly
            try {
              localStorage.removeItem('sc_cached_tm_projects');
            } catch {}
          }
        }

      } catch (err: any) {
        console.error('[TeamManager] fetchAllData Exception:', err);
        setError(err?.message || 'Failed to fetch operations data.');
      } finally {
        setLoading(false);
        delete inFlightFetchMapRef.current[dedupeKey];
      }
    };

    const promise = runFetch();
    inFlightFetchMapRef.current[dedupeKey] = promise;
    return promise;
  };

  useEffect(() => {
    async function initUserAndFetch() {
      const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const studioParam = urlParams?.get('studio') || urlParams?.get('ws');
      const storedWsId = typeof window !== 'undefined' ? localStorage.getItem('sc_active_workspace_id') : null;

      let targetWsId = workspaceId;
      if (!targetWsId && storedWsId && storedWsId !== 'undefined' && storedWsId !== 'null') {
        targetWsId = storedWsId;
      }

      if (studioParam && studioParam !== 'all') {
        const matched = availableWorkspaces.find(w => w.workspaceId === studioParam || (w as any).studioSlug === studioParam);
        if (matched) {
          targetWsId = matched.workspaceId;
        } else if (wsLoading && !targetWsId) {
          // Context is still resolving workspace list from server; wait so we never fetch with personal uid!
          return;
        } else {
          targetWsId = studioParam;
        }
      }

      let uid = userId || currentUserId || (typeof window !== 'undefined' ? localStorage.getItem('sc_user_id') || '' : '');
      if (!uid) {
        const { data: { session } } = await supabase.auth.getSession();
        uid = session?.user?.id || '';
      }
      if (uid && uid !== currentUserId) {
        setCurrentUserId(uid);
      }

      const effectiveWsId = targetWsId || workspaceId || uid;
      if (!effectiveWsId) return;

      const isSilent = (memCachedTMProjectsMap[effectiveWsId]?.length || 0) > 0 || projects.length > 0;
      await fetchAllData(effectiveWsId, isSilent, false);
    }
    initUserAndFetch();
  }, [workspaceId, wsLoading, workspacesKey, userId]);

  // Reactive listeners for 0ms propagation across tabs WITHOUT cross-tab ping-pong re-fetch storms
  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const triggerDebouncedServerSync = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const effectiveWsId = workspaceId || currentUserId || userId || '';
        if (effectiveWsId) fetchAllData(effectiveWsId, true, true);
      }, 250);
    };

    const handleEventsUpdated = () => {
      triggerDebouncedServerSync();
    };

    window.addEventListener('team_events_updated', handleEventsUpdated);
    window.addEventListener('client_created', handleEventsUpdated);
    window.addEventListener('client_updated', handleEventsUpdated);
    window.addEventListener('project_created', handleEventsUpdated);

    const handleStorage = (e: StorageEvent) => {
      const effectiveWsId = workspaceId || currentUserId || userId || '';
      if (e.key === 'sc_booking_sync_event' || e.key === 'team_events_updated') {
        triggerDebouncedServerSync();
        return;
      }
      if (e.key === 'sc_cached_tm_projects' || (effectiveWsId && e.key === `sc_cached_tm_projects_${effectiveWsId}`)) {
        if (!e.newValue) {
          // Cache was explicitly cleared (e.g. lead booked in another tab) -> refresh from server
          triggerDebouncedServerSync();
        } else {
          // Another tab already fetched fresh data -> hydrate in 0ms with ZERO extra server/DB requests!
          try {
            const parsed = JSON.parse(e.newValue);
            if (Array.isArray(parsed) && parsed.length > 0) {
              lastWrittenLsJsonMap[e.key] = e.newValue;
              memCachedTMProjects = parsed;
              if (effectiveWsId) memCachedTMProjectsMap[effectiveWsId] = parsed;
              setProjects(parsed);
            }
          } catch {}
        }
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener('team_events_updated', handleEventsUpdated);
      window.removeEventListener('client_created', handleEventsUpdated);
      window.removeEventListener('client_updated', handleEventsUpdated);
      window.removeEventListener('project_created', handleEventsUpdated);
      window.removeEventListener('storage', handleStorage);
    };
  }, [workspaceId, currentUserId, userId]);


  // Handle Team Member Save (Create / Edit)
  const handleSaveTeamMember = async (memberData: {
    name: string;
    primary_role: string;
    country_code: string;
    phone_number: string;
    email?: string;
    avatar_url?: string;
  }) => {
    try {
      const { permissions, roles, ...cleanMemberData } = memberData as any;
      const payload = {
        name: cleanMemberData.name,
        primary_role: cleanMemberData.primary_role,
        roles: roles || [cleanMemberData.primary_role],
        country_code: cleanMemberData.country_code || '+91',
        phone_number: cleanMemberData.phone_number,
        email: cleanMemberData.email || null,
        avatar_url: cleanMemberData.avatar_url || null,
        default_daily_rate: cleanMemberData.default_daily_rate || 0,
        default_currency: cleanMemberData.default_currency || 'INR',
        ...((workspaceId || currentUserId) ? { user_id: workspaceId || currentUserId } : {})
      };

      if (editingMember) {
        const { error: updateErr } = await supabase
          .from('fw_team_members')
          .update(payload)
          .eq('id', editingMember.id);
        if (updateErr) throw updateErr;
      } else {
        const memberIdToUse = cleanMemberData.id || (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : undefined);
        const newPayload = {
          ...payload,
          ...(memberIdToUse ? { id: memberIdToUse } : {})
        };
        const { data: insertedMember, error: insertErr } = await supabase
          .from('fw_team_members')
          .upsert([newPayload], { onConflict: 'id' })
          .select()
          .single();
        if (insertErr) throw insertErr;

        const effectiveMemberId = insertedMember?.id || memberIdToUse;
        const rawAssignId = String(activeAssignmentForMember?.assignmentId || '');
        if (rawAssignId && !rawAssignId.includes('-role-') && effectiveMemberId) {
          await supabase
            .from('fw_assignments')
            .update({
              assigned_member_id: effectiveMemberId,
              assigned_member_name: cleanMemberData.name,
              ...((workspaceId || currentUserId) ? { user_id: workspaceId || currentUserId } : {})
            })
            .eq('id', rawAssignId);
        }
      }

      const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;
      await fetchAllData(undefined, true);
      setIsAddMemberOpen(false);
      setEditingMember(null);
      setActiveAssignmentForMember(null);
      if (typeof window !== 'undefined') {
        requestAnimationFrame(() => {
          window.scrollTo({ top: scrollY, behavior: 'instant' });
        });
      }
    } catch (err: any) {
      console.error('[TeamManager] Save team member failed:', err);
      alert('Failed to save team member: ' + err.message);
    }
  };

  // Handle Assignment Update (Assign / Unassign Team Member to Role)
  const handleAssignMember = (assignmentId: string, memberId: string | null) => {
    try {
      const activeAssign = projects
        .flatMap(p => p.fw_sub_events || [])
        .flatMap(se => resolveSubEventAssignments(se, teamMembers))
        .find(a => a.id === assignmentId);

      if (!activeAssign) return;

      // 1. UNASSIGNMENT CLEANUP (IF MEMBER ID IS NULL)
      if (!memberId) {
        setProjects(prevProjects =>
          prevProjects.map(proj => ({
            ...proj,
            fw_sub_events: proj.fw_sub_events?.map(se => {
              if (se.id !== activeAssign.sub_event_id) return se;
              const existingAssignments = se.fw_assignments || [];
              const updatedAssignments = existingAssignments.map(a =>
                a.id === assignmentId
                  ? { 
                      ...a, 
                      assigned_member_id: null, 
                      fw_team_members: null,
                      assigned_member_name: null,
                      assigned_member_phone: null,
                      agreed_amount: 0,
                      paid_amount: 0,
                      advance_amount: 0,
                      balance_amount: 0,
                      payment_status: 'pending',
                      status: 'pending'
                    }
                  : a
              );
              return { ...se, fw_assignments: updatedAssignments };
            }),
          }))
        );

        const subEventObj = projects
          .flatMap(p => p.fw_sub_events || [])
          .find(se => se.id === activeAssign.sub_event_id);
        const projectObj = projects.find(p => p.id === activeAssign.project_id);
        const prevMem = teamMembers.find(m => m.id === activeAssign.assigned_member_id);
        const prevName = prevMem?.name || (activeAssign as any).assigned_member_name || 'Crew Member';

        logCrewAssignmentChange({
          projectId: activeAssign.project_id,
          subEventId: activeAssign.sub_event_id || undefined,
          workspaceId: workspaceId || currentUserId || undefined,
          projectName: projectObj?.client_name || undefined,
          eventTitle: subEventObj?.event_title || 'event',
          previousMemberName: prevName,
          targetMemberId: prevMem?.id || activeAssign.assigned_member_id || undefined,
          targetMemberAvatar: prevMem?.avatar_url || undefined,
          roleName: activeAssign.required_role || 'Crew',
          isRemoval: true
        }).catch(() => {});

        (async () => {
          try {
            const unres = await unassignCrewSlot({
              workspaceId: workspaceId || currentUserId || '',
              eventId: activeAssign.project_id || undefined,
              subEventId: activeAssign.sub_event_id || undefined,
              assignmentId: assignmentId,
              roleShortCode: (activeAssign as any).role_short_code || activeAssign.required_role?.slice(0, 4) || '',
              roleName: activeAssign.required_role,
              teamMemberId: activeAssign.assigned_member_id || undefined
            });
            if (!unres?.success) {
              alert('Failed to unassign crew member: ' + (unres?.error || 'Please try again.'));
              fetchAllData(undefined, true);
            }
          } catch (err: any) {
            console.error('[TeamManager] Unassignment error:', err);
            alert('Failed to unassign crew member: ' + (err?.message || 'Please try again.'));
            fetchAllData(undefined, true);
          }
        })();
        return;
      }

      // 2. ASSIGNMENT: Open WhatsApp & Commercials confirmation modal WITHOUT instant assignment commit
      // Assignment only commits when user clicks "Save & Confirm" or shares on WhatsApp!
      const matchedMemberObj = teamMembers.find(m => m.id === memberId) || null;
      if (matchedMemberObj) {
        const projectObj = projects.find(p => p.id === activeAssign.project_id);
        const subEventObj = projects
          .flatMap(p => p.fw_sub_events || [])
          .find(se => se.id === activeAssign.sub_event_id);

        const prevMemberId = activeAssign.assigned_member_id;
        const prevMem = prevMemberId ? teamMembers.find(m => m.id === prevMemberId) : null;

        setWhatsappModalData({
          isOpen: true,
          assignmentId,
          member: matchedMemberObj,
          role: activeAssign.required_role || 'Crew',
          project: projectObj || null,
          subEvent: subEventObj || null,
          previousMemberName: prevMem?.name,
          previousRate: (activeAssign as any).agreed_amount,
        });
      }
    } catch (err) {
      console.error('[TeamManager] handleAssignMember Exception:', err);
    }
  };

  // Handle Project Creation & Update strictly following Granular Relational Schema
  const handleSaveProject = async (
    couplingName: string,
    blocks: EventBlockData[],
    projectId?: string
  ) => {
    try {
      let targetProjectId = projectId;
      const firstSubEventDate = blocks[0]?.isDateTbd ? null : (blocks[0]?.subEventDate || new Date().toISOString().split('T')[0]);
      const firstSubEventVenue = blocks[0]?.venueLocation || 'TBD Venue';

      // STEP 1: Insert or Update Project in fw_projects
      if (projectId) {
        const { error: projErr } = await supabase
          .from('fw_projects')
          .update({ 
            client_name: couplingName, 
            main_date: firstSubEventDate,
            main_venue: firstSubEventVenue,
            updated_at: new Date().toISOString() 
          })
          .eq('id', projectId);
        if (projErr) throw projErr;

        // EDIT MODE: Non-destructive update! Preserve ALL assignments and team members!
        const { data: existingSubEvents } = await supabase
          .from('fw_sub_events')
          .select('*')
          .eq('project_id', projectId);

        const subEventIds = (existingSubEvents || []).map(se => se.id).filter(Boolean);
        const { data: allExistingAssignments } = subEventIds.length > 0
          ? await supabase.from('fw_assignments').select('*').in('sub_event_id', subEventIds)
          : { data: [] };

        const existingSubEventsList = (existingSubEvents || []).map(se => ({
          ...se,
          fw_assignments: (allExistingAssignments || []).filter(a => a.sub_event_id === se.id)
        }));

        // Audit log project-level edits
        const targetProj = projects.find(p => p.id === projectId);
        const actorName = currentMember?.name || workspaceName || activeWorkspace?.studioName || 'Admin';
        const actorRole = isOwner ? 'Studio Owner' : (currentMember?.is_sales_person ? 'Sales Person' : 'Project Manager');

        if (targetProj?.client_name && targetProj.client_name !== couplingName) {
          logProjectActivity({
            projectId,
            actorId: currentUserId || undefined,
            actorName,
            actorRole,
            actionType: 'CLIENT_NAME_CHANGED',
            description: `Updated client name from "${targetProj.client_name}" to "${couplingName}"`,
            previousValue: targetProj.client_name,
            newValue: couplingName,
          }).catch(() => {});

          // Trigger cross-module couple rename sync (Clients, Bookings, Post-Prod, Finance)
          fetch('/api/workspace/sync-card', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'rename_couple',
              projectId,
              oldName: targetProj.client_name,
              newName: couplingName,
              workspaceId: activeWorkspace?.workspaceId || (targetProj as any)?.workspace_id,
            }),
          }).catch(console.error);

          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('client_updated', { detail: { projectId, newName: couplingName } }));
            window.dispatchEvent(new CustomEvent('post_production_updated', { detail: { projectId, newName: couplingName } }));
            window.dispatchEvent(new CustomEvent('finance_updated', { detail: { projectId, newName: couplingName } }));
          }
        }

        const incomingBlockIds = new Set(blocks.map(b => b.id));

        // 1. Clean up removed sub-events (user explicitly deleted a sub-event block in the modal)
        for (const oldSe of existingSubEventsList) {
          if (!incomingBlockIds.has(oldSe.id)) {
            await supabase.from('fw_assignments').delete().eq('sub_event_id', oldSe.id);
            await supabase.from('fw_sub_events').delete().eq('id', oldSe.id);

            logProjectActivity({
              projectId,
              actorId: currentUserId || undefined,
              actorName,
              actorRole,
              actionType: 'SUB_EVENT_DELETED',
              eventTitle: oldSe.event_title,
              description: `Deleted sub-event "${oldSe.event_title}"`,
            }).catch(() => {});
          }
        }

        // 2. Iterate through incoming blocks: Update existing in-place or insert brand new
        for (let i = 0; i < blocks.length; i++) {
          const block = blocks[i];
          const title = block.subEventNames.join(' + ') || 'Wedding Ceremony';
          const rolesToSave = block.roles || [];
          const existing = existingSubEventsList.find(se => se.id === block.id);

          const combinedNotes = formatRitualNotes(block.notes, block.ritualTypes || []);
          const subEventPayload: any = {
            project_id: projectId,
            event_title: title,
            event_date: block.isDateTbd ? null : (block.subEventDate || null),
            is_date_tbd: Boolean(block.isDateTbd),
            is_overnight: Boolean(block.isOvernight),
            end_date: block.endDate || null,
            start_time_12h: block.startTime || '10:00 AM',
            end_time_12h: block.endTime || '06:00 PM',
            venue_name: block.venueLocation || null,
            venue_map_link: block.mapLink || null,
            roll_call_time: block.startTime || '10:00 AM',
            dismissal_estimate_time: block.endTime || '06:00 PM',
            operational_notes: combinedNotes || null,
            shift_hours_slot: block.shiftSlot || null,
            roles: rolesToSave,
            display_order: i,
            updated_at: new Date().toISOString()
          };

          if (existing) {
            // 2A. UPDATE EXISTING SUB-EVENT IN PLACE
            await supabase
              .from('fw_sub_events')
              .update(subEventPayload)
              .eq('id', existing.id);

            // Audit log schedule shift, date not fixed, venue or instructions changes
            if (existing.event_title && existing.event_title !== title) {
              logProjectActivity({
                projectId,
                subEventId: existing.id,
                actorId: currentUserId || undefined,
                actorName,
                actorRole,
                actionType: 'EVENT_RENAMED',
                eventTitle: title,
                description: `Renamed event from **${existing.event_title}** to **${title}**`,
                previousValue: existing.event_title,
                newValue: title,
              }).catch(() => {});
            }

            const oldDate = existing.event_date || null;
            const newDate = block.isDateTbd ? null : (block.subEventDate || null);
            const oldTime = existing.start_time_12h || existing.roll_call_time || '';
            const newTime = block.startTime || '';
            const oldDateTimeStr = [oldDate || 'TBD', oldTime].filter(Boolean).join(' ');
            const newDateTimeStr = [block.isDateTbd ? 'TBD' : (newDate || 'TBD'), newTime].filter(Boolean).join(' ');

            if (block.isDateTbd !== Boolean(existing.is_date_tbd) && block.isDateTbd) {
              logProjectActivity({
                projectId,
                subEventId: existing.id,
                actorId: currentUserId || undefined,
                actorName,
                actorRole,
                actionType: 'DATE_TBD_TOGGLED',
                eventTitle: title,
                description: `Marked **${title}** date as **Not Fixed (TBD)**`,
                previousValue: oldDate || 'Fixed',
                newValue: 'Not Fixed',
              }).catch(() => {});
            } else if (oldDate !== newDate || (oldTime && newTime && oldTime !== newTime)) {
              logProjectActivity({
                projectId,
                subEventId: existing.id,
                actorId: currentUserId || undefined,
                actorName,
                actorRole,
                actionType: 'SCHEDULE_SHIFTED',
                eventTitle: title,
                description: `Shifted schedule for **${title}** from **${oldDateTimeStr || 'TBD'}** to **${newDateTimeStr || 'TBD'}**`,
                previousValue: oldDateTimeStr || 'TBD',
                newValue: newDateTimeStr || 'TBD',
              }).catch(() => {});
            }

            const oldLoc = existing.venue_name || '';
            const newLoc = block.venueLocation || '';
            if (oldLoc.trim() !== newLoc.trim() && (oldLoc.trim() || newLoc.trim())) {
              logProjectActivity({
                projectId,
                subEventId: existing.id,
                actorId: currentUserId || undefined,
                actorName,
                actorRole,
                actionType: 'VENUE_UPDATED',
                eventTitle: title,
                description: `Updated venue for ${title} to "${newLoc || 'TBD'}"`,
                previousValue: oldLoc || 'TBD',
                newValue: newLoc || 'TBD',
              }).catch(() => {});
            }

            const oldNotes = existing.operational_notes || '';
            const newNotes = block.notes || '';
            if (oldNotes.trim() !== newNotes.trim() && (oldNotes.trim() || newNotes.trim())) {
              logProjectActivity({
                projectId,
                subEventId: existing.id,
                actorId: currentUserId || undefined,
                actorName,
                actorRole,
                actionType: 'NOTES_UPDATED',
                eventTitle: title,
                description: `Updated shoot notes/instructions for ${title}`,
              }).catch(() => {});
            }

            // 2B. PRESERVE & RECONCILE ASSIGNMENTS FOR THIS SUB-EVENT (TEAM PRESERVATION!)
            const currentAssignments = existing.fw_assignments || [];

            // Update sub_event_name and date on ALL existing assignments without touching assigned_member_id!
            if (currentAssignments.length > 0) {
              await supabase
                .from('fw_assignments')
                .update({
                  sub_event_name: title,
                  sub_event_date: block.subEventDate || new Date().toISOString().split('T')[0],
                  start_time: block.startTime || '10:00',
                  end_time: block.endTime || '18:00',
                  updated_at: new Date().toISOString()
                })
                .eq('sub_event_id', existing.id);
            }

            // Reconcile role slots: match existing slots with desired roles
            const matchedAssignmentIds = new Set<string>();
            const rolesNeeded: string[] = [];

            const isRoleMatch = (roleA: string, roleB: string) => {
              const a = (roleA || '').trim().toLowerCase();
              const b = (roleB || '').trim().toLowerCase();
              if (!a || !b) return false;
              if (a === b) return true;
              const codeA = getRoleShortCode(a);
              const codeB = getRoleShortCode(b);
              if (codeA && codeB && codeA.toLowerCase() === codeB.toLowerCase()) return true;
              return false;
            };

            for (const desiredRole of rolesToSave) {
              // Prefer preserving an already assigned team member slot!
              const assignedMatch = currentAssignments.find((a: any) => 
                !matchedAssignmentIds.has(a.id) && 
                isRoleMatch(a.required_role, desiredRole) && 
                Boolean(a.assigned_member_id)
              );

              if (assignedMatch) {
                matchedAssignmentIds.add(assignedMatch.id);
              } else {
                // Match with an unassigned slot
                const unassignedMatch = currentAssignments.find((a: any) => 
                  !matchedAssignmentIds.has(a.id) && 
                  isRoleMatch(a.required_role, desiredRole)
                );
                if (unassignedMatch) {
                  matchedAssignmentIds.add(unassignedMatch.id);
                } else {
                  // Need to insert a new slot for this role
                  rolesNeeded.push(desiredRole);
                }
              }
            }

            // Only delete unassigned slots that were removed from the roles list
            const excessUnassignedSlots = currentAssignments.filter((a: any) => 
              !matchedAssignmentIds.has(a.id) && !a.assigned_member_id
            );
            if (excessUnassignedSlots.length > 0) {
              await supabase
                .from('fw_assignments')
                .delete()
                .in('id', excessUnassignedSlots.map((a: any) => a.id));

              for (const slot of excessUnassignedSlots) {
                logProjectActivity({
                  projectId,
                  subEventId: existing.id,
                  actorId: currentUserId || undefined,
                  actorName,
                  actorRole,
                  actionType: 'ROLE_REMOVED',
                  eventTitle: title,
                  targetRole: slot.required_role,
                  description: `Removed **${slot.required_role}** role slot from **${title}**`,
                }).catch(() => {});
              }
            }

            // Insert new unassigned slots for new roles
            if (rolesNeeded.length > 0) {
              const newAssignmentsPayload = rolesNeeded.map(role => ({
                project_id: projectId,
                sub_event_id: existing.id,
                sub_event_name: title,
                sub_event_date: block.subEventDate || new Date().toISOString().split('T')[0],
                start_time: block.startTime || '10:00',
                end_time: block.endTime || '18:00',
                required_role: role,
                assigned_member_id: null,
                status: 'pending',
                ...(currentUserId ? { user_id: currentUserId } : {})
              }));

              await supabase.from('fw_assignments').insert(newAssignmentsPayload);

              for (const role of rolesNeeded) {
                logProjectActivity({
                  projectId,
                  subEventId: existing.id,
                  actorId: currentUserId || undefined,
                  actorName,
                  actorRole,
                  actionType: 'ROLE_ADDED',
                  eventTitle: title,
                  targetRole: role,
                  description: `Added **${role}** role slot to **${title}**`,
                }).catch(() => {});
              }
            }

          } else {
            // 2C. INSERT BRAND NEW SUB-EVENT ADDED DURING EDIT
            const { data: insertedSubEvent, error: seErr } = await supabase
              .from('fw_sub_events')
              .insert([subEventPayload])
              .select()
              .single();

            if (seErr) throw seErr;

            logProjectActivity({
              projectId,
              actorId: currentUserId || undefined,
              actorName,
              actorRole,
              actionType: 'SUB_EVENT_ADDED',
              eventTitle: title,
              description: `Added new sub-event "${title}" on ${block.subEventDate || 'TBD'}`,
            }).catch(() => {});

            if (insertedSubEvent && rolesToSave.length > 0) {
              const newAssignmentsPayload = rolesToSave.map(role => ({
                project_id: projectId,
                sub_event_id: insertedSubEvent.id,
                sub_event_name: title,
                sub_event_date: block.subEventDate || new Date().toISOString().split('T')[0],
                start_time: block.startTime || '10:00',
                end_time: block.endTime || '18:00',
                required_role: role,
                assigned_member_id: null,
                status: 'pending',
                ...(currentUserId ? { user_id: currentUserId } : {})
              }));

              await supabase.from('fw_assignments').insert(newAssignmentsPayload);
            }
          }
        }

      } else {
        // NEW PROJECT: insert fresh
        const { data: newProj, error: projErr } = await supabase
          .from('fw_projects')
          .insert([{ 
            client_name: couplingName,
            main_date: firstSubEventDate,
            main_venue: firstSubEventVenue,
            ...(currentUserId ? { user_id: currentUserId } : {})
          }])
          .select()
          .single();
        if (projErr) throw projErr;
        targetProjectId = newProj.id;

        // Insert new sub-events + unassigned roles
        if (blocks.length > 0) {
          for (const block of blocks) {
            const title = block.subEventNames.join(' + ') || 'Wedding Ceremony';
            const rolesToSave = block.roles || [];

            const combinedNotes = formatRitualNotes(block.notes, block.ritualTypes || []);
            const subEventPayload: any = {
              project_id: targetProjectId,
              event_title: title,
              event_date: block.isDateTbd ? null : (block.subEventDate || null),
              is_date_tbd: Boolean(block.isDateTbd),
              is_overnight: Boolean(block.isOvernight),
              end_date: block.endDate || null,
              start_time_12h: block.startTime || '10:00 AM',
              end_time_12h: block.endTime || '06:00 PM',
              venue_name: block.venueLocation || null,
              venue_map_link: block.mapLink || null,
              roll_call_time: block.startTime || '10:00 AM',
              dismissal_estimate_time: block.endTime || '06:00 PM',
              operational_notes: combinedNotes || null,
              shift_hours_slot: block.shiftSlot || null,
              roles: rolesToSave,
              ...(currentUserId ? { user_id: currentUserId } : {})
            };

            const { data: insertedSubEvent, error: seErr } = await supabase
              .from('fw_sub_events')
              .insert([subEventPayload])
              .select()
              .single();

            if (seErr) throw seErr;

            if (insertedSubEvent && rolesToSave.length > 0) {
              const assignmentsPayload = rolesToSave.map(role => ({
                project_id: targetProjectId,
                sub_event_id: insertedSubEvent.id,
                sub_event_name: title,
                sub_event_date: block.subEventDate || new Date().toISOString().split('T')[0],
                start_time: block.startTime || '10:00',
                end_time: block.endTime || '18:00',
                required_role: role,
                assigned_member_id: null,
                status: 'pending',
                ...(currentUserId ? { user_id: currentUserId } : {})
              }));

              const { error: assignErr } = await supabase
                .from('fw_assignments')
                .insert(assignmentsPayload);

              if (assignErr) {
                console.error('[TeamManager] Insert fw_assignments error (new):', assignErr.message);
              }
            }
          }
        }
      }

      // Re-fetch clean relational state
      await fetchAllData();
      setIsAddProjectOpen(false);
      setEditingProject(null);
      return true;
    } catch (err: any) {
      console.error('[TeamManager] handleSaveProject Exception:', err);
      alert("Error saving project: " + (err?.message || err));
      return false;
    }
  };

  // Toggle Soft-Archive Project (Move to Trash / Restore)
  const handleToggleArchiveProject = async (projectId: string, isArchived: boolean) => {
    try {
      await supabase
        .from('fw_projects')
        .update({ is_archived: isArchived, updated_at: new Date().toISOString() })
        .eq('id', projectId);

      setProjects(prev =>
        prev.map(p => (p.id === projectId ? { ...p, is_archived: isArchived } : p))
      );
    } catch (err) {
      console.error('[TeamManager] Archive toggle failed:', err);
    }
  };

  // Permanent Hard-Delete Project from Supabase DB
  const handlePermanentDeleteProject = async (projectId: string) => {
    try {
      const { data: subEvents } = await supabase.from('fw_sub_events').select('id').eq('project_id', projectId);
      if (subEvents && subEvents.length > 0) {
        const subEventIds = subEvents
          .map(se => se.id)
          .filter(id => Boolean(id) && typeof id === 'string' && id.length === 36);

        if (subEventIds.length > 0) {
          await supabase.from('fw_assignments').delete().in('sub_event_id', subEventIds);
        }
        await supabase.from('fw_sub_events').delete().eq('project_id', projectId);
      }
      await supabase.from('fw_projects').delete().eq('id', projectId);

      setProjects(prev => prev.filter(p => p.id !== projectId));
      setPermanentDeleteTarget(null);
    } catch (err) {
      console.error('[TeamManager] Permanent delete failed:', err);
    }
  };

  // Helper Countdown Pill Text
  const getCountdownBadge = (dateStr?: string) => {
    if (!dateStr) return 'Upcoming';
    const diff = new Date(dateStr).getTime() - new Date().getTime();
    const days = Math.ceil(diff / (1000 * 3600 * 24));
    return days > 0 ? `In ${days} Days` : days === 0 ? 'Today' : `${Math.abs(days)} Days Ago`;
  };

  // Extract unique active project managers from current projects (deduplicated by canonical person name)
  const assignedPms = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    projects.forEach((p: any) => {
      if (p.is_archived || p.status === 'trash') return;

      let rawName = '';
      let rawId = '';

      if (p.project_manager) {
        if (typeof p.project_manager === 'object') {
          rawId = p.project_manager.id || p.project_manager_id || '';
          rawName = p.project_manager.name || p.project_manager_name || '';
        } else if (typeof p.project_manager === 'string' && p.project_manager.trim()) {
          rawName = p.project_manager.trim();
        }
      }
      if (!rawName && p.project_manager_name) {
        rawName = String(p.project_manager_name).trim();
      }
      if (!rawId && p.project_manager_id) {
        rawId = String(p.project_manager_id).trim();
      }
      if (!rawName && rawId && teamMembers.length > 0) {
        const found = teamMembers.find(m => m.id === rawId);
        if (found?.name) rawName = found.name;
      }
      if (!rawName && p.lead_assigned_to && typeof p.lead_assigned_to === 'string') {
        rawName = p.lead_assigned_to.trim();
      }

      const cleanName = rawName.replace(/\.\.\./g, '').trim();
      if (!cleanName || ['unassigned', 'none', 'null', 'not fixed', 'tbd', 'pending'].includes(cleanName.toLowerCase())) {
        return;
      }

      // Strict Deduplication by normalized name so the same PM never appears twice in the filter dropdown
      const normKey = cleanName.toLowerCase();
      if (!map.has(normKey)) {
        map.set(normKey, { id: cleanName, name: cleanName });
      }
    });

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [projects, teamMembers]);

  // Filtered Projects List with Unified Filter Support
  const filteredProjects = useMemo(() => {
    return projects.filter(p => {
      if (activeTab === 'trash') return p.is_archived || p.status === 'trash';
      if (p.is_archived || p.status === 'trash') return false;

      // 1. Search Query (Client Name, Title, Venue, Sub-Event Title, or Natural Date: e.g. "15 नवंबर", "15 august", "16 nov", "सोलहा NOV")
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const isDateQ = isDateSearchQuery(q);
        if (isDateQ) {
          // Strict Date Search: ONLY show projects that contain at least one sub-event matching this exact date
          const matchDate = p.fw_sub_events?.some(se => matchDateQuery(q, se.event_date)) || matchDateQuery(q, p.main_date);
          if (!matchDate) return false;
        } else {
          const matchName = (p.client_name || '').toLowerCase().includes(q) || ((p as any).title || '').toLowerCase().includes(q);
          const matchVenue = (p.main_venue || '').toLowerCase().includes(q);
          const matchSub = p.fw_sub_events?.some(se => 
            (se.event_title || '').toLowerCase().includes(q) ||
            (se.venue_name || '').toLowerCase().includes(q) ||
            matchDateQuery(q, se.event_date)
          );
          if (!matchName && !matchVenue && !matchSub) return false;
        }
      }

      // 2. Role Filter (legacy dropdown or unified)
      if (selectedRoleFilter !== 'All') {
        const hasRole = p.fw_sub_events?.some(se => {
          const slots = extractSubEventSlots(se, teamMembers);
          return slots.some(s => isRoleMatching(selectedRoleFilter, s.required_role || s.role_name || s.role));
        });
        if (!hasRole) return false;
      }

      // 3. Strict Interconnected Match (Studio, Month, Dates, Event Types, PMs, Members, Co-filtered Roles + Statuses)
      return isProjectMatch(p, unifiedFilters, teamMembers);
    });
  }, [projects, activeTab, searchQuery, selectedRoleFilter, unifiedFilters, teamMembers]);

  // Filter Stats calculation for top banner (Projects count, Sub-Events count, Unassigned slots count)
  const filterStats = useMemo(() => {
    const isFilterActive = checkIsFilterActive(unifiedFilters) || Boolean(searchQuery.trim()) || selectedRoleFilter !== 'All';
    if (!isFilterActive) {
      return {
        isActive: false,
        projectsCount: projects.filter(p => !p.is_archived).length,
        subEventsCount: 0,
        unassignedSlotsCount: 0,
        assignedSlotsCount: 0,
        targetedSlotsCount: 0,
        totalSlotsCount: 0,
        activeRoles: [] as string[],
        activeStatuses: [] as string[],
      };
    }

    let subEventsCount = 0;
    let unassignedSlotsCount = 0;
    let assignedSlotsCount = 0;
    let targetedSlotsCount = 0;
    let totalSlotsCount = 0;

    const activeRoles: string[] = [];
    if (selectedRoleFilter !== 'All') {
      activeRoles.push(selectedRoleFilter);
    }
    if (unifiedFilters?.roles && unifiedFilters.roles.length > 0) {
      unifiedFilters.roles.forEach(r => {
        if (!activeRoles.some(ar => isRoleMatching(ar, r))) {
          activeRoles.push(r);
        }
      });
    }

    const activeStatuses = (unifiedFilters?.assignmentStatuses && unifiedFilters.assignmentStatuses.length > 0)
      ? unifiedFilters.assignmentStatuses
      : (unifiedFilters?.assignmentStatus && unifiedFilters.assignmentStatus !== 'all' ? [unifiedFilters.assignmentStatus] : []);

    const matchingProjectIds = new Set<string>();

    filteredProjects.forEach(project => {
      const matchingSubEvents = (project.fw_sub_events || []).filter(se =>
        isSubEventMatch(se, project, unifiedFilters, teamMembers)
      );

      if (matchingSubEvents.length > 0) {
        matchingProjectIds.add(project.id);
        subEventsCount += matchingSubEvents.length;

        matchingSubEvents.forEach(se => {
          const slots = extractSubEventSlots(se, teamMembers);
          slots.forEach((slot: any) => {
            const slotRoleName = slot.required_role || slot.role_name || slot.role || '';

            const matchesRole = activeRoles.length === 0 || activeRoles.some(r =>
              isRoleMatching(r, slotRoleName)
            );

            if (!matchesRole) return;

            totalSlotsCount++;
            const isAssigned = isSlotAssigned(slot);
            if (isAssigned) {
              assignedSlotsCount++;
            } else {
              unassignedSlotsCount++;
            }

            const slotMatch = checkRoleSlotMatch(slot, unifiedFilters);
            if (slotMatch.isTargetedSlot) {
              targetedSlotsCount++;
            }
          });
        });
      }
    });

    return {
      isActive: true,
      projectsCount: matchingProjectIds.size,
      subEventsCount,
      unassignedSlotsCount,
      assignedSlotsCount,
      targetedSlotsCount,
      totalSlotsCount,
      activeRoles,
      activeStatuses,
    };
  }, [projects, filteredProjects, unifiedFilters, searchQuery, selectedRoleFilter, teamMembers]);


  // Flatten TBD / Date Not Fixed shoots for Card View & Month View consistency with ALL active filters applied
  const tbdProjectsShoots = useMemo(() => {
    const list: { project: FWProject; subEvent: FWSubEvent }[] = [];
    projects.forEach((p) => {
      if (p.is_archived) return;

      // Search Term Filter (Client name, Project title, Sub-event title, Venue, Date)
      if (searchQuery && searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase().trim();
        if (isDateSearchQuery(q)) {
          // A specific date search should never show Date Not Fixed (TBD) shoots
          return;
        }
        const matchClient = (p.client_name || '').toLowerCase().includes(q);
        const matchProject = ((p as any).title || (p as any).project_name || '').toLowerCase().includes(q);
        const matchSub = (p.fw_sub_events || []).some(se => 
          (se.event_title || (se as any).name || (se as any).event_type || '').toLowerCase().includes(q) ||
          (se.venue_name || '').toLowerCase().includes(q) ||
          matchDateQuery(q, se.event_date)
        );
        const matchVenue = (p.main_venue || '').toLowerCase().includes(q);
        if (!matchClient && !matchProject && !matchSub && !matchVenue) return;
      }

      (p.fw_sub_events || []).forEach((se) => {
        const isTbd = Boolean((se as any).is_date_tbd) || !se.event_date || String(se.event_date).toLowerCase() === 'tbd' || String(se.event_date).toLowerCase().includes('not fix');
        const d = se.event_date ? new Date(se.event_date) : null;
        if (!isTbd && d && !isNaN(d.getTime())) return;

        // Role Filter (Top toolbar role pill)
        if (selectedRoleFilter && selectedRoleFilter !== 'All') {
          const slots = extractSubEventSlots(se, teamMembers);
          const hasRole = slots.some(s => isRoleMatching(selectedRoleFilter, s.required_role || s.role_name || s.role));
          if (!hasRole) return;
        }

        // Strict Interconnected Match (Studio, Month/Dates, Event Types, PM, Member, Strict Co-filtered Roles + Statuses)
        const isMatch = isSubEventMatch(
          se,
          p,
          unifiedFilters?.monthYear && unifiedFilters.monthYear !== 'all'
            ? { ...unifiedFilters, monthYear: 'all' }
            : unifiedFilters,
          teamMembers
        );
        if (!isMatch) return;

        list.push({ project: p, subEvent: se });
      });
    });
    return list;
  }, [projects, searchQuery, selectedRoleFilter, unifiedFilters, teamMembers]);

  if (loading && projects.length === 0) {
    return <StudioCoreLiquidLoader label="Loading Bookings & Operations..." />;
  }

  if (!isOwner && tmAccess === 'NONE') {
    return (
      <div className="min-h-screen bg-[#FAF9F6] p-8 flex items-center justify-center">
        <div className="bg-white rounded-3xl p-8 max-w-md w-full text-center border border-zinc-200 shadow-xl space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-black text-zinc-900">Bookings &amp; Shoot Schedule Restricted</h2>
          <p className="text-xs text-zinc-500 leading-relaxed">
            Aapke account ko is studio ke Bookings &amp; Shoot Schedule dekhne ki permission nahi hai. Kripya apne studio admin se contact karein.
          </p>
          <Link href="/workspace" className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-block transition">
            Back to Workspace
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-slate-100 text-[#0B111E] font-sans antialiased selection:bg-[#6C5CE7]/15 px-4 sm:px-6 lg:px-8 pt-2 pb-20 md:pb-6 space-y-6 scrollbar-dark-cream">
      {/* PC STICKY TOP TOOLBAR WRAPPER */}
        <div className="sticky top-[54px] lg:top-0 z-30 bg-slate-50/95 backdrop-blur-md pt-2 pb-2 px-3 sm:px-6 lg:px-8 -mx-4 sm:-mx-6 lg:-mx-8 border-b border-slate-200/60 shadow-2xs space-y-2 transition-all">
          {/* Top Responsive Header Block */}
          <div className="flex flex-row items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              {/* BACK TO DASHBOARD / WORKSPACE BUTTON */}
              <Link
                href="/workspace"
                className="flex items-center justify-center w-7.5 h-7.5 rounded-lg bg-white border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50 text-slate-600 hover:text-indigo-700 transition shadow-2xs shrink-0"
                title="Back to Workspace"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </Link>

              <div className="flex items-center gap-2">
                <div className="w-7.5 h-7.5 rounded-lg bg-purple-50 border border-purple-200/80 text-purple-600 flex items-center justify-center shadow-2xs shrink-0">
                  <UsersRound className="w-4 h-4 text-purple-600" />
                </div>
                <div>
                  <h1 className="text-xs sm:text-sm font-black text-slate-800 tracking-tight leading-none">
                    Team Manager
                  </h1>
                  <p suppressHydrationWarning className="text-[9px] font-medium text-slate-400 mt-0.5 leading-none">
                    {greetingInfo.timeGreeting}, {studioDisplayName} 👋
                  </p>
                </div>
              </div>
            </div>

            {/* RIGHT: Desktop action controls */}
            <div className="flex items-center gap-1.5 shrink-0">
              {/* Search - desktop only */}
              <div className="relative hidden sm:block w-48 lg:w-60">
                <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search clients or sub-events..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-7.5 pl-7.5 pr-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 placeholder:text-slate-400 placeholder:text-[11px] focus:outline-none focus:border-[#6C5CE7] transition shadow-2xs"
                />
              </div>

              {!isTmReadOnly && (
                <button
                  onClick={() => {
                    setActiveAssignmentForMember(null);
                    setIsAddMemberOpen(true);
                  }}
                  className="hidden sm:flex bg-white border border-[#6C5CE7]/30 text-[#6C5CE7] text-xs font-extrabold h-7.5 px-3 rounded-xl items-center justify-center gap-1 shadow-2xs shrink-0 cursor-pointer transition hover:border-[#6C5CE7]"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>+ Member</span>
                </button>
              )}

              {/* All History Button (Desktop) - Full Manage Only */}
              {canManageTeam && (
                <button
                  type="button"
                  onClick={() => setIsAllHistoryOpen(true)}
                  className="hidden sm:flex bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 h-7.5 w-7.5 rounded-xl items-center justify-center shadow-2xs shrink-0 cursor-pointer transition-all"
                  title="History"
                >
                  <History className="w-3.5 h-3.5 text-slate-600" />
                </button>
              )}

              {/* Unified Filter Button */}
              <button
                type="button"
                onClick={() => setIsUnifiedFilterOpen(true)}
                className="hidden sm:flex relative bg-white border border-slate-200 hover:border-slate-300 text-slate-700 h-7.5 w-7.5 rounded-xl items-center justify-center shadow-2xs shrink-0 cursor-pointer transition-all"
                title="Filter"
              >
                <Filter className="w-3.5 h-3.5 text-slate-600" />
                {(
                  (unifiedFilters?.monthYear && unifiedFilters.monthYear !== 'all') ||
                  Boolean(unifiedFilters?.startDate) ||
                  Boolean(unifiedFilters?.endDate) ||
                  (unifiedFilters?.eventTypes?.length ?? 0) > 0 ||
                  (unifiedFilters?.roles?.length ?? 0) > 0 ||
                  (unifiedFilters?.assignmentStatuses?.length ?? 0) > 0 ||
                  (unifiedFilters?.assignmentStatus && unifiedFilters.assignmentStatus !== 'all') ||
                  (unifiedFilters?.pmIds?.length ?? 0) > 0 ||
                  (unifiedFilters?.pmId && unifiedFilters.pmId !== 'all') ||
                  (unifiedFilters?.memberIds?.length ?? 0) > 0 ||
                  (unifiedFilters?.memberId && unifiedFilters.memberId !== 'all') ||
                  (unifiedFilters?.studioId && unifiedFilters.studioId !== 'all')
                ) && (
                  <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-indigo-600 animate-pulse" />
                )}
              </button>

              {!isTmReadOnly && (
                <button
                  onClick={() => { setEditingProject(null); setIsAddProjectOpen(true); }}
                  className="hidden sm:flex bg-[#6C5CE7] hover:bg-[#5b4cd1] text-white text-xs font-black h-7.5 px-3.5 rounded-xl transition items-center justify-center gap-1.5 shadow-md shadow-[#6C5CE7]/20 shrink-0 cursor-pointer"
                  title="Add Project"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Project</span>
                </button>
              )}
            </div>
          </div>

          {/* Mobile search bar with unified filter button and history button */}
          <div className="sm:hidden flex items-center gap-2 w-full">
            <div className="relative flex-1">
              <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search clients or sub-events..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full h-8 pl-7.5 pr-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 placeholder:text-slate-400 placeholder:text-[11px] focus:outline-none focus:border-[#6C5CE7] transition shadow-2xs"
              />
            </div>
            {canManageTeam && (
              <button 
                type="button"
                onClick={() => setIsAllHistoryOpen(true)}
                className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center shrink-0 shadow-xs cursor-pointer"
                title="History"
              >
                <History className="w-3.5 h-3.5 text-slate-500"/>
              </button>
            )}
            <button 
              type="button"
              onClick={() => setIsUnifiedFilterOpen(!isUnifiedFilterOpen)}
              className="h-8 w-8 relative rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center shrink-0 shadow-xs cursor-pointer"
              title="Filter"
            >
              <Filter className="w-3.5 h-3.5 text-slate-500"/>
              {(
                (unifiedFilters?.monthYear && unifiedFilters.monthYear !== 'all') ||
                Boolean(unifiedFilters?.startDate) ||
                Boolean(unifiedFilters?.endDate) ||
                (unifiedFilters?.eventTypes?.length ?? 0) > 0 ||
                (unifiedFilters?.roles?.length ?? 0) > 0 ||
                (unifiedFilters?.assignmentStatuses?.length ?? 0) > 0 ||
                (unifiedFilters?.assignmentStatus && unifiedFilters.assignmentStatus !== 'all') ||
                (unifiedFilters?.pmIds?.length ?? 0) > 0 ||
                (unifiedFilters?.pmId && unifiedFilters.pmId !== 'all') ||
                (unifiedFilters?.memberIds?.length ?? 0) > 0 ||
                (unifiedFilters?.memberId && unifiedFilters.memberId !== 'all') ||
                (unifiedFilters?.studioId && unifiedFilters.studioId !== 'all')
              ) && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-indigo-600 animate-pulse" />
              )}
            </button>
          </div>
        </div>

        {/* ─── VIEW MODE NAVIGATION SWITCHER BAR (DESKTOP) ─── */}
          <div className="hidden md:flex items-center justify-between gap-3 bg-white/95 backdrop-blur-md p-2 rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="flex items-center gap-1.5 overflow-x-auto w-full py-0.5 scrollbar-none">
              <button
                onClick={() => setActiveTab('projects')}
                className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer select-none shrink-0 ${
                  activeTab === 'projects'
                    ? 'bg-[#6C5CE7] text-white shadow-md shadow-[#6C5CE7]/30'
                    : 'text-slate-600 hover:bg-slate-100 bg-transparent border border-transparent'
                }`}
              >
                <Grid className="w-4 h-4" />
                Cards View (Client-Wise)
              </button>

              <button
                onClick={() => setActiveTab('list')}
                className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer select-none shrink-0 ${
                  activeTab === 'list'
                    ? 'bg-[#6C5CE7] text-white shadow-md shadow-[#6C5CE7]/30'
                    : 'text-slate-600 hover:bg-slate-100 bg-transparent border border-transparent'
                }`}
              >
                <List className="w-4 h-4" />
                Month-Wise List View
              </button>

              <button
                onClick={() => setActiveTab('calendar')}
                className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer select-none shrink-0 ${
                  activeTab === 'calendar'
                    ? 'bg-[#6C5CE7] text-white shadow-md shadow-[#6C5CE7]/30'
                    : 'text-slate-600 hover:bg-slate-100 bg-transparent border border-transparent'
                }`}
              >
                <Calendar className="w-4 h-4 text-slate-500" />
                Calendar View
              </button>

              <button
                onClick={() => setActiveTab('overview')}
                className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer select-none shrink-0 ${
                  activeTab === 'overview'
                    ? 'bg-[#6C5CE7] text-white shadow-md shadow-[#6C5CE7]/30'
                    : 'text-slate-600 hover:bg-slate-100 bg-transparent border border-transparent'
                }`}
              >
                <TrendingUp className="w-4 h-4" />
                Overview
              </button>

              {canManageTeam && (
                <button
                  onClick={() => setActiveTab('trash')}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer select-none shrink-0 ${
                    activeTab === 'trash'
                      ? 'bg-rose-600 text-white shadow-md shadow-rose-500/30'
                      : 'text-slate-600 hover:text-rose-600 hover:bg-rose-50 bg-transparent border border-transparent'
                  }`}
                >
                  <Trash2 className="w-4 h-4" />
                  Trash Buffer ({projects.filter(p => p.is_archived).length})
                </button>
              )}
            </div>
          </div>

        {/* ─── PROMINENT FILTER STATS & SPOTLIGHT BANNER ─── */}
        {filterStats.isActive && (
          <div className="bg-gradient-to-r from-amber-500/10 via-indigo-500/10 to-purple-500/10 border border-amber-300/70 dark:border-amber-500/30 rounded-2xl p-3 shadow-xs space-y-2.5 transition-all">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Counts / Stats Pill Badges */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs text-xs font-bold text-slate-800 dark:text-slate-100">
                  <Folder className="w-3.5 h-3.5 text-indigo-600" />
                  <span>{filterStats.projectsCount}</span>
                  <span className="text-slate-500 font-medium">{filterStats.projectsCount === 1 ? 'Project' : 'Projects'}</span>
                </div>

                <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs text-xs font-bold text-slate-800 dark:text-slate-100">
                  <Calendar className="w-3.5 h-3.5 text-blue-600" />
                  <span>{filterStats.subEventsCount}</span>
                  <span className="text-slate-500 font-medium">{filterStats.subEventsCount === 1 ? 'Sub-Event' : 'Sub-Events'}</span>
                </div>

                {(() => {
                  const activeStatuses = filterStats.activeStatuses || [];
                  const wantsAssigned = activeStatuses.some(s => s.toLowerCase() === 'assigned' || s.toLowerCase() === 'fully_assigned');
                  const wantsUnassigned = activeStatuses.some(s => s.toLowerCase() === 'unassigned');
                  const isAssignedOnly = wantsAssigned && !wantsUnassigned;
                  const displayCount = isAssignedOnly ? filterStats.assignedSlotsCount : filterStats.unassignedSlotsCount;
                  const roleLabel = filterStats.activeRoles.length > 0 ? ` (${filterStats.activeRoles.join(', ')})` : '';

                  if (isAssignedOnly) {
                    return (
                      <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl shadow-2xs text-xs font-bold bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300/80 text-emerald-700 dark:text-emerald-300">
                        <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{displayCount}</span>
                        <span className="font-semibold">
                          {displayCount === 1 ? 'Assigned Slot' : 'Assigned Slots'}
                          {roleLabel}
                        </span>
                      </div>
                    );
                  }

                  return (
                    <div className={`flex items-center gap-1.5 px-3 py-1 rounded-xl shadow-2xs text-xs font-bold ${
                      displayCount > 0
                        ? 'bg-rose-50 dark:bg-rose-950/40 border border-rose-300/80 text-rose-700 dark:text-rose-300'
                        : 'bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300/80 text-emerald-700 dark:text-emerald-300'
                    }`}>
                      {displayCount > 0 ? (
                        <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                      ) : (
                        <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                      )}
                      <span>{displayCount}</span>
                      <span className="font-semibold">
                        {displayCount === 1 ? 'Unassigned Slot' : 'Unassigned Slots'}
                        {roleLabel} {displayCount > 0 ? 'to Assign' : ''}
                      </span>
                    </div>
                  );
                })()}
              </div>

              {/* Clear All Button */}
              <button
                type="button"
                onClick={() => {
                  setUnifiedFilters({
                    monthYear: 'all',
                    startDate: '',
                    endDate: '',
                    eventTypes: [],
                    roles: [],
                    assignmentStatus: 'all',
                    assignmentStatuses: [],
                    pmId: 'all',
                    pmIds: [],
                    studioId: 'all',
                    memberId: 'all',
                    memberIds: [],
                  });
                  setSelectedRoleFilter('All');
                  setSearchQuery('');
                }}
                className="px-2.5 py-1 rounded-lg bg-white/80 hover:bg-white text-slate-700 hover:text-rose-600 border border-slate-200 text-xs font-bold transition flex items-center gap-1 cursor-pointer shadow-2xs"
              >
                <span>Clear All Filters</span>
                <X className="w-3 h-3" />
              </button>
            </div>

            {/* Filter Chips */}
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mr-1">Active Filters:</span>
              
              {/* Roles */}
              {filterStats.activeRoles.map(role => (
                <span key={role} className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs font-semibold">
                  <span>Role: {role}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setUnifiedFilters(prev => ({
                        ...prev,
                        roles: (prev.roles || []).filter(r => r.toLowerCase() !== role.toLowerCase()),
                      }));
                      if (selectedRoleFilter.toLowerCase() === role.toLowerCase()) {
                        setSelectedRoleFilter('All');
                      }
                    }}
                    className="hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}

              {/* Statuses */}
              {filterStats.activeStatuses.map(status => (
                <span key={status} className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold capitalize">
                  <span>Status: {status}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setUnifiedFilters(prev => ({
                        ...prev,
                        assignmentStatuses: (prev.assignmentStatuses || []).filter(s => s.toLowerCase() !== status.toLowerCase()),
                        assignmentStatus: (prev.assignmentStatus || '').toLowerCase() === status.toLowerCase() ? 'all' : prev.assignmentStatus,
                      }));
                    }}
                    className="hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}

              {/* Members */}
              {((unifiedFilters?.memberIds && unifiedFilters.memberIds.length > 0) || (unifiedFilters?.memberId && unifiedFilters.memberId !== 'all')) && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-purple-50 border border-purple-200 text-purple-800 text-xs font-semibold">
                  <span>
                    Member:{' '}
                    {(() => {
                      const ids = (unifiedFilters?.memberIds && unifiedFilters.memberIds.length > 0)
                        ? unifiedFilters.memberIds
                        : [unifiedFilters.memberId!];
                      return ids.map(id => teamMembers.find(m => m.id === id)?.name || id).join(', ');
                    })()}
                  </span>
                  <button
                    type="button"
                    onClick={() => setUnifiedFilters(prev => ({ ...prev, memberId: 'all', memberIds: [] }))}
                    className="hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {/* PMs */}
              {((unifiedFilters?.pmIds && unifiedFilters.pmIds.length > 0) || (unifiedFilters?.pmId && unifiedFilters.pmId !== 'all')) && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-cyan-50 border border-cyan-200 text-cyan-800 text-xs font-semibold">
                  <span>
                    PM:{' '}
                    {(() => {
                      const ids = (unifiedFilters?.pmIds && unifiedFilters.pmIds.length > 0)
                        ? unifiedFilters.pmIds
                        : [unifiedFilters.pmId!];
                      return ids.map(id => teamMembers.find(m => m.id === id)?.name || id).join(', ');
                    })()}
                  </span>
                  <button
                    type="button"
                    onClick={() => setUnifiedFilters(prev => ({ ...prev, pmId: 'all', pmIds: [] }))}
                    className="hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {/* Dates / Month */}
              {unifiedFilters?.monthYear && unifiedFilters.monthYear !== 'all' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-100 border border-slate-300 text-slate-800 text-xs font-semibold">
                  <span>Month: {unifiedFilters.monthYear}</span>
                  <button
                    type="button"
                    onClick={() => setUnifiedFilters(prev => ({ ...prev, monthYear: 'all' }))}
                    className="hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {/* Date Range */}
              {(unifiedFilters?.startDate || unifiedFilters?.endDate) && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-100 border border-slate-300 text-slate-800 text-xs font-semibold">
                  <span>Range: {unifiedFilters.startDate || 'Any'} - {unifiedFilters.endDate || 'Any'}</span>
                  <button
                    type="button"
                    onClick={() => setUnifiedFilters(prev => ({ ...prev, startDate: '', endDate: '' }))}
                    className="hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {/* Event Types */}
              {unifiedFilters?.eventTypes && unifiedFilters.eventTypes.length > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-100 border border-slate-300 text-slate-800 text-xs font-semibold">
                  <span>Events: {unifiedFilters.eventTypes.join(', ')}</span>
                  <button
                    type="button"
                    onClick={() => setUnifiedFilters(prev => ({ ...prev, eventTypes: [] }))}
                    className="hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {/* Search Query */}
              {searchQuery.trim() && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-100 border border-slate-300 text-slate-800 text-xs font-semibold">
                  <span>Search: &quot;{searchQuery}&quot;</span>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
            </div>
          </div>
        )}

        {/* ─── TAB VIEW: CARDS VIEW (SMART DUAL RESPONSIVE LAYOUT: PC DESKTOP + MOBILE APP CARDS) ─── */}
        {activeTab === 'projects' && (
          <div className="space-y-8">
            {loading && projects.length === 0 ? (
              <StudioCoreLiquidLoader label="Loading Bookings & Operations..." fullscreen={false} />
            ) : filteredProjects.length === 0 ? (
              <div className="bg-white p-12 rounded-3xl border border-slate-200 text-center space-y-4 shadow-2xs">
                <div className="w-16 h-16 rounded-full bg-indigo-50 text-[#6C5CE7] flex items-center justify-center mx-auto">
                  <Folder className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-base font-black text-[#0B111E]">No Active Client Projects Found</h3>
                  <p className="text-xs text-[#4F5E74] font-semibold mt-1">Get started by creating a new wedding project.</p>
                </div>
                {!isTmReadOnly && (
                  <button
                    onClick={() => { setEditingProject(null); setIsAddProjectOpen(true); }}
                    className="bg-[#6C5CE7] text-white text-xs font-bold px-5 py-2.5 rounded-2xl inline-flex items-center gap-2 shadow-md shadow-[#6C5CE7]/20 hover:bg-[#5b4cd1] transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" /> Add First Wedding Project
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* ─── TOP COLLAPSIBLE REDDISH "DATE NOT FIXED (TBD)" SECTION IN CARDS VIEW ─── */}
                {tbdProjectsShoots.length > 0 && (
                  <div className="bg-[#FFF5F5] rounded-3xl border border-rose-200/90 p-4 md:p-6 space-y-4 shadow-sm animate-in fade-in duration-300">
                    {/* TBD ACCORDION TOGGLE BAR */}
                    <div
                      onClick={() => setIsCardViewTbdExpanded(!isCardViewTbdExpanded)}
                      className="flex items-center justify-between bg-gradient-to-r from-rose-950 via-rose-900 to-rose-950 text-white px-5 py-3.5 rounded-2xl border border-rose-800 cursor-pointer hover:border-rose-400/80 transition shadow-md select-none"
                      title="Click to Hide or Unhide Date Not Fixed Shoots"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-white/10 text-rose-300 flex items-center justify-center font-black border border-white/10 shadow-inner">
                          <AlertCircle className="w-5 h-5 text-rose-300" />
                        </div>
                        <div>
                          <h3 className="text-base md:text-lg font-black text-white tracking-tight flex items-center gap-2">
                            <span>Date Not Fixed (TBD)</span>
                            <span className="px-2.5 py-0.5 rounded-full bg-rose-500/30 text-rose-200 text-xs font-bold border border-rose-400/30">
                              Action Required
                            </span>
                          </h3>
                          <span className="text-xs font-bold text-rose-200/80">
                            {tbdProjectsShoots.length} Shoot{tbdProjectsShoots.length === 1 ? '' : 's'} Pending Date (Click to {isCardViewTbdExpanded ? 'Hide' : 'Show'})
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="px-3 py-1 rounded-full bg-white/10 text-rose-200 text-xs font-black border border-white/10 backdrop-blur-sm">
                          {tbdProjectsShoots.length} Events
                        </span>
                        <ChevronDown
                          className={`w-5 h-5 text-rose-200 transition-transform duration-200 ${
                            isCardViewTbdExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </div>
                    </div>

                    {/* EXPANDED TBD CARDS (CLICK FIX DATE TO OPEN MODAL) */}
                    {isCardViewTbdExpanded && (
                      <div className="space-y-4 pt-1">
                        {tbdProjectsShoots.map(({ project, subEvent }) => {
                          const assignments = resolveSubEventAssignments(subEvent, teamMembers);
                          const assignedCount = assignments.filter((a) => a.assigned_member_id).length;
                          const totalSlots = assignments.length;
                          const eventVisibility = resolveEventCrewVisibility(
                            { ...subEvent, project },
                            currentMember?.id || activeWorkspace?.memberId || null,
                            studioPermissionsMap,
                            activeWorkspace?.workspaceId,
                            isOwner
                          );

                          return (
                            <div
                              key={subEvent.id}
                              className="bg-white rounded-2xl border-2 border-rose-200/90 hover:border-rose-400 shadow-xs hover:shadow-md transition-all p-5 flex flex-col lg:flex-row items-stretch gap-5"
                            >
                              {/* DATE BADGE COLUMN */}
                              <div
                                className="bg-gradient-to-b from-rose-600 via-rose-700 to-rose-900 w-full lg:w-32 rounded-xl p-3.5 shrink-0 flex lg:flex-col items-center justify-between text-center text-white shadow-xs"
                              >
                                <div className="flex lg:flex-col items-center gap-2 lg:gap-0">
                                  <span className="text-xs font-bold text-rose-200/90 uppercase tracking-wider">
                                    DATE
                                  </span>
                                  <span className="text-2xl lg:text-3xl font-black text-white leading-none my-1 tracking-wider">
                                    TBD
                                  </span>
                                  <span className="text-[10px] font-black text-rose-200/90 uppercase tracking-wider">
                                    NOT FIXED
                                  </span>
                                </div>
                                <div className="px-2.5 py-1 rounded-full bg-white/20 backdrop-blur-md text-[10px] font-black border border-white/20 mt-1">
                                  {eventVisibility === 'OWN_ROLE_ONLY' ? 'Assigned' : `${assignedCount}/${totalSlots} Crew`}
                                </div>
                              </div>

                              {/* MAIN CONTENT AREA */}
                              <div className="flex-1 space-y-3.5">
                                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rose-100 pb-3">
                                  <div className="flex items-center gap-3 flex-wrap">
                                    <span className="text-rose-950 font-black text-sm md:text-base tracking-tight">
                                      {project.client_name}
                                    </span>

                                    {(project.studio_name || workspaceId === 'all') && (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                                        🏢 {project.studio_name || 'Studio'}
                                      </span>
                                    )}

                                    <span className="text-rose-300 text-sm font-light select-none">·</span>

                                    <h4 className="text-sm md:text-base font-bold text-rose-700 tracking-tight">
                                      {subEvent.event_title}
                                    </h4>

                                    <span className="px-2 py-0.5 rounded-md bg-rose-100 border border-rose-300 text-rose-800 font-extrabold text-[10px] flex items-center gap-1">
                                      <AlertCircle className="w-3 h-3 text-rose-600" />
                                      <span>Date Not Fixed</span>
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-2">
                                    {/* Standalone History Icon Button */}
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        e.preventDefault();
                                        setSelectedProjectForHistory(project);
                                      }}
                                      className="p-1.5 rounded-lg bg-neutral-100/90 hover:bg-amber-100/80 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 transition-all cursor-pointer shadow-sm"
                                      title="View Project Change History"
                                    >
                                      <History className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                    </button>

                                    {!isTmReadOnly && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingProject(project);
                                          setIsAddProjectOpen(true);
                                        }}
                                        className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black transition shadow-xs cursor-pointer flex items-center gap-1.5"
                                      >
                                        <Calendar className="w-3.5 h-3.5" />
                                        <span>Fix Shoot Date</span>
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {/* CREW ALLOCATION AVATARS */}
                                <div>
                                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1.5">Crew</span>
                                  <div className="flex items-center gap-4 flex-wrap pt-1">
                                    {assignments.map((assignment) => {
                                      const cleanAssigneeName = String((assignment as any).assigned_member_name || (assignment.fw_team_members as any)?.name || '').trim().toLowerCase();
                                      const isPlaceholder = !cleanAssigneeName || ['not fixed', 'tbd', 'unassigned', 'pending', 'date not fixed'].includes(cleanAssigneeName) || cleanAssigneeName.startsWith('not fixed');
                                      const memberObj = assignment.fw_team_members || (assignment.assigned_member_id 
                                        ? teamMembers.find(m => m.id === assignment.assigned_member_id || (!isPlaceholder && m.name.trim().toLowerCase() === cleanAssigneeName))
                                        : (!isPlaceholder ? teamMembers.find(m => m.name.trim().toLowerCase() === cleanAssigneeName) : null));
                                      const isCurrentUserSlot = Boolean(
                                        (currentMember?.id && assignment.assigned_member_id === currentMember.id) ||
                                        (activeWorkspace?.memberId && assignment.assigned_member_id === activeWorkspace.memberId) ||
                                        availableWorkspaces.some(w => w.memberId && assignment.assigned_member_id === w.memberId) ||
                                        (userEmail && memberObj?.email && memberObj.email.toLowerCase() === userEmail.toLowerCase()) ||
                                        (userId && memberObj?.user_id === userId)
                                      );

                                      if (eventVisibility === 'OWN_ROLE_ONLY' && !isCurrentUserSlot) {
                                        return null;
                                      }

                                      return (
                                        <RoleAssignDropdown
                                          key={assignment.id}
                                          assignment={assignment}
                                          subEventId={subEvent.id}
                                          projectId={project.id}
                                          teamMembers={teamMembers}
                                          existingAssignments={assignments}
                                          onAssignMember={handleAssignMember}
                                          onAddNewMember={(info) => {
                                            setActiveAssignmentForMember({
                                              assignmentId: info.assignmentId,
                                              subEventId: info.subEventId,
                                              projectId: info.projectId,
                                              role: info.role,
                                            });
                                            setIsAddMemberOpen(true);
                                          }}
                                          variant="avatar"
                                          readOnly={isTmReadOnly || eventVisibility === 'FULL_CREW'}
                                          isMasked={false}
                                          isAdmin={!isTmReadOnly}
                                          selectedFilterMemberId={unifiedFilters?.memberId || null}
                                          unifiedFilters={unifiedFilters}
                                        />
                                      );
                                    })}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* 1. DESKTOP / PC CARDS VIEW (RESTORED MASTER CLIENT CONTAINER + VERTICAL GRADIENT DATE BLOCK) */}
                <div className="hidden lg:block space-y-8">
                  {filteredProjects.map((project) => {
                    const projectGradient = getGradientByProjectId(project.id || project.client_name);

                    const isCardFilterActive = checkIsFilterActive(unifiedFilters);
                    const cardHighlightClass = getCardHighlightClass(isCardFilterActive, true);

                    return (
                      <div 
                        key={project.id}
                        className={`bg-white border-2 border-slate-300/90 shadow-lg shadow-slate-200/50 rounded-3xl p-6 space-y-4 mb-8 transition-all duration-300 ${cardHighlightClass}`}
                      >
                        {/* MASTER CLIENT CARD HEADER */}
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-200/80 pb-3.5">
                          <div className="flex items-center gap-3 flex-wrap">
                            <h3 className="text-2xl font-black tracking-tight" style={{ color: '#1E1B4B' }}>
                              {project.client_name}
                            </h3>
                            {(project.studio_name || workspaceId === 'all') && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                                🏢 {project.studio_name || 'Studio'}
                              </span>
                            )}
                            <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-950 text-[11px] font-black tracking-wide border border-indigo-200/80 shadow-2xs">
                              {project.fw_sub_events?.length || 0} Sub-Events
                            </span>
                          </div>

                          <div className="flex items-center gap-3">
                            {/* PROJECT MANAGER (PM) DROPDOWN WITH AVATARS */}
                            {(() => {
                              const isProjectPmMatched = isPmMatch(project, unifiedFilters);
                              return isTmReadOnly ? (
                                <div className={`px-3 py-1.5 rounded-2xl border text-amber-950 text-xs font-bold flex items-center gap-2 select-none shadow-2xs transition-all ${
                                  isProjectPmMatched
                                    ? 'ring-2 ring-amber-400/80 bg-amber-100/90 border-amber-400 animate-pulse shadow-sm shadow-amber-300/40'
                                    : 'bg-amber-50/70 border-amber-200/70'
                                }`}>
                                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-800">PM:</span>
                                  {project.project_manager_name ? (
                                    <div className="flex items-center gap-1.5">
                                      <div className="w-5 h-5 rounded-full bg-amber-600 text-white font-black text-[9px] flex items-center justify-center overflow-hidden shrink-0 shadow-xs">
                                        {(() => {
                                          const assignedMem = teamMembers.find(m => m.id === project.project_manager_id || m.name === project.project_manager_name);
                                          if (assignedMem?.avatar_url) {
                                            return <img src={assignedMem.avatar_url} alt="" className="w-full h-full object-cover" />;
                                          }
                                          return getInitials(project.project_manager_name);
                                        })()}
                                      </div>
                                      <span className="font-extrabold text-amber-950 max-w-[130px] truncate">{project.project_manager_name}</span>
                                    </div>
                                  ) : (
                                    <span className="text-amber-700/60 font-medium">Unassigned</span>
                                  )}
                                </div>
                              ) : (
                                <div className="relative" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    onClick={() => setActivePmDropdownProjectId(activePmDropdownProjectId === project.id ? null : project.id)}
                                    className={`px-3 py-1.5 rounded-2xl border text-amber-950 text-xs font-bold flex items-center gap-2 transition shadow-xs cursor-pointer group ${
                                      isProjectPmMatched
                                        ? 'ring-2 ring-amber-400/80 bg-amber-100/90 border-amber-400 animate-pulse shadow-sm shadow-amber-300/40'
                                        : 'bg-amber-50 hover:bg-amber-100/80 border-amber-200'
                                    }`}
                                  >
                                    <span className="text-[10px] font-black uppercase tracking-wider text-amber-800">PM:</span>
                                    {project.project_manager_name ? (
                                      <div className="flex items-center gap-1.5">
                                        <div className="w-5 h-5 rounded-full bg-amber-600 text-white font-black text-[9px] flex items-center justify-center overflow-hidden shrink-0 shadow-xs">
                                          {(() => {
                                            const assignedMem = teamMembers.find(m => m.id === project.project_manager_id || m.name === project.project_manager_name);
                                            if (assignedMem?.avatar_url) {
                                              return <img src={assignedMem.avatar_url} alt="" className="w-full h-full object-cover" />;
                                            }
                                            return getInitials(project.project_manager_name);
                                          })()}
                                        </div>
                                        <span className="font-extrabold text-amber-950 max-w-[130px] truncate">{project.project_manager_name}</span>
                                      </div>
                                    ) : (
                                      <span className="text-amber-700/80 italic font-semibold">Assign PM</span>
                                    )}
                                    <ChevronDown className="w-3 h-3 text-amber-700 group-hover:translate-y-0.5 transition-transform" />
                                  </button>

                                {/* Popover Dropdown */}
                                {activePmDropdownProjectId === project.id && (
                                  <div 
                                    className="absolute right-0 mt-2 z-[9999] w-64 max-h-80 overflow-y-auto bg-white rounded-2xl border border-slate-200 shadow-2xl p-2 space-y-1.5 text-slate-800"
                                  >
                                    <div className="px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400 border-b border-slate-100 flex items-center justify-between">
                                      <span>Assign Project Manager</span>
                                      {project.project_manager_name && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            handleProjectPMChange(project.id, null, null);
                                            setActivePmDropdownProjectId(null);
                                            setPmSearchQuery('');
                                          }}
                                          className="text-rose-500 hover:underline cursor-pointer font-bold"
                                        >
                                          Clear PM
                                        </button>
                                      )}
                                    </div>

                                    {/* Search Input for PMs */}
                                    <div className="relative px-1 pt-1 pb-0.5">
                                      <input
                                        type="text"
                                        placeholder="Search team member..."
                                        value={pmSearchQuery}
                                        onChange={e => setPmSearchQuery(e.target.value)}
                                        onClick={e => e.stopPropagation()}
                                        className="w-full pl-7 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-amber-500 focus:bg-white"
                                        autoFocus
                                      />
                                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-3" />
                                    </div>

                                    {teamMembers.length === 0 ? (
                                      <div className="p-3 text-center text-xs text-slate-400 font-medium">
                                        No team members found in Directory.
                                      </div>
                                    ) : (
                                      teamMembers
                                        .filter(m => 
                                          !pmSearchQuery.trim() || 
                                          m.name.toLowerCase().includes(pmSearchQuery.toLowerCase()) || 
                                          getMemberDisplayRole(m).toLowerCase().includes(pmSearchQuery.toLowerCase()) ||
                                          (m.primary_role || '').toLowerCase().includes(pmSearchQuery.toLowerCase())
                                        )
                                        .map(m => {
                                          const isSelected = project.project_manager_id === m.id || project.project_manager_name === m.name;
                                          return (
                                            <button
                                              key={m.id}
                                              type="button"
                                              onClick={() => {
                                                handleProjectPMChange(project.id, m.id, m.name);
                                                setActivePmDropdownProjectId(null);
                                                setPmSearchQuery('');
                                              }}
                                              className={`w-full flex items-center justify-between gap-2.5 p-2 rounded-xl text-left transition cursor-pointer ${
                                                isSelected ? 'bg-amber-50 text-amber-950 font-bold border border-amber-200' : 'hover:bg-slate-50 text-slate-700'
                                              }`}
                                            >
                                              <div className="flex items-center gap-2 min-w-0">
                                                <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-amber-500 to-amber-600 text-white font-black text-[10px] flex items-center justify-center shrink-0 overflow-hidden shadow-xs">
                                                  {m.avatar_url ? (
                                                    <img src={m.avatar_url} alt="" className="w-full h-full object-cover" />
                                                  ) : (
                                                    getInitials(m.name)
                                                  )}
                                                </div>
                                                <div className="min-w-0">
                                                  <p className="text-xs font-black truncate">{m.name}</p>
                                                  <p className="text-[10px] text-slate-400 font-semibold truncate">{getMemberDisplayRole(m)}</p>
                                                </div>
                                              </div>
                                              {isSelected && <Check className="w-4 h-4 text-amber-600 shrink-0" />}
                                            </button>
                                          );
                                        })
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                            {/* Standalone History Icon Button - Full Manage Only */}
                            {canManageTeam && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  e.preventDefault();
                                  setSelectedProjectForHistory(project);
                                }}
                                className="p-1.5 rounded-lg bg-neutral-100/90 hover:bg-amber-100/80 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 transition-all cursor-pointer shadow-sm"
                                title="View Project Change History"
                              >
                                <History className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                              </button>
                            )}

                            {!isTmReadOnly && (
                              <button 
                                title="Edit Project"
                                onClick={() => {
                                  setEditingProject(project);
                                  setIsAddProjectOpen(true);
                                }}
                                className="w-9 h-9 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 hover:text-indigo-600 transition shadow-xs shrink-0 cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* HORIZONTAL MODERN GRADIENT SUB-EVENT CARDS STACK */}
                        <div className="space-y-4">
                          {(project.fw_sub_events || [])
                            .filter(se => {
                              if (isCardFilterActive && !isSubEventMatch(se, project, unifiedFilters, teamMembers)) {
                                return false;
                              }
                              if (searchQuery.trim()) {
                                const q = searchQuery.toLowerCase().trim();
                                const isDateQ = isDateSearchQuery(q);
                                if (isDateQ) {
                                  // Strict Date Search: Only show sub-events matching this exact date!
                                  if (!matchDateQuery(q, se.event_date)) return false;
                                } else {
                                  const matchProj = (project.client_name || '').toLowerCase().includes(q) || ((project as any).title || '').toLowerCase().includes(q);
                                  if (!matchProj) {
                                    const matchSub = (se.event_title || '').toLowerCase().includes(q) ||
                                      (se.venue_name || '').toLowerCase().includes(q) ||
                                      matchDateQuery(q, se.event_date);
                                    if (!matchSub) return false;
                                  }
                                }
                              }
                              return true;
                            })
                            .map((subEvent) => {
                            const isTbd = Boolean((subEvent as any).is_date_tbd) || !subEvent.event_date || isNaN(new Date(subEvent.event_date).getTime());
                            const isOvernightShoot = Boolean((subEvent as any).is_overnight) && Boolean((subEvent as any).end_date) && !isNaN(new Date((subEvent as any).end_date).getTime());

                            const startDateObj = !isTbd ? new Date(subEvent.event_date) : null;
                            const endDateObj = isOvernightShoot ? new Date((subEvent as any).end_date) : null;

                            let dayNumber = 'TBD';
                            let dayName = 'DATE';
                            let monthAbbr = 'NOT';
                            let yearStr = 'FIXED';

                            if (!isTbd && startDateObj) {
                              const sDay = startDateObj.getDate().toString().padStart(2, '0');
                              const sDayName = startDateObj.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
                              monthAbbr = startDateObj.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
                              yearStr = startDateObj.getFullYear().toString();

                              if (isOvernightShoot && endDateObj) {
                                const eDay = endDateObj.getDate().toString().padStart(2, '0');
                                const eDayName = endDateObj.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
                                dayNumber = `${sDay}-${eDay}`;
                                dayName = `${sDayName}-${eDayName}`;
                              } else {
                                dayNumber = sDay;
                                dayName = sDayName;
                              }
                            }

                            // Robust assignment resolver ensuring roles are fetched via fw_assignments relation
                            const assignments = resolveSubEventAssignments(subEvent, teamMembers);
                            const assignedCount = assignments.filter((a: any) => isSlotAssigned(a)).length;
                            const totalSlots = assignments.length;
                            const eventVisibility = resolveEventCrewVisibility(
                              { ...subEvent, project },
                              currentMember?.id || activeWorkspace?.memberId || null,
                              studioPermissionsMap,
                              activeWorkspace?.workspaceId,
                              isOwner
                            );

                            return (
                              <div 
                                key={subEvent.id}
                                className="bg-white rounded-2xl border border-slate-200/90 shadow-sm hover:shadow-md transition-all flex flex-row items-stretch overflow-hidden"
                              >
                                {/* LEFT VERTICAL GRADIENT DATE BLOCK (RESTORED FOR PC & TABLET) */}
                                <div className={`${projectGradient} w-24 sm:w-28 shrink-0 flex flex-col items-center justify-between p-3 sm:p-3.5 text-center text-white select-none`}>
                                  <div>
                                    <span className="text-[10px] sm:text-xs font-bold text-white/80 uppercase tracking-wider block">
                                      {dayName}
                                    </span>
                                    <span className={`font-black text-white leading-none my-1 block ${isTbd ? 'text-base' : 'text-xl sm:text-2xl'}`}>
                                      {dayNumber}
                                    </span>
                                    <span className="text-[10px] sm:text-xs font-extrabold text-white/90 uppercase tracking-wider block">
                                      {monthAbbr}
                                    </span>
                                    <span className="text-[9px] font-semibold text-white/70 tracking-widest mt-0.5 block">
                                      {yearStr}
                                    </span>
                                  </div>

                                  <div className="w-7 h-7 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center text-white shadow-inner mt-2 border border-white/20">
                                    <Calendar className="w-3.5 h-3.5" />
                                  </div>
                                </div>

                                {/* MAIN RIGHT CONTENT BODY */}
                                <div className="flex-1 p-4 flex flex-col justify-between space-y-3 min-w-0">
                                  {/* EVENT TOP DETAILS ROW */}
                                  <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                                      <h4 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
                                        {subEvent.event_title}
                                      </h4>

                                      {isTbd && (
                                        <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-extrabold text-[10px] border border-rose-200 uppercase tracking-wider">
                                          Date Not Fixed
                                        </span>
                                      )}

                                      {isOvernightShoot && (
                                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700 font-black text-[10px] flex items-center gap-1 uppercase tracking-wider">
                                          <Moon className="w-3 h-3 text-indigo-600" /> Overnight
                                        </span>
                                      )}

                                      <span className="text-slate-300 select-none">·</span>

                                      {/* CREW ALLOCATION STATS PILL */}
                                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                                        assignedCount === totalSlots && totalSlots > 0
                                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                          : assignedCount === 0
                                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                                          : 'bg-amber-50 text-amber-800 border-amber-200'
                                      }`}>
                                        {assignedCount}/{totalSlots} Roles Assigned
                                      </span>
                                    </div>

                                    {/* TIME & LOCATION */}
                                    <div className="flex items-center gap-2 text-xs font-bold text-slate-500 flex-wrap">
                                      {subEvent.roll_call_time && (
                                        <div className="flex items-center gap-1.5 bg-slate-100/80 px-2.5 py-1 rounded-lg border border-slate-200/80 shadow-2xs">
                                          <Clock className="w-3.5 h-3.5 text-slate-600" />
                                          <span>
                                            {format12HourTime(subEvent.roll_call_time)}
                                            {subEvent.dismissal_estimate_time ? ` → ${format12HourTime(subEvent.dismissal_estimate_time)}` : ''}
                                          </span>
                                        </div>
                                      )}

                                      {subEvent.venue_name && (
                                        <a
                                          href={subEvent.venue_map_link || `https://maps.google.com/?q=${encodeURIComponent(subEvent.venue_name)}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="flex items-center gap-1.5 bg-slate-100/80 hover:bg-slate-200/80 px-2.5 py-1 rounded-lg border border-slate-200/80 shadow-2xs transition text-slate-600 hover:text-indigo-600 cursor-pointer"
                                          title={subEvent.venue_name}
                                        >
                                          <MapPin className="w-3.5 h-3.5 text-slate-500" />
                                          <span className="max-w-[140px] truncate">{subEvent.venue_name}</span>
                                        </a>
                                      )}
                                    </div>
                                  </div>

                                  {subEvent.operational_notes && (
                                    <div className="bg-amber-50/80 border-l-4 border-amber-400 p-2.5 rounded-r-xl text-xs text-amber-950 font-medium flex items-center gap-2 my-1">
                                      <FileText className="w-4 h-4 text-amber-600 shrink-0" />
                                      <span>{subEvent.operational_notes}</span>
                                    </div>
                                  )}

                                  <div className="border-t border-slate-100 my-1.5" />

                                  {/* CREW PLACEMENT ROLE BADGES GRID */}
                                  <div>
                                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block mb-1.5">
                                      Crew Allocations ({assignedCount}/{totalSlots})
                                    </span>
                                    <div className="flex items-start gap-4 flex-wrap">
                                      {assignments.map((assignment: any) => {
                                        const memberObj = assignment.fw_team_members || (assignment.assigned_member_id ? teamMembers.find(m => m.id === assignment.assigned_member_id || (Boolean((assignment as any).assigned_member_name) && m.name.toLowerCase() === String((assignment as any).assigned_member_name).toLowerCase())) : null);
                                        const cleanName = (memberObj?.name || (assignment as any).assigned_member_name || (assignment as any).member_name || '').replace(/\.\.\./g, '').trim();
                                        const isPlaceholderName = !memberObj && (cleanName.toLowerCase() === 'not fixed' || cleanName.toLowerCase().startsWith('not fixed') || cleanName.toLowerCase() === 'tbd' || cleanName.toLowerCase() === 'unassigned' || cleanName.toLowerCase() === 'pending' || cleanName.toLowerCase() === 'date not fixed');
                                        const isAssigned = Boolean((memberObj || assignment.assigned_member_id) && !isPlaceholderName);
                                        const role = assignment.required_role;
                                        const shortRole = getRoleAbbr(role, customCrewRoles);

                                        const isCurrentUserSlot = Boolean(
                                          (currentMember?.id && assignment.assigned_member_id === currentMember.id) ||
                                          (activeWorkspace?.memberId && assignment.assigned_member_id === activeWorkspace.memberId) ||
                                          availableWorkspaces.some(w => w.memberId && assignment.assigned_member_id === w.memberId) ||
                                          (userEmail && memberObj?.email && memberObj.email.toLowerCase() === userEmail.toLowerCase()) ||
                                          (userId && memberObj?.user_id === userId)
                                        );

                                        // Dynamic Per-Event RBAC Masking: omit non-self roles completely if OWN_ROLE_ONLY
                                        if (eventVisibility === 'OWN_ROLE_ONLY' && !isCurrentUserSlot) {
                                          return null;
                                        }

                                        const isFilterActive = checkIsFilterActive(unifiedFilters) || selectedRoleFilter !== 'All';
                                        const slotMatch = checkRoleSlotMatch(assignment, unifiedFilters);
                                        const isTargeted = slotMatch.isTargetedSlot;
                                        const isDimmed = isFilterActive && !isTargeted;

                                        return (
                                          <div key={assignment.id} className={`relative flex flex-col items-center min-w-[68px] transition-opacity duration-200 ${isDimmed ? 'opacity-35 grayscale contrast-75' : ''}`}>
                                            <div
                                              className={`relative flex flex-col items-center transition-all duration-300 ${
                                                isTargeted
                                                  ? 'rounded-lg ring-2 ring-amber-400/80 bg-amber-50/70 dark:bg-amber-950/30 p-1 shadow-sm shadow-amber-300/40'
                                                  : ''
                                              }`}
                                            >
                                              <div
                                                data-assignment-id={assignment.id}
                                                onClick={(e) => {
                                                  if (isTmReadOnly || eventVisibility === 'FULL_CREW') return;
                                                  const rect = e.currentTarget.getBoundingClientRect();
                                                  if (activeDropdownId === assignment.id) {
                                                    setActiveDropdownId(null);
                                                    setDropdownPos(null);
                                                  } else {
                                                    setActiveDropdownId(assignment.id);
                                                    setMemberSearchQuery('');
                                                    setDropdownPos(calculateDropdownPosition(rect));
                                                  }
                                                }}
                                                className={`flex flex-col items-center group min-w-[50px] max-w-[76px] text-center select-none ${
                                                  isTmReadOnly || eventVisibility === 'FULL_CREW' ? 'cursor-default' : 'cursor-pointer'
                                                }`}
                                                title={isAssigned ? `${cleanName} (${role})` : isTmReadOnly || eventVisibility === 'FULL_CREW' ? `Unassigned: ${role}` : `Unassigned: ${role}`}
                                              >
                                                {isAssigned ? (
                                                  <div className="relative mb-1 flex items-center justify-center">
                                                    <div className={`relative w-10 h-10 rounded-full border-2 p-0.5 flex items-center justify-center shrink-0 transition-all ${
                                                      isTargeted
                                                        ? 'border-amber-400 bg-amber-100/80 shadow-xs'
                                                        : 'border-emerald-500 bg-emerald-50 shadow-xs'
                                                    }`}>
                                                      {memberObj?.avatar_url ? (
                                                        <img 
                                                          src={memberObj.avatar_url} 
                                                          alt={cleanName} 
                                                          className="w-full h-full rounded-full object-cover shrink-0" 
                                                        />
                                                      ) : (
                                                        <div className={`w-full h-full rounded-full font-black text-[10px] flex items-center justify-center shrink-0 text-white ${
                                                          isTargeted
                                                            ? 'bg-gradient-to-br from-amber-500 to-amber-600'
                                                            : 'bg-gradient-to-br from-emerald-500 to-teal-600'
                                                        }`}>
                                                          {getInitials(cleanName || role)}
                                                        </div>
                                                      )}
                                                    </div>
                                                  </div>
                                                ) : (isTmReadOnly || eventVisibility === 'FULL_CREW') ? (
                                                  <div className={`w-10 h-10 rounded-full border font-bold mb-1 flex items-center justify-center shadow-2xs shrink-0 cursor-default ${
                                                    isTargeted
                                                      ? 'border-amber-400 bg-amber-100 text-amber-900'
                                                      : 'border-dashed border-slate-300 bg-slate-100/70 text-slate-400'
                                                  }`}>
                                                    <span className="text-xs font-black">-</span>
                                                  </div>
                                                ) : (
                                                  <div className={`w-10 h-10 rounded-full border border-dashed font-black mb-1 flex items-center justify-center shadow-2xs transition-colors cursor-pointer shrink-0 ${
                                                    isTargeted
                                                      ? 'border-amber-500 bg-amber-100/90 text-amber-700 group-hover:bg-amber-200/90'
                                                      : 'border-red-500 bg-red-50/90 text-red-600 group-hover:bg-red-100'
                                                  }`}>
                                                    <Plus className={`w-4 h-4 stroke-[3] ${isTargeted ? 'text-amber-700' : 'text-red-600'}`} />
                                                  </div>
                                                )}

                                                {/* STRICT SHORT ROLE CODE BADGE */}
                                                <span className={`text-[10px] font-black uppercase tracking-wider leading-tight block text-center ${
                                                  isTargeted ? 'text-amber-800 dark:text-amber-400 font-extrabold' : 'text-slate-500'
                                                }`}>
                                                  {shortRole}
                                                </span>

                                                {/* 2-LINE CENTERED CREW MEMBER NAME */}
                                                {isAssigned ? (
                                                  (() => {
                                                    const fullName = cleanName || memberObj?.name?.trim() || '';
                                                    const firstSpaceIndex = fullName.indexOf(' ');
                                                    const firstName = firstSpaceIndex !== -1 ? fullName.substring(0, firstSpaceIndex) : fullName;
                                                    const remainingName = firstSpaceIndex !== -1 ? fullName.substring(firstSpaceIndex + 1) : '';

                                                    return (
                                                      <div className="flex flex-col items-center justify-center leading-tight text-center max-w-[76px] px-0.5 mt-0.5">
                                                        <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                                                          {firstName}
                                                        </span>
                                                        {remainingName && (
                                                          <span className="text-[10px] font-medium text-neutral-600 dark:text-neutral-400 tracking-tight line-clamp-1">
                                                            {remainingName}
                                                          </span>
                                                        )}
                                                      </div>
                                                    );
                                                  })()
                                                ) : (
                                                  <span className="text-[10px] font-semibold text-slate-400 truncate max-w-[68px] text-center leading-none mt-0.5 block">
                                                    {isTmReadOnly || eventVisibility === 'FULL_CREW' ? 'Unassigned' : 'Assign'}
                                                  </span>
                                                )}
                                              </div>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 2. MOBILE / TABLET CARDS VIEW (COMPACT STACKED CLIENT CARDS LAYOUT WITH COMMENTS VISIBLE) */}
                <div className="block lg:hidden grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredProjects.map((project) => {
                    const isCardFilterActive = checkIsFilterActive(unifiedFilters);
                    const isProjectPmMatched = isPmMatch(project, unifiedFilters);
                    const subEvents = (project.fw_sub_events || []).filter(se => {
                      if (isCardFilterActive && !isSubEventMatch(se, project, unifiedFilters, teamMembers)) {
                        return false;
                      }
                      if (searchQuery.trim()) {
                        const q = searchQuery.toLowerCase().trim();
                        const isDateQ = isDateSearchQuery(q);
                        if (isDateQ) {
                          // Strict Date Search: Only show sub-events matching this exact date!
                          if (!matchDateQuery(q, se.event_date)) return false;
                        } else {
                          const matchProj = (project.client_name || '').toLowerCase().includes(q) || ((project as any).title || '').toLowerCase().includes(q);
                          if (!matchProj) {
                            const matchSub = (se.event_title || '').toLowerCase().includes(q) ||
                              (se.venue_name || '').toLowerCase().includes(q) ||
                              matchDateQuery(q, se.event_date);
                            if (!matchSub) return false;
                          }
                        }
                      }
                      return true;
                    });
                    const projectGradient = getGradientByProjectId(project.id || project.client_name);
                    const cardHighlightClass = getCardHighlightClass(isCardFilterActive, true);

                    return (
                      <div
                        key={project.id}
                        className={`bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col hover:border-indigo-300 transition duration-200 ${cardHighlightClass}`}
                      >
                        {/* CLIENT CARD HEADER BAR - COMPACT */}
                        <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-3 flex flex-col gap-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-7 h-7 rounded-xl bg-amber-400 text-slate-950 font-black text-[11px] flex items-center justify-center shadow-2xs shrink-0">
                                {getInitials(project.client_name)}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <h3 className="text-xs sm:text-sm font-black text-white tracking-tight truncate leading-tight">
                                    {project.client_name}
                                  </h3>
                                  {(project.studio_name || workspaceId === 'all') && (
                                    <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-400/30">
                                      🏢 {project.studio_name || 'Studio'}
                                    </span>
                                  )}
                                </div>
                                <span className="text-[9px] font-bold text-slate-300 block leading-tight">
                                  {subEvents.length} Sub-Event{subEvents.length === 1 ? '' : 's'} Configured
                                </span>
                              </div>
                            </div>

                            {!isTmReadOnly && (
                              <button
                                onClick={() => {
                                  setEditingProject(project);
                                  setIsAddProjectOpen(true);
                                }}
                                className="p-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg transition cursor-pointer shrink-0"
                                title="Edit Project Configuration"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                          </div>

                          {/* Mobile PM Assignment Row */}
                          <div className="pt-1.5 border-t border-white/10 flex items-center justify-between relative" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[9px] font-black uppercase tracking-wider text-amber-300">PM:</span>
                              {isTmReadOnly ? (
                                <div className={`px-2 py-0.5 rounded-lg text-white text-[10px] font-bold flex items-center gap-1 border select-none transition-all ${
                                  isProjectPmMatched
                                    ? 'ring-2 ring-amber-400/80 bg-amber-400/30 border-amber-400 animate-pulse shadow-sm shadow-amber-300/40'
                                    : 'bg-white/10 border-white/15'
                                }`}>
                                  {project.project_manager_name ? (
                                    <>
                                      <div className="w-3.5 h-3.5 rounded-full bg-amber-500 text-slate-950 font-black text-[7px] flex items-center justify-center overflow-hidden shrink-0">
                                        {(() => {
                                          const assignedMem = teamMembers.find(m => m.id === project.project_manager_id || m.name === project.project_manager_name);
                                          if (assignedMem?.avatar_url) {
                                            return <img src={assignedMem.avatar_url} alt="" className="w-full h-full object-cover" />;
                                          }
                                          return getInitials(project.project_manager_name);
                                        })()}
                                      </div>
                                      <span className="truncate max-w-[120px]">{project.project_manager_name}</span>
                                    </>
                                  ) : (
                                    <span className="text-amber-200/60 font-medium text-[9px]">Unassigned</span>
                                  )}
                                </div>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setActivePmDropdownProjectId(activePmDropdownProjectId === `m_${project.id}` ? null : `m_${project.id}`)}
                                    className={`px-2 py-0.5 rounded-lg text-white text-[10px] font-bold flex items-center gap-1 transition cursor-pointer border ${
                                      isProjectPmMatched
                                        ? 'ring-2 ring-amber-400/80 bg-amber-400/30 border-amber-400 animate-pulse shadow-sm shadow-amber-300/40'
                                        : 'bg-white/10 hover:bg-white/20 border-white/15'
                                    }`}
                                  >
                                    {project.project_manager_name ? (
                                      <>
                                        <div className="w-3.5 h-3.5 rounded-full bg-amber-500 text-slate-950 font-black text-[7px] flex items-center justify-center overflow-hidden shrink-0">
                                          {(() => {
                                            const assignedMem = teamMembers.find(m => m.id === project.project_manager_id || m.name === project.project_manager_name);
                                            if (assignedMem?.avatar_url) {
                                              return <img src={assignedMem.avatar_url} alt="" className="w-full h-full object-cover" />;
                                            }
                                            return getInitials(project.project_manager_name);
                                          })()}
                                        </div>
                                        <span className="truncate max-w-[120px]">{project.project_manager_name}</span>
                                      </>
                                    ) : (
                                      <span className="text-amber-200/80 italic text-[9px]">Assign PM</span>
                                    )}
                                    <ChevronDown className="w-2.5 h-2.5 text-amber-300" />
                                  </button>

                                  {/* Mobile PM Dropdown Modal/Popover */}
                                  {activePmDropdownProjectId === `m_${project.id}` && (
                                    <div 
                                      className="absolute left-0 right-0 top-full mt-2 z-[9999] max-h-64 overflow-y-auto bg-white rounded-2xl border border-slate-200 shadow-2xl p-2 space-y-1.5 text-slate-800"
                                    >
                                      <div className="px-2 py-1 text-[9px] font-black uppercase tracking-wider text-slate-400 border-b border-slate-100 flex items-center justify-between">
                                        <span>Select Project Manager</span>
                                        {project.project_manager_name && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              handleProjectPMChange(project.id, null, null);
                                              setActivePmDropdownProjectId(null);
                                              setPmSearchQuery('');
                                            }}
                                            className="text-rose-500 hover:underline text-[9px] font-bold cursor-pointer"
                                          >
                                            Clear PM
                                          </button>
                                        )}
                                      </div>

                                      <div className="relative px-1 pt-0.5">
                                        <input
                                          type="text"
                                          placeholder="Search team member..."
                                          value={pmSearchQuery}
                                          onChange={e => setPmSearchQuery(e.target.value)}
                                          onClick={e => e.stopPropagation()}
                                          className="w-full pl-7 pr-2.5 py-1 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-amber-500"
                                          autoFocus
                                        />
                                        <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-2" />
                                      </div>

                                      {teamMembers
                                        .filter(m => 
                                          !pmSearchQuery.trim() || 
                                          m.name.toLowerCase().includes(pmSearchQuery.toLowerCase()) || 
                                          getMemberDisplayRole(m).toLowerCase().includes(pmSearchQuery.toLowerCase()) ||
                                          (m.primary_role || '').toLowerCase().includes(pmSearchQuery.toLowerCase())
                                        )
                                        .map(m => {
                                          const isSelected = project.project_manager_id === m.id || project.project_manager_name === m.name;
                                          return (
                                            <button
                                              key={m.id}
                                              type="button"
                                              onClick={() => {
                                                handleProjectPMChange(project.id, m.id, m.name);
                                                setActivePmDropdownProjectId(null);
                                                setPmSearchQuery('');
                                              }}
                                              className={`w-full flex items-center justify-between gap-2 p-1.5 rounded-lg text-left transition ${
                                                isSelected ? 'bg-amber-50 text-amber-950 font-bold border border-amber-200' : 'hover:bg-slate-50 text-slate-700'
                                              }`}
                                            >
                                              <div className="flex items-center gap-1.5 min-w-0">
                                                <div className="w-5 h-5 rounded-full bg-amber-500 text-white font-black text-[8px] flex items-center justify-center shrink-0 overflow-hidden">
                                                  {m.avatar_url ? (
                                                    <img src={m.avatar_url} alt="" className="w-full h-full object-cover" />
                                                  ) : (
                                                    getInitials(m.name)
                                                  )}
                                                </div>
                                                <div className="min-w-0">
                                                  <p className="text-xs font-black truncate text-slate-900 leading-none">{m.name}</p>
                                                  <p className="text-[8px] text-slate-400 font-semibold truncate leading-none mt-0.5">{getMemberDisplayRole(m)}</p>
                                                </div>
                                              </div>
                                              {isSelected && <Check className="w-3 h-3 text-amber-600 shrink-0" />}
                                            </button>
                                          );
                                        })}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* SUB-EVENTS LIST - PC-STYLE COMPACT CARDS WITH LEFT GRADIENT DATE BLOCK */}
                        <div className="p-3 space-y-3 flex-1 bg-slate-50/50">
                          {subEvents.length === 0 ? (
                            <div className="text-center py-3 text-xs text-slate-400 italic">No sub-events added yet.</div>
                          ) : (
                            subEvents.map((subEvent) => {
                              const isDateNotFixed = !subEvent.event_date || 
                                subEvent.event_date.toLowerCase().includes('not fix') || 
                                subEvent.event_date.toLowerCase().includes('tbd') || 
                                isNaN(new Date(subEvent.event_date).getTime());

                              const isOvernightShoot = Boolean((subEvent as any).is_overnight) && Boolean((subEvent as any).end_date) && !isNaN(new Date((subEvent as any).end_date).getTime());

                              const startDateObj = !isDateNotFixed ? new Date(subEvent.event_date) : null;
                              const endDateObj = isOvernightShoot ? new Date((subEvent as any).end_date) : null;

                              let dayNumber = 'TBD';
                              let dayName = 'DATE';
                              let monthAbbr = 'NOT';
                              let yearStr = 'FIXED';

                              if (!isDateNotFixed && startDateObj) {
                                const sDay = startDateObj.getDate().toString().padStart(2, '0');
                                const sDayName = startDateObj.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
                                monthAbbr = startDateObj.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
                                yearStr = startDateObj.getFullYear().toString();

                                if (isOvernightShoot && endDateObj) {
                                  const eDay = endDateObj.getDate().toString().padStart(2, '0');
                                  const eDayName = endDateObj.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
                                  dayNumber = `${sDay}-${eDay}`;
                                  dayName = `${sDayName}-${eDayName}`;
                                } else {
                                  dayNumber = sDay;
                                  dayName = sDayName;
                                }
                              }

                              const assignments = resolveSubEventAssignments(subEvent, teamMembers);
                              const assignedCount = assignments.filter((a: any) => a.assigned_member_id !== null).length;
                              const totalSlots = assignments.length;
                              const eventVisibility = resolveEventCrewVisibility(
                                { ...subEvent, project },
                                currentMember?.id || activeWorkspace?.memberId || null,
                                studioPermissionsMap,
                                activeWorkspace?.workspaceId,
                                isOwner
                              );

                              return (
                                <div
                                  key={subEvent.id}
                                  className="bg-white rounded-xl border border-slate-200/90 shadow-2xs hover:shadow-xs transition flex flex-col overflow-hidden"
                                >
                                  {/* TOP HORIZONTAL GRADIENT DATE BANNER (MATCHES MONTH VIEW) */}
                                  <div className={`${projectGradient} w-full px-3 py-1.5 sm:px-3.5 sm:py-2 text-white flex items-center justify-between`}>
                                    <div className="flex items-center gap-1.5 sm:gap-2">
                                      <span className="text-[11px] sm:text-xs font-black tracking-wider uppercase">
                                        {dayName} {dayNumber} {monthAbbr} {yearStr}
                                      </span>
                                      {isDateNotFixed && (
                                        <span className="text-[8px] sm:text-[9px] font-black px-1.5 py-0.2 rounded bg-amber-400 text-slate-950">
                                          TBD
                                        </span>
                                      )}
                                      {isOvernightShoot && (
                                        <span className="text-[8px] sm:text-[9px] font-black px-1.5 py-0.2 rounded bg-indigo-200 text-indigo-950 flex items-center gap-0.5">
                                          <Moon className="w-2.5 h-2.5" /> Overnight
                                        </span>
                                      )}
                                    </div>

                                    <div className="px-2 py-0.5 rounded-full bg-white/20 backdrop-blur-md text-[9px] font-bold border border-white/20">
                                      {eventVisibility === 'OWN_ROLE_ONLY' ? 'Assigned' : `${assignedCount}/${totalSlots} Roles`}
                                    </div>
                                  </div>

                                  {/* MAIN CONTENT AREA */}
                                  <div className="p-2.5 space-y-2 min-w-0">
                                    <div className="flex items-start justify-between gap-1.5 mb-1">
                                      <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                        <h4 className="font-extrabold text-slate-900 text-xs tracking-tight truncate">
                                          {subEvent.event_title}
                                        </h4>
                                      </div>
                                    </div>

                                    {/* COMPACT TIMING, SLOT & VENUE */}
                                    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 font-medium">
                                      {(subEvent.roll_call_time || subEvent.dismissal_estimate_time) && (
                                        <div className="flex items-center gap-1 text-slate-700 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200">
                                          <Clock className="w-2.5 h-2.5 text-indigo-600 shrink-0" />
                                          <span>
                                            {format12HourTime(subEvent.roll_call_time)}
                                            {subEvent.dismissal_estimate_time ? ` – ${format12HourTime(subEvent.dismissal_estimate_time)}` : ''}
                                          </span>
                                        </div>
                                      )}

                                      {(subEvent as any).shift_hours_slot && (
                                        <div className="flex items-center gap-0.5 text-amber-800 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 text-[9px] font-bold">
                                          <Zap className="w-2.5 h-2.5 text-amber-500 shrink-0 fill-amber-400" />
                                          <span>{(subEvent as any).shift_hours_slot}</span>
                                        </div>
                                      )}

                                      {subEvent.venue_name && (
                                        <a
                                          href={subEvent.venue_map_link || `https://maps.google.com/?q=${encodeURIComponent(subEvent.venue_name)}`}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="flex items-center gap-1 text-indigo-600 hover:text-indigo-800 font-semibold bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200"
                                        >
                                          <MapPin className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                                          <span className="truncate max-w-[120px]">{subEvent.venue_name}</span>
                                        </a>
                                      )}
                                    </div>

                                    {/* OPERATIONAL COMMENTS */}
                                    {subEvent.operational_notes && (
                                      <div className="bg-amber-50/90 border-l-2 border-amber-400 px-2 py-1 rounded-r-md text-[10px] text-amber-950 font-medium flex items-center gap-1.5">
                                        <FileText className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                                        <span className="truncate">{subEvent.operational_notes}</span>
                                      </div>
                                    )}

                                    {/* CREW PLACEMENTS */}
                                    <div className="pt-1.5 border-t border-slate-100">
                                      <span className="text-[8px] font-black text-slate-400 uppercase tracking-wider block mb-1">
                                        Crew Placements
                                      </span>
                                      <div className="flex items-start gap-2.5 flex-wrap">
                                        {assignments.map((assignment: any) => {
                                          const memberObj = assignment.fw_team_members || (assignment.assigned_member_id ? teamMembers.find(m => m.id === assignment.assigned_member_id || (Boolean((assignment as any).assigned_member_name) && m.name.toLowerCase() === String((assignment as any).assigned_member_name).toLowerCase())) : null);
                                          const rawName = memberObj?.name || (assignment as any).assigned_member_name || (assignment as any).member_name || '';
                                          const cleanName = rawName.replace(/\.\.\./g, '').trim();
                                          const isPlaceholderName = !memberObj && (cleanName.toLowerCase() === 'not fixed' || cleanName.toLowerCase().startsWith('not fixed') || cleanName.toLowerCase() === 'tbd' || cleanName.toLowerCase() === 'unassigned' || cleanName.toLowerCase() === 'pending' || cleanName.toLowerCase() === 'date not fixed');
                                          const isAssigned = Boolean((memberObj || assignment.assigned_member_id) && !isPlaceholderName);
                                          const role = assignment.required_role;
                                          const shortRole = getRoleAbbr(role, customCrewRoles);

                                          const isCurrentUserSlot = Boolean(
                                            (currentMember?.id && assignment.assigned_member_id === currentMember.id) ||
                                            (activeWorkspace?.memberId && assignment.assigned_member_id === activeWorkspace.memberId) ||
                                            availableWorkspaces.some(w => w.memberId && assignment.assigned_member_id === w.memberId) ||
                                            (userEmail && memberObj?.email && memberObj.email.toLowerCase() === userEmail.toLowerCase()) ||
                                            (userId && memberObj?.user_id === userId)
                                          );

                                          // Dynamic Per-Event RBAC Masking: omit non-self roles completely if OWN_ROLE_ONLY
                                          if (eventVisibility === 'OWN_ROLE_ONLY' && !isCurrentUserSlot) {
                                            return null;
                                          }

                                          const isFilterActive = checkIsFilterActive(unifiedFilters) || selectedRoleFilter !== 'All';
                                          const slotMatch = checkRoleSlotMatch(assignment, unifiedFilters);
                                          const isTargeted = slotMatch.isTargetedSlot;
                                          const isDimmed = isFilterActive && !isTargeted;

                                          return (
                                            <div
                                              key={assignment.id}
                                              className={`relative flex flex-col items-center transition-all duration-300 ${isDimmed ? 'opacity-35 grayscale contrast-75' : ''} ${
                                                isTargeted
                                                  ? 'rounded-lg ring-2 ring-amber-400/80 bg-amber-50/70 dark:bg-amber-950/30 p-1 shadow-sm shadow-amber-300/40'
                                                  : ''
                                              }`}
                                            >
                                              <div
                                                data-assignment-id={assignment.id}
                                                onClick={(e) => {
                                                  if (isTmReadOnly || eventVisibility === 'FULL_CREW') return;
                                                  const rect = e.currentTarget.getBoundingClientRect();
                                                  if (activeDropdownId === assignment.id) {
                                                     setActiveDropdownId(null);
                                                     setDropdownPos(null);
                                                   } else {
                                                     setActiveDropdownId(assignment.id);
                                                     setMemberSearchQuery('');
                                                     setDropdownPos(calculateDropdownPosition(rect));
                                                   }
                                                }}
                                                className={`flex flex-col items-center group select-none relative min-w-[50px] max-w-[76px] text-center ${
                                                  isTmReadOnly || eventVisibility === 'FULL_CREW' ? 'cursor-default' : 'cursor-pointer'
                                                }`}
                                                title={isAssigned ? `${cleanName} (${role})` : isTmReadOnly || eventVisibility === 'FULL_CREW' ? `Unassigned: ${role}` : `Unassigned: ${role}`}
                                              >
                                                {/* CIRCLE AVATAR */}
                                                {isAssigned ? (
                                                  <div className="relative mb-1 flex items-center justify-center">
                                                    <div className={`relative w-10 h-10 rounded-full border-2 p-0.5 flex items-center justify-center shrink-0 transition-all ${
                                                      isTargeted
                                                        ? 'border-amber-400 bg-amber-100/80 shadow-xs'
                                                        : 'border-emerald-500 bg-emerald-50 shadow-xs'
                                                    }`}>
                                                      {memberObj?.avatar_url ? (
                                                        <img
                                                          src={memberObj.avatar_url}
                                                          alt={cleanName}
                                                          className="w-full h-full rounded-full object-cover shrink-0"
                                                          onError={(e) => {
                                                            (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(cleanName)}`;
                                                          }}
                                                        />
                                                      ) : (
                                                        <div className={`w-full h-full rounded-full font-black text-[10px] flex items-center justify-center shrink-0 text-white ${
                                                          isTargeted
                                                            ? 'bg-gradient-to-br from-amber-500 to-amber-600'
                                                            : 'bg-gradient-to-br from-emerald-500 to-teal-600'
                                                        }`}>
                                                          {getInitials(cleanName || role)}
                                                        </div>
                                                      )}
                                                    </div>
                                                  </div>
                                                ) : (isTmReadOnly || eventVisibility === 'FULL_CREW') ? (
                                                  <div className={`w-10 h-10 rounded-full border font-bold mb-1 flex items-center justify-center shadow-2xs shrink-0 cursor-default ${
                                                    isTargeted
                                                      ? 'border-amber-400 bg-amber-100 text-amber-900'
                                                      : 'border-dashed border-slate-300 bg-slate-100/70 text-slate-400'
                                                  }`}>
                                                    <span className="text-xs font-black">-</span>
                                                  </div>
                                                ) : (
                                                  <div className={`w-10 h-10 rounded-full border border-dashed font-black mb-1 flex items-center justify-center shadow-2xs transition-colors cursor-pointer shrink-0 ${
                                                    isTargeted
                                                      ? 'border-amber-500 bg-amber-100/90 text-amber-700 group-hover:bg-amber-200/90'
                                                      : 'border-red-500 bg-red-50/90 text-red-600 group-hover:bg-red-100'
                                                  }`}>
                                                    <Plus className={`w-4 h-4 stroke-[3] ${isTargeted ? 'text-amber-700' : 'text-red-600'}`} />
                                                  </div>
                                                )}

                                                {/* Role Pill - STRICT SHORT FORM ONLY */}
                                                <span className={`text-[10px] font-black uppercase tracking-wider leading-tight block text-center ${
                                                  isTargeted ? 'text-amber-800 dark:text-amber-400 font-extrabold' : 'text-slate-500'
                                                }`}>
                                                  {shortRole}
                                                </span>

                                                {/* 2-LINE CENTERED CREW MEMBER NAME */}
                                                {isAssigned ? (
                                                  (() => {
                                                    const fullName = cleanName || memberObj?.name?.trim() || '';
                                                    const firstSpaceIndex = fullName.indexOf(' ');
                                                    const firstName = firstSpaceIndex !== -1 ? fullName.substring(0, firstSpaceIndex) : fullName;
                                                    const remainingName = firstSpaceIndex !== -1 ? fullName.substring(firstSpaceIndex + 1) : '';

                                                    return (
                                                      <div className="flex flex-col items-center justify-center leading-tight text-center max-w-[76px] px-0.5 mt-0.5">
                                                        <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                                                          {firstName}
                                                        </span>
                                                        {remainingName && (
                                                          <span className="text-[10px] font-medium text-neutral-600 dark:text-neutral-400 tracking-tight line-clamp-1">
                                                            {remainingName}
                                                          </span>
                                                        )}
                                                      </div>
                                                    );
                                                  })()
                                                ) : (
                                                  <span className="text-[10px] font-semibold text-slate-400 truncate max-w-[68px] text-center leading-none mt-0.5 block">
                                                    {isTmReadOnly || eventVisibility === 'FULL_CREW' ? 'Unassigned' : 'Assign'}
                                                  </span>
                                                )}
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* ─── TAB VIEW: OVERVIEW DASHBOARD STATS (3D ADVANCED ANALYTICS) ─── */}
        {activeTab === 'overview' && (
          <OperationsAnalyticsTab
            projects={projects}
            teamMembers={teamMembers}
            format12HourTime={format12HourTime}
            getGradientByProjectId={getGradientByProjectId}
            activeStudioId={activeWorkspace?.workspaceId || null}
            isAllStudios={activeWorkspace?.workspaceId === 'all' || workspaceId === 'all'}
          />
        )}

        {/* ─── TAB VIEW: LIST REGISTER (MONTH-WISE) ─── */}
        {activeTab === 'list' && (
          <MonthListView
            projects={filteredProjects}
            teamMembers={teamMembers}
            searchQuery={searchQuery}
            selectedRoleFilter={selectedRoleFilter}
            unifiedFilters={unifiedFilters}
            format12HourTime={format12HourTime}
            getGradientByProjectId={getGradientByProjectId}
            onAssignMember={handleAssignMember}
            onAddNewMember={(info) => {
              setActiveAssignmentForMember(info);
              setIsAddMemberOpen(true);
            }}
            onAddProject={isTmReadOnly ? undefined : (initialDate) => {
              setEditingProject(null);
              setInitialDateForModal(initialDate || '');
              setIsAddProjectOpen(true);
            }}
            onEditProject={isTmReadOnly ? undefined : (proj) => {
              setEditingProject(proj);
              setIsAddProjectOpen(true);
            }}
            onEditSubEvent={isTmReadOnly ? undefined : (subEvent, proj) => {
              setEditingProject(proj);
              setIsAddProjectOpen(true);
            }}
            onOpenHistory={canManageTeam ? (project, subEvent) => {
              setSelectedProjectForHistory(project);
              setSelectedSubEventForHistory(subEvent || null);
            } : undefined}
            isTmReadOnly={isTmReadOnly}
            isSelfRoleOnly={isSelfRoleOnly}
            currentMemberId={currentMember?.id || activeWorkspace?.memberId || null}
            currentMemberEmail={userEmail || null}
            studioPermissionsMap={studioPermissionsMap}
            activeStudioId={activeWorkspace?.workspaceId || null}
          />
        )}

        {/* ─── TAB VIEW: 3D PROFESSIONAL CALENDAR ─── */}
        {activeTab === 'calendar' && (
          <Professional3DCalendar
            projects={filteredProjects}
            teamMembers={teamMembers}
            searchQuery={searchQuery}
            selectedRoleFilter={selectedRoleFilter}
            unifiedFilters={unifiedFilters}
            format12HourTime={format12HourTime}
            getGradientByProjectId={getGradientByProjectId}
            onAssignMember={handleAssignMember}
            onAddNewMember={(info) => {
              setActiveAssignmentForMember(info);
              setIsAddMemberOpen(true);
            }}
            onAddProject={isTmReadOnly ? undefined : (initialDate) => {
              setEditingProject(null);
              setInitialDateForModal(initialDate || '');
              setIsAddProjectOpen(true);
            }}
            onEditProject={isTmReadOnly ? undefined : (proj) => {
              setEditingProject(proj);
              setIsAddProjectOpen(true);
            }}
            isTmReadOnly={isTmReadOnly}
            isSelfRoleOnly={isSelfRoleOnly}
            currentMemberId={currentMember?.id || activeWorkspace?.memberId || null}
            currentMemberEmail={userEmail || null}
            studioPermissionsMap={studioPermissionsMap}
            activeStudioId={activeWorkspace?.workspaceId || null}
          />
        )}

        {/* ─── TAB VIEW: TRASH RECOVERY & PERMANENT DELETE ─── */}
        


        {activeTab === 'trash' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base text-[#0B111E]">Soft-Archived Projects (Trash Buffer)</h3>
              <span className="px-3 py-1 bg-rose-50 text-rose-600 rounded-full text-xs font-bold border border-rose-200">
                {filteredProjects.length} Archived Project{filteredProjects.length === 1 ? '' : 's'}
              </span>
            </div>

            {filteredProjects.length === 0 ? (
              <div className="bg-white p-12 rounded-3xl border border-slate-200 text-center text-xs text-[#4F5E74] font-bold shadow-2xs">
                Trash buffer is clear. No archived projects found.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredProjects.map(p => (
                  <div key={p.id} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h4 className="font-extrabold text-sm text-[#0B111E]">{p.client_name}</h4>
                      <p className="text-xs text-[#4F5E74] font-semibold mt-0.5">
                        {p.fw_sub_events?.length || 0} Sub-Event(s) • Soft Archived
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => handleToggleArchiveProject(p.id, false)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-extrabold text-xs transition flex items-center gap-1.5 border border-emerald-200 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Restore
                      </button>

                      <button
                        onClick={() => setPermanentDeleteTarget(p)}
                        className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-600 font-extrabold text-xs transition flex items-center gap-1.5 border border-rose-200 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Permanent Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

      {/* ─── MOBILE STICKY BOTTOM FOOTER NAVIGATION BAR (FLOATING PILL STYLE) ─── */}
      <div 
        suppressHydrationWarning
        className="md:hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-sm"
      >
        <div className="bg-white/95 backdrop-blur-xl border border-slate-200/80 shadow-2xl shadow-slate-300/40 rounded-[2rem] px-2 py-2 flex items-center justify-around relative">
          
          {/* TAB 1: Cards */}
          <button
            type="button"
            onClick={() => setActiveTab('projects')}
            className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'projects' ? 'text-[#6C5CE7]' : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <Grid className="w-4 h-4" />
            <span className={`text-[10px] font-semibold transition-all ${
              activeTab === 'projects' ? 'text-[#6C5CE7] font-bold' : 'text-slate-500'
            }`}>Cards</span>
          </button>

          {/* TAB 2: Month */}
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'list' ? 'text-[#6C5CE7]' : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <List className="w-4 h-4" />
            <span className={`text-[10px] font-semibold transition-all ${
              activeTab === 'list' ? 'text-[#6C5CE7] font-bold' : 'text-slate-500'
            }`}>Month</span>
          </button>

          {/* CENTER FLOATING + CREATE PROJECT BUTTON */}
          {canManageTeam && (
            <div className="relative -mt-6 mx-0.5">
              <button
                type="button"
                onClick={() => { setEditingProject(null); setIsAddProjectOpen(true); }}
                className="w-12 h-12 rounded-full bg-[#6C5CE7] hover:bg-[#5b4cd1] text-white flex items-center justify-center shadow-xl shadow-[#6C5CE7]/40 border-3 border-white transition-all active:scale-95 cursor-pointer"
                title="Create New Project"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
          )}

          {/* TAB 3: Calendar */}
          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'calendar' ? 'text-[#6C5CE7]' : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <CalendarIcon className="w-4 h-4" />
            <span className={`text-[10px] font-semibold transition-all ${
              activeTab === 'calendar' ? 'text-[#6C5CE7] font-bold' : 'text-slate-500'
            }`}>Calendar</span>
          </button>

          {/* TAB 4: Overview */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-xl transition-all cursor-pointer ${
              activeTab === 'overview' ? 'text-[#6C5CE7]' : 'text-slate-400 hover:text-slate-600'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            <span className={`text-[10px] font-semibold transition-all ${
              activeTab === 'overview' ? 'text-[#6C5CE7] font-bold' : 'text-slate-500'
            }`}>Overview</span>
          </button>

        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────
          GLOBAL POPUP MODALS
         ───────────────────────────────────────────────────────────── */}
      
      {/* GLOBAL REACT PORTAL POPOVER FOR TEAM MEMBER ASSIGNMENT */}
      {activeDropdownId && dropdownPos && typeof window !== 'undefined' && (() => {
        const activeAssignment = projects
          .flatMap(p => p.fw_sub_events || [])
          .flatMap(se => resolveSubEventAssignments(se, teamMembers))
          .find(a => a.id === activeDropdownId);

        if (!activeAssignment) return null;
        const isAssigned = activeAssignment.assigned_member_id !== null;

        const currentSubEvent = projects
          .flatMap(p => p.fw_sub_events || [])
          .find(se => se.id === activeAssignment.sub_event_id);
        const currentSubEventAssignments = currentSubEvent
          ? resolveSubEventAssignments(currentSubEvent, teamMembers)
          : [];
        const otherSlotAssignedMemberMap = new Map<string, string>();
        currentSubEventAssignments.forEach(a => {
          if (a.id !== activeAssignment.id && a.assigned_member_id) {
            otherSlotAssignedMemberMap.set(a.assigned_member_id, a.required_role || 'Crew');
          }
        });

        return createPortal(
          <>
            <div 
              className="fixed inset-0 z-[99998]" 
              onClick={() => {
                setActiveDropdownId(null);
                setDropdownPos(null);
              }} 
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: dropdownPos.openAbove ? 4 : -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: dropdownPos.openAbove ? 4 : -4 }}
              transition={{ type: 'spring', damping: 20, stiffness: 350 }}
              style={{
                position: 'fixed',
                ...(dropdownPos.openAbove
                  ? { bottom: `${dropdownPos.bottom}px` }
                  : { top: `${dropdownPos.top}px` }),
                left: `${dropdownPos.left}px`,
                maxHeight: dropdownPos.maxHeight ? `${dropdownPos.maxHeight}px` : undefined,
                zIndex: 99999,
              }}
              className="w-64 bg-white border border-[#6C5CE7]/20 rounded-[18px] shadow-[0_25px_60px_rgba(0,0,0,0.35)] p-3 space-y-2 text-left select-none flex flex-col"
            >
              {/* SEARCH INPUT BAR */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search member or role..."
                  value={memberSearchQuery}
                  onChange={(e) => setMemberSearchQuery(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 pl-8 pr-3 py-1.5 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#6C5CE7]/30 text-slate-900 placeholder:text-slate-400"
                />
              </div>

              {/* TOP PINNED ACTION ROW */}
              <button
                type="button"
                onClick={() => {
                  setActiveDropdownId(null);
                  setDropdownPos(null);
                  setActiveAssignmentForMember({
                    assignmentId: activeAssignment.id,
                    role: activeAssignment.required_role,
                    subEventId: activeAssignment.sub_event_id || undefined,
                    projectId: activeAssignment.project_id || undefined,
                  });
                  setIsAddMemberOpen(true);
                }}
                className="w-full flex items-center justify-center gap-2 bg-[#F0EDFF] hover:bg-[#E5E0FF] text-[#6C5CE7] text-xs font-bold py-2 rounded-xl transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add New Team Member</span>
              </button>

              <div className="h-px bg-zinc-100 my-1" />

              {/* MEMBER SELECTION LIST */}
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1 flex-1 min-h-0">
                {/* UNASSIGN OPTION */}
                <button
                  type="button"
                  onClick={() => {
                    handleAssignMember(activeAssignment.id, null);
                    setActiveDropdownId(null);
                    setDropdownPos(null);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer border ${
                    !isAssigned
                      ? 'bg-rose-100 text-rose-700 border-rose-300 font-black'
                      : 'text-rose-600 bg-rose-50/70 hover:bg-rose-100 hover:text-rose-700 border-rose-200/60'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <X className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span>Unassign / Pending</span>
                  </span>
                  {!isAssigned && <Check className="w-3.5 h-3.5 text-rose-600" />}
                </button>

                {(() => {
                  const { inHouse, freelancers, vendors } = getGroupedTeamMembers(teamMembers);
                  const q = memberSearchQuery.trim().toLowerCase();
                  const filterMem = (m: any) => {
                    const cleanMName = m.name ? m.name.replace(/\.\.\./g, '').trim() : '';
                    if (!q) return true;
                    return (
                      cleanMName.toLowerCase().includes(q) ||
                      getMemberDisplayRole(m).toLowerCase().includes(q) ||
                      (m.primary_role && m.primary_role.toLowerCase().includes(q))
                    );
                  };

                  const inHouseFiltered = inHouse.filter(filterMem);
                  const freelancersFiltered = freelancers.filter(filterMem);
                  const partnersFiltered = vendors.filter(filterMem);

                  if (inHouseFiltered.length === 0 && freelancersFiltered.length === 0 && partnersFiltered.length === 0) {
                    return (
                      <div className="p-3 text-center text-xs text-slate-400 font-medium">
                        No matching team members found.
                      </div>
                    );
                  }

                  const renderInlineMemberRow = (m: any) => {
                    const isSelected = activeAssignment.assigned_member_id === m.id;
                    const cleanMName = m.name ? m.name.replace(/\.\.\./g, '').trim() : '';
                    const isRoleMatch = (m.primary_role || '').toLowerCase() === (activeAssignment.required_role || '').toLowerCase();
                    const alreadyAssignedRole = otherSlotAssignedMemberMap.get(m.id);
                    const isAlreadyAssignedElsewhere = Boolean(alreadyAssignedRole && !isSelected);
                    const isOwner = isOwnerMember(m);
                    const displayRole = getMemberDisplayRole(m);

                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          if (isAlreadyAssignedElsewhere) {
                            setDuplicateAssignmentConfirm({
                              assignmentId: activeAssignment.id,
                              memberId: m.id,
                              memberName: cleanMName,
                              existingRole: alreadyAssignedRole || 'Crew',
                              newRole: activeAssignment.required_role || 'Crew',
                            });
                            return;
                          }
                          handleAssignMember(activeAssignment.id, m.id);
                          setDropdownPos(null);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                          isAlreadyAssignedElsewhere
                            ? 'bg-amber-50/50 hover:bg-amber-100/70 text-slate-800 border border-amber-200/50'
                            : isSelected
                            ? 'bg-emerald-50 text-emerald-950 border border-emerald-300 shadow-2xs'
                            : 'text-[#0B111E] hover:bg-zinc-50'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {m.avatar_url ? (
                            // eslint-disable-next-next/no-img-element
                            <img 
                              src={m.avatar_url} 
                              alt={cleanMName} 
                              className={`w-6 h-6 rounded-full object-cover shrink-0 border border-white ${
                                isSelected ? 'ring-2 ring-emerald-500' : 'ring-1 ring-slate-200'
                              }`}
                            />
                          ) : (
                            <div className={`w-6 h-6 rounded-full text-white font-black text-[9px] flex items-center justify-center shrink-0 border border-white ${
                              isSelected ? 'bg-emerald-600 ring-2 ring-emerald-500' : 'bg-gradient-to-br from-indigo-500 to-purple-600 ring-1 ring-indigo-200'
                            }`}>
                              {getMemberInitials(cleanMName)}
                            </div>
                          )}
                          <div className="text-left leading-tight min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className={`block font-black text-xs truncate ${isSelected ? 'text-emerald-900' : isAlreadyAssignedElsewhere ? 'text-slate-800' : 'text-slate-900'}`}>
                                {cleanMName}
                              </span>
                              {isOwner && (
                                <span className="text-[8.5px] font-black bg-amber-100 text-amber-900 border border-amber-300 px-1 py-0.2 rounded shrink-0">
                                  👑 Owner
                                </span>
                              )}
                              {isSelected && (
                                <span className="px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300">
                                  ✓ Currently Assigned
                                </span>
                              )}
                              {isAlreadyAssignedElsewhere && (
                                <span className="px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300">
                                  ⚠️ Assigned ({getRoleAbbr(alreadyAssignedRole, customCrewRoles)})
                                </span>
                              )}
                            </div>
                            <span className={`text-[9.5px] font-semibold ${isSelected ? 'text-emerald-700' : isOwner ? 'text-amber-800 font-bold' : isRoleMatch ? 'text-indigo-600 font-bold' : 'text-slate-400'}`}>
                              {displayRole}
                            </span>
                          </div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-emerald-700 shrink-0 stroke-[3]" />}
                      </button>
                    );
                  };

                  return (
                    <div className="space-y-2">
                      {inHouseFiltered.length > 0 && (
                        <div className="space-y-1">
                          <div className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-amber-900 bg-amber-100/80 rounded-md flex items-center justify-between border border-amber-200/80">
                            <span>In-house Team Members</span>
                            <span className="text-[8px] bg-amber-200 text-amber-950 px-1 rounded-full font-black">
                              {inHouseFiltered.length}
                            </span>
                          </div>
                          {inHouseFiltered.map(renderInlineMemberRow)}
                        </div>
                      )}

                      {freelancersFiltered.length > 0 && (
                        <div className="space-y-1 pt-1">
                          <div className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-stone-700 bg-stone-100/90 rounded-md flex items-center justify-between border border-stone-200">
                            <span>Freelancers</span>
                            <span className="text-[8px] bg-stone-200 text-stone-900 px-1 rounded-full font-black">
                              {freelancersFiltered.length}
                            </span>
                          </div>
                          {freelancersFiltered.map(renderInlineMemberRow)}
                        </div>
                      )}

                      {partnersFiltered.length > 0 && (
                        <div className="space-y-1 pt-1">
                          <div className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-indigo-900 bg-indigo-50/90 rounded-md flex items-center justify-between border border-indigo-200/80">
                            <span>Partners</span>
                            <span className="text-[8px] bg-indigo-100 text-indigo-900 px-1 rounded-full font-black">
                              {partnersFiltered.length}
                            </span>
                          </div>
                          {partnersFiltered.map(renderInlineMemberRow)}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </motion.div>

            {/* DUPLICATE ASSIGNMENT CONFIRMATION MODAL */}
            {duplicateAssignmentConfirm && (
              <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150" onClick={(e) => e.stopPropagation()}>
                <div className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-slate-200 space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                      <AlertCircle className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-900">Reassign Crew Member</h3>
                      <p className="text-xs text-slate-600 mt-1">
                        <span className="font-bold text-slate-900">{duplicateAssignmentConfirm.memberName}</span> is currently assigned as <span className="font-bold text-amber-800">&quot;{duplicateAssignmentConfirm.existingRole}&quot;</span> in this event.
                      </p>
                      <p className="text-xs text-slate-600 mt-1">
                        Do you want to reassign them to <span className="font-bold text-indigo-700">&quot;{duplicateAssignmentConfirm.newRole}&quot;</span>?
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setDuplicateAssignmentConfirm(null)}
                      className="px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const target = duplicateAssignmentConfirm;
                        setDuplicateAssignmentConfirm(null);
                        setDropdownPos(null);
                        handleAssignMember(target.assignmentId, target.memberId);
                      }}
                      className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-600/20 transition cursor-pointer"
                    >
                      Reassign Member
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>,
          document.body
        );
      })()}

      {/* 1. Add / Edit Project Modal */}
      <AddProjectModal
        isOpen={isAddProjectOpen}
        onClose={() => {
          setIsAddProjectOpen(false);
          setEditingProject(null);
          setInitialDateForModal('');
        }}
        projectToEdit={editingProject}
        initialDate={initialDateForModal}
        onSave={handleSaveProject}
        onDeleteProject={(id) => handleToggleArchiveProject(id, true)}
      />

      {/* 2. Add New Team Member 3D Modal */}
      <AddTeamMemberModal
        isOpen={isAddMemberOpen}
        onClose={() => {
          setIsAddMemberOpen(false);
          setEditingMember(null);
          setActiveAssignmentForMember(null);
        }}
        memberToEdit={editingMember}
        initialRole={activeAssignmentForMember?.role || ''}
        onSave={handleSaveTeamMember}
      />

      {/* 3. Global Operations & Team Settings Modal */}
      <TeamSettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        eventTypes={eventTypesList}
        teamMembers={teamMembers}
        onUpdateEventTypes={async (newTypes) => {
          setEventTypesList(newTypes);
          const effectiveWsId = workspaceId || currentUserId;
          await saveAllWorkspaceEventTypes(effectiveWsId, newTypes);
        }}
        onUpdateTeamMembers={fetchAllData}
        onAddMemberClick={() => {
          setEditingMember(null);
          setActiveAssignmentForMember(null);
          setIsAddMemberOpen(true);
        }}
        onEditMember={(member) => {
          setEditingMember(member);
          setActiveAssignmentForMember(null);
          setIsAddMemberOpen(true);
        }}
        onDeleteMember={(id) => {
          const m = teamMembers.find(t => t.id === id);
          if (m) setMemberToDelete(m);
        }}
      />

      {/* 4. PERMANENT DELETE CONFIRMATION MODAL POPUP FOR TRASH BUFFER */}
      {permanentDeleteTarget && (
        <div className="fixed inset-0 z-[100005] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-md animate-in fade-in duration-150">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="bg-white rounded-3xl border border-slate-200 p-6 max-w-md w-full shadow-2xl space-y-4 text-center"
          >
            <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="space-y-1">
              <h3 className="text-lg font-extrabold text-[#0B111E]">Permanently Delete Project?</h3>
              <p className="text-xs font-semibold text-[#4F5E74]">
                Are you sure you want to permanently delete <span className="font-extrabold text-slate-900">&quot;{permanentDeleteTarget.client_name}&quot;</span>? This action <span className="text-rose-600 font-extrabold">CANNOT be undone</span> and will erase all sub-events and crew assignments.
              </p>
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setPermanentDeleteTarget(null)}
                className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handlePermanentDeleteProject(permanentDeleteTarget.id)}
                className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs transition shadow-md shadow-rose-500/20 cursor-pointer flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                Permanently Delete
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* 5. WhatsApp Roster Assignment Dispatcher Modal */}
      <WhatsAppAssignmentModal
        isOpen={whatsappModalData.isOpen}
        onClose={() => setWhatsappModalData(prev => ({ ...prev, isOpen: false }))}
        assignmentId={whatsappModalData.assignmentId}
        member={whatsappModalData.member}
        role={whatsappModalData.role}
        project={whatsappModalData.project}
        subEvent={whatsappModalData.subEvent}
        workspaceId={workspaceId || currentUserId}
        studioName={studioDisplayName || 'Filmify Weddings'}
        projectManagerName={(whatsappModalData.project as any)?.project_manager_name || 'Studio Manager'}
        previousMemberName={whatsappModalData.previousMemberName}
        previousRate={whatsappModalData.previousRate}
        onCommercialsSaved={(savedData) => {
          if (savedData) {
            setProjects(prevProjects =>
              prevProjects.map(proj => {
                if (savedData.projectId && proj.id !== savedData.projectId && proj.id !== whatsappModalData.project?.id) {
                  return proj;
                }
                return {
                  ...proj,
                  fw_sub_events: (proj.fw_sub_events || []).map(se => {
                    const targetSubEventId = whatsappModalData.subEvent?.id || savedData.subEventId;
                    if (targetSubEventId && se.id !== targetSubEventId) return se;

                    let matchedExisting = false;
                    const resolvedAssignObj = {
                      id: savedData.assignmentId || whatsappModalData.assignmentId,
                      project_id: proj.id,
                      sub_event_id: se.id,
                      required_role: savedData.role || whatsappModalData.role,
                      assigned_member_id: whatsappModalData.member?.id || (savedData.savedAssignment as any)?.assigned_member_id,
                      assigned_member_name: whatsappModalData.member?.name || (savedData.savedAssignment as any)?.assigned_member_name,
                      assigned_member_phone: whatsappModalData.member?.phone_number || (whatsappModalData.member as any)?.phone || (savedData.savedAssignment as any)?.assigned_member_phone,
                      fw_team_members: whatsappModalData.member || (savedData.savedAssignment as any)?.fw_team_members,
                      status: 'assigned',
                      agreed_amount: savedData.agreedAmount,
                      paid_amount: savedData.advancePaid,
                      advance_amount: savedData.advancePaid,
                      balance_amount: savedData.balanceDue,
                      payment_status: savedData.status || (savedData.balanceDue <= 0 && savedData.agreedAmount > 0 ? 'completed' : savedData.advancePaid > 0 ? 'partial' : 'pending'),
                      ...(savedData.savedAssignment ? { ...savedData.savedAssignment } : {}),
                    };

                    const updated = (se.fw_assignments || []).map(a => {
                      const isMatch =
                        (savedData.assignmentId && a.id === savedData.assignmentId) ||
                        (whatsappModalData.assignmentId && a.id === whatsappModalData.assignmentId) ||
                        (!matchedExisting && whatsappModalData.role && a.required_role?.toLowerCase() === whatsappModalData.role.toLowerCase() && (!a.assigned_member_id || a.assigned_member_id === resolvedAssignObj.assigned_member_id)) ||
                        (!matchedExisting && savedData.role && a.required_role?.toLowerCase() === savedData.role.toLowerCase() && (!a.assigned_member_id || a.assigned_member_id === resolvedAssignObj.assigned_member_id));

                      if (isMatch) {
                        matchedExisting = true;
                        return { ...a, ...resolvedAssignObj };
                      }
                      return a;
                    });
                    if (!matchedExisting) {
                      updated.push(resolvedAssignObj as any);
                    }
                    return { ...se, fw_assignments: updated };
                  })
                };
              })
            );
          }
          loadFinancialSummaries(teamMembers);
        }}
      />

      {/* 3D Tactile Financial Drawer */}
      <TeamMemberFinanceDrawer
        isOpen={isFinanceDrawerOpen}
        onClose={() => {
          setIsFinanceDrawerOpen(false);
          setSelectedFinanceMember(null);
          loadFinancialSummaries(teamMembers);
        }}
        workspaceId={workspaceId || currentUserId}
        member={selectedFinanceMember}
        initialSummary={selectedFinanceMember ? memberFinancials[selectedFinanceMember.id] : null}
        isReadOnly={!isOwner}
      />

      {/* 6. Unified Filter Drawer */}
      <TeamManagerFilterDrawer
        isOpen={isUnifiedFilterOpen}
        onClose={() => setIsUnifiedFilterOpen(false)}
        filters={unifiedFilters}
        onApplyFilters={(newFilters) => {
          setUnifiedFilters(newFilters);
          setIsUnifiedFilterOpen(false);
        }}
        onResetFilters={() => {
          setUnifiedFilters({
            monthYear: 'all',
            startDate: '',
            endDate: '',
            eventTypes: [],
            roles: [],
            assignmentStatus: 'all',
            assignmentStatuses: [],
            pmId: 'all',
            pmIds: [],
            studioId: 'all',
            memberId: 'all',
            memberIds: [],
          });
        }}
        availableEventTypes={eventTypesList}
        availableRoles={Array.from(new Set([
          'Lead Photographer', 'Candid Photographer', 'Traditional Photographer', 'Traditional Videographer',
          'Cinematographer', 'Drone Pilot', 'Assistant / Helper', 'Editor',
          ...customCrewRoles.map(r => r.name)
        ]))}
        assignedPms={assignedPms}
        studios={studioFilterOptions}
        teamMembers={teamMembers}
        projects={projects}
        isAllStudios={activeWorkspace?.workspaceId === 'all' || workspaceId === 'all'}
        isPartnerPortal={!isOwner}
        isOwner={isOwner}
        teamManagerAccess={tmAccess}
        totalFilteredCount={filteredProjects.length}
      />

      {/* 7. Luxury Red Delete Member Confirmation Warning Modal */}
      <DeleteMemberWarningModal
        isOpen={Boolean(memberToDelete)}
        onClose={() => setMemberToDelete(null)}
        onConfirm={async () => {
          if (!memberToDelete) return;
          setIsDeletingMember(true);
          try {
            const { data: { session } } = await supabase.auth.getSession();
            const effectiveWsId = workspaceId || currentUserId;
            if (session?.access_token && effectiveWsId) {
              await fetch(`/api/workspace/members?workspace_id=${effectiveWsId}&member_id=${memberToDelete.id}`, {
                method: 'DELETE',
                headers: { Authorization: `Bearer ${session.access_token}` },
              }).catch(() => {});
            }
            await supabase.from('fw_assignments').update({ assigned_member_id: null }).eq('assigned_member_id', memberToDelete.id);
            await supabase.from('workspace_team_member_rates').delete().eq('team_member_id', memberToDelete.id);
            await supabase.from('member_permissions').delete().eq('member_id', memberToDelete.id);
            await supabase.from('fw_team_members').delete().eq('id', memberToDelete.id);
            await supabase.from('workspace_members').delete().eq('id', memberToDelete.id);
            setMemberToDelete(null);
            fetchAllData();
          } catch (err) {
            console.error('[TeamManager] Delete member error:', err);
          } finally {
            setIsDeletingMember(false);
          }
        }}
        member={memberToDelete ? {
          id: memberToDelete.id,
          name: memberToDelete.name,
          primary_role: memberToDelete.primary_role,
          email: memberToDelete.email,
          phone: memberToDelete.phone_number ? `${memberToDelete.country_code || '+91'} ${memberToDelete.phone_number}` : undefined,
          avatar_url: memberToDelete.avatar_url || undefined,
        } : null}
        isDeleting={isDeletingMember}
      />

      {/* 8. Luxury 3D Project History Drawer Modal */}
      {selectedProjectForHistory && (
        <ProjectHistoryModal
          isOpen={Boolean(selectedProjectForHistory)}
          onClose={() => {
            setSelectedProjectForHistory(null);
            setSelectedSubEventForHistory(null);
          }}
          project={selectedProjectForHistory}
          subEvent={selectedSubEventForHistory}
        />
      )}

      {/* 9. Workspace-wide Team Manager All History Modal */}
      <TeamManagerAllHistoryModal
        isOpen={isAllHistoryOpen}
        onClose={() => setIsAllHistoryOpen(false)}
        projects={projects}
        teamMembers={teamMembers}
        workspaceId={workspaceId || currentUserId}
        onOpenCrewModal={({ member, role, project, subEvent, previousRate }) => {
          setWhatsappModalData({
            isOpen: true,
            member,
            role,
            project,
            subEvent,
            previousRate,
          });
        }}
      />
    </div>
  );
}