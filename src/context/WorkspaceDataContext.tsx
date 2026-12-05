'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { getFastAccessToken } from '@/lib/client-auth-fetch';
import { useWorkspace } from '@/lib/context/BhamstraContext';
import { 
  WorkspaceEventType, 
  WorkspaceCrewRole, 
  WorkspaceQuotationSettings,
  DEFAULT_EVENT_TYPES,
  DEFAULT_CREW_ROLES,
  fetchWorkspaceEventTypes,
  fetchWorkspaceCrewRoles,
  fetchWorkspaceQuotationSettings,
  getRoleShortCode as computeRoleShortCode
} from '@/lib/workspace-settings';
import { fetchWorkspaceMemberRatesMap } from '@/lib/team-finance-sync';

export interface WorkspaceDataContextType {
  workspaceMembers: any[];
  crewRoles: WorkspaceCrewRole[];
  eventTypes: WorkspaceEventType[];
  eventTypesList: string[];
  quotationSettings: WorkspaceQuotationSettings | null;
  memberRatesMap: Record<string, any>;
  loading: boolean;
  refreshCatalog: (catalog?: 'all' | 'members' | 'roles' | 'events' | 'settings', force?: boolean) => Promise<void>;
  getMemberById: (id: string) => any | undefined;
  getRoleByName: (name: string) => WorkspaceCrewRole | undefined;
  getRoleShortCode: (name: string) => string;
}

const DEFAULT_CONTEXT: WorkspaceDataContextType = {
  workspaceMembers: [],
  crewRoles: DEFAULT_CREW_ROLES,
  eventTypes: DEFAULT_EVENT_TYPES,
  eventTypesList: DEFAULT_EVENT_TYPES.map(e => e.name),
  quotationSettings: null,
  memberRatesMap: {},
  loading: false,
  refreshCatalog: async () => {},
  getMemberById: () => undefined,
  getRoleByName: () => undefined,
  getRoleShortCode: (name: string) => name ? name.slice(0, 2).toUpperCase() : 'CR',
};

const WorkspaceDataContext = createContext<WorkspaceDataContextType>(DEFAULT_CONTEXT);

export function WorkspaceDataProvider({ children }: { children: React.ReactNode }) {
  const { workspaceId, userId } = useWorkspace();
  const effectiveWsId = workspaceId || userId || '';

  const [workspaceMembers, setWorkspaceMembers] = useState<any[]>([]);
  const [crewRoles, setCrewRoles] = useState<WorkspaceCrewRole[]>(DEFAULT_CREW_ROLES);
  const [eventTypes, setEventTypes] = useState<WorkspaceEventType[]>(DEFAULT_EVENT_TYPES);
  const [quotationSettings, setQuotationSettings] = useState<WorkspaceQuotationSettings | null>(null);
  const [memberRatesMap, setMemberRatesMap] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState<boolean>(true);

  const initialLoadDone = useRef(false);
  const lastFetchedAt = useRef<number>(0);
  const inFlightAllRef = useRef<Promise<void> | null>(null);
  const STALE_TIME = 1000 * 60 * 5; // 5 minutes cache

  // 1. Fetch Members & Isolated Rates (Parallelized & Slim Column Selection — avoids 763KB avatar/blob payloads on every route)
  const loadMembersCatalog = useCallback(async (targetWs: string) => {
    if (!targetWs) return;
    try {
      const [ratesMap, token] = await Promise.all([
        fetchWorkspaceMemberRatesMap(targetWs),
        getFastAccessToken()
      ]);

      setMemberRatesMap(ratesMap || {});

      const [apiRes, fwRes] = await Promise.all([
        fetch(`/api/workspace/members?workspace_id=${targetWs}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }).then(r => r.json()).catch(() => null),
        Promise.resolve(
          supabase
            .from('fw_team_members')
            .select('id, user_id, name, email, phone_number, country_code, primary_role, roles, role_code, member_types, primary_type, default_daily_rate, payout_frequency, default_currency, is_sales_person')
            .eq('user_id', targetWs)
        ).catch(() => ({ data: null }))
      ]);

      let combined: any[] = [];
      if (apiRes?.success && Array.isArray(apiRes.members)) {
        combined = apiRes.members.map((m: any) => ({
          ...m,
          default_daily_rate: typeof ratesMap[m.id] === 'object' ? ratesMap[m.id].rate : (ratesMap[m.id] != null ? ratesMap[m.id] : (m.default_daily_rate || 0)),
          payout_frequency: typeof ratesMap[m.id] === 'object' && ratesMap[m.id].frequency ? ratesMap[m.id].frequency : (m.payout_frequency || 'daily'),
        }));
      }

      // Fallback merge from fw_team_members
      try {
        const fwData = (fwRes as any)?.data;
        if (fwData && fwData.length > 0) {
          fwData.forEach((f: any) => {
            const exists = combined.some(c => c.id === f.id || (f.email && c.email && c.email.trim().toLowerCase() === f.email.trim().toLowerCase()));
            if (!exists) {
              combined.push({
                id: f.id,
                name: f.name,
                email: f.email || '',
                phone: f.phone_number ? `${f.country_code || '+91'} ${f.phone_number}` : '',
                primary_role: f.primary_role || 'Crew',
                roles: [f.primary_role || 'Crew'],
                member_types: f.member_types || ['IN_HOUSE'],
                primary_type: f.primary_type || 'IN_HOUSE',
                avatar_url: f.avatar_url || '',
                status: 'ACTIVE',
                default_daily_rate: typeof ratesMap[f.id] === 'object' ? ratesMap[f.id].rate : (ratesMap[f.id] != null ? ratesMap[f.id] : (f.default_daily_rate || 0)),
                payout_frequency: typeof ratesMap[f.id] === 'object' && ratesMap[f.id].frequency ? ratesMap[f.id].frequency : (f.payout_frequency || 'daily'),
                default_currency: f.default_currency || 'INR',
              });
            }
          });
        }
      } catch (_) {}

      setWorkspaceMembers(combined);
    } catch (err) {
      console.warn('[WorkspaceData] loadMembersCatalog error:', err);
    }
  }, []);

  // 2. Fetch Crew Roles
  const loadRolesCatalog = useCallback(async (targetWs: string) => {
    try {
      const roles = await fetchWorkspaceCrewRoles(targetWs);
      if (roles && roles.length > 0) {
        setCrewRoles(roles);
      }
    } catch (err) {
      console.warn('[WorkspaceData] loadRolesCatalog error:', err);
    }
  }, []);

  // 3. Fetch Event Types
  const loadEventTypesCatalog = useCallback(async (targetWs: string) => {
    try {
      const evTypes = await fetchWorkspaceEventTypes(targetWs);
      if (evTypes && evTypes.length > 0) {
        setEventTypes(evTypes);
      }
    } catch (err) {
      console.warn('[WorkspaceData] loadEventTypesCatalog error:', err);
    }
  }, []);

  // 4. Fetch Quotation Settings
  const loadSettingsCatalog = useCallback(async (targetWs: string) => {
    try {
      const settings = await fetchWorkspaceQuotationSettings(targetWs);
      if (settings) {
        setQuotationSettings(settings);
      }
    } catch (err) {
      console.warn('[WorkspaceData] loadSettingsCatalog error:', err);
    }
  }, []);

  // Single Central Mount Fetcher with 5-minute staleTime cache & keepPreviousData
  const refreshCatalog = useCallback(async (
    catalog: 'all' | 'members' | 'roles' | 'events' | 'settings' = 'all',
    force: boolean = false
  ) => {
    if (!effectiveWsId) return;

    const now = Date.now();
    if (!force && catalog === 'all' && now - lastFetchedAt.current < STALE_TIME && workspaceMembers.length > 0) {
      // Catalog data is fresh within 5 minutes, retain in-memory state without unmounting
      return;
    }

    if (catalog === 'all') {
      if (inFlightAllRef.current) {
        return inFlightAllRef.current;
      }
      // keepPreviousData: only set full blocking loading state on true cold starts
      if (workspaceMembers.length === 0) {
        setLoading(true);
      }
      const run = Promise.all([
        loadMembersCatalog(effectiveWsId),
        loadRolesCatalog(effectiveWsId),
        loadEventTypesCatalog(effectiveWsId),
        loadSettingsCatalog(effectiveWsId),
      ])
        .then(() => {
          lastFetchedAt.current = Date.now();
        })
        .finally(() => {
          setLoading(false);
          inFlightAllRef.current = null;
        });
      inFlightAllRef.current = run;
      await run;
    } else if (catalog === 'members') {
      await loadMembersCatalog(effectiveWsId);
    } else if (catalog === 'roles') {
      await loadRolesCatalog(effectiveWsId);
    } else if (catalog === 'events') {
      await loadEventTypesCatalog(effectiveWsId);
    } else if (catalog === 'settings') {
      await loadSettingsCatalog(effectiveWsId);
    }
  }, [effectiveWsId, workspaceMembers.length, loadMembersCatalog, loadRolesCatalog, loadEventTypesCatalog, loadSettingsCatalog]);

  // Hydrate cached catalog from localStorage (shared across all Chrome tabs) or sessionStorage for 0ms multi-tab open
  useEffect(() => {
    if (!effectiveWsId || typeof window === 'undefined') return;
    try {
      const cacheKey = `sc_ws_catalog_v1_${effectiveWsId}`;
      const cached = localStorage.getItem(cacheKey) || sessionStorage.getItem(cacheKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (parsed && Date.now() - (parsed.ts || 0) < STALE_TIME) {
          if (Array.isArray(parsed.workspaceMembers)) setWorkspaceMembers(parsed.workspaceMembers);
          if (Array.isArray(parsed.crewRoles) && parsed.crewRoles.length > 0) setCrewRoles(parsed.crewRoles);
          if (Array.isArray(parsed.eventTypes) && parsed.eventTypes.length > 0) setEventTypes(parsed.eventTypes);
          if (parsed.quotationSettings) setQuotationSettings(parsed.quotationSettings);
          if (parsed.memberRatesMap) setMemberRatesMap(parsed.memberRatesMap);
          lastFetchedAt.current = parsed.ts;
          setLoading(false);
        }
      }
    } catch (_) {}
  }, [effectiveWsId, STALE_TIME]);

  // Initial mount trigger: strictly runs on authenticated workspace routes only
  useEffect(() => {
    const path = typeof window !== 'undefined' ? window.location.pathname : '';
    const isPublic = 
      !path || 
      path === '/' || 
      path === '/login' || 
      path.startsWith('/login') || 
      path === '/signup' || 
      path.startsWith('/signup') || 
      path === '/pricing' || 
      path === '/features' ||
      path === '/book-demo' ||
      path === '/free-trial' ||
      path.startsWith('/g/') || 
      path.startsWith('/p/') || 
      path.startsWith('/r/') || 
      path.startsWith('/sushant');

    if (isPublic) return;

    if (effectiveWsId && !initialLoadDone.current) {
      initialLoadDone.current = true;
      refreshCatalog('all');
    }
  }, [effectiveWsId, refreshCatalog]);

  // Listen for broadcast events across tabs / modules to update cache in-memory
  useEffect(() => {
    const handleEventsUpdate = () => refreshCatalog('events', true);
    const handleRolesUpdate = () => refreshCatalog('roles', true);
    const handleMembersUpdate = () => refreshCatalog('members', true);
    const handleSettingsUpdate = () => refreshCatalog('settings', true);

    window.addEventListener('workspace_event_types_updated', handleEventsUpdate);
    window.addEventListener('workspace_crew_roles_updated', handleRolesUpdate);
    window.addEventListener('team_members_updated', handleMembersUpdate);
    window.addEventListener('workspace_settings_updated', handleSettingsUpdate);

    return () => {
      window.removeEventListener('workspace_event_types_updated', handleEventsUpdate);
      window.removeEventListener('workspace_crew_roles_updated', handleRolesUpdate);
      window.removeEventListener('team_members_updated', handleMembersUpdate);
      window.removeEventListener('workspace_settings_updated', handleSettingsUpdate);
    };
  }, [refreshCatalog]);

  useEffect(() => {
    if (!effectiveWsId || loading || typeof window === 'undefined') return;
    if (workspaceMembers.length === 0 && !quotationSettings) return;
    try {
      const slimMembers = workspaceMembers.map((m: any) => ({
        ...m,
        avatar_url: typeof m.avatar_url === 'string' && m.avatar_url.length > 512 ? '' : (m.avatar_url || ''),
      }));
      const payloadStr = JSON.stringify({
        ts: Date.now(),
        workspaceMembers: slimMembers,
        crewRoles,
        eventTypes,
        quotationSettings,
        memberRatesMap,
      });
      const cacheKey = `sc_ws_catalog_v1_${effectiveWsId}`;
      sessionStorage.setItem(cacheKey, payloadStr);
      localStorage.setItem(cacheKey, payloadStr);
    } catch (_) {}
  }, [effectiveWsId, loading, workspaceMembers, crewRoles, eventTypes, quotationSettings, memberRatesMap]);

  // Fast Lookups
  const getMemberById = useCallback((id: string) => {
    return workspaceMembers.find(m => m.id === id);
  }, [workspaceMembers]);

  const getRoleByName = useCallback((name: string) => {
    const clean = (name || '').trim().toLowerCase();
    return crewRoles.find(r => r.name.toLowerCase() === clean);
  }, [crewRoles]);

  const getRoleShortCode = useCallback((name: string) => {
    return computeRoleShortCode(name, crewRoles);
  }, [crewRoles]);

  const eventTypesList = React.useMemo(() => {
    return eventTypes.map(e => e.name);
  }, [eventTypes]);

  return (
    <WorkspaceDataContext.Provider
      value={{
        workspaceMembers,
        crewRoles,
        eventTypes,
        eventTypesList,
        quotationSettings,
        memberRatesMap,
        loading,
        refreshCatalog,
        getMemberById,
        getRoleByName,
        getRoleShortCode,
      }}
    >
      {children}
    </WorkspaceDataContext.Provider>
  );
}

export function useWorkspaceData() {
  const context = useContext(WorkspaceDataContext);
  if (!context) {
    return DEFAULT_CONTEXT;
  }
  return context;
}
