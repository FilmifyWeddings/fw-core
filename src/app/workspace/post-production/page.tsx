'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Film, Filter, Search, RefreshCw, User, Layers, CheckCircle2, 
  Clock, AlertTriangle, RotateCcw, Trash2, Lock, ShieldAlert, X, Calendar, Bell
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useWorkspace } from '@/lib/context/BhamstraContext';
import StudioCoreLiquidLoader from '@/components/ui/StudioCoreLiquidLoader';
import PostProductionCard, { PostProductionProjectData } from './components/PostProductionCard';
import PostProductionFilterModal, { PostProductionFilters } from './components/PostProductionFilterModal';
import DeliverableCommentDrawer from './components/DeliverableCommentDrawer';
import PostProductionOverdueModal, { OverdueDeliverableItem } from './components/PostProductionOverdueModal';
import PostProductionRemindersModal, { PostProductionReminderItem } from './components/PostProductionRemindersModal';
import { PostProductionDeliverable } from './components/DeliverableCategorySection';
import {
  autoSyncClientDeliverables,
  persistDeliverablesDecoupled,
  isDemoDeliverables,
  findClientFinalQuotation,
  cleanDeliverableTitle,
  mergeDeliverablesNonDestructive,
} from '@/lib/services/postProductionSyncService';
import { Searchable3DCreamSelectOption } from '@/components/ui/Searchable3DCreamSelect';
import { fetchWorkspaceEventTypes } from '@/lib/workspace-settings';
import { getGroupedTeamMembers } from '@/lib/team-helpers';
import {
  fetchPostProductionSettings,
  getCachedPostProductionSettings,
  normalizePreset,
  normalizeStatusGroup,
  PostProductionSettingsData,
} from '@/lib/post-production-settings';

export interface PostProductionTeamMember {
  id: string;
  name: string;
  role?: string;
  primary_role?: string;
  isInHouse?: boolean;
  hasPMAccess?: boolean;
  user_id?: string;
  email?: string;
  phone?: string;
  primary_type?: string;
  member_types?: string[];
  type?: string;
  avatar_url?: string;
}

// Module-level in-memory cache for instant 0ms transitions
let memCachedPostProdProjects: PostProductionProjectData[] = [];
let memCachedPostProdTeamMembers: PostProductionTeamMember[] = [];
let memCachedPostProdClients: any[] = [];
let memCachedPostProdQuotations: any[] = [];

export default function PostProductionPage() {
  const { workspaceId, userName, userRole, isOwner, permissions, userId, activeWorkspace } = useWorkspace();

  const ppAccess = isOwner ? 'ALL_MANAGE' : (permissions?.post_production_access || 'ASSIGNED_VIEW');
  const canManagePostProduction = isOwner || ppAccess === 'ALL_MANAGE' || ppAccess === 'FULL_ACCESS';
  const isAllView = !isOwner && ppAccess === 'ALL_VIEW';
  const isAssignedView = !isOwner && (ppAccess === 'ASSIGNED_VIEW' || ppAccess === 'ASSIGNED_ONLY');
  const isAssignedEdit = !isOwner && ppAccess === 'ASSIGNED_EDIT';
  const isAssignedOnly = isAssignedView || isAssignedEdit;
  const isReadOnly = !isOwner && (isAllView || isAssignedView);

  const [projects, setProjects] = useState<PostProductionProjectData[]>(() => {
    if (memCachedPostProdProjects.length > 0) return memCachedPostProdProjects;
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('sc_cached_pp_projects');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            memCachedPostProdProjects = parsed;
            return parsed;
          }
        }
      } catch (_) {}
    }
    return [];
  });
  const [clients, setClients] = useState<any[]>([]);
  const [quotations, setQuotations] = useState<any[]>([]);
  const [teamMembers, setTeamMembers] = useState<PostProductionTeamMember[]>(() => memCachedPostProdTeamMembers);
  const [eventTypes, setEventTypes] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(() => memCachedPostProdProjects.length === 0);
  const [mounted, setMounted] = useState(false);
  const [postProdTab, setPostProdTab] = useState<'active' | 'upcoming' | 'trash'>('active');
  const [searchQuery, setSearchQuery] = useState('');

  // Expanded & highlighted cards
  const [expandedCards, setExpandedCards] = useState<Set<string>>(new Set());
  const [highlightedCardId, setHighlightedCardId] = useState<string | null>(null);

  // Overdue Center Modal State
  const [isOverdueModalOpen, setIsOverdueModalOpen] = useState(false);
  const [isRemindersModalOpen, setIsRemindersModalOpen] = useState(false);

  // Filter Drawer / Modal State
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [ppSettings, setPpSettings] = useState<PostProductionSettingsData>(() =>
    getCachedPostProductionSettings(workspaceId || undefined)
  );
  const [filters, setFilters] = useState<PostProductionFilters>({
    pm: 'all',
    status: 'all',
    deliverable: 'all',
    deadlineFilter: 'all',
    dateScopeMode: 'all',
    dateScopeYear: new Date().getFullYear(),
    dateScopeMonth: 'All',
    dateScopeStartDate: '',
    dateScopeEndDate: '',
  });


  // Active Comment / Activity Drawer state
  const [activeDrawerDeliverable, setActiveDrawerDeliverable] = useState<PostProductionDeliverable | null>(null);
  const [activeDrawerProject, setActiveDrawerProject] = useState<PostProductionProjectData | null>(null);
  const [drawerInitialTab, setDrawerInitialTab] = useState<'comments' | 'links'>('comments');

  // Safety: If user has assigned-only access, they must never see or stay on the Trash tab
  useEffect(() => {
    if (isAssignedOnly && postProdTab === 'trash') {
      setPostProdTab('active');
    }
  }, [isAssignedOnly, postProdTab]);

  const effectiveMemberId = useMemo(() => {
    if (activeWorkspace?.memberId) return activeWorkspace.memberId;
    const match = teamMembers.find(m => 
      (userId && (m.user_id === userId || m.id === userId)) ||
      (userName && m.name && m.name.toLowerCase().trim() === userName.toLowerCase().trim())
    );
    return match?.id || userId || undefined;
  }, [activeWorkspace?.memberId, teamMembers, userId, userName]);

  const isMountedRef = useRef(true);
  const fetchInFlightRef = useRef(false);
  const projectsCountRef = useRef(projects.length);

  useEffect(() => {
    projectsCountRef.current = projects.length;
  }, [projects.length]);

  useEffect(() => {
    setMounted(true);
    isMountedRef.current = true;
    const readBestCachedCards = (): PostProductionProjectData[] => {
      if (memCachedPostProdProjects.length > 0) return memCachedPostProdProjects;
      if (typeof window === 'undefined') return [];
      const keysToCheck = [
        workspaceId ? `sc_cached_pp_projects_${workspaceId}` : '',
        'sc_cached_pp_projects',
      ].filter(Boolean);
      for (const k of keysToCheck) {
        try {
          const stored = localStorage.getItem(k);
          if (!stored) continue;
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed.map(p => {
              if (Array.isArray(p.deliverables) && p.deliverables.length > 0) {
                const seenKeys = new Set<string>();
                const uniqueDelivs: any[] = [];
                for (const d of p.deliverables) {
                  const key = `${(d.segment || 'Wedding').toLowerCase()}_${(d.category || 'Photos').toLowerCase()}_${cleanDeliverableTitle(d.title || d.name || '').toLowerCase()}`;
                  if (!seenKeys.has(key)) {
                    seenKeys.add(key);
                    uniqueDelivs.push(d);
                  }
                }
                return { ...p, deliverables: uniqueDelivs };
              }
              return p;
            });
          }
        } catch (_) {}
      }
      return [];
    };

    const cached = readBestCachedCards();
    if (cached.length > 0) {
      memCachedPostProdProjects = cached;
      setProjects(cached);
      setLoading(false);
      setExpandedCards(prev => (prev.size > 0 ? prev : new Set([cached[0].id])));
    }
    if (memCachedPostProdTeamMembers.length > 0) {
      setTeamMembers(memCachedPostProdTeamMembers);
    }
    fetchPostProductionData({ silent: cached.length > 0 });

    const refreshSettingsOnly = () => {
      fetchPostProductionSettings(workspaceId || undefined, true)
        .then((s) => setPpSettings(s))
        .catch(() => {});
    };
    refreshSettingsOnly();

    // Never wipe cached cards or clear localStorage when refreshing in background!
    const handleSilentProjectRefresh = () => {
      fetchPostProductionData({ silent: true, forceFresh: true });
    };
    window.addEventListener('post_production_settings_updated', refreshSettingsOnly);
    window.addEventListener('quotation_finalized', handleSilentProjectRefresh);
    window.addEventListener('post_production_updated', handleSilentProjectRefresh);
    window.addEventListener('client_created', handleSilentProjectRefresh);
    window.addEventListener('client_updated', handleSilentProjectRefresh);
    window.addEventListener('team_events_updated', handleSilentProjectRefresh);
    window.addEventListener('project_created', handleSilentProjectRefresh);
    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === 'post_production_updated' || e.key === 'sc_booking_sync_event' || e.key === 'client_created') {
        handleSilentProjectRefresh();
      }
    };
    window.addEventListener('storage', handleStorageEvent);
    return () => {
      isMountedRef.current = false;
      window.removeEventListener('post_production_settings_updated', refreshSettingsOnly);
      window.removeEventListener('quotation_finalized', handleSilentProjectRefresh);
      window.removeEventListener('post_production_updated', handleSilentProjectRefresh);
      window.removeEventListener('client_created', handleSilentProjectRefresh);
      window.removeEventListener('client_updated', handleSilentProjectRefresh);
      window.removeEventListener('team_events_updated', handleSilentProjectRefresh);
      window.removeEventListener('project_created', handleSilentProjectRefresh);
      window.removeEventListener('storage', handleStorageEvent);
    };
  }, []);

  useEffect(() => {
    if (workspaceId) {
      if (typeof window !== 'undefined') {
        const wsCache = localStorage.getItem(`sc_cached_pp_projects_${workspaceId}`);
        if (wsCache) {
          try {
            const parsed = JSON.parse(wsCache);
            if (Array.isArray(parsed) && parsed.length > 0) {
              memCachedPostProdProjects = parsed;
              setProjects(parsed);
              setLoading(false);
            }
          } catch (_) {}
        }
      }
      fetchPostProductionData({ silent: memCachedPostProdProjects.length > 0 });
    }
  }, [workspaceId]);

  const fetchPostProductionData = async (opts?: { silent?: boolean; forceFresh?: boolean }) => {
    if (fetchInFlightRef.current && !opts?.forceFresh) return;
    fetchInFlightRef.current = true;
    const hasExistingCards = memCachedPostProdProjects.length > 0 || projectsCountRef.current > 0;
    if (!hasExistingCards && !opts?.silent) {
      setLoading(true);
    }
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const effectiveWsId = workspaceId || session?.user?.id || 'ws_demo';

      if (effectiveWsId === 'ws_demo' && hasExistingCards) {
        setLoading(false);
        return;
      }

      if (!isOwner && ppAccess === 'NONE') {
        setProjects([]);
        setLoading(false);
        return;
      }

      // 1. Launch backend API fetch + workspace members & event types IN PARALLEL for instant millisecond load
      const members: PostProductionTeamMember[] = [];
      const token = session?.access_token;

      const wsMembersPromise = fetch(`/api/workspace/members?workspace_id=${effectiveWsId}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }).then(r => r.json()).catch(() => ({}));
      const evTypesPromise = fetchWorkspaceEventTypes(effectiveWsId).catch(() => []);
      const freshParam = opts?.forceFresh ? '&fresh=1' : '';
      const apiPromise = fetch(`/api/workspace/post-production?workspace_id=${effectiveWsId}${freshParam}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }).then(async (r) => {
        if (!r.ok) return null;
        const json = await r.json().catch(() => null);
        return json?.success ? json : null;
      }).catch(() => null);

      let [apiData, jsonMembers, evTypes] = await Promise.all([apiPromise, wsMembersPromise, evTypesPromise]);

      let fwRes: any, qRes: any, qDocRes: any, clientRes: any, leadsRes: any, fwProjectsRes: any, pppRes: any, ppDelivRes: any, configRes: any;

      if (apiData) {
        // Hydrate straight from server API without redundant heavy queries / 57014 statement timeouts
        fwRes = { data: apiData.teamMembers || [] };
        qRes = { data: apiData.quotations || [] };
        qDocRes = { data: apiData.quotationDocs || [] };
        clientRes = { data: apiData.clients || [] };
        leadsRes = { data: apiData.leads || [] };
        fwProjectsRes = { data: apiData.fwProjects || [] };
        pppRes = { data: apiData.postProductionProjects || apiData.pppData || [] };
        ppDelivRes = { data: apiData.deliverables || [] };
        configRes = { data: apiData.configs || [] };
      } else {
        // Direct lightweight fallback only when server API unavailable (NEVER select('*') on quotations!)
        let fwQuery = supabase.from('fw_team_members').select('id, name, primary_role, primary_type, member_types, phone_number, email, avatar_url, user_id');
        if (effectiveWsId && effectiveWsId !== 'ws_demo') fwQuery = fwQuery.eq('user_id', effectiveWsId);

        let qQuery = supabase.from('quotations').select('id, quotation_number, title, total_amount, status, is_final, client_id, client_name').order('created_at', { ascending: false });
        if (effectiveWsId && effectiveWsId !== 'ws_demo') qQuery = qQuery.or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`);

        let qDocQuery = supabase
          .from('quotation_documents')
          .select('id, template_id, lead_id, version, lead_version, created_at, updated_at')
          .order('created_at', { ascending: false });
        if (effectiveWsId && effectiveWsId !== 'ws_demo') qDocQuery = qDocQuery.or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`);

        let clientQuery = supabase.from('workspace_clients').select('*').order('created_at', { ascending: false });
        if (effectiveWsId && effectiveWsId !== 'ws_demo') clientQuery = clientQuery.or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`);

        let leadsQuery = supabase.from('leads').select('id, name, client_name, couple_names, phone, email, event_date, event_type, status, notes, raw_payload, final_quotation_id, client_id, workspace_id').or('final_quotation_id.not.is.null,status.in.(booked,accepted,closed,converted)').order('created_at', { ascending: false });
        if (effectiveWsId && effectiveWsId !== 'ws_demo') leadsQuery = leadsQuery.eq('workspace_id', effectiveWsId);

        let fwProjectsQuery = supabase.from('fw_projects').select('id, client_id, client_name, project_manager_id, project_manager_name, main_date, status, user_id').order('created_at', { ascending: false });
        if (effectiveWsId && effectiveWsId !== 'ws_demo') fwProjectsQuery = fwProjectsQuery.eq('user_id', effectiveWsId);

        let pppQuery = supabase.from('post_production_projects').select('*');
        if (effectiveWsId && effectiveWsId !== 'ws_demo') pppQuery = pppQuery.or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`);

        let ppDelivQuery = supabase.from('post_production_deliverables').select('*');
        if (effectiveWsId && effectiveWsId !== 'ws_demo') ppDelivQuery = ppDelivQuery.or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`);

        let configQuery = supabase.from('post_production_project_config').select('*');
        if (effectiveWsId && effectiveWsId !== 'ws_demo') configQuery = configQuery.eq('workspace_id', effectiveWsId);

        [fwRes, jsonMembers, evTypes, qRes, qDocRes, clientRes, leadsRes, fwProjectsRes, pppRes, ppDelivRes, configRes] = await Promise.all([
          fwQuery, wsMembersPromise, evTypesPromise, qQuery, qDocQuery, clientQuery, leadsQuery, fwProjectsQuery, pppQuery, ppDelivQuery, configQuery,
        ]);
      }

      // Process Team Members
      const fwData = fwRes?.data;
      if (fwData && fwData.length > 0) {
        fwData.forEach((f: any) => {
          const cleanName = f.name?.trim();
          if (cleanName) {
            const normName = cleanName.toLowerCase();
            const isPartnerOrVendor = (
              f.primary_type?.toLowerCase() === 'partner' || 
              f.primary_type?.toLowerCase() === 'vendor' || 
              f.primary_type?.toLowerCase() === 'lab' ||
              (Array.isArray(f.member_types) && f.member_types.some((t: any) => ['PARTNER', 'VENDOR', 'LAB'].includes(String(t).toUpperCase()))) ||
              /vendor|partner|lab|printing|press/i.test(f.primary_role || f.role || '')
            );
            const isInHouse = !isPartnerOrVendor && (
              f.primary_type?.toLowerCase() === 'in-house' || 
              f.primary_type?.toLowerCase() === 'in_house' || 
              (Array.isArray(f.member_types) && f.member_types.some((t: any) => String(t).toUpperCase().includes('HOUSE')))
            );
            const roleStr = f.primary_role || f.role || '';
            const hasPMAccess = (
              isInHouse ||
              /manager|lead|head|director|owner|producer|supervisor/i.test(roleStr)
            );

            // Deduplicate: Check existing by normalized name, email, or id
            const existingIdx = members.findIndex(existing => 
              existing.id === f.id ||
              (existing.email && f.email && existing.email.toLowerCase() === f.email.toLowerCase()) ||
              existing.name.toLowerCase() === normName ||
              (normName.startsWith('sushant') && existing.name.toLowerCase().startsWith('sushant'))
            );

            if (existingIdx === -1) {
              members.push({
                id: f.id,
                name: cleanName,
                role: f.primary_role || f.role,
                primary_role: f.primary_role || f.role,
                isInHouse,
                primary_type: f.primary_type || (isPartnerOrVendor ? 'PARTNER' : (isInHouse ? 'IN_HOUSE' : 'FREELANCER')),
                member_types: f.member_types || (isPartnerOrVendor ? ['PARTNER'] : (isInHouse ? ['IN_HOUSE'] : ['FREELANCER'])),
                type: f.type || f.primary_type,
                hasPMAccess,
                email: f.email || undefined,
                phone: f.phone || f.phone_number || undefined,
                avatar_url: f.avatar_url || undefined,
              });
            } else {
              // Update with better role / in-house status
              if (isInHouse) members[existingIdx].isInHouse = true;
              if (hasPMAccess) members[existingIdx].hasPMAccess = true;
              if (f.primary_type) members[existingIdx].primary_type = f.primary_type;
              if (f.member_types) members[existingIdx].member_types = f.member_types;
            }
          }
        });
      }

      if (jsonMembers?.success && Array.isArray(jsonMembers.members)) {
        jsonMembers.members.forEach((m: any) => {
          const cleanName = m.name?.trim();
          if (cleanName) {
            const normName = cleanName.toLowerCase();
            const isPartnerOrVendor = (
              m.primary_type?.toLowerCase() === 'partner' || 
              m.primary_type?.toLowerCase() === 'vendor' || 
              m.primary_type?.toLowerCase() === 'lab' ||
              m.member_type?.toLowerCase() === 'partner' ||
              m.member_type?.toLowerCase() === 'vendor' ||
              (Array.isArray(m.member_types) && m.member_types.some((t: any) => ['PARTNER', 'VENDOR', 'LAB'].includes(String(t).toUpperCase()))) ||
              /vendor|partner|lab|printing|press/i.test(m.role || '')
            );
            const isInHouse = !isPartnerOrVendor && (
              m.isInHouse === true ||
              m.primary_type?.toLowerCase() === 'in-house' || 
              m.primary_type?.toLowerCase() === 'in_house' || 
              (Array.isArray(m.member_types) && m.member_types.some((t: any) => String(t).toUpperCase().includes('HOUSE'))) ||
              m.member_type?.toLowerCase() === 'in-house' ||
              m.member_type?.toLowerCase() === 'in_house'
            );
            const isLead = /owner|admin|manager|lead/i.test(m.role || '');
            const hasPMAccess = isInHouse || isLead;

            const existingIdx = members.findIndex(existing => 
              existing.id === (m.id || m.user_id) ||
              (existing.email && m.email && existing.email.toLowerCase() === m.email.toLowerCase()) ||
              existing.name.toLowerCase() === normName ||
              (normName.startsWith('sushant') && existing.name.toLowerCase().startsWith('sushant'))
            );

            if (existingIdx === -1) {
              members.push({
                id: m.id || m.user_id,
                name: cleanName,
                role: m.role || (isLead ? 'Studio Manager' : 'Member'),
                primary_role: m.primary_role || m.role,
                isInHouse,
                primary_type: m.primary_type || (isPartnerOrVendor ? 'PARTNER' : (isInHouse ? 'IN_HOUSE' : (m.member_type || 'FREELANCER'))),
                member_types: m.member_types || (isPartnerOrVendor ? ['PARTNER'] : (isInHouse ? ['IN_HOUSE'] : ['FREELANCER'])),
                type: m.type || m.primary_type,
                hasPMAccess,
                email: m.email || undefined,
                phone: m.phone || m.phone_number || undefined,
                avatar_url: m.avatar_url || undefined,
              });
            } else {
              if (isInHouse) members[existingIdx].isInHouse = true;
              if (hasPMAccess) members[existingIdx].hasPMAccess = true;
              if (m.primary_type) members[existingIdx].primary_type = m.primary_type;
              if (m.member_types) members[existingIdx].member_types = m.member_types;
            }
          }
        });
      }

      // Studio Owner Resolution:
      // 1st Priority: Official Studio Brand Name + Studio Logo
      // 2nd Priority: Owner Manager Full Name + Personal Owner Photo
      // NEVER expose raw email prefix when brand name or full name is present!
      const ownerBrand = apiData?.ownerBrandInfo;
      const localStudioName =
        typeof window !== 'undefined'
          ? (localStorage.getItem('sc_studio_name') || localStorage.getItem('fw_studio_name') || '').trim()
          : '';
      const localLogo =
        typeof window !== 'undefined' ? (localStorage.getItem('sc_logo_url') || '').trim() : '';
      const localUserFullName =
        typeof window !== 'undefined' ? (localStorage.getItem('sc_user_name') || '').trim() : '';
      const localAvatar =
        typeof window !== 'undefined' ? (localStorage.getItem('sc_avatar_url') || '').trim() : '';

      const studioBrandName = (
        ownerBrand?.studioBrandName ||
        activeWorkspace?.studioName ||
        localStudioName ||
        ''
      ).trim();
      const officialLogo = (
        ownerBrand?.officialStudioLogo ||
        localLogo ||
        ''
      ).trim();
      const ownerPersonalFullName = (
        ownerBrand?.ownerFullName ||
        session?.user?.user_metadata?.full_name ||
        localUserFullName ||
        ''
      ).trim();
      const ownerPersonalAvatar = (
        ownerBrand?.ownerPersonalPhoto ||
        activeWorkspace?.avatarUrl ||
        localAvatar ||
        ''
      ).trim();

      const ownerName =
        (studioBrandName && !['my studio', 'studio'].includes(studioBrandName.toLowerCase())
          ? studioBrandName
          : '') ||
        ownerPersonalFullName ||
        'Studio Owner';
      const ownerAvatar = officialLogo || ownerPersonalAvatar || undefined;
      const ownerEmail = (ownerBrand?.email || session?.user?.email || '').toLowerCase();

      const existingOwnerIdx = members.findIndex(m =>
        m.id === effectiveWsId ||
        m.id === ownerBrand?.id ||
        String(m.primary_role || '').toLowerCase().includes('owner') ||
        String(m.role || '').toLowerCase().includes('owner') ||
        (ownerEmail && m.email && m.email.toLowerCase() === ownerEmail) ||
        m.name.toLowerCase() === ownerName.toLowerCase() ||
        (ownerPersonalFullName && m.name.toLowerCase() === ownerPersonalFullName.toLowerCase())
      );

      if (existingOwnerIdx === -1) {
        members.unshift({
          id: ownerBrand?.id || effectiveWsId,
          user_id: effectiveWsId,
          name: ownerName,
          role: 'Owner',
          primary_role: 'Owner',
          primary_type: 'IN_HOUSE',
          member_types: ['IN_HOUSE'],
          isInHouse: true,
          hasPMAccess: true,
          email: ownerEmail || undefined,
          avatar_url: ownerAvatar,
        });
      } else {
        members[existingOwnerIdx] = {
          ...members[existingOwnerIdx],
          name: ownerName,
          role: 'Owner',
          primary_role: 'Owner',
          isInHouse: true,
          hasPMAccess: true,
          avatar_url: ownerAvatar || members[existingOwnerIdx].avatar_url,
        };
      }
      setTeamMembers(members);
      memCachedPostProdTeamMembers = members;

      // Process Event Types
      if (evTypes && evTypes.length > 0) {
        setEventTypes(evTypes);
      }

      // Process Quotations
      const qData = qRes?.data || [];
      const qDocData = qDocRes?.data || [];
      const mergedMap = new Map<string, any>();
      qData.forEach((q: any) => {
        if (q.id) mergedMap.set(q.id, q);
        if (q.quotation_number) mergedMap.set(q.quotation_number, q);
      });
      qDocData.forEach((qd: any) => {
        const key = qd.template_id || qd.id;
        if (mergedMap.has(key)) {
          mergedMap.set(key, { ...mergedMap.get(key), ...qd });
        } else {
          mergedMap.set(key, qd);
        }
      });
      const qList = Array.from(mergedMap.values());
      setQuotations(qList);

      // Process Clients & Leads (with API data enrichment to bypass member RLS restrictions)
      const clientList: any[] = (apiData?.clients && apiData.clients.length > 0)
        ? [...apiData.clients]
        : (clientRes?.data ? [...clientRes.data] : []);
      const leadsData = (apiData?.leads && apiData.leads.length > 0) ? apiData.leads : leadsRes?.data;
      if (leadsData) {
        for (const lead of leadsData) {
          const coupleName = lead.raw_payload?.couple_name || (lead as any).couple_names || lead.client_name || lead.name || 'Untitled Client';
          const matchedClient = clientList.find(
            c => {
              const cleanLeadName = coupleName.toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
              const cleanCName = (c.name || '').toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
              return (
                c.id === lead.id || 
                c.lead_id === lead.id || 
                (lead.client_id && (c.id === lead.client_id || c.lead_id === lead.client_id)) ||
                (c.lead_id && lead.client_id && c.lead_id === lead.client_id) ||
                (cleanCName && cleanLeadName && cleanCName === cleanLeadName)
              );
            }
          );
          if (matchedClient) {
            if (lead.final_quotation_id) {
              matchedClient.final_quotation_id = lead.final_quotation_id;
            }
            if (!matchedClient.lead_id) {
              matchedClient.lead_id = lead.id;
            }
          } else {
            clientList.push({
              id: lead.id,
              lead_id: lead.id,
              name: coupleName,
              phone: lead.phone,
              email: lead.email,
              event_date: lead.event_date || lead.raw_payload?.event_date || null,
              event_type: lead.event_type || lead.raw_payload?.event_type || 'Wedding',
              status: lead.status || 'booked',
              created_at: lead.created_at,
              notes: lead.notes,
              raw_payload: lead.raw_payload,
              final_quotation_id: lead.final_quotation_id
            });
          }
        }
      }
      setClients(clientList);

      // FW Projects & Deliverables (with API data enrichment)
      const fwProjects = (apiData?.fwProjects && apiData.fwProjects.length > 0) ? apiData.fwProjects : fwProjectsRes?.data;
      const pppData = (apiData?.postProductionProjects && apiData.postProductionProjects.length > 0) ? apiData.postProductionProjects : pppRes?.data;
      const ppDeliverables = (apiData?.deliverables && apiData.deliverables.length > 0) ? apiData.deliverables : ppDelivRes?.data;
      const configData = (apiData?.configs && apiData.configs.length > 0) ? apiData.configs : configRes?.data;

      const configByProjectId = new Map<string, any>();
      if (configData) {
        configData.forEach((c: any) => configByProjectId.set(c.project_id, c));
      }

      const delivsByProjectId = new Map<string, any[]>();
      if (ppDeliverables) {
        ppDeliverables.forEach((d: any) => {
          const list = delivsByProjectId.get(d.project_id) || [];
          list.push(d);
          delivsByProjectId.set(d.project_id, list);
        });
      }

      const pppMap = new Map<string, any>();
      if (pppData) {
        pppData.forEach((p: any) => {
          if (p.client_id) pppMap.set(p.client_id, p);
          if (p.id) pppMap.set(p.id, p);
        });
      }

      // Finance records lookup by client_id for authoritative Salesperson (`handled_by`)
      const financeByClientId = new Map<string, any>();
      if (Array.isArray(apiData?.financeRecords)) {
        apiData.financeRecords.forEach((fr: any) => {
          if (fr?.client_id && fr?.handled_by) {
            financeByClientId.set(fr.client_id, fr);
          }
        });
      }

      const leadByIdMap = new Map<string, any>();
      if (Array.isArray(leadsData)) {
        leadsData.forEach((l: any) => {
          if (l?.id) leadByIdMap.set(l.id, l);
          if (l?.client_id) leadByIdMap.set(l.client_id, l);
        });
      }

      const formatCleanDate = (rawDate?: string | null): string | null => {
        if (!rawDate) return null;
        const s = String(rawDate).trim();
        if (!s) return null;
        if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
        const d = new Date(s);
        if (isNaN(d.getTime())) return null;
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
      };

      // 6. Build Consolidated Project Cards List
      const cards: PostProductionProjectData[] = [];

      for (const client of clientList) {
        // Strict deduplication: guarantee at most 1 post-production card per client / lead
        const clientLeadId = client.lead_id || client.id;
        const clientNormName = (client.name || '').toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
        const alreadyAdded = cards.some(c => {
          if (c.client_id === client.id || c.id === client.id || (c as any).project_id === client.id) return true;
          if (client.lead_id && (c.client_id === client.lead_id || (c as any).lead_id === client.lead_id)) return true;
          if ((c as any).lead_id && (c as any).lead_id === clientLeadId) return true;
          const existingNormName = (c.client_name || '').toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim();
          if (clientNormName && existingNormName && clientNormName === existingNormName) return true;
          return false;
        });
        if (alreadyAdded) continue;

        const isClientTrash = Boolean(
          client.status === 'trash' || 
          client.status === 'trashed' ||
          (client as any).is_deleted === true || 
          (client.notes && typeof client.notes === 'string' && client.notes.includes('[status:trash]'))
        );

        const ppp = pppMap.get(client.id) || (client.lead_id ? pppMap.get(client.lead_id) : null);
        const isPppTrash = Boolean(
          ppp && (
            ppp.overall_status === 'trash' ||
            (ppp as any).is_deleted === true ||
            (ppp.notes && typeof ppp.notes === 'string' && ppp.notes.includes('[status:trash]'))
          )
        );

        const isCardTrash = isClientTrash || isPppTrash;

        const matchedFwProject = (fwProjects || []).find(
          (fp: any) => fp.client_name?.toLowerCase() === client.name?.toLowerCase() || fp.id === client.id
        );

        // Load deliverables: prioritize post_production_deliverables, then post_production_projects JSON, or initialize empty
        let projectDeliverables: any[] = [];
        if (matchedFwProject && delivsByProjectId.has(matchedFwProject.id)) {
          projectDeliverables = delivsByProjectId.get(matchedFwProject.id) || [];
        } else if (delivsByProjectId.has(client.id)) {
          projectDeliverables = delivsByProjectId.get(client.id) || [];
        } else if (ppp && delivsByProjectId.has(ppp.id)) {
          projectDeliverables = delivsByProjectId.get(ppp.id) || [];
        } else if (ppp && Array.isArray(ppp.deliverables) && ppp.deliverables.length > 0) {
          projectDeliverables = ppp.deliverables;
        }

        // Gracefully normalize legacy deliverables (TitleCase categories, default segments, specs sync)
        projectDeliverables = projectDeliverables.map(d => {
          const rawCat = (d.category || 'Photos').trim().toLowerCase();
          const isCalendar = /calendar/i.test(d.title || '') || /calendar/i.test(d.name || '');
          const normCat = isCalendar ? 'Albums'
            : (rawCat === 'photos' || rawCat === 'photo' || rawCat === 'stills') ? 'Photos'
            : (rawCat === 'videos' || rawCat === 'video' || rawCat === 'films') ? 'Videos'
            : (rawCat === 'albums' || rawCat === 'album' || rawCat === 'photobooks') ? 'Albums'
            : (d.category ? (d.category.charAt(0).toUpperCase() + d.category.slice(1)) : 'Photos');

          const normSeg = d.segment ? d.segment.trim() : 'Wedding';
          const cleanSpecs = d.specs || d.count || null;

          return {
            ...d,
            category: normCat,
            segment: normSeg,
            specs: cleanSpecs,
            count: cleanSpecs,
          };
        });

        // Strict deduplication of deliverables right upon load
        const uniqueDelivs: any[] = [];
        const seenKeys = new Set<string>();
        for (const d of projectDeliverables) {
          const key = `${(d.segment || 'Wedding').toLowerCase()}_${(d.category || 'Photos').toLowerCase()}_${cleanDeliverableTitle(d.title || '').toLowerCase()}`;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            uniqueDelivs.push(d);
          }
        }
        projectDeliverables = uniqueDelivs;

        // Extract project manager from client columns or client notes JSON (PM ONLY, NEVER handled_by)
        let extractedPMName: string | null = (client.project_manager_name || '').trim() || null;
        let extractedPMId: string | null = (client.project_manager_id || '').trim() || null;

        if (!extractedPMName && client.notes) {
          try {
            const rawNotes = client.notes;
            if (typeof rawNotes === 'string' && rawNotes.trim().startsWith('{')) {
              const parsed = JSON.parse(rawNotes);
              if (parsed.project_manager_name) {
                extractedPMName = String(parsed.project_manager_name).trim();
              }
              if (parsed.project_manager_id) {
                extractedPMId = String(parsed.project_manager_id).trim();
              }
            }
          } catch (_) {}
        }
        // Match against team members by id or name
        let matchedPMName = extractedPMName;
        let matchedPMId: string | null = extractedPMId;

        if (extractedPMId) {
          const m = members.find(tm => tm.id === extractedPMId);
          if (m) {
            matchedPMName = m.name;
          }
        } else if (extractedPMName) {
          const m = members.find(tm => tm.name.toLowerCase() === extractedPMName?.toLowerCase());
          if (m) {
            matchedPMName = m.name;
            matchedPMId = m.id;
          }
        }

        const effectivePM = (ppp && ('project_manager_name' in ppp) && ppp.project_manager_name !== undefined)
          ? ppp.project_manager_name
          : (matchedFwProject?.project_manager_name || client.project_manager_name || matchedPMName || null);
        const effectivePMId = (ppp && ('project_manager_id' in ppp) && ppp.project_manager_id !== undefined)
          ? ppp.project_manager_id
          : (matchedFwProject?.project_manager_id || client.project_manager_id || matchedPMId || null);

        // Reliably match client's true final quotation (including version & direct view URL)
        const matchedLeadForClient =
          (client.lead_id && leadByIdMap.get(client.lead_id)) || leadByIdMap.get(client.id) || null;
        const explicitFinalTid = client.final_quotation_id || matchedLeadForClient?.final_quotation_id || null;

        const clientFinalQuote =
          (explicitFinalTid
            ? qList.find(
                (q: any) =>
                  q.template_id === explicitFinalTid ||
                  q.id === explicitFinalTid ||
                  q.quotation_number === explicitFinalTid
              )
            : null) || findClientFinalQuotation(client, qList);

        let quotationId: string | null = clientFinalQuote
          ? clientFinalQuote.template_id || clientFinalQuote.quotation_number || clientFinalQuote.id
          : null;
        let quotationTitle: string | null = clientFinalQuote
          ? clientFinalQuote.title || clientFinalQuote.quotation_number || 'Final Quotation'
          : null;
        let quotationVersion: string | number | null = clientFinalQuote?.version || null;
        let quotationViewUrl: string | null = clientFinalQuote?.view_url || null;

        // If client has no matched final quote, only use stored notes if they genuinely belong to this client
        if (!quotationId && ppp?.notes?.includes('quotation_id:')) {
          const storedQId = ppp.notes.split('quotation_id:')[1]?.split(';')[0];
          const storedQTitle = ppp.notes.includes('quotation_title:') ? ppp.notes.split('quotation_title:')[1]?.split(';')[0] : null;
          const foundQuote = qList.find(q => q.id === storedQId || q.template_id === storedQId || q.quotation_number === storedQId);
          if (foundQuote && (foundQuote.client_id === client.id || foundQuote.lead_id === client.lead_id || (client.name && foundQuote.client_name && foundQuote.client_name.toLowerCase().trim() === client.name.toLowerCase().trim()))) {
            quotationId = storedQId;
            quotationTitle = foundQuote.title || storedQTitle;
            quotationVersion = foundQuote.version || null;
            quotationViewUrl = foundQuote.view_url || null;
          }
        }

        if (!quotationViewUrl && quotationId) {
          quotationViewUrl = `/workspace/quotations/builder/templet/${encodeURIComponent(quotationId)}?preview=public&token=${encodeURIComponent(quotationId)}&internal=true`;
        }

        // Section & Segment Configuration + Stored Salesperson override
        const projConfig = (matchedFwProject && configByProjectId.get(matchedFwProject.id)) || configByProjectId.get(client.id) || (ppp && configByProjectId.get(ppp.id)) || null;
        let enabledSegments: string[] | undefined = projConfig?.enabled_segments;
        let disabledCategories: Record<string, string[]> | undefined = projConfig?.disabled_categories;
        let storedSalespersonId: string | null = null;
        let storedSalespersonName: string | null = null;

        if (ppp?.notes?.includes('pp_config:')) {
          try {
            const raw = ppp.notes.split('pp_config:')[1]?.split(';')[0];
            if (raw) {
              const parsed = JSON.parse(decodeURIComponent(raw));
              if (!enabledSegments) enabledSegments = parsed.enabled_segments;
              if (!disabledCategories) disabledCategories = parsed.disabled_categories;
              if (parsed.salesperson_id !== undefined) storedSalespersonId = parsed.salesperson_id;
              if (parsed.salesperson_name !== undefined) storedSalespersonName = parsed.salesperson_name;
            }
          } catch (_) {}
        }

        // Resolve Salesperson (Profile Picture + Name):
        // Priority: 1. Explicit card Salesperson -> 2. Finance `handled_by` -> 3. Client `salesperson_name` / `handled_by` -> 4. Lead CRM assigned salesperson
        const finRec = financeByClientId.get(client.id) || (client.lead_id ? financeByClientId.get(client.lead_id) : null);
        const rawSalesCandidate =
          (storedSalespersonName !== null ? storedSalespersonName : undefined) ??
          finRec?.handled_by ??
          (client as any).salesperson_name ??
          client.handled_by ??
          matchedLeadForClient?.raw_payload?.salesperson_name ??
          matchedLeadForClient?.raw_payload?.salesperson ??
          matchedLeadForClient?.raw_payload?.assigned_to_name ??
          matchedLeadForClient?.raw_payload?.handled_by ??
          null;

        let effectiveSalespersonName: string | null = rawSalesCandidate ? String(rawSalesCandidate).trim() || null : null;
        let effectiveSalespersonId: string | null = storedSalespersonId || (client as any).salesperson_id || null;

        if (effectiveSalespersonId) {
          const sm = members.find((tm) => tm.id === effectiveSalespersonId);
          if (sm) effectiveSalespersonName = sm.name;
        } else if (effectiveSalespersonName && effectiveSalespersonName.toLowerCase() !== 'unassigned') {
          const sm = members.find(
            (tm) =>
              tm.name.toLowerCase() === effectiveSalespersonName!.toLowerCase() ||
              tm.id === effectiveSalespersonName
          );
          if (sm) {
            effectiveSalespersonName = sm.name;
            effectiveSalespersonId = sm.id;
          }
        }

        // Auto-sync deliverables from client's approved / final quotation ONLY if this client legitimately has one
        const hasDemo = isDemoDeliverables(projectDeliverables);
        const shouldSync = (projectDeliverables.length === 0 || hasDemo) && Boolean(clientFinalQuote);

        if (shouldSync) {
          const preParsedList = Array.isArray(clientFinalQuote?.parsed_deliverables) && clientFinalQuote.parsed_deliverables.length > 0
            ? {
                wasSynced: true,
                deliverables: clientFinalQuote.parsed_deliverables,
                enabledSegments: clientFinalQuote.enabled_segments || ['Wedding'],
                quotationId: quotationId,
                quotationTitle: quotationTitle,
              }
            : autoSyncClientDeliverables(client, qList, projectDeliverables);

          if (preParsedList.wasSynced && preParsedList.deliverables.length > 0) {
            projectDeliverables = preParsedList.deliverables;
            quotationId = preParsedList.quotationId || quotationId;
            quotationTitle = preParsedList.quotationTitle || quotationTitle;

            if (preParsedList.enabledSegments && preParsedList.enabledSegments.length > 0) {
              enabledSegments = preParsedList.enabledSegments;
            }

            const ppNotes = `quotation_id:${quotationId || ''};quotation_title:${quotationTitle || ''};pp_config:${encodeURIComponent(JSON.stringify({ enabled_segments: enabledSegments, disabled_categories: disabledCategories }))};`;

            persistDeliverablesDecoupled({
              workspaceId: workspaceId || effectiveWsId || 'ws_default',
              clientId: client.id,
              projectId: matchedFwProject?.id,
              deliverables: projectDeliverables,
              projectManagerId: effectivePMId,
              projectManagerName: effectivePM,
              overallStatus: ppp?.overall_status || 'active',
              notes: ppNotes,
            });
          }
        } else if (
          projectDeliverables.length > 0 &&
          Array.isArray(clientFinalQuote?.parsed_deliverables) &&
          clientFinalQuote.parsed_deliverables.length > 0
        ) {
          // Non-destructive Special Gifts & Final Quotation Deliverable Backfill!
          const deletedTitles = disabledCategories?.__deleted_titles__ || [];
          const { merged: backfilled, addedCount } = mergeDeliverablesNonDestructive(
            projectDeliverables,
            clientFinalQuote.parsed_deliverables,
            deletedTitles
          );
          if (addedCount > 0) {
            projectDeliverables = backfilled;
            const ppNotes = `quotation_id:${quotationId || ''};quotation_title:${quotationTitle || ''};pp_config:${encodeURIComponent(
              JSON.stringify({
                enabled_segments: enabledSegments,
                disabled_categories: disabledCategories,
                salesperson_id: effectiveSalespersonId,
                salesperson_name: effectiveSalespersonName,
              })
            )};`;
            persistDeliverablesDecoupled({
              workspaceId: workspaceId || effectiveWsId || 'ws_default',
              clientId: client.id,
              projectId: matchedFwProject?.id,
              deliverables: projectDeliverables,
              projectManagerId: effectivePMId,
              projectManagerName: effectivePM,
              overallStatus: ppp?.overall_status || 'active',
              notes: ppNotes,
            });
          }
        }

        const resolvedTrueEventDate = formatCleanDate(
          client.event_date || matchedFwProject?.main_date || matchedLeadForClient?.event_date || matchedLeadForClient?.raw_payload?.event_date || null
        );

        cards.push({
          id: ppp?.id || `proj_${client.id}`,
          project_id: matchedFwProject?.id || client.id,
          workspace_id: effectiveWsId,
          client_id: client.id,
          lead_id: client.lead_id || null,
          client_name: client.name,
          couple_names: null,
          event_date: resolvedTrueEventDate,
          event_type: client.event_type || 'Wedding',
          project_manager_id: effectivePMId,
          project_manager_name: effectivePM,
          salesperson_id: effectiveSalespersonId,
          salesperson_name: effectiveSalespersonName,
          overall_status: isCardTrash ? 'trash' : (ppp?.overall_status || (client.status === 'completed' ? 'completed' : 'active')),
          deliverables: projectDeliverables,
          quotation_id: quotationId,
          quotation_title: quotationTitle,
          quotation_version: quotationVersion,
          quotation_view_url: quotationViewUrl,
          enabled_segments: enabledSegments,
          disabled_categories: disabledCategories,
          is_trash: isCardTrash,
        });
      }

      // Include any standalone post_production_projects strictly within this workspace
      if (pppData) {
        for (const p of pppData) {
          if (p.workspace_id && p.workspace_id !== effectiveWsId && p.user_id !== effectiveWsId) {
            continue;
          }
          const alreadyAdded = cards.some(c => 
            c.client_id === p.client_id || 
            c.id === p.id ||
            c.lead_id === p.client_id ||
            ((p as any).lead_id && (c.client_id === (p as any).lead_id || c.lead_id === (p as any).lead_id)) ||
            clientList.some(cl => (cl.id === c.client_id || cl.lead_id === c.client_id) && (cl.id === p.client_id || cl.lead_id === p.client_id)) ||
            (Boolean(p.client_name && c.client_name && p.client_name.trim().length >= 3 && c.client_name.toLowerCase().trim() === p.client_name.toLowerCase().trim()))
          );
          if (!alreadyAdded && p.client_id) {
            let pDeliverables: any[] = Array.isArray(p.deliverables) ? p.deliverables : [];
            pDeliverables = pDeliverables.map(d => {
              const rawCat = (d.category || 'Photos').trim().toLowerCase();
              const isCalendar = /calendar/i.test(d.title || '') || /calendar/i.test(d.name || '');
              const normCat = isCalendar ? 'Albums'
                : (rawCat === 'photos' || rawCat === 'photo' || rawCat === 'stills') ? 'Photos'
                : (rawCat === 'videos' || rawCat === 'video' || rawCat === 'films') ? 'Videos'
                : (rawCat === 'albums' || rawCat === 'album' || rawCat === 'photobooks') ? 'Albums'
                : (d.category ? (d.category.charAt(0).toUpperCase() + d.category.slice(1)) : 'Photos');
              return {
                ...d,
                category: normCat,
                segment: d.segment ? d.segment.trim() : 'Wedding',
                specs: d.specs || d.count || null,
                count: d.specs || d.count || null,
              };
            });

            // Resolve real client name across clients, leads, fwProjects, and couple_names
            const matchedClientRec = clientList.find(c => c.id === p.client_id || c.lead_id === p.client_id);
            const matchedLeadRec = leadsData?.find((l: any) => l.id === p.client_id || (l as any).client_id === p.client_id);
            const matchedLeadName = matchedLeadRec ? (matchedLeadRec.raw_payload?.couple_name || matchedLeadRec.couple_names || matchedLeadRec.client_name || matchedLeadRec.name) : null;
            const matchedFw = fwProjects?.find((fp: any) => fp.id === p.client_id || fp.lead_id === p.client_id);
            const matchedFwName = matchedFw?.client_name;

            const resolvedClientName = matchedClientRec?.name || matchedLeadName || matchedFwName || p.couple_names || (p.client_name && p.client_name !== 'Project Client' && p.client_name !== 'Wedding Client' ? p.client_name : null) || 'Client Project';

            cards.push({
              id: p.id || `proj_${p.client_id}`,
              project_id: p.client_id,
              workspace_id: effectiveWsId,
              client_id: p.client_id,
              client_name: resolvedClientName,
              couple_names: p.couple_names || null,
              event_date: formatCleanDate(matchedClientRec?.event_date || matchedFw?.main_date || matchedLeadRec?.event_date || null),
              event_type: matchedClientRec?.event_type || 'Wedding',
              project_manager_id: p.project_manager_id || null,
              project_manager_name: p.project_manager_name || null,
              overall_status: p.overall_status || 'active',
              deliverables: pDeliverables,
              quotation_id: null,
              quotation_title: null,
              enabled_segments: ['Wedding'],
              disabled_categories: undefined,
            });
          }
        }
      }

      // Filter by Assigned Only if user has ASSIGNED_VIEW / ASSIGNED_EDIT / ASSIGNED_ONLY permission
      let displayCards = cards;
      if (isAssignedOnly) {
        // Collect all IDs and Name variations representing the current user
        const myMemberRecord = members.find(m => 
          (activeWorkspace?.memberId && m.id === activeWorkspace.memberId) ||
          (userId && (m.user_id === userId || m.id === userId)) ||
          (userName && m.name && m.name.toLowerCase().trim() === userName.toLowerCase().trim())
        );

        const currentMemberId = activeWorkspace?.memberId || myMemberRecord?.id;
        const currentMemberName = myMemberRecord?.name || userName;

        const userIdsToMatch = new Set([
          userId,
          currentMemberId,
          myMemberRecord?.id,
          myMemberRecord?.user_id
        ].filter(Boolean) as string[]);

        const userNamesToMatch = new Set([
          userName?.toLowerCase().trim(),
          currentMemberName?.toLowerCase().trim()
        ].filter(Boolean) as string[]);

        displayCards = cards.filter(c => {
          // If current user is the Project Manager, the project card MUST be visible!
          const isPmMatch = Boolean(
            (c.project_manager_id && userIdsToMatch.has(c.project_manager_id)) ||
            (c.project_manager_name && userNamesToMatch.has(c.project_manager_name.toLowerCase().trim()))
          );
          if (isPmMatch) return true;

          // Check if current user is assigned to any deliverable in this project
          const hasDeliverableMatch = (c.deliverables || []).some(d => {
            const dMemberId = d.assigned_member_id || (d as any).assigned_to_id;
            const dAssigneeName = d.assigned_to?.toLowerCase().trim();
            const idMatch = dMemberId && userIdsToMatch.has(dMemberId);
            const nameMatch = dAssigneeName && userNamesToMatch.has(dAssigneeName);
            return Boolean(idMatch || nameMatch);
          });
          return hasDeliverableMatch;
        });
      }

      // Guard against transient network/auth failures wiping already-rendered cards!
      const isAuthoritativeEmpty = Boolean(apiData?.success);
      if (displayCards.length === 0 && !isAuthoritativeEmpty && hasExistingCards) {
        console.warn('[PostProduction] Keeping cached projects because fallback returned empty.');
        return;
      }

      setProjects(displayCards);
      memCachedPostProdProjects = displayCards;
      memCachedPostProdTeamMembers = members;
      memCachedPostProdClients = clients;
      memCachedPostProdQuotations = quotations;
      if (typeof window !== 'undefined') {
        try {
          const serialized = JSON.stringify(displayCards);
          localStorage.setItem('sc_cached_pp_projects', serialized);
          if (effectiveWsId && effectiveWsId !== 'ws_demo') {
            localStorage.setItem(`sc_cached_pp_projects_${effectiveWsId}`, serialized);
          }
        } catch (_) {}
      }
      if (displayCards.length > 0) {
        setExpandedCards(prev => (prev.size > 0 ? prev : new Set([displayCards[0].id])));
      }
    } catch (e) {
      console.error('Error fetching post production data:', e);
    } finally {
      fetchInFlightRef.current = false;
      setLoading(false);
    }
  };


  // Toggle card expansion
  const toggleCardExpansion = (projectId: string) => {
    setExpandedCards(prev => {
      const next = new Set(prev);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      return next;
    });
  };

  // Persist Project Deliverable Updates Decoupled
  const handleUpdateProject = async (projectId: string, updated: Partial<PostProductionProjectData>) => {
    // 0. Handle Trashing / Soft Delete
    if ((updated as any).overall_status === 'trash' || (updated as any).is_deleted === true) {
      memCachedPostProdProjects = memCachedPostProdProjects.map(p => {
        if (p.id === projectId) {
          return { ...p, overall_status: 'trash' as any, is_trash: true };
        }
        return p;
      });
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('sc_cached_pp_projects', JSON.stringify(memCachedPostProdProjects));
        } catch (_) {}
      }
      const targetProj = projects.find(p => p.id === projectId);
      setProjects(prev => prev.map(p => {
        if (p.id === projectId) {
          return { ...p, overall_status: 'trash' as any, is_trash: true };
        }
        return p;
      }));

      try {
        const { data: { session } } = await supabase.auth.getSession();
        const workspaceId = session?.user?.id || 'ws_demo';
        if (workspaceId !== 'ws_demo' && targetProj) {
          const clientId = targetProj.client_id;
          await supabase
            .from('post_production_projects')
            .update({
              overall_status: 'trash',
              notes: `[status:trash]`,
              updated_at: new Date().toISOString()
            })
            .eq('id', projectId);

          if (clientId) {
            await supabase
              .from('workspace_clients')
              .update({
                status: 'trash',
                updated_at: new Date().toISOString()
              })
              .eq('id', clientId);
          }
        }
      } catch (err) {
        console.error('Error soft-deleting post-production project:', err);
      }

      window.dispatchEvent(new CustomEvent('post_production_updated'));
      window.dispatchEvent(new CustomEvent('client_updated'));
      return;
    }

    // 1. Synchronously update in-memory cache and localStorage for instant 0ms transitions
    memCachedPostProdProjects = memCachedPostProdProjects.map(p => {
      if (p.id === projectId) {
        return { ...p, ...updated };
      }
      return p;
    });
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('sc_cached_pp_projects', JSON.stringify(memCachedPostProdProjects));
      } catch (_) {}
    }

    setProjects(prev => prev.map(p => {
      if (p.id === projectId) {
        const merged = { ...p, ...updated };

        // Strict deduplication of deliverables
        let cleanDeliverables: any[] = merged.deliverables || [];
        if (Array.isArray(cleanDeliverables) && cleanDeliverables.length > 0) {
          const uniqueD: any[] = [];
          const seenK = new Set<string>();
          for (const d of cleanDeliverables) {
            const key = `${(d.segment || 'Wedding').toLowerCase()}_${(d.category || 'Photos').toLowerCase()}_${cleanDeliverableTitle(d.title || '').toLowerCase()}`;
            if (!seenK.has(key)) {
              seenK.add(key);
              uniqueD.push(d);
            }
          }
          cleanDeliverables = uniqueD;
          merged.deliverables = cleanDeliverables;
        }

        // Save to post_production_projects in background
        (async () => {
          try {
            const { data: { session } } = await supabase.auth.getSession();
            const workspaceId = session?.user?.id || 'ws_demo';

            // If PM changed, synchronize immediately to workspace_clients, fw_projects, and leads (NEVER overwrite handled_by / Salesperson!)
            if (updated.project_manager_name !== undefined || updated.project_manager_id !== undefined) {
              const pmName = updated.project_manager_name ?? null;
              const pmId = updated.project_manager_id ?? null;

              if (merged.client_id) {
                try {
                  await supabase
                    .from('workspace_clients')
                    .update({
                      project_manager_name: pmName,
                      project_manager_id: pmId,
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', merged.client_id);
                } catch (_) {}

                try {
                  await supabase
                    .from('leads')
                    .update({
                      project_manager_name: pmName,
                      project_manager_id: pmId,
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', merged.client_id);
                } catch (_) {}
              }

              if (merged.project_id) {
                try {
                  await supabase
                    .from('fw_projects')
                    .update({
                      project_manager_name: pmName,
                      project_manager_id: pmId,
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', merged.project_id);
                } catch (_) {}
              }
            }

            // If Salesperson changed, synchronize immediately to client_finance_records.handled_by & workspace_clients.handled_by!
            if (updated.salesperson_name !== undefined || updated.salesperson_id !== undefined) {
              const spName = updated.salesperson_name ?? null;
              if (merged.client_id) {
                try {
                  await supabase
                    .from('workspace_clients')
                    .update({
                      handled_by: spName,
                      updated_at: new Date().toISOString(),
                    })
                    .eq('id', merged.client_id);
                } catch (_) {}

                try {
                  await supabase
                    .from('client_finance_records')
                    .update({
                      handled_by: spName,
                      updated_at: new Date().toISOString(),
                    })
                    .eq('client_id', merged.client_id);
                } catch (_) {}
              }
            }

            const configEncoded = encodeURIComponent(JSON.stringify({
              enabled_segments: merged.enabled_segments,
              disabled_categories: merged.disabled_categories,
              salesperson_id: merged.salesperson_id ?? null,
              salesperson_name: merged.salesperson_name ?? null,
            }));

            const payload: any = {
              client_id: merged.client_id,
              project_manager_id: merged.project_manager_id,
              project_manager_name: merged.project_manager_name,
              overall_status: merged.overall_status,
              deliverables: cleanDeliverables,
              notes: `quotation_id:${merged.quotation_id || ''};quotation_title:${merged.quotation_title || ''};pp_config:${configEncoded};`,
              updated_at: new Date().toISOString(),
            };

            const { data } = await supabase
              .from('post_production_projects')
              .update(payload)
              .eq('client_id', merged.client_id)
              .select('id');

            if (!data || data.length === 0) {
              await supabase.from('post_production_projects').insert([{
                user_id: workspaceId,
                workspace_id: workspaceId,
                ...payload,
                created_at: new Date().toISOString(),
              }]);
            }

            // Synchronize with post_production_project_config table
            const targetIds = [merged.project_id, merged.client_id].filter(Boolean) as string[];
            if (targetIds.length > 0 && (updated.enabled_segments !== undefined || updated.disabled_categories !== undefined)) {
              try {
                for (const pid of targetIds) {
                  await supabase
                    .from('post_production_project_config')
                    .upsert({
                      project_id: pid,
                      enabled_segments: merged.enabled_segments || ['Wedding'],
                      disabled_categories: merged.disabled_categories || {},
                      updated_at: new Date().toISOString(),
                    }, { onConflict: 'project_id' });
                }
              } catch (_) {}
            }

            // Also synchronize with post_production_deliverables table (delete old rows first to prevent duplicate accumulation)
            if (targetIds.length > 0 && Array.isArray(cleanDeliverables)) {
              try {
                for (const pid of targetIds) {
                  await supabase
                    .from('post_production_deliverables')
                    .delete()
                    .eq('project_id', pid);

                  if (cleanDeliverables.length > 0) {
                    const rowsToInsert = cleanDeliverables.map(deliv => {
                      const agreed = Number(deliv.agreed_amount) || 0;
                      const paid = Number(deliv.paid_amount) || 0;
                      const bal = Number(deliv.balance_amount ?? Math.max(0, agreed - paid)) || 0;
                      const pStatus = deliv.payment_status || (bal === 0 && agreed > 0 ? 'FULL_PAID' : paid > 0 ? 'PARTIAL' : 'PENDING');
                      const baseRow: any = {
                        id: deliv.id,
                        project_id: pid,
                        segment: deliv.segment || 'Wedding',
                        category: deliv.category || 'Photos',
                        custom_category_name: deliv.custom_category_name || null,
                        title: deliv.title,
                        specs: deliv.specs || deliv.count || null,
                        status: deliv.status || 'Upcoming',
                        assigned_member_id: deliv.assigned_member_id || null,
                        due_date: deliv.due_date || deliv.deadline || null,
                        notes: deliv.notes || null,
                        is_hidden: deliv.is_hidden || false,
                        is_custom: deliv.is_custom || false,
                        agreed_amount: agreed,
                        paid_amount: paid,
                        balance_amount: bal,
                        payment_status: pStatus,
                        updated_at: new Date().toISOString(),
                      };

                      if (deliv.printer_id !== undefined) baseRow.printer_id = deliv.printer_id;
                      if (deliv.printer_name !== undefined) baseRow.printer_name = deliv.printer_name;
                      if (deliv.printing_due_date !== undefined) baseRow.printing_due_date = deliv.printing_due_date;
                      if (deliv.printing_status !== undefined) baseRow.printing_status = deliv.printing_status;
                      if (deliv.printing_agreed_amount !== undefined) baseRow.printing_agreed_amount = Number(deliv.printing_agreed_amount) || 0;
                      if (deliv.printing_paid_amount !== undefined) baseRow.printing_paid_amount = Number(deliv.printing_paid_amount) || 0;
                      if (deliv.printing_balance_amount !== undefined) baseRow.printing_balance_amount = Number(deliv.printing_balance_amount) || 0;

                      return baseRow;
                    });

                    const insertRes = await supabase.from('post_production_deliverables').insert(rowsToInsert);
                    if (insertRes.error) {
                      // Fallback: If DB table does not yet have printer columns, insert standard columns
                      const fallbackRows = rowsToInsert.map((r: any) => {
                        const copy = { ...r };
                        delete copy.printer_id;
                        delete copy.printer_name;
                        delete copy.printing_due_date;
                        delete copy.printing_status;
                        delete copy.printing_agreed_amount;
                        delete copy.printing_paid_amount;
                        delete copy.printing_balance_amount;
                        return copy;
                      });
                      await supabase.from('post_production_deliverables').insert(fallbackRows);
                    }
                  }
                }
              } catch (delivErr) {
                console.warn('Error replacing post_production_deliverables:', delivErr);
              }
            }
          } catch (err) {
            console.warn('Error persisting project changes:', err);
          }
        })();

        return merged;
      }
      return p;
    }));
  };

  // Restore Project from Trash
  const handleRestoreProject = async (projectId: string) => {
    const target = projects.find(p => p.id === projectId);
    if (!target) return;

    memCachedPostProdProjects = memCachedPostProdProjects.map(p => {
      if (p.id === projectId) {
        return { ...p, overall_status: 'active' as any, is_trash: false };
      }
      return p;
    });
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('sc_cached_pp_projects', JSON.stringify(memCachedPostProdProjects));
      } catch (_) {}
    }

    setProjects(prev => prev.map(p => {
      if (p.id === projectId) {
        return { ...p, overall_status: 'active' as any, is_trash: false };
      }
      return p;
    }));

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const workspaceId = session?.user?.id || 'ws_demo';

      if (workspaceId !== 'ws_demo') {
        const cleanedNotes = String((target as any).notes || '')
          .replace(/\[status:trash\]/gi, '')
          .trim();
        await supabase
          .from('post_production_projects')
          .update({
            overall_status: 'active',
            notes: cleanedNotes || null,
            updated_at: new Date().toISOString()
          })
          .eq('id', projectId);

        if (target.client_id) {
          await supabase
            .from('workspace_clients')
            .update({
              status: 'active',
              updated_at: new Date().toISOString()
            })
            .eq('id', target.client_id);
        }
      }
    } catch (err) {
      console.warn('Error restoring post-production project:', err);
    }

    window.dispatchEvent(new CustomEvent('post_production_updated'));
    window.dispatchEvent(new CustomEvent('client_updated'));
  };

  // Permanently Delete Project from Trash
  const handlePermanentDeleteProject = async (projectId: string) => {
    if (!window.confirm('Are you sure you want to PERMANENTLY delete this project and all its deliverables? This action cannot be undone.')) {
      return;
    }

    const target = projects.find(p => p.id === projectId);
    if (!target) return;

    memCachedPostProdProjects = memCachedPostProdProjects.filter(p => p.id !== projectId);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('sc_cached_pp_projects', JSON.stringify(memCachedPostProdProjects));
      } catch (_) {}
    }

    setProjects(prev => prev.filter(p => p.id !== projectId));

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const workspaceId = session?.user?.id || 'ws_demo';

      if (workspaceId !== 'ws_demo') {
        const targetIds = [target.project_id, target.client_id, target.id].filter(Boolean) as string[];
        for (const tid of targetIds) {
          await supabase.from('post_production_deliverables').delete().eq('project_id', tid);
          await supabase.from('post_production_project_config').delete().eq('project_id', tid);
        }

        if (target.client_id) {
          await supabase.from('post_production_projects').delete().eq('client_id', target.client_id);
          await supabase.from('workspace_clients').delete().eq('id', target.client_id);
          await supabase.from('leads').delete().eq('id', target.client_id);
        } else {
          await supabase.from('post_production_projects').delete().eq('id', target.id);
        }
      }
    } catch (err) {
      console.warn('Error permanently deleting project:', err);
    }

    window.dispatchEvent(new CustomEvent('post_production_updated'));
    window.dispatchEvent(new CustomEvent('client_updated'));
  };

  // Trashed Projects Count (Active & Upcoming counts computed after parseEventDayStart below)
  const trashedProjectsCount = useMemo(() => {
    return projects.filter(p => p.overall_status === 'trash' || (p as any).is_trash === true).length;
  }, [projects]);

  // Overdue Deliverables & Delayed Calculation
  const isDeliverableOverdue = (dueDateStr: string | null | undefined, status?: string): boolean => {
    if (!dueDateStr) return false;
    const s = (status || '').toLowerCase();
    if (s.includes('done') || s.includes('complete')) return false;

    const due = new Date(dueDateStr);
    if (isNaN(due.getTime())) return false;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    due.setHours(0, 0, 0, 0);

    return due < today;
  };

  // Normalize deliverable name by stripping attached specs/counts (e.g. "50 Photos", "100 Photos", "- 40 Pages")
  // so filter groups by MAIN deliverable name instead of duplicating per spec!
  const normalizeDeliverableBaseName = (rawTitle?: string | null): string => {
    const cleaned = cleanDeliverableTitle(rawTitle || '').trim();
    if (!cleaned) return '';
    return cleaned
      .replace(/\s*\([^)]*\d+[^)]*\)\s*$/i, '')
      .replace(/\s*[-–•:|]\s*\d+[\s\w+.-]*$/i, '')
      .replace(/\s+\d+\+?\s*(?:photos?|pics?|pictures?|images?|edited|raw|reels?|videos?|films?|mins?|minutes?|hours?|hrs?|pages?|sheets?|frames?|albums?|prints?|copies)\b.*$/i, '')
      .trim() || cleaned;
  };

  const activeSelectedDeliverables: string[] = Array.isArray(filters.deliverables) && filters.deliverables.length > 0
    ? filters.deliverables
    : filters.deliverable && filters.deliverable !== 'all' && filters.deliverable !== '__MULTI__'
    ? [filters.deliverable]
    : [];

  const hasDeliverableLevelFilter =
    filters.status !== 'all' ||
    activeSelectedDeliverables.length > 0 ||
    (filters.assignmentFilter || 'all') !== 'all' ||
    filters.deadlineFilter !== 'all';

  // Exact Deliverable-Level Matcher (used both for filtering cards AND highlighting matched rows inside cards!)
  const doesDeliverableMatchActiveFilters = (d: PostProductionDeliverable): boolean => {
    if (activeSelectedDeliverables.length > 0) {
      const targetSet = new Set(activeSelectedDeliverables.map((t) => normalizeDeliverableBaseName(t).toLowerCase()));
      const dBase = normalizeDeliverableBaseName(d.title || '').toLowerCase();
      const dClean = cleanDeliverableTitle(d.title || '').trim().toLowerCase();
      const dRaw = String(d.title || '').trim().toLowerCase();
      const matchesAny =
        targetSet.has(dBase) ||
        targetSet.has(dClean) ||
        targetSet.has(dRaw) ||
        Array.from(targetSet).some((t) => t.length >= 3 && (dBase.includes(t) || dClean.includes(t)));
      if (!matchesAny) return false;
    }

    if ((filters.assignmentFilter || 'all') !== 'all') {
      const hasAssignee = Boolean(
        (d.assigned_member_id && String(d.assigned_member_id).trim() !== '' && String(d.assigned_member_id).toLowerCase() !== 'unassigned') ||
        (d.assigned_to && String(d.assigned_to).trim() !== '' && String(d.assigned_to).toLowerCase() !== 'unassigned')
      );
      if (filters.assignmentFilter === 'unassigned' && hasAssignee) return false;
      if (filters.assignmentFilter === 'assigned' && !hasAssignee) return false;
    }

    if (filters.status !== 'all') {
      const rawStatus = String(d.status || '').trim();
      const sLow = rawStatus.toLowerCase();
      if (filters.status === '__NONE__') {
        const isUnset = !rawStatus || sLow === 'none' || sLow === 'unset';
        if (!isUnset) return false;
      } else {
        const target = filters.status.trim().toLowerCase();
        if (sLow !== target) return false;
      }
    }

    if (filters.deadlineFilter !== 'all') {
      const due = String(d.due_date || d.deadline || '').trim();
      if (filters.deadlineFilter === 'not_selected') {
        if (due !== '') return false;
      } else if (filters.deadlineFilter === 'has_deadline') {
        if (due === '') return false;
      } else if (filters.deadlineFilter === 'overdue') {
        if (!isDeliverableOverdue(due, d.status)) return false;
      }
    }

    return true;
  };

  // Parse YYYY-MM-DD / ISO date string into local midnight timestamp for exact chronological day/month/year sorting
  const parseEventDayStart = (dateStr?: string | null): number | null => {
    if (!dateStr) return null;
    const s = String(dateStr).trim();
    if (!s) return null;
    const ymd = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (ymd) {
      const d = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 0, 0, 0, 0);
      return isNaN(d.getTime()) ? null : d.getTime();
    }
    const parsed = new Date(s);
    if (isNaN(parsed.getTime())) return null;
    parsed.setHours(0, 0, 0, 0);
    return parsed.getTime();
  };

  // Segregated Active (<= today) vs Upcoming (> today) counts using exact event date
  const { activeProjectsCount, upcomingProjectsCount } = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayTs = today.getTime();
    let activeCount = 0;
    let upcomingCount = 0;
    for (const p of projects) {
      const isTrash = p.overall_status === 'trash' || (p as any).is_trash === true;
      if (isTrash) continue;
      const dayTs = parseEventDayStart(p.event_date);
      if (dayTs !== null && dayTs > todayTs) {
        upcomingCount++;
      } else {
        activeCount++;
      }
    }
    return { activeProjectsCount: activeCount, upcomingProjectsCount: upcomingCount };
  }, [projects]);

  // Filtered & Chronologically Sorted Projects based on Search & Global Filter Modal
  const filteredProjects = useMemo(() => {
    const todayRef = new Date();
    todayRef.setHours(0, 0, 0, 0);
    const todayTsRef = todayRef.getTime();

    const matched = projects.filter(p => {
      // 0. Active (<= today) vs Upcoming (> today) vs Trash Tab
      const isTrash = p.overall_status === 'trash' || (p as any).is_trash === true;
      if (isAssignedOnly && isTrash) return false;
      if (postProdTab === 'trash') {
        if (!isTrash) return false;
      } else {
        if (isTrash) return false;
        const projDayTs = parseEventDayStart(p.event_date);
        const isUpcoming = projDayTs !== null && projDayTs > todayTsRef;
        if (postProdTab === 'upcoming' && !isUpcoming) return false;
        if (postProdTab === 'active' && isUpcoming) return false;
      }

      // 1. Text Search
      const q = searchQuery.toLowerCase().trim();
      const matchesSearch = !q ||
        p.client_name?.toLowerCase().includes(q) ||
        p.couple_names?.toLowerCase().includes(q) ||
        p.project_manager_name?.toLowerCase().includes(q) ||
        p.salesperson_name?.toLowerCase().includes(q) ||
        p.event_type?.toLowerCase().includes(q) ||
        (p.deliverables || []).some(d => d.title?.toLowerCase().includes(q));

      if (!matchesSearch) return false;

      // 2. PM Filter
      if (filters.pm !== 'all') {
        if (filters.pm === 'unassigned') {
          if (p.project_manager_name && p.project_manager_name !== 'unassigned') return false;
        } else {
          const pmName = (p.project_manager_name || '').toLowerCase();
          const targetPM = filters.pm.toLowerCase();
          if (pmName !== targetPM && p.project_manager_id !== filters.pm) return false;
        }
      }

      // 3. Deliverable-Level Filters (Specific Deliverable, Workflow Status / None, Deadline Not Selected / Overdue)
      if (hasDeliverableLevelFilter) {
        const hasMatchingDeliverable = (p.deliverables || []).some(doesDeliverableMatchActiveFilters);
        if (!hasMatchingDeliverable) return false;
      }

      // 4. Event Date Scope Filter
      if (filters.dateScopeMode !== 'all') {
        const dayTs = parseEventDayStart(p.event_date);
        if (dayTs === null) return false;
        const d = new Date(dayTs);

        if (filters.dateScopeMode === 'year') {
          if (d.getFullYear() !== filters.dateScopeYear) return false;
        } else if (filters.dateScopeMode === 'month') {
          if (d.getFullYear() !== filters.dateScopeYear) return false;
          if (filters.dateScopeMonth !== 'All' && d.getMonth() !== parseInt(filters.dateScopeMonth, 10)) {
            return false;
          }
        } else if (filters.dateScopeMode === 'custom') {
          const startTs = filters.dateScopeStartDate ? parseEventDayStart(filters.dateScopeStartDate) ?? 0 : 0;
          const endTs = filters.dateScopeEndDate
            ? (parseEventDayStart(filters.dateScopeEndDate) ?? Infinity) + 86399999
            : Infinity;
          if (dayTs < startTs || dayTs > endTs) return false;
        }
      }

      return true;
    });

    // 5. Chronological Event Date Sorting (R1)
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayTs = today.getTime();

    return [...matched].sort((a, b) => {
      const dayA = parseEventDayStart(a.event_date);
      const dayB = parseEventDayStart(b.event_date);
      const nameCompare = (a.client_name || '').localeCompare(b.client_name || '', undefined, { sensitivity: 'base' });

      if (filters.dateScopeMode !== 'all') {
        if (dayA === null && dayB === null) return nameCompare;
        if (dayA === null) return 1;
        if (dayB === null) return -1;
        if (dayA !== dayB) return dayA - dayB;
        return nameCompare;
      }

      if (postProdTab === 'upcoming') {
        // Soonest upcoming event date first
        if (dayA === null && dayB === null) return nameCompare;
        if (dayA === null) return 1;
        if (dayB === null) return -1;
        if (dayA !== dayB) return dayA - dayB;
        return nameCompare;
      }

      if (postProdTab === 'active') {
        // Most recent active/past event date first, undated at the bottom
        if (dayA === null && dayB === null) return nameCompare;
        if (dayA === null) return 1;
        if (dayB === null) return -1;
        if (dayA !== dayB) return dayB - dayA;
        return nameCompare;
      }

      const bucketA = dayA === null ? 2 : dayA >= todayTs ? 0 : 1;
      const bucketB = dayB === null ? 2 : dayB >= todayTs ? 0 : 1;
      if (bucketA !== bucketB) return bucketA - bucketB;

      if (bucketA === 0 && dayA !== null && dayB !== null) {
        if (dayA !== dayB) return dayA - dayB;
        return nameCompare;
      }

      if (bucketA === 1 && dayA !== null && dayB !== null) {
        if (dayA !== dayB) return dayB - dayA;
        return nameCompare;
      }

      return nameCompare;
    });
  }, [projects, searchQuery, filters, postProdTab, isAssignedOnly, hasDeliverableLevelFilter]);

  // Map of highlighted deliverable IDs per project whenever a deliverable-level filter is active
  const highlightedDeliverablesByProject = useMemo(() => {
    const map = new Map<string, Set<string>>();
    if (!hasDeliverableLevelFilter) return map;
    for (const p of filteredProjects) {
      const matchedIds = (p.deliverables || [])
        .filter(doesDeliverableMatchActiveFilters)
        .map((d) => d.id);
      if (matchedIds.length > 0) {
        map.set(p.id, new Set(matchedIds));
      }
    }
    return map;
  }, [filteredProjects, hasDeliverableLevelFilter, filters.deliverable, filters.deliverables, filters.assignmentFilter, filters.status, filters.deadlineFilter]);

  // Cards intentionally stay collapsed when filters change — they only expand when the user clicks them!

  const getDaysOverdue = (dueDateStr: string): number => {
    const due = new Date(dueDateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    due.setHours(0, 0, 0, 0);

    const diffMs = today.getTime() - due.getTime();
    return Math.max(1, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  };

  const overdueDeliverablesList = useMemo<OverdueDeliverableItem[]>(() => {
    const list: OverdueDeliverableItem[] = [];

    filteredProjects.forEach(p => {
      (p.deliverables || []).forEach(d => {
        if (isDeliverableOverdue(d.due_date, d.status)) {
          list.push({
            projectId: p.id,
            clientName: p.client_name,
            deliverableId: d.id,
            title: d.title,
            segment: d.segment || 'Wedding',
            category: d.category || 'General',
            specs: d.specs ? String(d.specs) : (d.count ? String(d.count) : null),
            dueDate: d.due_date!,
            daysOverdue: getDaysOverdue(d.due_date!),
            assignedTo: d.assigned_to || 'Unassigned',
            pmName: p.project_manager_name || 'No PM',
          });
        }
      });
    });

    return list.sort((a, b) => b.daysOverdue - a.daysOverdue);
  }, [filteredProjects]);

  // Delayed projects count: either overall_status is delayed or has at least one overdue deliverable
  const delayedProjectsCount = useMemo(() => {
    return filteredProjects.filter(p => {
      if (p.overall_status === 'delayed') return true;
      return (p.deliverables || []).some(d => isDeliverableOverdue(d.due_date, d.status));
    }).length;
  }, [filteredProjects]);

  // Active pipeline: projects that are not completed
  const activePipeline = useMemo(() => {
    return filteredProjects.filter(p => {
      if (p.overall_status === 'completed') return false;
      const total = (p.deliverables || []).length;
      if (total === 0) return true;
      const done = (p.deliverables || []).filter(d => {
        const s = (d.status || '').toLowerCase();
        return s.includes('done') || s.includes('complete');
      }).length;
      return done < total;
    }).length;
  }, [filteredProjects]);

  // All reminders aggregated from deliverable comments (Due + Upcoming)
  const postProductionReminders = useMemo<PostProductionReminderItem[]>(() => {
    const list: PostProductionReminderItem[] = [];
    for (const p of projects) {
      const isTrash = p.overall_status === 'trash' || (p as any).is_trash === true;
      if (isTrash) continue;
      for (const d of p.deliverables || []) {
        for (const cm of d.comments || []) {
          if (!cm.reminder_at) continue;
          list.push({
            projectId: p.id,
            clientName: p.couple_names || p.client_name || 'Client',
            deliverableId: d.id,
            deliverableTitle: d.title || 'Deliverable',
            commentId: cm.id,
            text: cm.comment_text || '',
            reminderAt: cm.reminder_at,
            reminderFor: cm.reminder_for,
            isDone: Boolean(cm.reminder_done),
          });
        }
      }
    }
    return list;
  }, [projects]);

  const dueRemindersCount = useMemo(() => {
    const nowTs = Date.now();
    return postProductionReminders.filter((r) => !r.isDone && new Date(r.reminderAt).getTime() <= nowTs).length;
  }, [postProductionReminders]);

  const totalPendingRemindersCount = useMemo(() => {
    return postProductionReminders.filter((r) => !r.isDone).length;
  }, [postProductionReminders]);

  const handleMarkReminderDone = (item: PostProductionReminderItem) => {
    const targetProject = projects.find((p) => p.id === item.projectId);
    if (!targetProject) return;
    const nextDone = !item.isDone;
    const nowIso = new Date().toISOString();
    const updatedDeliverables = (targetProject.deliverables || []).map((d) => {
      if (d.id !== item.deliverableId) return d;
      return {
        ...d,
        comments: (d.comments || []).map((cm) =>
          cm.id === item.commentId
            ? { ...cm, reminder_done: nextDone, reminder_done_at: nextDone ? nowIso : undefined }
            : cm
        ),
      };
    });
    handleUpdateProject(item.projectId, { deliverables: updatedDeliverables });
  };

  const handleSelectReminderItem = (item: PostProductionReminderItem) => {
    const targetProject = projects.find((p) => p.id === item.projectId);
    const targetDeliverable = targetProject?.deliverables?.find((d) => d.id === item.deliverableId);

    setIsRemindersModalOpen(false);

    if (targetProject) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const dayTs = parseEventDayStart(targetProject.event_date);
      const isUpcoming = dayTs !== null && dayTs > today.getTime();
      setPostProdTab(isUpcoming ? 'upcoming' : 'active');
    }

    setExpandedCards((prev) => new Set([...Array.from(prev), item.projectId]));
    setHighlightedCardId(item.projectId);

    setTimeout(() => {
      const el = document.getElementById(`project-card-${item.projectId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (targetProject && targetDeliverable) {
        setActiveDrawerProject(targetProject);
        setActiveDrawerDeliverable(targetDeliverable);
      }
    }, 180);

    setTimeout(() => {
      setHighlightedCardId(null);
    }, 3500);
  };

  // Dynamic KPI Metrics (Recalculated on Active Filter Results)
  const totalStudioProjects = filteredProjects.length;

  const allFilteredDeliverables = useMemo(() => filteredProjects.flatMap(p => p.deliverables || []), [filteredProjects]);
  const totalDeliverablesCount = allFilteredDeliverables.length;
  const completedDeliverablesCount = useMemo(() => {
    return allFilteredDeliverables.filter(d => {
      const s = (d.status || '').toLowerCase();
      return s.includes('done') || s.includes('complete');
    }).length;
  }, [allFilteredDeliverables]);

  const overallDeliverablesPercentage = totalDeliverablesCount > 0
    ? Math.round((completedDeliverablesCount / totalDeliverablesCount) * 100)
    : 0;

  // Active Filter Count for Badge
  const activeFilterCount = useMemo(() => {
    let c = 0;
    if (filters.pm !== 'all') c++;
    if (filters.status !== 'all') c++;
    if (filters.deliverable !== 'all') c++;
    if (filters.deadlineFilter !== 'all') c++;
    if (filters.dateScopeMode !== 'all') c++;
    return c;
  }, [filters]);

  // Dynamic Workflow Status Filter Options (includes None + all Studio Configured Statuses)
  const statusFilterOptions: Searchable3DCreamSelectOption[] = useMemo(() => {
    const opts: Searchable3DCreamSelectOption[] = [
      { value: 'all', label: 'All Workflow Statuses' },
      {
        value: '__NONE__',
        label: 'None (Status Not Set)',
        badge: 'Unset',
        badgeClassName: 'bg-stone-100 text-stone-700 border border-stone-300',
      },
    ];
    const seenNames = new Set<string>();
    for (const st of ppSettings.statuses || []) {
      const cleanName = (st.name || '').trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      if (seenNames.has(key)) continue;
      seenNames.add(key);
      const grp = normalizeStatusGroup(st.group, st.name);
      opts.push({
        value: cleanName,
        label: cleanName,
        badge: grp,
        badgeClassName:
          grp === 'Photos'
            ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
            : grp === 'Videos'
            ? 'bg-rose-50 text-rose-800 border border-rose-200'
            : grp === 'Printing'
            ? 'bg-purple-50 text-purple-800 border border-purple-200'
            : 'bg-amber-50 text-amber-800 border border-amber-200',
      });
    }
    return opts;
  }, [ppSettings.statuses]);

  // Dynamic Deliverable Filter Options (from Studio Settings + Active Project Cards)
  const deliverableFilterOptions: Searchable3DCreamSelectOption[] = useMemo(() => {
    const opts: Searchable3DCreamSelectOption[] = [
      { value: 'all', label: 'All Deliverables' },
    ];
    const titleToCat = new Map<string, { title: string; category: string }>();

    for (const cat of ppSettings.categories || []) {
      for (const p of cat.presets || []) {
        const norm = normalizePreset(p);
        const baseTitle = normalizeDeliverableBaseName(norm.title);
        if (!baseTitle) continue;
        const key = baseTitle.toLowerCase();
        if (!titleToCat.has(key)) {
          titleToCat.set(key, { title: baseTitle, category: cat.name });
        }
      }
    }

    for (const proj of projects) {
      if (proj.overall_status === 'trash' || proj.is_trash) continue;
      for (const d of proj.deliverables || []) {
        const baseTitle = normalizeDeliverableBaseName(d.title || '');
        if (!baseTitle) continue;
        const key = baseTitle.toLowerCase();
        if (!titleToCat.has(key)) {
          titleToCat.set(key, { title: baseTitle, category: d.category || 'Photos' });
        }
      }
    }

    const sortedItems = Array.from(titleToCat.values()).sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { sensitivity: 'base' })
    );

    for (const item of sortedItems) {
      opts.push({
        value: item.title,
        label: item.title,
        badge: item.category,
        badgeClassName:
          item.category === 'Photos'
            ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
            : item.category === 'Videos'
            ? 'bg-rose-50 text-rose-800 border border-rose-200'
            : 'bg-amber-50 text-amber-800 border border-amber-200',
      });
    }

    return opts;
  }, [ppSettings.categories, projects]);

  // Derived PM Filter Options Grouped Cleanly: In-House Team Members -> Freelancers -> Partners (Profile Pic + Name ONLY, NO inline tags!)
  const pmOptions: Searchable3DCreamSelectOption[] = useMemo(() => {
    const { inHouse, freelancers, vendors } = getGroupedTeamMembers(teamMembers || []);
    const getInit = (n: string) =>
      String(n || 'M')
        .split(' ')
        .filter(Boolean)
        .map((w) => w[0])
        .join('')
        .slice(0, 2)
        .toUpperCase() || 'M';

    const mapGroup = (list: any[], sectionHeader: string): Searchable3DCreamSelectOption[] =>
      list.map((m) => ({
        value: m.name,
        label: m.name,
        avatarUrl: m.avatar_url || undefined,
        initials: getInit(m.name),
        sectionHeader,
      }));

    return [
      { value: 'all', label: 'All Production Managers' },
      {
        value: 'unassigned',
        label: 'Unassigned (No PM)',
        badge: 'None',
        badgeClassName: 'bg-rose-100 text-rose-700 border border-rose-200',
      },
      ...mapGroup(inHouse, 'In-House Team Members'),
      ...mapGroup(freelancers, 'Freelancers'),
      ...mapGroup(vendors, 'Partners'),
    ];
  }, [teamMembers]);

  // Jump to project card from Overdue Modal
  const handleSelectOverdueItem = (projectId: string) => {
    setIsOverdueModalOpen(false);
    // Expand target project card
    setExpandedCards(prev => new Set([...Array.from(prev), projectId]));
    // Set highlight indicator
    setHighlightedCardId(projectId);

    // Smooth scroll to card
    setTimeout(() => {
      const el = document.getElementById(`project-card-${projectId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 150);

    // Clear highlight after 3.5s
    setTimeout(() => {
      setHighlightedCardId(null);
    }, 3500);
  };

  // Re-sync deliverables from Quotation
  const handleResyncQuotation = (projectId: string, clientId: string) => {
    const proj = projects.find(p => p.id === projectId);
    if (!proj) return;

    const client = clients.find(c => c.id === clientId) || { id: clientId, name: proj.client_name, lead_id: (proj as any).lead_id };
    const syncResult = autoSyncClientDeliverables(client, quotations, []);

    if (syncResult.wasSynced && syncResult.deliverables.length > 0) {
      const isDemo = isDemoDeliverables(proj.deliverables || []);
      // Preserve existing deliverables progress (status, assigned member, notes, drive links) only if not demo
      const existingMap = new Map<string, PostProductionDeliverable>();
      if (!isDemo) {
        (proj.deliverables || []).forEach(d => {
          const key = `${(d.segment || '').toLowerCase()}_${cleanDeliverableTitle(d.title || '').toLowerCase()}`;
          existingMap.set(key, d);
        });
      }

      const mergedDeliverables = syncResult.deliverables.map(newD => {
        const key = `${(newD.segment || '').toLowerCase()}_${cleanDeliverableTitle(newD.title || '').toLowerCase()}`;
        const existing = existingMap.get(key);
        if (existing) {
          return {
            ...newD,
            status: existing.status,
            assigned_member_id: existing.assigned_member_id,
            assigned_to: existing.assigned_to,
            due_date: existing.due_date,
            notes: existing.notes,
            comments_count: existing.comments_count,
            drive_link: (existing as any).drive_link,
          };
        }
        return newD;
      });

      // Retain custom deliverables created manually by user (avoid duplicate insertion)
      if (!isDemo) {
        (proj.deliverables || []).forEach(d => {
          if (d.is_custom) {
            const key = `${(d.segment || '').toLowerCase()}_${cleanDeliverableTitle(d.title || '').toLowerCase()}`;
            if (!mergedDeliverables.some(m => `${(m.segment || '').toLowerCase()}_${cleanDeliverableTitle(m.title || '').toLowerCase()}` === key)) {
              mergedDeliverables.push(d);
            }
          }
        });
      }

      // Final strict deduplication by segment + category + cleanTitle
      const finalCleanDelivs: PostProductionDeliverable[] = [];
      const seenSyncKeys = new Set<string>();
      for (const d of mergedDeliverables) {
        const key = `${(d.segment || 'Wedding').toLowerCase()}_${(d.category || 'Photos').toLowerCase()}_${cleanDeliverableTitle(d.title || '').toLowerCase()}`;
        if (!seenSyncKeys.has(key)) {
          seenSyncKeys.add(key);
          finalCleanDelivs.push(d);
        }
      }

      const updatedSegments = syncResult.enabledSegments && syncResult.enabledSegments.length > 0
        ? syncResult.enabledSegments
        : proj.enabled_segments;

      handleUpdateProject(projectId, {
        deliverables: finalCleanDelivs,
        quotation_id: syncResult.quotationId || proj.quotation_id,
        quotation_title: syncResult.quotationTitle || proj.quotation_title,
        enabled_segments: updatedSegments,
      });

      alert('Quotation deliverables successfully re-synced!');
    } else {
      alert('No approved or final quotation with deliverables found for this client.');
    }
  };

  // Open comment / activity drawer strictly on Revision Notes tab
  const handleOpenComments = (itemId: string, title: string) => {
    for (const p of projects) {
      const d = (p.deliverables || []).find(item => item.id === itemId);
      if (d) {
        setDrawerInitialTab('comments');
        setActiveDrawerProject(p);
        setActiveDrawerDeliverable(d);
        break;
      }
    }
  };

  // Open drive link strictly on Resource Links tab
  const handleOpenDrive = (itemId: string, currentLink: string) => {
    for (const p of projects) {
      const d = (p.deliverables || []).find(item => item.id === itemId);
      if (d) {
        setDrawerInitialTab('links');
        setActiveDrawerProject(p);
        setActiveDrawerDeliverable(d);
        break;
      }
    }
  };

  // Comprehensive deliverable update handler (links, comments, specs, etc.)
  const handleUpdateDeliverable = (deliverableId: string, updates: Partial<PostProductionDeliverable>) => {
    setProjects(prev => prev.map(p => {
      const hasItem = (p.deliverables || []).some(d => d.id === deliverableId);
      if (hasItem) {
        const updated = p.deliverables.map(d => {
          if (d.id === deliverableId) {
            return { ...d, ...updates };
          }
          return d;
        });
        handleUpdateProject(p.id, { deliverables: updated });
        return { ...p, deliverables: updated };
      }
      return p;
    }));

    if (activeDrawerDeliverable && activeDrawerDeliverable.id === deliverableId) {
      setActiveDrawerDeliverable(prev => prev ? { ...prev, ...updates } : null);
    }
  };

  // Update drive link from drawer
  const handleUpdateDriveLink = (deliverableId: string, driveLink: string) => {
    setProjects(prev => prev.map(p => {
      const hasItem = (p.deliverables || []).some(d => d.id === deliverableId);
      if (hasItem) {
        const updated = p.deliverables.map(d => {
          if (d.id === deliverableId) {
            return { ...d, drive_link: driveLink };
          }
          return d;
        });
        handleUpdateProject(p.id, { deliverables: updated });
        return { ...p, deliverables: updated };
      }
      return p;
    }));

    if (activeDrawerDeliverable && activeDrawerDeliverable.id === deliverableId) {
      setActiveDrawerDeliverable(prev => prev ? { ...prev, drive_link: driveLink } : null);
    }
  };

  // Update comment count from drawer
  const handleCommentCountChange = (deliverableId: string, count: number) => {
    setProjects(prev => prev.map(p => {
      const hasItem = (p.deliverables || []).some(d => d.id === deliverableId);
      if (hasItem) {
        const updated = p.deliverables.map(d => {
          if (d.id === deliverableId) {
            return { ...d, comments_count: count };
          }
          return d;
        });
        handleUpdateProject(p.id, { deliverables: updated });
        return { ...p, deliverables: updated };
      }
      return p;
    }));

    if (activeDrawerDeliverable && activeDrawerDeliverable.id === deliverableId) {
      setActiveDrawerDeliverable(prev => prev ? { ...prev, comments_count: count } : null);
    }
  };

  if (mounted && !isOwner && ppAccess === 'NONE') {
    return (
      <div className="min-h-screen bg-[#FDFBF7] dark:bg-[#121110] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 rounded-3xl p-8 text-center shadow-xl">
          <div className="w-16 h-16 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 flex items-center justify-center mx-auto mb-4 border border-rose-200 dark:border-rose-800">
            <Lock className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-black text-slate-900 dark:text-stone-100 mb-2">Restricted Access</h2>
          <p className="text-sm text-slate-600 dark:text-stone-400 mb-6">
            You do not have permission to view or manage Post-Production projects in this studio. Please contact your studio administrator for access.
          </p>
          <Link
            href="/workspace"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-bold transition shadow-sm"
          >
            Back to Workspace
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F5] dark:bg-[#121110] text-slate-900 dark:text-stone-100 pb-20 pt-2 px-4 sm:px-6 lg:px-8 py-3">
      <div className="w-full space-y-6">

        {/* ─────────────────────────────────────────────────────────────
            HEADER & TOP CONTROLS
        ───────────────────────────────────────────────────────────── */}
        <div className="bg-[#FFFDF9] dark:bg-[#181614] rounded-2xl p-6 border border-[#EAE5DA] dark:border-stone-800 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-500 via-yellow-500 to-amber-600 flex items-center justify-center shadow-md text-white font-bold">
              <Film className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl font-black tracking-tight text-slate-900 dark:text-stone-100">
                Post-Production
              </h1>
              <p className="text-xs text-slate-600 dark:text-stone-400 mt-0.5 font-medium">
                Manage all events, pre-wedding, wedding, and deliverables in one place.
              </p>
            </div>
          </div>
        </div>

        {/* ─────────────────────────────────────────────────────────────
            DYNAMIC KPI METRICS DASHBOARD (RECALCULATED ON ACTIVE FILTERS)
        ───────────────────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#FFFDF9] dark:bg-[#181614] p-5 rounded-2xl border border-[#EAE5DA] dark:border-stone-800 shadow-xs flex items-center justify-between hover:border-amber-300/80 transition-all">
            <div>
              <p className="text-[11px] font-extrabold text-slate-500 dark:text-stone-400 uppercase tracking-wider">
                Total Studio Projects
              </p>
              <h3 suppressHydrationWarning className="text-2xl font-black text-slate-900 dark:text-stone-100 mt-1">
                {mounted ? totalStudioProjects : 0} <span className="text-xs font-bold text-slate-500 dark:text-stone-400">Projects</span>
              </h3>
            </div>
            <div className="w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 flex items-center justify-center">
              <Layers className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-[#FFFDF9] dark:bg-[#181614] p-5 rounded-2xl border border-[#EAE5DA] dark:border-stone-800 shadow-xs flex items-center justify-between hover:border-amber-300/80 transition-all">
            <div>
              <p className="text-[11px] font-extrabold text-slate-500 dark:text-stone-400 uppercase tracking-wider">
                Overall Deliverables Done
              </p>
              <h3 suppressHydrationWarning className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
                {mounted ? overallDeliverablesPercentage : 0}%{' '}
                <span className="text-xs font-bold text-slate-500 dark:text-stone-400">
                  ({mounted ? completedDeliverablesCount : 0}/{mounted ? totalDeliverablesCount : 0})
                </span>
              </h3>
            </div>
            <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-[#FFFDF9] dark:bg-[#181614] p-5 rounded-2xl border border-[#EAE5DA] dark:border-stone-800 shadow-xs flex items-center justify-between hover:border-amber-300/80 transition-all">
            <div>
              <p className="text-[11px] font-extrabold text-slate-500 dark:text-stone-400 uppercase tracking-wider">
                Active Pipeline
              </p>
              <h3 suppressHydrationWarning className="text-2xl font-black text-blue-600 dark:text-blue-400 mt-1">
                {mounted ? activePipeline : 0} <span className="text-xs font-bold text-slate-500 dark:text-stone-400">Active</span>
              </h3>
            </div>
            <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 border border-blue-200 dark:border-blue-800 flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
          </div>

          <div 
            onClick={() => setIsOverdueModalOpen(true)}
            className="bg-[#FFFDF9] dark:bg-[#181614] p-5 rounded-2xl border border-[#EAE5DA] dark:border-stone-800 shadow-xs flex items-center justify-between hover:border-rose-400 dark:hover:border-rose-700 hover:shadow-md transition-all cursor-pointer group select-none"
            title="Click to view all overdue deliverables"
          >
            <div>
              <div className="flex items-center gap-1.5">
                <p className="text-[11px] font-extrabold text-slate-500 dark:text-stone-400 uppercase tracking-wider">
                  Delayed / Overdue
                </p>
                {mounted && overdueDeliverablesList.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400 border border-rose-200 dark:border-rose-900 animate-pulse">
                    View
                  </span>
                )}
              </div>
              <h3 suppressHydrationWarning className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1">
                {mounted ? delayedProjectsCount : 0}{' '}
                <span className="text-xs font-bold text-slate-500 dark:text-stone-400">
                  Projects ({mounted ? overdueDeliverablesList.length : 0} items)
                </span>
              </h3>
            </div>
            <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 flex items-center justify-center group-hover:scale-110 transition-transform shadow-2xs">
              <AlertTriangle className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* ─────────────────────────────────────────────────────────────
            SEARCH & GLOBAL MULTI-FILTER TRIGGER + ACTIVE / TRASH TOGGLE (STICKY)
        ───────────────────────────────────────────────────────────── */}
        <div className="sticky top-0 z-30 -mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 pt-2.5 pb-2 bg-[#FAF9F5]/95 dark:bg-[#121110]/95 backdrop-blur-md">
          <div className="bg-[#FFFDF9] dark:bg-[#181614] p-4 rounded-2xl border border-[#EAE5DA] dark:border-stone-800 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto flex-1">
            <div className="relative w-full sm:w-80 md:w-96">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search by client name, couple, PM, or event type..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2 text-xs bg-white dark:bg-stone-900 border border-[#EAE5DA] dark:border-stone-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/20 text-slate-900 dark:text-stone-100 placeholder:text-slate-400 font-medium"
              />
            </div>

            {/* Active (<= today) vs Upcoming (> today) vs Trash Segmented Switcher */}
            <div className="flex items-center bg-[#F4EFE6] dark:bg-stone-900/90 p-1 rounded-xl border border-[#E2D9CC] dark:border-stone-800 shadow-[inset_0_1px_2px_rgba(0,0,0,0.06)] self-stretch sm:self-auto flex-wrap gap-0.5">
              <button
                type="button"
                onClick={() => setPostProdTab('active')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
                  postProdTab === 'active'
                    ? 'bg-white dark:bg-stone-800 text-slate-900 dark:text-stone-100 shadow-xs border border-[#DDD5C7] dark:border-stone-700'
                    : 'text-slate-600 dark:text-stone-400 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5 text-amber-600" />
                <span>Active Projects</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                  postProdTab === 'active' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' : 'bg-slate-200/60 dark:bg-stone-800 text-slate-600 dark:text-stone-400'
                }`}>
                  {mounted ? activeProjectsCount : 0}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setPostProdTab('upcoming')}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
                  postProdTab === 'upcoming'
                    ? 'bg-white dark:bg-stone-800 text-indigo-900 dark:text-indigo-200 shadow-xs border border-indigo-300 dark:border-indigo-700'
                    : 'text-slate-600 dark:text-stone-400 hover:text-indigo-700'
                }`}
              >
                <Calendar className="w-3.5 h-3.5 text-indigo-600" />
                <span>Upcoming Projects</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                  postProdTab === 'upcoming' ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300' : 'bg-slate-200/60 dark:bg-stone-800 text-slate-600 dark:text-stone-400'
                }`}>
                  {mounted ? upcomingProjectsCount : 0}
                </span>
              </button>

              {!isAssignedOnly && canManagePostProduction && (
                <button
                  type="button"
                  onClick={() => setPostProdTab('trash')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-black transition-all flex items-center gap-2 cursor-pointer ${
                    postProdTab === 'trash'
                      ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 shadow-xs border border-rose-300 dark:border-rose-800'
                      : 'text-slate-600 dark:text-stone-400 hover:text-rose-600'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                  <span>Trash</span>
                  {mounted && trashedProjectsCount > 0 && (
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      postProdTab === 'trash' ? 'bg-rose-200 text-rose-900 dark:bg-rose-900 dark:text-rose-200' : 'bg-rose-100 text-rose-700'
                    }`}>
                      {trashedProjectsCount}
                    </span>
                  )}
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 w-full md:w-auto justify-end">
            <button
              type="button"
              onClick={() => setIsRemindersModalOpen(true)}
              className={`px-3.5 py-2 text-xs font-bold rounded-xl border transition-all flex items-center gap-2 cursor-pointer shadow-2xs ${
                dueRemindersCount > 0
                  ? 'bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100'
                  : 'bg-white dark:bg-stone-800 text-slate-700 dark:text-stone-200 border-[#EAE5DA] dark:border-stone-700 hover:border-amber-400'
              }`}
              title="Reminders & Upcoming Reminders"
            >
              <Bell className={`w-4 h-4 ${dueRemindersCount > 0 ? 'text-rose-600' : 'text-amber-600'}`} />
              <span>Reminders</span>
              {mounted && totalPendingRemindersCount > 0 && (
                <span className={`min-w-5 h-5 px-1 rounded-full font-black text-[10px] flex items-center justify-center ${
                  dueRemindersCount > 0 ? 'bg-rose-600 text-white' : 'bg-amber-100 text-amber-900'
                }`}>
                  {dueRemindersCount > 0 ? dueRemindersCount : totalPendingRemindersCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsFilterModalOpen(true)}
              className={`px-4 py-2 text-xs font-bold rounded-xl border transition-all flex items-center gap-2 cursor-pointer shadow-2xs ${
                activeFilterCount > 0
                  ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                  : 'bg-white dark:bg-stone-800 text-slate-700 dark:text-stone-200 border-[#EAE5DA] dark:border-stone-700 hover:border-amber-400'
              }`}
            >
              <Filter className="w-4 h-4" />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="w-5 h-5 rounded-full bg-white text-amber-700 font-black text-[10px] flex items-center justify-center">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>
          </div>
        </div>

        {/* Active Filter Highlight Strip (Pulsing Chips + One-Click Reset) */}
        {activeFilterCount > 0 && (
          <div className="bg-[#FFF9E6] dark:bg-amber-950/30 px-4 py-2.5 rounded-2xl border border-amber-300 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-black uppercase tracking-wider text-amber-950 dark:text-amber-200 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                <span>Active Filters ({filteredProjects.length} Matched):</span>
              </span>

              {filters.pm !== 'all' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-white border border-amber-300 text-amber-950">
                  PM: {filters.pm}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, pm: 'all' }))}
                    className="text-stone-400 hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {filters.deliverable !== 'all' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-white border border-amber-300 text-amber-950">
                  Deliverable: {filters.deliverable}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, deliverable: 'all' }))}
                    className="text-stone-400 hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {filters.status !== 'all' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-white border border-amber-300 text-amber-950">
                  Status: {filters.status === '__NONE__' ? 'None (Not Set)' : filters.status}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, status: 'all' }))}
                    className="text-stone-400 hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {filters.deadlineFilter !== 'all' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-white border border-amber-300 text-amber-950">
                  Deadline:{' '}
                  {filters.deadlineFilter === 'not_selected'
                    ? 'Not Selected'
                    : filters.deadlineFilter === 'overdue'
                    ? 'Overdue'
                    : 'Deadline Set'}
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, deadlineFilter: 'all' }))}
                    className="text-stone-400 hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}

              {filters.dateScopeMode !== 'all' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold bg-white border border-amber-300 text-amber-950">
                  <Calendar className="w-3 h-3 text-amber-600" />
                  <span>
                    {filters.dateScopeMode === 'year'
                      ? `Year ${filters.dateScopeYear}`
                      : filters.dateScopeMode === 'month'
                      ? `${
                          filters.dateScopeMonth === 'All'
                            ? 'All Months'
                            : [
                                'Jan',
                                'Feb',
                                'Mar',
                                'Apr',
                                'May',
                                'Jun',
                                'Jul',
                                'Aug',
                                'Sep',
                                'Oct',
                                'Nov',
                                'Dec',
                              ][Number(filters.dateScopeMonth)] || 'Month'
                        } ${filters.dateScopeYear}`
                      : `${filters.dateScopeStartDate || '...'} → ${filters.dateScopeEndDate || '...'}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setFilters((f) => ({ ...f, dateScopeMode: 'all' }))}
                    className="text-stone-400 hover:text-rose-600 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() =>
                setFilters({
                  pm: 'all',
                  status: 'all',
                  deliverable: 'all',
                  deadlineFilter: 'all',
                  dateScopeMode: 'all',
                  dateScopeYear: new Date().getFullYear(),
                  dateScopeMonth: 'All',
                  dateScopeStartDate: '',
                  dateScopeEndDate: '',
                })
              }
              className="text-xs font-black text-rose-600 hover:text-rose-700 hover:underline cursor-pointer shrink-0"
            >
              Clear All
            </button>
          </div>
        )}

        {/* ─────────────────────────────────────────────────────────────
            CLIENT POST-PRODUCTION CARDS LIST
        ───────────────────────────────────────────────────────────── */}
        {loading && projects.length === 0 ? (
          <StudioCoreLiquidLoader label="Loading Segmented Production Pipelines..." fullscreen={false} />
        ) : filteredProjects.length === 0 ? (
          <div className="bg-[#FFFDF9] dark:bg-[#181614] p-12 rounded-2xl border border-dashed border-amber-300/80 text-center space-y-4 shadow-xs">
            <div className={`w-14 h-14 rounded-2xl mx-auto flex items-center justify-center ${
              postProdTab === 'trash' ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400' : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400'
            }`}>
              {postProdTab === 'trash' ? <Trash2 className="w-7 h-7" /> : <Film className="w-7 h-7" />}
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-stone-100">
                {postProdTab === 'trash'
                  ? 'Trash is Empty'
                  : postProdTab === 'upcoming'
                  ? 'No Upcoming Projects Found'
                  : 'No Active Post-Production Projects Match Filters'}
              </h3>
              <p className="text-xs text-slate-600 dark:text-stone-400 max-w-md mx-auto mt-1">
                {postProdTab === 'trash'
                  ? 'No deleted post-production projects found in trash. Deleted cards can be restored anytime from here.'
                  : postProdTab === 'upcoming'
                  ? 'Projects with event dates after today will automatically appear here in chronological order.'
                  : 'Try adjusting your search criteria or filter settings, or check the Upcoming Projects tab for future shoots.'}
              </p>
            </div>
            {activeFilterCount > 0 && postProdTab !== 'trash' && (
              <button
                type="button"
                onClick={() => setFilters({
                  pm: 'all',
                  status: 'all',
                  deliverable: 'all',
                  deadlineFilter: 'all',
                  dateScopeMode: 'all',
                  dateScopeYear: new Date().getFullYear(),
                  dateScopeMonth: 'All',
                  dateScopeStartDate: '',
                  dateScopeEndDate: '',
                })}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-amber-800 dark:text-amber-300 bg-amber-100/70 hover:bg-amber-200/80 rounded-xl transition cursor-pointer"
              >
                Reset All Filters
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {filteredProjects.map((project) => (
              <PostProductionCard
                key={project.id}
                project={project}
                teamMembers={teamMembers}
                quotations={quotations}
                eventTypes={eventTypes}
                isExpanded={expandedCards.has(project.id)}
                isHighlighted={
                  highlightedCardId === project.id ||
                  (hasDeliverableLevelFilter &&
                    (highlightedDeliverablesByProject.get(project.id)?.size || 0) > 0)
                }
                highlightedDeliverableIds={highlightedDeliverablesByProject.get(project.id)}
                hasActiveDeliverableFilter={hasDeliverableLevelFilter}
                canManage={canManagePostProduction}
                isAllView={isAllView}
                isAssignedView={isAssignedOnly}
                isReadOnly={isReadOnly}
                isOwner={isOwner}
                currentMemberId={effectiveMemberId}
                currentUser={{ id: userId || undefined, name: userName || undefined, role: userRole || undefined }}
                onToggleExpand={() => toggleCardExpansion(project.id)}
                onUpdateProject={handleUpdateProject}
                onOpenComments={handleOpenComments}
                onOpenDrive={handleOpenDrive}
                onResyncQuotation={canManagePostProduction && !isReadOnly && !isAllView ? () => handleResyncQuotation(project.id, project.client_id) : undefined}
                onDeleteProject={(id) => handleUpdateProject(id, { overall_status: 'trash' as any })}
                onRestoreProject={handleRestoreProject}
                onPermanentDeleteProject={handlePermanentDeleteProject}
              />
            ))}
          </div>
        )}

        {/* ─────────────────────────────────────────────────────────────
            GLOBAL MULTI-FILTER DRAWER / MODAL
        ───────────────────────────────────────────────────────────── */}
        <PostProductionFilterModal
          isOpen={isFilterModalOpen}
          onClose={() => setIsFilterModalOpen(false)}
          filters={filters}
          onChangeFilters={setFilters}
          pmOptions={pmOptions}
          statusOptions={statusFilterOptions}
          deliverableOptions={deliverableFilterOptions}
          totalProjectsCount={projects.length}
          filteredProjectsCount={filteredProjects.length}
        />

        {/* ─────────────────────────────────────────────────────────────
            OVERDUE & DELAYED DELIVERABLES CENTER MODAL
        ───────────────────────────────────────────────────────────── */}
        <PostProductionOverdueModal
          isOpen={isOverdueModalOpen}
          onClose={() => setIsOverdueModalOpen(false)}
          overdueItems={overdueDeliverablesList}
          onSelectProject={handleSelectOverdueItem}
        />

        {/* Reminders Modal (Due / Past + Upcoming + Mark Done) */}
        <PostProductionRemindersModal
          isOpen={isRemindersModalOpen}
          onClose={() => setIsRemindersModalOpen(false)}
          reminders={postProductionReminders}
          onMarkDone={handleMarkReminderDone}
          onSelectReminder={handleSelectReminderItem}
        />

        {/* ─────────────────────────────────────────────────────────────
            DELIVERABLE ACTIVITY & COMMENT SLIDEOUT DRAWER
        ───────────────────────────────────────────────────────────── */}
        <DeliverableCommentDrawer
          isOpen={Boolean(activeDrawerDeliverable)}
          onClose={() => {
            setActiveDrawerDeliverable(null);
            setActiveDrawerProject(null);
          }}
          deliverable={activeDrawerDeliverable}
          projectId={activeDrawerProject?.id}
          clientId={activeDrawerProject?.client_id}
          workspaceId={activeDrawerProject?.workspace_id || workspaceId || undefined}
          initialTab={drawerInitialTab}
          canManage={canManagePostProduction}
          isAllView={isAllView}
          isAssignedView={isAssignedOnly}
          isReadOnly={isReadOnly}
          currentUser={{ id: userId || undefined, name: userName || undefined, role: userRole || undefined }}
          onUpdateDriveLink={handleUpdateDriveLink}
          onCommentCountChange={handleCommentCountChange}
          onUpdateDeliverable={handleUpdateDeliverable}
        />

      </div>
    </div>
  );
}
