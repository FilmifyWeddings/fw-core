'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';

export interface MemberPermissions {
  leads_access: 'NONE' | 'ASSIGNED_VIEW' | 'ASSIGNED_EDIT' | 'ALL_VIEW' | 'ALL_MANAGE' | 'ALL_EDIT' | 'ASSIGNED_ONLY' | 'VIEW_ALL' | 'FULL_EDIT';
  quotations_access: 'NONE' | 'VIEW' | 'VIEW_ONLY' | 'MANAGE';
  team_manager_access: 'NONE' | 'ASSIGNED_OWN_ROLE' | 'ASSIGNED_FULL_CREW' | 'ASSIGNED_ONLY_VIEW' | 'ASSIGNED_FULL_TEAM_VIEW' | 'ALL_VIEW' | 'ALL_MANAGE' | 'VIEW_ASSIGNED' | 'MANAGE_ALL';
  post_production_access: 'NONE' | 'ASSIGNED_VIEW' | 'ASSIGNED_EDIT' | 'ASSIGNED_ONLY' | 'ALL_VIEW' | 'ALL_MANAGE' | 'FULL_ACCESS';
  finance_access: 'NONE' | 'VIEW' | 'VIEW_ONLY' | 'MANAGE';
  clients_access?: 'NONE' | 'ASSIGNED_VIEW' | 'ASSIGNED_EDIT' | 'ALL_VIEW' | 'ALL_MANAGE' | string;
  client_modules_access?: string[];
}

export interface WorkspaceOption {
  workspaceId: string;
  studioName: string;
  studioSlug?: string;
  userRole: 'OWNER' | 'MANAGER' | 'FREELANCER' | 'PHOTOGRAPHER' | 'CINEMATOGRAPHER' | 'EDITOR' | 'ALBUM_LAB' | string;
  isOwner: boolean;
  memberId?: string;
  memberName?: string;
  memberEmail?: string;
  memberPhone?: string;
  roles?: string[];
  member_types?: string[];
  primary_type?: string;
  has_attendance?: boolean;
  permissions?: MemberPermissions;
  avatarUrl?: string;
  ownerEmail?: string;
}

interface WorkspaceConfig {
  logoUrl?: string;
  themeColor?: string;
  customDomain?: string;
  pinLockEnabled?: boolean;
}

interface BhamstraContextType {
  userId: string | null;
  userEmail: string | null;
  userName: string | null;
  workspaceId: string | null;
  workspaceName: string;
  activeWorkspace: WorkspaceOption | null;
  availableWorkspaces: WorkspaceOption[];
  isOwner: boolean;
  userRole: string;
  permissions: MemberPermissions;
  activeEventId: string | null;
  currentClientStatus: 'lead' | 'client' | 'event' | null;
  sessionShootState: 'reached' | 'started' | 'end' | 'completed' | null;
  workspaceConfig: WorkspaceConfig;
  loading: boolean;
  isReady: boolean;
  isSessionRefreshing: boolean;
  setActiveEventId: (eventId: string | null) => void;
  setCurrentClientStatus: (status: 'lead' | 'client' | 'event' | null) => void;
  setSessionShootState: (state: 'reached' | 'started' | 'end' | 'completed' | null) => void;
  switchWorkspace: (workspaceId: string) => Promise<void>;
  refreshContext: (force?: boolean) => Promise<void>;
  updateWorkspaceConfig: (config: Partial<WorkspaceConfig>) => Promise<void>;
}

export const DEFAULT_OWNER_PERMISSIONS: MemberPermissions = {
  leads_access: 'ALL_MANAGE',
  quotations_access: 'MANAGE',
  team_manager_access: 'ALL_MANAGE',
  post_production_access: 'ALL_MANAGE',
  finance_access: 'MANAGE',
  clients_access: 'ALL_MANAGE',
  client_modules_access: ['overview', 'quotations', 'events', 'moodboard', 'tasks', 'post_production', 'finance'],
};

export const DEFAULT_MEMBER_PERMISSIONS: MemberPermissions = {
  leads_access: 'NONE',
  quotations_access: 'NONE',
  team_manager_access: 'NONE',
  post_production_access: 'NONE',
  finance_access: 'NONE',
  clients_access: 'NONE',
  client_modules_access: ['overview', 'quotations', 'events', 'moodboard', 'tasks', 'post_production', 'finance'],
};

export const ALL_STUDIOS_WORKSPACE: WorkspaceOption = {
  workspaceId: 'all',
  studioName: 'All Studios (Consolidated)',
  studioSlug: 'all',
  userRole: 'CREW',
  isOwner: false,
  permissions: {
    leads_access: 'NONE',
    quotations_access: 'NONE',
    team_manager_access: 'ASSIGNED_OWN_ROLE',
    post_production_access: 'ASSIGNED_VIEW',
    finance_access: 'NONE',
    clients_access: 'ASSIGNED_VIEW',
    client_modules_access: ['overview', 'events', 'tasks', 'post_production'],
  },
};

const DEFAULT_FALLBACK_CONTEXT: BhamstraContextType = {
  userId: null,
  userEmail: null,
  userName: null,
  workspaceId: null,
  workspaceName: 'StudioCore',
  activeWorkspace: null,
  availableWorkspaces: [],
  isOwner: true,
  userRole: 'OWNER',
  permissions: DEFAULT_OWNER_PERMISSIONS,
  activeEventId: null,
  currentClientStatus: null,
  sessionShootState: null,
  workspaceConfig: {},
  loading: false,
  isReady: true,
  isSessionRefreshing: false,
  setActiveEventId: () => {},
  setCurrentClientStatus: () => {},
  setSessionShootState: () => {},
  updateWorkspaceConfig: async () => {},
  switchWorkspace: async () => {},
  refreshContext: async () => {},
};

const BhamstraContext = createContext<BhamstraContextType>(DEFAULT_FALLBACK_CONTEXT);

export function BhamstraProvider({ children }: { children: React.ReactNode }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userName, setUserName] = useState<string | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [workspaceName, setWorkspaceName] = useState<string>('My Studio');
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceOption | null>(null);
  const [availableWorkspaces, setAvailableWorkspaces] = useState<WorkspaceOption[]>([]);
  const [isOwner, setIsOwner] = useState<boolean>(true);
  const [userRole, setUserRole] = useState<string>('OWNER');
  const [permissions, setPermissions] = useState<MemberPermissions>(DEFAULT_OWNER_PERMISSIONS);
  const [activeEventId, setActiveEventId] = useState<string | null>(null);
  const [currentClientStatus, setCurrentClientStatus] = useState<'lead' | 'client' | 'event' | null>(null);
  const [sessionShootState, setSessionShootState] = useState<'reached' | 'started' | 'end' | 'completed' | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [isSessionRefreshing, setIsSessionRefreshing] = useState<boolean>(false);
  const [workspaceConfig, setWorkspaceConfig] = useState<WorkspaceConfig>({
    themeColor: '#f97316',
    pinLockEnabled: false,
  });

  const hasFetchedRef = useRef(false);
  const inFlightRefreshRef = useRef<Promise<void> | null>(null);
  const lastRefreshedAtRef = useRef<number>(0);

  // 0ms Optimistic LocalStorage Hydration: Eliminates empty screen / blocking spinner on repeat visits
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const cachedWsJson = localStorage.getItem('sc_cached_workspaces');
      const cachedActiveId = localStorage.getItem('sc_active_workspace_id');
      const cachedUserId = localStorage.getItem('sc_user_id');
      const cachedUserEmail = localStorage.getItem('sc_user_email');
      if (cachedUserId) setUserId(cachedUserId);
      if (cachedUserEmail) setUserEmail(cachedUserEmail);
      const isPure = localStorage.getItem('sc_is_pure_freelancer') === 'true';
      if (cachedWsJson) {
        const parsed = JSON.parse(cachedWsJson);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setAvailableWorkspaces(parsed);
          const urlParams = new URLSearchParams(window.location.search);
          const targetId = urlParams.get('studio') || urlParams.get('ws') || cachedActiveId;
          const found = parsed.find((w: any) => w.workspaceId === targetId || w.studioSlug === targetId) || parsed[0];
          if (found) {
            setActiveWorkspace(found);
            setWorkspaceId(found.workspaceId);
            setWorkspaceName(found.studioName);
            setIsOwner(Boolean(found.isOwner));
            setUserRole(found.userRole || 'FREELANCER');
            if (found.permissions) setPermissions(found.permissions);
            setLoading(false);
          }
        }
      }
    } catch (_) {}
  }, []);

  const refreshContext = useCallback(async (force = false) => {
    if (!force && hasFetchedRef.current) return;
    if (inFlightRefreshRef.current) {
      return inFlightRefreshRef.current;
    }
    hasFetchedRef.current = true;

    const runRefresh = async () => {
      try {
        setIsSessionRefreshing(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user) {
        // 🛡️ CRITICAL MOBILE HYDRATION GUARD: Never wipe active workspace on sleep-wake or token refresh!
        // Only clear state if there is truly no cached user or session
        const storedUid = typeof window !== 'undefined' ? localStorage.getItem('sc_user_id') : null;
        if (!storedUid && !userId) {
          setUserId(null);
          setUserEmail(null);
          setUserName(null);
          setWorkspaceId(null);
          setAvailableWorkspaces([]);
          setActiveWorkspace(null);
        }
        setLoading(false);
        setIsSessionRefreshing(false);
        return;
      }

      const uId = session.user.id;
      const uEmail = session.user.email || '';
      const metaName = session.user.user_metadata?.full_name || session.user.user_metadata?.name || '';

      let cachedName: string | null = null;
      let cachedStudio: string | null = null;
      let cachedAvatar: string | null = null;
      if (typeof window !== 'undefined') {
        cachedName = localStorage.getItem('sc_user_name');
        cachedStudio = localStorage.getItem('sc_studio_name') || localStorage.getItem('fw_studio_name');
        cachedAvatar = localStorage.getItem('sc_avatar_url');
      }

      setUserId(uId);
      setUserEmail(uEmail || null);
      if (typeof window !== 'undefined') {
        localStorage.setItem('sc_user_id', uId);
        if (uEmail) localStorage.setItem('sc_user_email', uEmail);
      }
      setUserName(cachedName || metaName || activeWorkspace?.memberName || null);

      const ownerStudioName = cachedStudio || session.user.user_metadata?.workspace_name || 'My Studio';
      let profile: any = null;

      const ownerOption: WorkspaceOption = {
        workspaceId: uId,
        studioName: ownerStudioName,
        userRole: 'OWNER',
        isOwner: true,
        permissions: DEFAULT_OWNER_PERMISSIONS,
        avatarUrl: cachedAvatar || session.user.user_metadata?.avatar_url || '',
        ownerEmail: uEmail,
      };

      const workspaceList: WorkspaceOption[] = [ownerOption];

      // 1 & 2. Single-hop Multi-Tenant Workspaces + Profile Summary fetch (Zero Waterfall)
      let isPureFreelancer = false;
      try {
        if (session?.access_token) {
          const apiRes = await fetch('/api/workspace/my-workspaces', {
            headers: { Authorization: `Bearer ${session.access_token}` }
          });
          const apiJson = await apiRes.json();
          if (apiJson.profileSummary) {
            profile = {
              full_name: apiJson.profileSummary.fullName,
              workspace_name: apiJson.profileSummary.studioName,
              avatar_url: apiJson.profileSummary.avatarUrl,
              whastboost_api_url: apiJson.profileSummary.themeLogoUrl,
            };
            if (profile.full_name) {
              setUserName(profile.full_name);
              if (typeof window !== 'undefined') localStorage.setItem('sc_user_name', profile.full_name);
            }
            if (profile.workspace_name && typeof window !== 'undefined') {
              localStorage.setItem('sc_studio_name', profile.workspace_name);
            }
            if (profile.avatar_url && typeof window !== 'undefined') {
              localStorage.setItem('sc_avatar_url', profile.avatar_url);
            }
          }
          if (apiJson.success && Array.isArray(apiJson.workspaces) && apiJson.workspaces.length > 0) {
            workspaceList.splice(0, workspaceList.length, ...apiJson.workspaces);
            isPureFreelancer = Boolean(apiJson.isPureFreelancer);
            if (typeof window !== 'undefined') {
              localStorage.setItem('sc_cached_workspaces', JSON.stringify(apiJson.workspaces));
              localStorage.setItem('sc_is_pure_freelancer', String(isPureFreelancer));
            }
          }
        }
      } catch (wsApiErr) {
        console.warn('[BhamstraContext] my-workspaces API fallback:', wsApiErr);
      }

      setAvailableWorkspaces(prev => {
        try {
          if (prev.length === workspaceList.length && JSON.stringify(prev) === JSON.stringify(workspaceList)) {
            return prev;
          }
        } catch (_) {}
        return workspaceList;
      });

      // 3. Determine Active Workspace from URL param, localStorage or cookies
      let savedWsId: string | null = null;
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        const wsFromUrl = urlParams.get('studio') || urlParams.get('ws') || urlParams.get('workspace_id');
        savedWsId = wsFromUrl || localStorage.getItem('sc_active_workspace_id');
      }

      let active: WorkspaceOption;
      if (savedWsId === 'all') {
        active = ALL_STUDIOS_WORKSPACE;
      } else {
        const found = workspaceList.find(w => w.workspaceId === savedWsId || (w as any).studioSlug === savedWsId);
        if (found) {
          active = found;
        } else {
          // If no specific workspace saved and user is an invited member with partner workspaces, prefer partner workspace
          const partnerWs = workspaceList.find(w => !w.isOwner);
          const hasOwnStudio = Boolean(profile?.workspace_name && profile?.workspace_name !== 'My Studio' && !isPureFreelancer);
          active = (!hasOwnStudio && partnerWs) ? partnerWs : (workspaceList[0] || ownerOption);
        }
      }

      if (typeof window !== 'undefined' && active.workspaceId) {
        localStorage.setItem('sc_active_workspace_id', active.workspaceId);
      }

      setActiveWorkspace(active);
      setWorkspaceId(active.workspaceId);
      setWorkspaceName(active.studioName);
      setIsOwner(active.isOwner);
      setUserRole(active.userRole);
      setPermissions(active.permissions || (active.isOwner ? DEFAULT_OWNER_PERMISSIONS : DEFAULT_MEMBER_PERMISSIONS));
      if (active.memberName && (!profile?.full_name || profile?.full_name.trim() === '')) {
        setUserName(active.memberName);
      }

      // 4. Update Workspace Config
      setWorkspaceConfig({
        logoUrl: profile?.whastboost_api_url || '',
        themeColor: '#f97316',
        pinLockEnabled: false,
      });
      lastRefreshedAtRef.current = Date.now();

    } catch (err) {
      console.error('[BhamstraContext] Refresh error:', err);
    } finally {
      setLoading(false);
      setIsSessionRefreshing(false);
      inFlightRefreshRef.current = null;
    }
    };

    const p = runRefresh();
    inFlightRefreshRef.current = p;
    return p;
  }, []);

  useEffect(() => {
    // Zero-overhead on public landing and auth pages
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

    if (isPublic) {
      setLoading(false);
      return;
    }

    refreshContext();

    const handleProfileUpdated = () => {
      refreshContext(true);
    };

    // Realtime Permission Revocation & Role Updates with Unique Channel to Prevent Duplicate Subscription Error
    let channel: any = null;
    try {
      const channelName = `sc_perm_${Math.random().toString(36).slice(2, 9)}`;
      channel = supabase
        .channel(channelName)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'studio_member_permissions' }, () => {
          refreshContext(true);
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'member_permissions' }, () => {
          refreshContext(true);
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'workspace_members' }, () => {
          refreshContext(true);
        });

      channel.subscribe((status: string) => {
        if (status === 'CHANNEL_ERROR') {
          console.warn('[BhamstraContext] Realtime channel warning: subscription degraded');
        }
      });
    } catch (rtErr) {
      console.warn('[BhamstraContext] Realtime channel subscription safe note:', rtErr);
    }

    // Supabase Auth State Change Listener (TOKEN_REFRESHED, SIGNED_IN, SIGNED_OUT)
    const { data: { subscription: authSub } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        if (session?.user) {
          setUserId(session.user.id);
          setUserEmail(session.user.email || null);
          if (typeof window !== 'undefined') {
            localStorage.setItem('sc_user_id', session.user.id);
            if (session.user.email) localStorage.setItem('sc_user_email', session.user.email);
            window.dispatchEvent(new CustomEvent('sc_session_refreshed', { detail: session }));
          }
          // Skip redundant SIGNED_IN boot storm if context already refreshed within last 4 seconds
          if (event === 'SIGNED_IN' && Date.now() - lastRefreshedAtRef.current < 4000) {
            return;
          }
          refreshContext(true);
        }
      } else if (event === 'SIGNED_OUT') {
        setUserId(null);
        setUserEmail(null);
        setWorkspaceId(null);
        setActiveWorkspace(null);
        setAvailableWorkspaces([]);
        if (typeof window !== 'undefined') {
          const prevWsId = localStorage.getItem('sc_active_workspace_id') || workspaceId || undefined;
          localStorage.removeItem('sc_user_id');
          localStorage.removeItem('sc_user_email');
          localStorage.removeItem('sc_cached_workspaces');
          localStorage.removeItem('sc_active_workspace_id');
          try {
            const { clearWorkspaceQueryCache } = await import('@/providers/QueryProvider');
            await clearWorkspaceQueryCache(prevWsId);
          } catch (_) {}
        }
      }
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('sc_profile_updated', handleProfileUpdated);
      return () => {
        window.removeEventListener('sc_profile_updated', handleProfileUpdated);
        authSub?.unsubscribe();
        if (channel) {
          try { supabase.removeChannel(channel); } catch (_) {}
        }
      };
    }

    return () => {
      if (channel) {
        try { supabase.removeChannel(channel); } catch (_) {}
      }
    };
  }, [refreshContext]);

  // Workspace Switcher Action
  const switchWorkspace = async (targetWsId: string) => {
    let target: WorkspaceOption | undefined;
    if (targetWsId === 'all') {
      target = ALL_STUDIOS_WORKSPACE;
    } else {
      target = availableWorkspaces.find(w => w.workspaceId === targetWsId || (w as any).studioSlug === targetWsId);
    }
    if (!target) return;

    setActiveWorkspace(target);
    setWorkspaceId(target.workspaceId);
    setWorkspaceName(target.studioName);
    setIsOwner(target.isOwner);
    setUserRole(target.userRole);
    setPermissions(target.permissions || (target.isOwner ? DEFAULT_OWNER_PERMISSIONS : DEFAULT_MEMBER_PERMISSIONS));

    if (typeof window !== 'undefined') {
      localStorage.setItem('sc_active_workspace_id', target.workspaceId);
      document.cookie = `sc_active_workspace_id=${target.workspaceId}; path=/; max-age=31536000; SameSite=Lax`;
      
      try {
        sessionStorage.clear();
        localStorage.removeItem('sc_cached_leads');
        const url = new URL(window.location.href);
        const slugOrId = target.studioSlug || target.workspaceId;
        url.searchParams.set('studio', slugOrId);
        url.searchParams.set('ws', slugOrId);
        window.history.replaceState({}, '', url.toString());
      } catch (_) {}

      window.dispatchEvent(new CustomEvent('sc_workspace_switched', { detail: target }));
    }
  };

  const updateWorkspaceConfig = async (newConfig: Partial<WorkspaceConfig>) => {
    if (!userId) return;
    try {
      setWorkspaceConfig(prev => ({ ...prev, ...newConfig }));
      await supabase
        .from('profiles')
        .update({ updated_at: new Date().toISOString() })
        .eq('id', userId);
    } catch (err) {
      console.error('[BhamstraContext] Config update error:', err);
    }
  };

  return (
    <BhamstraContext.Provider
      value={{
        userId,
        userEmail,
        userName,
        workspaceId,
        workspaceName,
        activeWorkspace,
        availableWorkspaces,
        isOwner,
        userRole,
        permissions,
        activeEventId,
        currentClientStatus,
        sessionShootState,
        workspaceConfig,
        loading,
        isReady: Boolean(!loading && (userId || (typeof window !== 'undefined' && localStorage.getItem('sc_user_id'))) && (workspaceId || activeWorkspace?.workspaceId)),
        isSessionRefreshing,
        setActiveEventId,
        setCurrentClientStatus,
        setSessionShootState,
        updateWorkspaceConfig,
        switchWorkspace,
        refreshContext,
      }}
    >
      {children}
    </BhamstraContext.Provider>
  );
}

// 🛡️ Fail-Safe Hook: Returns DEFAULT_FALLBACK_CONTEXT instead of throwing unhandled error
export function useBhamstra() {
  const context = useContext(BhamstraContext);
  return context || DEFAULT_FALLBACK_CONTEXT;
}

export const useWorkspace = useBhamstra;
export const WorkspaceProvider = BhamstraProvider;
