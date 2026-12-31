'use client';

import React, { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Database, Bell, Check, ArrowLeft, Globe, X, AlertTriangle, Lock, ShieldAlert } from 'lucide-react';
import { Lead } from '@/types';
import { supabase } from '@/lib/supabase';
import { useWorkspace } from '@/lib/context/BhamstraContext';
import { LeadTable } from '@/components/dashboard/lead-table';
import { MasterSettingsHub } from '@/components/settings/master-settings-hub';
import { extractFinancialsFromQuotation, extractCoupleNameFromQuotation, findFinalQuotationForLead, syncQuotationToTeamManagerEvents } from '@/lib/quotation-finance-sync';
import { getDisambiguatedLeadName, getDisambiguatedClientName } from '@/lib/name-disambiguation';
import { parseQuotationDeliverables } from '@/lib/services/postProductionSyncService';
import StudioCoreLiquidLoader from '@/components/ui/StudioCoreLiquidLoader';
import { LeadBookingConfirmationModal, LeadUnbookingTrashModal } from '@/components/modals/LeadStageConfirmModals';

const MOCK_WORKSPACE_ID = '00000000-0000-0000-0000-000000000000';

const MOCK_LEADS: Lead[] = [
  {
    id: '1',
    workspace_id: MOCK_WORKSPACE_ID,
    name: 'Amit Sharma',
    email: 'amit.sharma@example.com',
    phone: '+919876543210',
    source: 'facebook',
    status: 'new',
    score: 'High-Value 🔥',
    score_reason: 'High budget detected (₹2,50,000).',
    raw_payload: { budget: '2.5L', venue: 'Taj Udaipur', event_date: '2026-12-15' },
    created_at: new Date(Date.now() - 1000 * 3600 * 2).toISOString(),
    updated_at: new Date(Date.now() - 1000 * 3600 * 2).toISOString(),
  },
  {
    id: '2',
    workspace_id: MOCK_WORKSPACE_ID,
    name: 'Priya Patel',
    email: 'priya.patel@example.com',
    phone: '+918765432109',
    source: 'facebook',
    status: 'contacted',
    score: 'High-Value 🔥',
    score_reason: 'Premium destination/venue (Leela Palace Goa) with budget of ₹1,80,000.',
    raw_payload: { budget: '1.8L', venue: 'Leela Palace Goa', event_date: '2026-11-20', functions: '3' },
    created_at: new Date(Date.now() - 1000 * 3600 * 18).toISOString(),
    updated_at: new Date(Date.now() - 1000 * 3600 * 18).toISOString(),
  },
  {
    id: '3',
    workspace_id: MOCK_WORKSPACE_ID,
    name: 'Rahul Verma',
    email: 'rahul.verma@example.com',
    phone: '+917654321098',
    source: 'facebook',
    status: 'warm',
    score: 'Warm 👍',
    score_reason: 'Moderate budget detected (₹90,000).',
    raw_payload: { budget: '90k', venue: 'Marriott Jaipur', event_date: '2026-10-05' },
    created_at: new Date(Date.now() - 1000 * 3600 * 42).toISOString(),
    updated_at: new Date(Date.now() - 1000 * 3600 * 42).toISOString(),
  },
  {
    id: '4',
    workspace_id: MOCK_WORKSPACE_ID,
    name: 'Sneha Reddy',
    email: 'sneha.reddy@example.com',
    phone: '+919988776655',
    source: 'facebook',
    status: 'new',
    score: 'Cold ❄️',
    score_reason: 'Low budget detected (₹40,000).',
    raw_payload: { budget: '40,000 INR', venue: 'Local Banquet Hall', event_date: '2026-09-12' },
    created_at: new Date(Date.now() - 1000 * 3600 * 3).toISOString(),
    updated_at: new Date(Date.now() - 1000 * 3600 * 3).toISOString(),
  },
];

const DEFAULT_STAGES = [
  { id: 'new', name: 'Inquiry / New', color: '#6366f1', position: 0 },
  { id: 'contacted', name: 'Contacted', color: '#8b5cf6', position: 1 },
  { id: 'cool', name: 'Cool / Warm', color: '#06b6d4', position: 2 },
  { id: 'hot', name: 'Hot 🔥', color: '#ef4444', position: 3 },
  { id: 'booked', name: 'Booked', color: '#10b981', position: 4 },
  { id: 'lost', name: 'Lost ❌', color: '#f43f5e', position: 5 }
];

const sanitizeStagesList = (stages: any[]): any[] => {
  if (!Array.isArray(stages)) return DEFAULT_STAGES;
  let filtered = stages.filter((st: any) => {
    const id = String(st?.id || '').toLowerCase().trim();
    const name = String(st?.name || '').toLowerCase().trim();
    if (id === 'won' || id === 'win') return false;
    if (name === 'won' || name.startsWith('won ') || name.includes('won 🎉') || name.includes('won /') || name.includes('win')) return false;
    return true;
  });

  const hasBooked = filtered.some((st: any) => {
    const id = String(st?.id || '').toLowerCase().trim();
    const name = String(st?.name || '').toLowerCase().trim();
    return id === 'booked' || name === 'booked';
  });

  if (!hasBooked) {
    const lostIdx = filtered.findIndex((st: any) => {
      const id = String(st?.id || '').toLowerCase();
      const name = String(st?.name || '').toLowerCase();
      return id === 'lost' || name.includes('lost');
    });
    const bookedStage = { id: 'booked', name: 'Booked', color: '#10b981', position: lostIdx !== -1 ? lostIdx : filtered.length };
    if (lostIdx !== -1) {
      filtered.splice(lostIdx, 0, bookedStage);
    } else {
      filtered.push(bookedStage);
    }
  }

  return filtered.map((st, idx) => ({
    id: st.id || `st_${idx}`,
    name: st.name,
    color: st.color || '#3b82f6',
    position: typeof st.position === 'number' ? st.position : idx
  }));
};

const parseLeadComment = (comm: any): any => {
  if (comm && typeof comm === 'object') {
    return {
      id: comm.id || 'comm_' + Math.random().toString(36).substring(7),
      text: comm.text || comm.comment_text || '',
      authorName: comm.authorName || 'Rahul Sharma',
      authorRole: comm.authorRole || 'Lead Photographer',
      createdAt: comm.createdAt || comm.created_at || new Date().toISOString(),
      alert_flag: comm.alert_flag !== undefined ? !!comm.alert_flag : false,
      followup_at: comm.followup_at || null,
      replies: Array.isArray(comm.replies) ? comm.replies : []
    };
  }

  try {
    const rawText = String(comm);
    if (rawText.startsWith('{') && rawText.endsWith('}')) {
      const parsed = JSON.parse(rawText);
      return parseLeadComment(parsed);
    }
  } catch (_) {}

  return {
    id: 'comm_' + Math.random().toString(36).substring(7),
    text: String(comm),
    authorName: 'Rahul Sharma',
    authorRole: 'Lead Photographer',
    createdAt: new Date().toISOString(),
    alert_flag: false,
    followup_at: null,
    replies: []
  };
};

// Module-level in-memory cache scoped by workspace for instant 0ms transitions
let memCachedWorkspaceId: string = '';
let memCachedLeads: Lead[] = [];
let memCachedStagesWorkspaceId: string = '';
let memCachedStages: any[] = DEFAULT_STAGES;
let memCachedPreferencesWorkspaceId: string = '';
let memCachedPreferences: any = null;

export default function LeadsPage() {
  const router = useRouter();
  const { workspaceId, workspaceName, isOwner, userRole, permissions, isReady } = useWorkspace();
  const [userId, setUserId] = useState<string>('');
  const [userEmail, setUserEmail] = useState<string | null>(null);

  const [mounted, setMounted] = useState<boolean>(false);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [stages, setStages] = useState<any[]>(DEFAULT_STAGES);
  const [preferences, setPreferences] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [page, setPage] = useState<number>(0);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const PAGE_SIZE = 250;

  // Hydrate client mount status with 0ms scoped cache acceleration
  useEffect(() => {
    setMounted(true);
    if (typeof window !== 'undefined') {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const wsParam = urlParams.get('studio') || urlParams.get('ws');
        const activeUid = wsParam || localStorage.getItem('sc_active_workspace_id') || localStorage.getItem('wg_last_active_user_id');
        if (activeUid && activeUid !== 'all') {
          const stored = localStorage.getItem(`sc_cached_leads_${activeUid}`);
          if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setLeads(parsed);
              setLoading(false);
            }
          }
        }
      } catch (_) {}
    }
  }, []);


  const leadsAccess = isOwner ? 'ALL_MANAGE' : (permissions?.leads_access || 'NONE');
  const isReadOnly = !isOwner && (leadsAccess === 'ASSIGNED_VIEW' || leadsAccess === 'ALL_VIEW');
  const isAssignedOnly = !isOwner && (leadsAccess === 'ASSIGNED_VIEW' || leadsAccess === 'ASSIGNED_EDIT');
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeLeadId, setActiveLeadId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifiedCommentIds, setNotifiedCommentIds] = useState<string[]>([]);
  const [impersonatedWorkspaceName, setImpersonatedWorkspaceName] = useState<string | null>(null);
  const notifContainerRef = useRef<HTMLDivElement>(null);

  // 3D Cream Confirmation Modal States for Booking & Unbooking
  const [pendingBookingAction, setPendingBookingAction] = useState<{
    leadId: string;
    lead: Lead;
    updatedFields: Partial<Lead>;
    hasFinalQuotation: boolean;
    quotationTitle?: string;
    packageAmount: number;
  } | null>(null);

  const [pendingUnbookingAction, setPendingUnbookingAction] = useState<{
    leadId: string;
    lead: Lead;
    updatedFields: Partial<Lead>;
    clientName: string;
    targetStageName?: string;
  } | null>(null);

  const [isProcessingStageAction, setIsProcessingStageAction] = useState(false);

  // Close notifications popover on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        showNotifications &&
        notifContainerRef.current &&
        !notifContainerRef.current.contains(event.target as Node)
      ) {
        setShowNotifications(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside, true);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside, true);
    };
  }, [showNotifications]);

  const loadingMoreRef = useRef<boolean>(false);

  // Authenticate user & load leads
  useEffect(() => {
    const checkAuth = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.push('/login');
        return;
      }
      let uId = session.user.id;
      setUserEmail(session.user.email || null);
      // Admin impersonation override
      if (session.user.email === 'sushantnawale700@gmail.com') {
        const impId = localStorage.getItem('impersonated_tenant_id');
        const impName = localStorage.getItem('impersonated_workspace_name');
        if (impId) {
          uId = impId;
          setImpersonatedWorkspaceName(impName || impId);
        } else {
          setImpersonatedWorkspaceName(null);
        }
      } else {
        setImpersonatedWorkspaceName(null);
      }
      const effectiveWs = workspaceId || uId;
      setUserId(effectiveWs);
      setIsDemoMode(false);
      // Immediately hydrate from localStorage for effectiveWs for 0ms optimistic render
      try {
        const stored = localStorage.getItem(`sc_cached_leads_${effectiveWs}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setLeads(parsed);
            setLoading(false);
          }
        }
      } catch (_) {}
      if (leadsAccess !== 'NONE' || isOwner) {
        await loadLeadsAndPreferences(effectiveWs);
      } else {
        // 🛡️ CRITICAL GUARD: Only wipe leads if confirmed non-owner with verified NONE permissions
        // Never wipe during mobile re-hydration while isReady is false!
        if (isReady && !isOwner) {
          setLeads([]);
        }
        setLoading(false);
      }
    };

    checkAuth();
  }, [router, workspaceId, leadsAccess, isOwner]);

  // Settings & Leads sync listener
  useEffect(() => {
    let debounceTimer: NodeJS.Timeout | null = null;
    const handleSync = (e?: Event) => {
      // If it's a storage event from another tab, strictly filter by relevant keys!
      if (e && 'key' in e && (e as StorageEvent).key) {
        const storageKey = (e as StorageEvent).key;
        const allowedKeys = ['leads_updated', 'settings_updated', 'sc_lead_stages_updated', 'sc_booking_sync_event'];
        if (!storageKey || !allowedKeys.includes(storageKey)) {
          return;
        }
      }
      if (userId) {
        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => {
          console.log('[Leads CRM] Triggering debounced reload due to sync/update event.');
          loadLeadsAndPreferences(userId);
        }, 300);
      }
    };
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        handleSync();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('settings_updated', handleSync);
      window.addEventListener('leads_updated', handleSync);
      window.addEventListener('meta_sync_completed', handleSync);
      window.addEventListener('storage', handleSync);
      window.addEventListener('sc_session_refreshed', handleSync);
      window.addEventListener('sc_workspace_switched', handleSync);
      document.addEventListener('visibilitychange', handleVisibility);
    }
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('settings_updated', handleSync);
        window.removeEventListener('leads_updated', handleSync);
        window.removeEventListener('meta_sync_completed', handleSync);
        window.removeEventListener('storage', handleSync);
        window.removeEventListener('sc_session_refreshed', handleSync);
        window.removeEventListener('sc_workspace_switched', handleSync);
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [userId]);

  // Realtime subscription for leads (INSERT, UPDATE, DELETE) and quotation sync
  useEffect(() => {
    if (!userId || isDemoMode) return;

    const effectiveWsId = workspaceId || userId;
    const channel = supabase
      .channel(`realtime-leads-${effectiveWsId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'leads',
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const l = payload.new as any;
            const newLead = {
              ...l,
              name: l.name || l.full_name || 'Facebook Lead',
              phone: l.phone || l.phone_number || '-',
              email: l.email || '-',
              source: l.source || 'Facebook Lead Ad',
              status: l.status || 'new',
              raw_payload: l.raw_payload || {},
            } as Lead;
            setLeads(prev => {
              if (prev.some(x => x.id === newLead.id)) return prev;
              return [newLead, ...prev].sort((a, b) => {
                const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
                const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
                return timeB - timeA;
              });
            });
          } else if (payload.eventType === 'UPDATE') {
            const l = payload.new as any;
            const updatedLead = {
              ...l,
              name: l.name || l.full_name || 'Facebook Lead',
              phone: l.phone || l.phone_number || '-',
              email: l.email || '-',
              source: l.source || 'Facebook Lead Ad',
              status: l.status || 'new',
              raw_payload: l.raw_payload || {},
            } as Lead;
            setLeads(prev => prev.map(x => x.id === updatedLead.id ? { ...x, ...updatedLead } : x));

            // If final_quotation_id was set or changed, trigger window event so table rows update
            if (updatedLead.final_quotation_id) {
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('quotation_finalized', {
                  detail: { leadId: updatedLead.id, quotationId: updatedLead.final_quotation_id }
                }));
              }
            } else if (updatedLead.raw_payload?.quotation_id) {
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('quotation_created', {
                  detail: { leadId: updatedLead.id, quotationId: updatedLead.raw_payload.quotation_id }
                }));
              }
            }
          } else if (payload.eventType === 'DELETE') {
            const deletedId = (payload.old as any).id;
            setLeads(prev => prev.filter(x => x.id !== deletedId));
          }
        }
      )
      .on('broadcast', { event: 'QUOTATION_SYNC' }, (msg: any) => {
        const payload = msg?.payload;
        if (!payload?.leadId) return;
        if (payload.action === 'final' || payload.isFinal) {
          setLeads(prev => prev.map(x => x.id === payload.leadId ? {
            ...x,
            final_quotation_id: payload.quotationId,
            raw_payload: { ...(x.raw_payload || {}), final_quotation_id: payload.quotationId }
          } : x));
        } else if (payload.action === 'unmark') {
          setLeads(prev => prev.map(x => x.id === payload.leadId ? {
            ...x,
            final_quotation_id: undefined,
            raw_payload: { ...(x.raw_payload || {}), final_quotation_id: undefined }
          } : x));
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, workspaceId, isDemoMode]);

  // Request browser Notification permissions and load already notified IDs from localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      if ('Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission();
      }
      try {
        const stored = localStorage.getItem('leads_notified_comment_ids');
        if (stored) {
          setNotifiedCommentIds(JSON.parse(stored));
        }
      } catch (_) {}
    }
  }, []);

  // Periodic Reminder Alert scanner (checks local leads state comments every 10 seconds)
  useEffect(() => {
    const scanReminders = async () => {
      const now = new Date().getTime();
      const triggeredList: any[] = [];
      const newNotified = [...notifiedCommentIds];

      leads.forEach(lead => {
        if (Array.isArray(lead.comments)) {
          lead.comments.forEach((c: any) => {
            const comment = parseLeadComment(c);
            if (comment.alert_flag && comment.followup_at) {
              const fTime = new Date(comment.followup_at).getTime();
              if (fTime <= now && !notifiedCommentIds.includes(comment.id)) {
                newNotified.push(comment.id);
                triggeredList.push({
                  id: comment.id,
                  leadId: lead.id,
                  leadName: lead.name || 'Unspecified Lead',
                  text: comment.text,
                  time: comment.followup_at,
                  read: false
                });

                // Trigger browser push notification card
                if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
                  new Notification(`Lead Reminder: ${lead.name || 'Unspecified'}`, {
                    body: comment.text,
                    icon: '/favicon.ico'
                  });
                }

                if (!isDemoMode) {
                  // Run logging query asynchronously
                  (async () => {
                    const { error } = await supabase.from('live_logs').insert({
                      workspace_id: lead.workspace_id,
                      lead_id: lead.id,
                      event_type: 'reminder_triggered',
                      message: `Reminder triggered for client '${lead.name || lead.phone}': ${comment.text}`,
                      metadata: { comment_id: comment.id }
                    });
                    if (error) console.error('Error logging reminder trigger:', error);
                  })();
                }
              }
            }
          });
        }
      });

      if (triggeredList.length > 0) {
        localStorage.setItem('leads_notified_comment_ids', JSON.stringify(newNotified));
        setNotifiedCommentIds(newNotified);
        setNotifications(prev => [...triggeredList, ...prev]);
      }
    };

    const interval = setInterval(scanReminders, 10000);
    scanReminders();

    return () => clearInterval(interval);
  }, [leads, notifiedCommentIds, isDemoMode]);

  const loadLeadsAndPreferences = async (targetUserId: string, pageNum = 0) => {
    if (!targetUserId) {
      setLoading(false);
      setLoadingMore(false);
      // 🛡️ CRITICAL GUARD: Never wipe cached leads if targetUserId is temporarily resolving
      return;
    }

    const scopedCacheKey = `sc_cached_leads_${targetUserId}`;

    if (pageNum === 0) {
      if (memCachedWorkspaceId === targetUserId && memCachedLeads.length > 0) {
        setLeads(memCachedLeads);
        setLoading(false);
      } else {
        try {
          const stored = localStorage.getItem(scopedCacheKey);
          if (stored) {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed) && parsed.length > 0) {
              const scoped = parsed.filter(l => !l.workspace_id || l.workspace_id === targetUserId);
              if (scoped.length > 0) {
                memCachedLeads = scoped;
                memCachedWorkspaceId = targetUserId;
                setLeads(scoped);
                setLoading(false);
              }
            }
          }
        } catch (_) {}
        if (memCachedLeads.length === 0 && leads.length === 0) {
          setLoading(true);
        }
      }
      setPage(0);
    } else {
      setLoadingMore(true);
      loadingMoreRef.current = true;
    }

    try {
      const from = pageNum * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;

      let sanitizedLeads: Lead[] = [];
      let fetchedSuccessfully = false;
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      // Fire /api/leads + /api/settings + user_table_preferences concurrently on page 0
      const settingsPromise = pageNum === 0
        ? fetch(`/api/settings?workspace_id=${targetUserId}`, {
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { 'Authorization': `Bearer ${token}` } : {})
            }
          }).then(r => (r.ok ? r.json() : null)).catch(() => null)
        : Promise.resolve(null);

      const prefPromise = pageNum === 0
        ? Promise.resolve(
            supabase
              .from('user_table_preferences')
              .select('preferences')
              .eq('user_id', targetUserId)
              .eq('table_key', 'leads_table')
              .maybeSingle()
          ).catch(() => ({ data: null }))
        : Promise.resolve({ data: null });

      try {
        const apiRes = await fetch(`/api/leads?workspace_id=${targetUserId}&page=${pageNum}&pageSize=${PAGE_SIZE}`, {
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { 'Authorization': `Bearer ${token}` } : {})
          }
        });

        if (apiRes.ok) {
          const json = await apiRes.json();
          if (json.success && Array.isArray(json.leads)) {
            sanitizedLeads = json.leads as Lead[];
            setHasMore(json.hasMore ?? (sanitizedLeads.length >= PAGE_SIZE));
            fetchedSuccessfully = true;
          }
        }
      } catch (apiErr) {
        console.warn('[Leads API Fetch Error, falling back to direct query]:', apiErr);
      }

      // Fallback to direct client query if API route was not reached
      if (!fetchedSuccessfully) {
        const { data: dbLeads, count: dbCount, error: leadsErr } = await supabase
          .from('leads')
          .select('*', { count: 'exact' })
          .eq('workspace_id', targetUserId)
          .order('created_at', { ascending: false })
          .range(from, to);

        if (leadsErr) {
          console.error('[Leads Direct Load Error]:', leadsErr);
          // 🛡️ CRITICAL GUARD: Preserve existing leads on transient network or token-refresh error!
          // Never blank out the UI to empty array on error.
        } else if (dbLeads) {
          setHasMore(from + dbLeads.length < (dbCount ?? dbLeads.length));
          sanitizedLeads = (dbLeads as any[]).map(l => {
            const raw = l.raw_payload || {};
            return {
              ...l,
              name: l.name || l.full_name || raw.full_name || raw.name || 'Facebook Lead',
              phone: l.phone || l.phone_number || raw.phone || raw.phone_number || '-',
              email: l.email || raw.email || '-',
              source: l.source || raw.source || (raw.campaign_name ? `Facebook Ads / ${raw.campaign_name}` : 'Facebook Lead Ad'),
              status: l.status || 'new',
              score: l.score || 'Cold ❄️',
              score_reason: l.score_reason || '',
              location: l.location || l.city || raw.location || raw.city || '-',
              budget: l.budget || raw.budget || '-',
              event_date: l.event_date || raw.event_date || '-',
              raw_payload: raw,
            };
          }) as Lead[];
        }
      }

      // Filter for Assigned Leads Only RBAC
      if (isAssignedOnly) {
        const { data: { session } } = await supabase.auth.getSession();
        const uId = session?.user?.id;
        const uName = (session?.user?.user_metadata?.full_name || session?.user?.user_metadata?.name || '').trim().toLowerCase();
        const uEmail = (session?.user?.email || '').trim().toLowerCase();
        sanitizedLeads = sanitizedLeads.filter(l => {
          const owner = ((l as any).owner || (l as any).lead_owner || (l as any).assigned_to || '').trim().toLowerCase();
          const assignedId = (l as any).assigned_to_id || (l as any).assigned_member_id;
          if (!owner && !assignedId) return false;
          return (
            (assignedId && uId && assignedId === uId) ||
            (uId && owner === uId) ||
            (uName && owner.includes(uName)) ||
            (uName && uName.includes(owner)) ||
            (uEmail && owner === uEmail)
          );
        });
      }

      if (pageNum === 0) {
        setLoading(false);
        setLeads(() => {
          memCachedLeads = sanitizedLeads;
          memCachedWorkspaceId = targetUserId;
          if (typeof window !== 'undefined') {
            try {
              localStorage.setItem(`sc_cached_leads_${targetUserId}`, JSON.stringify(sanitizedLeads));
              localStorage.removeItem('sc_cached_leads');
            } catch (_) {}
          }
          return sanitizedLeads;
        });
      } else {
        setLeads(prev => {
          const currentWsLeads = prev.filter(l => !l.workspace_id || l.workspace_id === targetUserId);
          const existingIds = new Set(currentWsLeads.map(l => l.id));
          const newLeads = sanitizedLeads.filter(l => !existingIds.has(l.id));
          const merged = [...currentWsLeads, ...newLeads].sort((a, b) => {
            const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
            const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
            return timeB - timeA;
          });
          memCachedLeads = merged;
          memCachedWorkspaceId = targetUserId;
          return merged;
        });
      }

      if (pageNum === 0) {
        // Hydrate layout configs optimistically from localStorage immediately
        try {
          const localPrefs = localStorage.getItem(`leads_table_preferences_${targetUserId}`) ||
                             localStorage.getItem('leads_table_preferences') ||
                             localStorage.getItem('leads_table_column_preferences');
          if (localPrefs) {
            const parsed = JSON.parse(localPrefs);
            if (parsed && typeof parsed === 'object') {
              setPreferences(parsed);
            }
          }
        } catch (_) {}

        const [settingsData, prefRes] = await Promise.all([settingsPromise, prefPromise]);

        // Resolve CRM Stages synchronized with Settings
        let loadedStages: any[] = [];
        if (settingsData?.success && Array.isArray(settingsData.settings?.lead_stages) && settingsData.settings.lead_stages.length > 0) {
          loadedStages = settingsData.settings.lead_stages.map((st: any, idx: number) => ({
            id: st.id || `st_${idx}`,
            name: st.name,
            color: st.color || '#3b82f6',
            position: typeof st.position === 'number' ? st.position : idx,
          }));
        }

        if (loadedStages.length === 0) {
          const { data: dbStages } = await supabase
            .from('crm_stages')
            .select('*')
            .eq('workspace_id', targetUserId)
            .order('position', { ascending: true });

          if (dbStages && dbStages.length > 0) {
            loadedStages = dbStages;
          }
        }

        if (loadedStages.length === 0) {
          loadedStages = DEFAULT_STAGES;
        }

        const cleanStages = sanitizeStagesList(loadedStages);
        setStages(cleanStages);
        memCachedStages = cleanStages;
        memCachedStagesWorkspaceId = targetUserId;
        try {
          localStorage.setItem(`leads_workspace_stages_${targetUserId}`, JSON.stringify(cleanStages));
          localStorage.removeItem('leads_workspace_stages');
        } catch (_) {}

        // Apply cross-device table preferences
        try {
          const prefRow = (prefRes as any)?.data;
          if (prefRow?.preferences && typeof prefRow.preferences === 'object') {
            setPreferences(prefRow.preferences);
            try {
              localStorage.setItem(`leads_table_preferences_${targetUserId}`, JSON.stringify(prefRow.preferences));
            } catch (_) {}
          }
        } catch (_) {}
      }
    } catch (err) {
      console.log('Database read error, falling back to mock leads data.', err);
    } finally {
      setLoading(false);
      setLoadingMore(false);
      loadingMoreRef.current = false;
    }
  };

  const handleLoadMore = () => {
    if (loading || loadingMore || loadingMoreRef.current || !hasMore || isDemoMode) return;
    loadingMoreRef.current = true;
    const nextPage = page + 1;
    setPage(nextPage);
    loadLeadsAndPreferences(userId, nextPage);
  };

  const handleStatusChange = async (leadId: string, newStatus: Lead['status']) => {
    handleLeadUpdate(leadId, { status: newStatus });
  };

  // Helper to automatically create/sync client when lead stage is set to "Booked"
  const autoSyncBookedLeadToClient = async (leadId: string, targetLead: Lead, updatedFields: Partial<Lead>) => {
    try {
      const mergedLead: Lead = { ...targetLead, ...updatedFields };
      const currentWorkspaceId = mergedLead.workspace_id || userId;
      if (!currentWorkspaceId) return;

      // 1. Extract best possible values from lead and raw payload
      const raw = mergedLead.raw_payload || {};
      let clientName = (mergedLead as any).couple_names || raw.couple_name || (mergedLead as any).client_name || mergedLead.name || raw.groom_name || raw.bride_name || 'Booked Client';
      const clientPhone = mergedLead.phone || raw.phone || raw.contact || '';
      const clientEmail = mergedLead.email || raw.email || null;
      let eventType = raw.shoot_type || raw.event_type || raw.service || 'Wedding Photography';
      
      // Parse event date if present
      let parsedEventDate: string | null = null;
      if (raw.event_date || raw.wedding_date || raw.date) {
        const rawDate = raw.event_date || raw.wedding_date || raw.date;
        const d = new Date(rawDate);
        if (!isNaN(d.getTime())) {
          parsedEventDate = d.toISOString().split('T')[0];
        }
      }

      // 2. Fetch Strictly Final Quotation Version for this lead (if chosen)
      let latestQuote: any = null;
      try {
        const qRes = await fetch(`/api/leads/${leadId}/final-quotation`);
        if (qRes.ok) {
          const qData = await qRes.json();
          if (qData.success && qData.hasFinal && qData.quotation) {
            latestQuote = qData.quotation;
          }
        }
      } catch (qErr) {
        console.warn('[autoSyncBookedLeadToClient] Failed to fetch final quotation via API:', qErr);
      }
      if (!latestQuote) {
        latestQuote = await findFinalQuotationForLead(supabase, leadId);
      }

      // Strictly verify if this quotation is finalized
      const isFinalQuote = Boolean(
        latestQuote && (
          latestQuote.is_final === true || 
          latestQuote.status === 'final' || 
          latestQuote.status === 'accepted' || 
          latestQuote.content_json?.is_final === true
        )
      );

      if (isFinalQuote && latestQuote?.content_json) {
        const quoteCouple = extractCoupleNameFromQuotation(latestQuote.content_json);
        if (quoteCouple && quoteCouple !== 'Wedding Client' && quoteCouple !== 'Valued Client') {
          clientName = quoteCouple;
        }
      }
      const quoteFinancials = isFinalQuote && latestQuote?.content_json
        ? extractFinancialsFromQuotation(latestQuote.content_json, parsedEventDate)
        : null;

      // If no final quotation exists, amounts MUST remain strictly 0 (empty placeholder cards)
      let packageAmount = quoteFinancials ? quoteFinancials.final_total_amount : 0;
      let paidAmount = quoteFinancials ? quoteFinancials.received_amount : 0;
      if (quoteFinancials?.event_date) parsedEventDate = quoteFinancials.event_date;
      if (quoteFinancials?.event_type) eventType = quoteFinancials.event_type;

      // 3. Check if client already exists for this lead (strictly by lead_id or direct id match)
      const { data: existingClients } = await supabase
        .from('workspace_clients')
        .select('id, name')
        .or(`lead_id.eq.${leadId},id.eq.${leadId}`);

      let matchedClient = existingClients?.[0];
      let targetClientId: string | null = null;

      if (matchedClient?.id) {
        targetClientId = matchedClient.id;
        console.log('[LeadToClient] Client already exists for lead:', leadId, 'Updating with latest quotation or placeholder...');
        await supabase
          .from('workspace_clients')
          .update({
            total_package_amount: packageAmount,
            paid_amount: paidAmount,
            event_type: eventType,
            event_date: parsedEventDate,
            status: 'active',
            is_deleted: false,
            deleted_at: null,
            updated_at: new Date().toISOString()
          })
          .eq('id', targetClientId);
      } else {
        const disambiguatedClientName = await getDisambiguatedClientName(supabase, currentWorkspaceId, clientName);
        const clientPayload = {
          user_id: currentWorkspaceId,
          workspace_id: currentWorkspaceId,
          lead_id: leadId,
          name: disambiguatedClientName,
          phone: clientPhone,
          email: clientEmail,
          event_type: eventType,
          event_date: parsedEventDate,
          total_package_amount: packageAmount,
          paid_amount: paidAmount,
          status: 'active',
          is_deleted: false
        };

        const { data: newClient, error: clientErr } = await supabase
          .from('workspace_clients')
          .insert([clientPayload])
          .select('id')
          .single();

        if (clientErr) {
          console.error('[LeadToClient] Error creating client from booked lead:', clientErr.message);
          return;
        }

        if (newClient) {
          targetClientId = newClient.id;
          console.log('[LeadToClient] Successfully auto-created client from booked lead:', targetClientId);
          
          await supabase
            .from('leads')
            .update({ client_id: targetClientId })
            .eq('id', leadId);
        }
      }

      if (targetClientId) {
        // Auto-create / restore Post-Production Project for client
        let initialDeliverables: any[] = [];
        let ppNotes = '';
        let enabledSegments = ['Wedding'];

        if (latestQuote?.content_json) {
          const parsed = parseQuotationDeliverables(latestQuote);
          if (parsed.deliverables.length > 0) {
            initialDeliverables = parsed.deliverables;
            enabledSegments = parsed.enabledSegments;
            ppNotes = `quotation_id:${latestQuote.template_id || latestQuote.id || ''};quotation_title:${latestQuote.content_json?.meta?.project_name || 'Final Quotation'};pp_config:${encodeURIComponent(JSON.stringify({ enabled_segments: enabledSegments }))};`;
          }
        }

        const { data: existingPP } = await supabase
          .from('post_production_projects')
          .select('id')
          .eq('client_id', targetClientId)
          .maybeSingle();

        if (existingPP) {
          await supabase
            .from('post_production_projects')
            .update({
              overall_status: 'active',
              is_deleted: false,
              deleted_at: null,
              deliverables: initialDeliverables,
              notes: ppNotes,
              updated_at: new Date().toISOString()
            })
            .eq('id', existingPP.id);
        } else {
          await supabase
            .from('post_production_projects')
            .insert([{
              user_id: currentWorkspaceId,
              workspace_id: currentWorkspaceId,
              client_id: targetClientId,
              project_manager_name: null,
              overall_status: 'active',
              is_deleted: false,
              deliverables: initialDeliverables,
              notes: ppNotes,
            }]);
        }

        if (enabledSegments.length > 0) {
          try {
            await supabase
              .from('post_production_project_config')
              .upsert({
                project_id: targetClientId,
                enabled_segments: enabledSegments,
                updated_at: new Date().toISOString()
              }, { onConflict: 'project_id' });
          } catch (_) {}
        }

        // 4. Upsert Client Finance Record matching exact quotation breakdown (or ₹0 placeholder)
        const finPayload = quoteFinancials ? {
          user_id: currentWorkspaceId,
          workspace_id: currentWorkspaceId,
          client_id: targetClientId,
          base_package_price: quoteFinancials.base_package_price,
          discount_amount: quoteFinancials.discount_amount,
          accommodation_charges: quoteFinancials.accommodation_charges,
          travel_charges: quoteFinancials.travel_charges,
          additional_charges: quoteFinancials.additional_charges,
          subtotal_amount: quoteFinancials.subtotal_amount,
          gst_rate: quoteFinancials.gst_rate,
          gst_amount: quoteFinancials.gst_amount,
          final_total_amount: quoteFinancials.final_total_amount,
          received_amount: quoteFinancials.received_amount,
          pending_amount: quoteFinancials.pending_amount,
          payment_status: quoteFinancials.payment_status,
          status: 'active',
          is_deleted: false,
          deleted_at: null,
          milestones: quoteFinancials.milestones,
          updated_at: new Date().toISOString()
        } : {
          user_id: currentWorkspaceId,
          workspace_id: currentWorkspaceId,
          client_id: targetClientId,
          base_package_price: 0,
          discount_amount: 0,
          accommodation_charges: 0,
          travel_charges: 0,
          additional_charges: 0,
          subtotal_amount: 0,
          gst_rate: 0,
          gst_amount: 0,
          final_total_amount: 0,
          received_amount: 0,
          pending_amount: 0,
          payment_status: 'pending',
          status: 'active',
          is_deleted: false,
          deleted_at: null,
          milestones: [],
          updated_at: new Date().toISOString()
        };

        const { data: finRec } = await supabase
          .from('client_finance_records')
          .select('id')
          .eq('client_id', targetClientId)
          .maybeSingle();

        if (finRec) {
          await supabase
            .from('client_finance_records')
            .update(finPayload)
            .eq('client_id', targetClientId);
        } else {
          await supabase
            .from('client_finance_records')
            .insert([{ ...finPayload, created_at: new Date().toISOString() }]);
        }

        // 5. Auto-create / Sync Team Manager Bookings & Event Cards (fw_projects + fw_sub_events + fw_assignments)
        try {
          const mainVenue = raw.venue || raw.location || raw.city || '';
          if (isFinalQuote && latestQuote?.content_json) {
            await syncQuotationToTeamManagerEvents(
              supabase,
              leadId,
              latestQuote.content_json,
              clientName,
              currentWorkspaceId,
              parsedEventDate,
              mainVenue,
              targetClientId
            );
          } else {
            // Create or restore an EMPTY master project in Team Manager (0 sub-events)
            const { data: existingFwProjects } = await supabase
              .from('fw_projects')
              .select('id')
              .eq('user_id', currentWorkspaceId)
              .eq('client_id', targetClientId);

            if (existingFwProjects && existingFwProjects.length > 0) {
              await supabase
                .from('fw_projects')
                .update({
                  status: 'active',
                  is_archived: false,
                  client_id: targetClientId,
                  updated_at: new Date().toISOString()
                })
                .eq('id', existingFwProjects[0].id);
            } else {
              await supabase
                .from('fw_projects')
                .insert([{
                  client_name: clientName,
                  client_id: targetClientId,
                  main_date: parsedEventDate,
                  main_venue: mainVenue || null,
                  user_id: currentWorkspaceId,
                  status: 'active',
                  is_archived: false
                }]);
            }
          }
        } catch (fwErr) {
          console.warn('[LeadToTeamManager] Error creating team manager events:', fwErr);
        }

        // 6. Studio Storage Hub: Auto-create Client Storage Card in milliseconds
        try {
          const safeWs = isValidUUID(currentWorkspaceId) ? currentWorkspaceId : '00000000-0000-0000-0000-000000000000';
          const { data: existingStorage } = await supabase
            .from('storage_project_assets')
            .select('id')
            .eq('workspace_id', safeWs)
            .or(`lead_id.eq.${leadId},client_id.eq.${targetClientId}`)
            .maybeSingle();

          if (!existingStorage) {
            await supabase
              .from('storage_project_assets')
              .insert([{
                workspace_id: safeWs,
                lead_id: leadId,
                client_id: targetClientId,
                client_name: clientName.trim(),
                event_date: parsedEventDate || new Date().toISOString().split('T')[0],
                package_amount: packageAmount || 0,
                booking_status: 'booked',
                sub_events: [],
                assigned_disks: [],
                google_drive_backup: { is_backed_up: false, folders: [] },
                overall_storage_status: 'INGESTING',
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
              }]);
          }
        } catch (storageErr) {
          console.warn('[LeadToStorage] Error auto-creating storage card:', storageErr);
        }

        // Dispatch refresh events to all tabs
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('client_updated'));
          window.dispatchEvent(new CustomEvent('post_production_updated'));
          window.dispatchEvent(new CustomEvent('team_events_updated'));
          window.dispatchEvent(new CustomEvent('storage_updated'));
        }
      }
    } catch (e) {
      console.error('[LeadToClient] autoSyncBookedLeadToClient Exception:', e);
    }
  };

  const isValidUUID = (str?: string | null): boolean => {
    if (!str) return false;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str);
  };

  const checkIsBookedStage = (stageIdOrStatus?: string | null): boolean => {
    if (!stageIdOrStatus) return false;
    const s = String(stageIdOrStatus).toLowerCase().trim();
    if (s === 'booked' || s.includes('book') || s === 'closed') return true;
    const matched = stages.find(st => st.id === stageIdOrStatus || st.name?.toLowerCase() === s);
    return Boolean(matched?.name?.toLowerCase().includes('book'));
  };

  const checkIsLeadBooked = (lead?: Partial<Lead> | null): boolean => {
    if (!lead) return false;
    if (checkIsBookedStage(lead.stage_id)) return true;
    if (checkIsBookedStage(lead.status as string)) return true;
    if (checkIsBookedStage((lead as any).stage)) return true;
    const raw = lead.raw_payload || {};
    if (checkIsBookedStage(raw.stage) || checkIsBookedStage(raw.status) || checkIsBookedStage(raw.stage_id)) return true;
    return false;
  };

  const executeLeadUpdate = async (leadId: string, updatedFields: Partial<Lead>, skipClientSync: boolean = false) => {
    const currentLead = leads.find(l => l.id === leadId);
    const isNowBooked = checkIsBookedStage(updatedFields.stage_id) || checkIsBookedStage(updatedFields.status as string) || checkIsBookedStage((updatedFields as any).stage);

    // Optimistic UI Update
    const currentTargetWs = currentLead?.workspace_id || workspaceId || userId;
    setLeads(prev => {
      const updated = prev.map(l => l.id === leadId ? { ...l, ...updatedFields, updated_at: new Date().toISOString() } : l);
      if (currentTargetWs) {
        memCachedLeads = updated;
        memCachedWorkspaceId = currentTargetWs;
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(`sc_cached_leads_${currentTargetWs}`, JSON.stringify(updated));
          } catch (_) {}
        }
      }
      return updated;
    });

    if (!isDemoMode) {
      try {
        const sanitizedFields: any = { ...updatedFields, updated_at: new Date().toISOString() };
        delete sanitizedFields.stage;
        delete sanitizedFields.client_name;
        
        // Ensure stage_id is either a valid UUID or mapped to stages
        if ('stage_id' in sanitizedFields && sanitizedFields.stage_id) {
          if (!isValidUUID(sanitizedFields.stage_id)) {
            const matched = stages.find(s => 
              s.id === sanitizedFields.stage_id || 
              s.name === sanitizedFields.stage_id || 
              s.name === sanitizedFields.status ||
              (sanitizedFields.stage_id === 'booked' && s.name?.toLowerCase().includes('book'))
            );
            if (matched && isValidUUID(matched.id)) {
              sanitizedFields.stage_id = matched.id;
            } else {
              delete sanitizedFields.stage_id;
            }
          }
        }

        // 1. Direct Supabase Client update
        const { error: dbErr } = await supabase
          .from('leads')
          .update(sanitizedFields)
          .eq('id', leadId);

        if (dbErr) {
          console.warn('[executeLeadUpdate] Supabase client update warning, using API fallback:', dbErr.message);
        }

        // 2. Reliable Backend API fallback with supabaseAdmin
        const actorName = userEmail ? userEmail.split('@')[0] : 'Studio Admin';
        const patchPayload = {
          ...sanitizedFields,
          previous_status: currentLead?.status || (currentLead as any)?.stage || null,
          previous_source: currentLead?.source || currentLead?.raw_payload?.source || null,
          previous_budget: currentLead?.budget || currentLead?.raw_payload?.budget || null,
          previous_stage_id: currentLead?.stage_id || null,
          actor_name: actorName,
          ...(skipClientSync ? { skipBookingSync: true } : {}),
        };

        await fetch(`/api/leads/${leadId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patchPayload)
        }).catch(err => console.error('[executeLeadUpdate API error]:', err));

        // AUTO-CONVERT TO CLIENT WHEN STAGE IS "BOOKED"
        if (isNowBooked && currentLead && !skipClientSync) {
          await autoSyncBookedLeadToClient(leadId, currentLead, updatedFields);
        }
      } catch (err) {
        console.error("Database update error:", err);
      }
    }
  };

  const handleLeadUpdate = async (leadId: string, updatedFields: Partial<Lead>) => {
    const currentLead = leads.find(l => l.id === leadId);
    const wasBooked = checkIsLeadBooked(currentLead);
    const isNowBooked = checkIsBookedStage(updatedFields.stage_id) || checkIsBookedStage(updatedFields.status as string) || checkIsBookedStage((updatedFields as any).stage);

    // Case 1: Moving OUT of "Booked" -> Show 3D Cream warning confirmation modal
    if (wasBooked && !isNowBooked && ('stage_id' in updatedFields || 'status' in updatedFields || 'stage' in updatedFields)) {
      const clientName = (currentLead as any)?.couple_names || currentLead?.raw_payload?.couple_name || currentLead?.client_name || currentLead?.name || 'Client';
      const targetStage = stages.find(s => s.id === updatedFields.stage_id || s.name?.toLowerCase() === String(updatedFields.status || '').toLowerCase());
      const targetStageName = targetStage?.name || (typeof updatedFields.status === 'string' ? updatedFields.status : 'another stage');

      setPendingUnbookingAction({
        leadId,
        lead: currentLead!,
        updatedFields,
        clientName,
        targetStageName
      });
      return;
    }

    // Case 2: Moving INTO "Booked" -> Show 3D Cream booking confirmation modal (INSTANT 0ms trigger)
    if (!wasBooked && isNowBooked && ('stage_id' in updatedFields || 'status' in updatedFields || 'stage' in updatedFields)) {
      // Synchronous immediate check for 0ms popup
      const rawLead = currentLead?.raw_payload || {};
      let initialHasFinal = Boolean(currentLead?.final_quotation_id || rawLead.final_quotation_id);
      let initialTitle = 'No final quotation attached';
      let initialAmount = 0;

      if (typeof window !== 'undefined') {
        try {
          const summaryMapStr = localStorage.getItem('sc_quotation_summary_map');
          if (summaryMapStr) {
            const summaryMap = JSON.parse(summaryMapStr);
            const summary = summaryMap[leadId];
            if (summary?.hasFinal) {
              initialHasFinal = true;
              const finalV = summary.versions?.find((v: any) => v.is_final);
              if (finalV) {
                initialTitle = finalV.title || `Final Quotation (v${finalV.version || 1})`;
                initialAmount = Number(finalV.totalAmount || finalV.total || finalV.price || 0);
              }
            }
          }
        } catch (_) {}
      }

      // Immediately display modal in 0ms
      setPendingBookingAction({
        leadId,
        lead: currentLead!,
        updatedFields,
        hasFinalQuotation: initialHasFinal,
        quotationTitle: initialTitle,
        packageAmount: initialAmount
      });

      // Background async fetch to verify / enrich details if server has newer data
      (async () => {
        try {
          const qRes = await fetch(`/api/leads/${leadId}/final-quotation`);
          if (qRes.ok) {
            const qData = await qRes.json();
            if (qData.success) {
              setPendingBookingAction(prev => {
                if (!prev || prev.leadId !== leadId) return prev;
                if (qData.hasFinal && qData.quotation) {
                  return {
                    ...prev,
                    hasFinalQuotation: true,
                    quotationTitle: qData.quotation.title || 'Final Quotation',
                    packageAmount: qData.quotation.totalAmount || 0
                  };
                } else if (!qData.hasFinal) {
                  return {
                    ...prev,
                    hasFinalQuotation: false,
                    quotationTitle: 'No final quotation attached',
                    packageAmount: 0
                  };
                }
                return prev;
              });
            }
          }
        } catch (err) {
          console.warn('[handleLeadUpdate background final-quotation check]:', err);
        }
      })();

      return;
    }

    // Default: Directly execute update
    await executeLeadUpdate(leadId, updatedFields);
  };

  const handleConfirmBooking = async () => {
    if (!pendingBookingAction || isProcessingStageAction) return;
    const { leadId, updatedFields, quotationTitle, hasFinalQuotation } = pendingBookingAction;
    setPendingBookingAction(null); // Instant modal dismiss (0ms)
    setIsProcessingStageAction(true);

    try {
      // 1. Optimistic lead update (skip client-side autoSyncBookedLeadToClient because /api/leads/${leadId}/book handles full server onboard)
      await executeLeadUpdate(leadId, updatedFields, true);

      // 2. High-speed server-side booking onboarder via supabaseAdmin
      const effectiveWsId = (workspaceId && workspaceId !== 'all') ? workspaceId : (userId || undefined);
      const bookRes = await fetch(`/api/leads/${leadId}/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hasFinalQuotation,
          workspaceId: effectiveWsId
        })
      });
      const bookData = await bookRes.json().catch(() => ({}));
      const clientId = bookData?.clientId || null;

      if (bookData?.success && clientId) {
        setLeads(prev => prev.map(l => l.id === leadId ? { ...l, client_id: clientId } : l));
      }

      // 3. Clear stale caches across all workspace modules for instant 0ms fresh hydration
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem('sc_cached_clients');
          localStorage.removeItem('sc_cached_tm_projects');
          localStorage.removeItem('sc_cached_pp_projects');
          localStorage.removeItem('sc_cached_finance_records');
          localStorage.removeItem('sc_cached_finance_clients');

          localStorage.setItem('sc_booking_sync_event', JSON.stringify({
            leadId,
            clientId,
            hasFinalQuotation,
            coupleName: bookData?.coupleName || null,
            ts: Date.now()
          }));
        } catch (_) {}

        // 4. Dispatch global events so Client Directory, Finance, Post-Prod & Events update INSTANTLY in 0ms
        window.dispatchEvent(new CustomEvent('client_created', { detail: { leadId, clientId } }));
        window.dispatchEvent(new CustomEvent('client_updated', { detail: { leadId, clientId } }));
        window.dispatchEvent(new CustomEvent('finance_updated', { detail: { leadId, clientId } }));
        window.dispatchEvent(new CustomEvent('post_production_updated', { detail: { leadId, clientId } }));
        window.dispatchEvent(new CustomEvent('team_events_updated', { detail: { leadId, clientId } }));
        window.dispatchEvent(new CustomEvent('project_created', { detail: { leadId, clientId } }));
      }
    } catch (err) {
      console.error('[handleConfirmBooking] Error:', err);
    } finally {
      setIsProcessingStageAction(false);
    }
  };

  const handleConfirmUnbooking = async (moveToTrash: boolean = true) => {
    if (!pendingUnbookingAction) return;
    setIsProcessingStageAction(true);
    const { leadId, lead, updatedFields, clientName } = pendingUnbookingAction;
    try {
      const targetClientId = lead.client_id;
      const nowIso = new Date().toISOString();

      let resolvedClientId = targetClientId;
      if (!resolvedClientId) {
        const { data: cl } = await supabase
          .from('workspace_clients')
          .select('id, notes')
          .or(`lead_id.eq.${leadId},id.eq.${leadId}`)
          .maybeSingle();
        if (cl) resolvedClientId = cl.id;
      }

      if (moveToTrash) {
        if (resolvedClientId) {
          // A. Workspace Clients Trash
          const { data: clientObj } = await supabase
            .from('workspace_clients')
            .select('notes')
            .eq('id', resolvedClientId)
            .maybeSingle();
          const trashedNotes = (clientObj?.notes || '') + ' [status:trash]';

          await supabase
            .from('workspace_clients')
            .update({
              status: 'archived',
              is_deleted: true,
              deleted_at: nowIso,
              notes: trashedNotes,
              updated_at: nowIso
            })
            .eq('id', resolvedClientId);

          // B. Client Finance Records Trash
          await supabase
            .from('client_finance_records')
            .update({
              status: 'trash',
              is_deleted: true,
              deleted_at: nowIso,
              updated_at: nowIso
            })
            .eq('client_id', resolvedClientId);

          // C. Post Production Projects Trash
          await supabase
            .from('post_production_projects')
            .update({
              overall_status: 'trash',
              is_deleted: true,
              deleted_at: nowIso,
              notes: '[status:trash]',
              updated_at: nowIso
            })
            .eq('client_id', resolvedClientId);

          // D. Bookings & Events Trash (by client_id)
          await supabase
            .from('fw_projects')
            .update({
              status: 'trash',
              is_archived: true,
              updated_at: nowIso
            })
            .eq('client_id', resolvedClientId);
        }

        // Authoritative server-side unbook call via supabaseAdmin (bypasses RLS)
        try {
          await fetch(`/api/leads/${leadId}/unbook`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ moveToTrash: true, clientName })
          });
        } catch (apiErr) {
          console.warn('[handleConfirmUnbooking server API error]:', apiErr);
        }
      }

      // Dispatch refresh events to all tabs
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('client_updated'));
        window.dispatchEvent(new CustomEvent('post_production_updated'));
        window.dispatchEvent(new CustomEvent('team_events_updated'));
      }

      // Also ensure final_quotation_id is cleared on lead and raw_payload
      const fieldsWithClearedFinal = {
        ...updatedFields,
        final_quotation_id: null,
        raw_payload: {
          ...(lead.raw_payload || {}),
          final_quotation_id: null,
          stage: typeof updatedFields.status === 'string' ? updatedFields.status.toLowerCase() : 'warm'
        }
      };

      // Execute lead update to move to new stage
      await executeLeadUpdate(leadId, fieldsWithClearedFinal);
      setPendingUnbookingAction(null);
    } catch (err) {
      console.error('[handleConfirmUnbooking] Error:', err);
    } finally {
      setIsProcessingStageAction(false);
    }
  };

  const handleCreateLead = async (newLeadData: Partial<Lead>) => {
    const tempId = newLeadData.id || `lead_opt_${Date.now()}_${Math.random().toString(36).substring(5)}`;
    const targetWorkspace = workspaceId || userId || '';
    const nowIso = new Date().toISOString();
    const defaultStageId = stages?.[0]?.id || 'new';
    const selectedStageId = newLeadData.stage_id || defaultStageId;

    const optimisticLead: Lead = {
      id: tempId,
      workspace_id: targetWorkspace,
      name: (newLeadData.name || 'New Lead').trim(),
      email: (newLeadData.email || '').trim() || null,
      phone: (newLeadData.phone || '').trim(),
      source: newLeadData.source || 'Manual',
      status: newLeadData.status || 'new',
      stage_id: selectedStageId,
      score: newLeadData.score || 'Warm 👍',
      score_reason: newLeadData.score_reason || 'Manually added lead.',
      budget: newLeadData.budget || newLeadData.raw_payload?.budget || null,
      location: (newLeadData as any).location || (newLeadData as any).city || newLeadData.raw_payload?.location || newLeadData.raw_payload?.city || null,
      event_date: (newLeadData as any).event_date || newLeadData.raw_payload?.event_date || null,
      raw_payload: newLeadData.raw_payload || {},
      custom_color: (newLeadData as any).custom_color || null,
      comments: (newLeadData as any).comments || [],
      wa_welcome_sent: false,
      google_synced: false,
      wgl_dispatched: false,
      followup_timeline: [],
      created_at: nowIso,
      updated_at: nowIso,
      ...newLeadData
    };

    // ⚡ 1. INSTANT 0ms OPTIMISTIC UI INJECTION
    setLeads(prev => {
      const filtered = prev.filter(l => l.id !== optimisticLead.id);
      const updated = [optimisticLead, ...filtered].sort((a, b) => {
        const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
        const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
        return timeB - timeA;
      });
      memCachedLeads = updated;
      memCachedWorkspaceId = targetWorkspace;
      if (typeof window !== 'undefined' && targetWorkspace) {
        try {
          localStorage.setItem(`sc_cached_leads_${targetWorkspace}`, JSON.stringify(updated));
        } catch (_) {}
        window.dispatchEvent(new CustomEvent('leads_updated', { detail: { lead: optimisticLead } }));
      }
      return updated;
    });

    if (isDemoMode) {
      // Seed mock welcome automation in localStorage
      try {
        const welcomeConfigStr = localStorage.getItem(`wa_config_welcome_${userId}`);
        if (welcomeConfigStr) {
          const welcomeConfig = JSON.parse(welcomeConfigStr);
          if (welcomeConfig.isActive && Array.isArray(welcomeConfig.steps) && welcomeConfig.steps.length > 0) {
            let cumulativeDelay = 0;
            const newLogs: any[] = [];
            const baseTime = new Date();

            welcomeConfig.steps.forEach((step: any, idx: number) => {
              cumulativeDelay += parseInt(step.delay_seconds || '0', 10);
              const scheduledTime = new Date(baseTime.getTime() + cumulativeDelay * 1000);
              const isImmediate = cumulativeDelay <= 2;

              // Fail ~15% randomly to let the user test Retry buttons
              const status = isImmediate ? (Math.random() < 0.15 ? 'failed' : 'sent') : 'pending';
              const error_message = status === 'failed' ? 'WhatsBoost API Error: Device session disconnected (mock fallback trigger).' : null;

              newLogs.push({
                id: `mock-log-${Math.random().toString(36).substring(5)}`,
                lead_id: optimisticLead.id,
                lead_name: optimisticLead.name,
                phone: optimisticLead.phone || '919988776655',
                step_number: idx + 1,
                template_name: step.template_name,
                scheduled_for: scheduledTime.toISOString(),
                sent_at: isImmediate && status === 'sent' ? new Date().toISOString() : null,
                status,
                error_message
              });
            });

            const existingLogsStr = localStorage.getItem(`wa_logs_welcome_${userId}`);
            const existingLogs = existingLogsStr ? JSON.parse(existingLogsStr) : [];
            localStorage.setItem(`wa_logs_welcome_${userId}`, JSON.stringify([...newLogs, ...existingLogs]));
          }
        }

        // Seed mock followups in localStorage
        const followupConfigStr = localStorage.getItem(`wa_config_followup_${userId}`);
        if (followupConfigStr) {
          const followupConfig = JSON.parse(followupConfigStr);
          if (followupConfig.isActive && Array.isArray(followupConfig.steps) && followupConfig.steps.length > 0) {
            const newLogs: any[] = [];
            const baseTime = new Date();

            followupConfig.steps.forEach((step: any, idx: number) => {
              const days = parseInt(step.day || '1', 10);
              const scheduledTime = new Date(baseTime.getTime());
              scheduledTime.setDate(scheduledTime.getDate() + days);

              newLogs.push({
                id: `mock-flog-${Math.random().toString(36).substring(5)}`,
                lead_id: optimisticLead.id,
                lead_name: optimisticLead.name,
                phone: optimisticLead.phone || '919988776655',
                step_number: idx + 1,
                template_name: step.template_name,
                scheduled_for: scheduledTime.toISOString(),
                sent_at: null,
                status: 'pending',
                error_message: null
              });
            });

            const existingLogsStr = localStorage.getItem(`wa_logs_followup_${userId}`);
            const existingLogs = existingLogsStr ? JSON.parse(existingLogsStr) : [];
            localStorage.setItem(`wa_logs_followup_${userId}`, JSON.stringify([...newLogs, ...existingLogs]));
          }
        }
      } catch (err) {
        console.error('Demo simulation seeding failed:', err);
      }
      return;
    }

    // 🚀 2. BACKGROUND SERVER PERSISTENCE
    try {
      const { authFetchJson } = await import('@/lib/client-auth-fetch');
      let savedLead: Lead | null = null;
      let lastSaveError: string = '';

      try {
        const json = await authFetchJson(`/api/leads?workspace_id=${encodeURIComponent(targetWorkspace)}`, {
          method: 'POST',
          body: JSON.stringify(optimisticLead)
        });
        if (json?.success && json?.lead) {
          savedLead = json.lead as Lead;
        }
      } catch (apiErr: any) {
        lastSaveError = apiErr?.message || 'API request failed';
        console.warn('[handleCreateLead] Primary POST /api/leads failed, falling back to direct query:', lastSaveError);
      }

      // Fallback: direct insert only if API failed
      if (!savedLead) {
        const disambiguatedLeadName = await getDisambiguatedLeadName(supabase, targetWorkspace, optimisticLead.name);
        const { data, error } = await supabase
          .from('leads')
          .insert([{
            workspace_id: targetWorkspace,
            tenant_id: targetWorkspace,
            name: disambiguatedLeadName,
            full_name: disambiguatedLeadName,
            email: optimisticLead.email,
            phone: optimisticLead.phone,
            phone_number: optimisticLead.phone,
            source: optimisticLead.source,
            status: optimisticLead.status,
            stage_id: (selectedStageId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(selectedStageId)) ? selectedStageId : null,
            score: optimisticLead.score,
            score_reason: optimisticLead.score_reason,
            budget: optimisticLead.budget,
            location: optimisticLead.location,
            city: optimisticLead.location,
            event_date: (optimisticLead as any).event_date,
            raw_payload: optimisticLead.raw_payload,
            custom_color: (optimisticLead as any).custom_color || null,
            comments: (optimisticLead as any).comments || [],
            wa_welcome_sent: (optimisticLead as any).wa_welcome_sent || false,
            google_synced: (optimisticLead as any).google_synced || false,
            wgl_dispatched: (optimisticLead as any).wgl_dispatched || false,
            followup_timeline: (optimisticLead as any).followup_timeline || []
          }])
          .select();

        if (!error && data && data.length > 0) {
          savedLead = data[0] as Lead;
        } else if (error) {
          lastSaveError = error.message || lastSaveError;
          console.error('[handleCreateLead Direct Insert Error]:', error);
        }
      }

      if (savedLead) {
        // Seamlessly replace optimistic temporary ID with real DB ID
        if (typeof window !== 'undefined' && tempId && savedLead.id && tempId !== savedLead.id) {
          (window as any).__resolvedLeadIds = (window as any).__resolvedLeadIds || {};
          (window as any).__resolvedLeadIds[tempId] = savedLead.id;
          window.dispatchEvent(new CustomEvent('lead_id_resolved', { detail: { tempId, realLead: savedLead } }));
          if (tempId.startsWith('lead_opt_')) {
            supabase
              .from('quotation_documents')
              .update({ lead_id: savedLead.id })
              .eq('lead_id', tempId)
              .then(() => {});
          }
        }
        setLeads(prev => {
          const updated = prev.map(l => l.id === tempId ? { ...l, ...savedLead } : l);
          memCachedLeads = updated;
          memCachedWorkspaceId = targetWorkspace;
          if (typeof window !== 'undefined' && targetWorkspace) {
            try {
              localStorage.setItem(`sc_cached_leads_${targetWorkspace}`, JSON.stringify(updated));
            } catch (_) {}
          }
          return updated;
        });

        fetch('/api/whatsapp/trigger-automation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lead: savedLead })
        }).catch(err => console.error('Error triggering WhatsApp automation:', err));
      } else {
        // Roll back failed optimistic lead and alert user loudly so it never silently disappears on refresh
        setLeads(prev => {
          const updated = prev.filter(l => l.id !== tempId);
          memCachedLeads = updated;
          if (typeof window !== 'undefined' && targetWorkspace) {
            try {
              localStorage.setItem(`sc_cached_leads_${targetWorkspace}`, JSON.stringify(updated));
            } catch (_) {}
          }
          return updated;
        });
        alert('Failed to save lead: ' + (lastSaveError || 'Please refresh the page and sign in again.'));
      }
    } catch (err: any) {
      console.error('[handleCreateLead background persistence error]:', err);
      setLeads(prev => prev.filter(l => l.id !== tempId));
      alert('Failed to create lead: ' + (err?.message || 'Unknown error'));
    }
  };

  const handlePreferencesChange = async (newPrefs: any) => {
    const mergedPrefs = { ...(preferences || {}), ...(newPrefs || {}) };
    setPreferences(mergedPrefs);
    if (userId) {
      try {
        localStorage.setItem(`leads_table_preferences_${userId}`, JSON.stringify(mergedPrefs));
        localStorage.setItem('leads_table_preferences', JSON.stringify(mergedPrefs));
      } catch (err) {
        console.warn("Preferences save error:", err);
      }

      // Persist to Supabase backend for multi-device sync
      try {
        await supabase
          .from('user_table_preferences')
          .upsert({
            user_id: userId,
            table_key: 'leads_table',
            preferences: mergedPrefs,
            updated_at: new Date().toISOString()
          }, { onConflict: 'user_id,table_key' });
      } catch (dbErr) {
        console.warn("Backend user_table_preferences sync notice:", dbErr);
      }
    }
  };

  if (mounted && !isOwner && leadsAccess === 'NONE') {
    return (
      <div className="min-h-screen bg-[#FAF9F6] p-8 flex items-center justify-center">
        <div className="bg-white rounded-3xl p-8 max-w-md w-full text-center border border-zinc-200 shadow-xl space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7" />
          </div>
          <h2 className="text-lg font-black text-zinc-900">Leads CRM Access Restricted</h2>
          <p className="text-xs text-zinc-500 leading-relaxed">
            Aapke account ko is studio ke Leads &amp; CRM dekhne ki permission nahi hai. Kripya apne studio admin se contact karein.
          </p>
          <Link href="/team-manager" className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold inline-block transition">
            Go to Bookings &amp; Events
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-hidden flex flex-col bg-slate-50 dark:bg-[#070708] text-slate-900 dark:text-white selection:bg-slate-100 dark:selection:bg-zinc-850 transition-colors duration-200">
      <div className="flex-1 min-h-0 min-w-0 w-full flex flex-col overflow-hidden">
        
        {/* Lead Table Container */}
        {loading && leads.length === 0 ? (
          <StudioCoreLiquidLoader label="Loading Leads & Pipelines..." fullscreen={false} />
        ) : (
          <React.Suspense fallback={<StudioCoreLiquidLoader label="Loading Leads & Pipelines..." fullscreen={false} />}>
            <LeadTable 
              leads={leads} 
              stages={stages}
              isReadOnly={isReadOnly}
              onStatusChange={isReadOnly ? undefined : handleStatusChange} 
              onLeadUpdate={isReadOnly ? undefined : handleLeadUpdate}
              onCreateLead={isReadOnly ? undefined : handleCreateLead}
              initialPreferences={preferences}
              onPreferencesChange={handlePreferencesChange}
              userEmail={userEmail}
              activeLeadId={activeLeadId}
              onDrawerClose={() => setActiveLeadId(null)}
              onLoadMore={handleLoadMore}
              hasMore={hasMore}
              loadingMore={loadingMore}
              notifications={notifications}
              unreadNotificationCount={notifications.filter(n => !n.read).length}
              onNotificationClick={() => setShowNotifications(true)}
              renderHeader={() => (
                <div className="flex flex-col gap-2 pb-3 border-b border-slate-200 dark:border-zinc-900">
                  {impersonatedWorkspaceName && (
                    <div className="w-full bg-amber-500/15 border border-amber-500/40 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-amber-900 dark:text-amber-200 text-xs font-semibold">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-500 flex-shrink-0" />
                        <span>
                          <strong>Impersonation Active:</strong> You are currently viewing leads of <strong>{impersonatedWorkspaceName}</strong>.
                        </span>
                      </div>
                      <button
                        onClick={() => {
                          localStorage.removeItem('impersonated_tenant_id');
                          localStorage.removeItem('impersonated_workspace_name');
                          window.location.reload();
                        }}
                        className="px-3 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-xs shadow transition-all cursor-pointer"
                      >
                        Exit Impersonation (Show My Own Leads)
                      </button>
                    </div>
                  )}
                  <div className="hidden md:flex flex-row items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-orange-400 to-amber-600 flex items-center justify-center shadow-md">
                    <Database className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h1 className="text-lg font-black tracking-tight text-zinc-900 dark:text-white">
                      Leads & CRM
                    </h1>
                    <p className="text-[10px] text-[#706E6A] dark:text-zinc-400 font-semibold">Manage deal statuses, client pipeline, and metadata</p>
                  </div>
                </div>

                <div className="flex items-center gap-3">

                  {isDemoMode && (
                    <span className="px-2.5 py-1 bg-amber-500/10 border border-amber-500/20 text-amber-500 rounded-md text-[10px] font-bold tracking-wide flex items-center gap-1.5 select-none">
                      <Database className="w-3.5 h-3.5" />
                      SIMULATION MODE
                    </span>
                  )}

                  {/* Bell Notification center */}
                  <div className="relative z-50" ref={notifContainerRef}>
                    <button
                      onClick={() => setShowNotifications(!showNotifications)}
                      className="p-2 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 rounded-xl transition-all flex items-center justify-center shadow-xs relative"
                      title="Workspace Reminders"
                    >
                      <Bell className="w-4 h-4" />
                      {notifications.filter(n => !n.read).length > 0 && (
                        <span className="absolute -top-1.5 -right-1.5 w-4.5 h-4.5 bg-rose-500 text-white text-[8px] font-black rounded-full flex items-center justify-center animate-pulse border border-white dark:border-zinc-900">
                          {notifications.filter(n => !n.read).length}
                        </span>
                      )}
                    </button>

                  </div>
                </div>
              </div>
            </div>
            )}
          />
          </React.Suspense>
        )}

                            {/* Centered Notifications Modal Popup with Backdrop */}
                    {showNotifications && (
                      <div className="fixed inset-0 z-[1000002] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs select-none">
                        <div 
                          className="w-full max-w-md max-h-[85vh] overflow-hidden rounded-3xl bg-white dark:bg-[#1C1A18] border border-slate-200 dark:border-zinc-800 shadow-2xl flex flex-col animate-in fade-in zoom-in-95 duration-150"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-between p-4 border-b border-slate-100 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/50">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-xl bg-[#D4AF37]/15 text-[#D4AF37] flex items-center justify-center">
                                <Bell className="w-4 h-4" />
                              </div>
                              <div>
                                <span className="text-sm font-extrabold text-slate-900 dark:text-white block">
                                  Reminder Alerts
                                </span>
                                <span className="text-[10px] text-slate-400 dark:text-zinc-500 font-medium">
                                  {notifications.filter(n => !n.read).length} unread alerts
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              {notifications.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setNotifications(prev => prev.map(n => ({ ...n, read: true })))}
                                  className="text-[10px] font-bold text-[#D4AF37] hover:underline px-2 py-1 cursor-pointer"
                                >
                                  Mark all read
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setShowNotifications(false)}
                                className="p-1.5 rounded-full hover:bg-slate-200 dark:hover:bg-zinc-800 text-slate-400 hover:text-slate-700 dark:hover:text-white transition-colors cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          <div className="p-4 overflow-y-auto space-y-2.5 max-h-[60vh]">
                            {notifications.length === 0 ? (
                              <div className="text-center py-10 text-xs text-slate-400">
                                <Bell className="w-8 h-8 mx-auto text-slate-300 dark:text-zinc-700 mb-2 opacity-50" />
                                No active reminders scheduled.
                              </div>
                            ) : (
                              notifications.map(n => (
                                <div
                                  key={n.id}
                                  className={`p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                                    n.read 
                                      ? 'bg-slate-50 dark:bg-zinc-900/40 border-slate-200/60 dark:border-zinc-850' 
                                      : 'bg-[#D4AF37]/5 dark:bg-[#C5A059]/5 border-[#D4AF37]/30 dark:border-[#C5A059]/30 shadow-xs'
                                  }`}
                                >
                                  {/* Clickable Area to Open Workspace Drawer */}
                                  <div
                                    onClick={() => {
                                      setNotifications(prev => prev.map(notif => notif.id === n.id ? { ...notif, read: true } : notif));
                                      setShowNotifications(false);
                                      setActiveLeadId(n.leadId);
                                    }}
                                    className="flex-1 min-w-0 text-left cursor-pointer"
                                  >
                                    <div className="flex items-center justify-between gap-1 mb-1">
                                      <span className="text-xs font-bold text-[#D4AF37] dark:text-[#C5A059] truncate">
                                        {n.leadName}
                                      </span>
                                      <span className="text-[10px] text-slate-400 dark:text-zinc-500 font-mono">
                                        {new Date(n.time).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} {new Date(n.time).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}
                                      </span>
                                    </div>
                                    <p className="text-xs text-slate-800 dark:text-zinc-200 font-medium line-clamp-2">
                                      {n.text}
                                    </p>
                                  </div>

                                  {/* Complete & Hide Button */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setNotifications(prev => prev.filter(notif => notif.id !== n.id));
                                      const newNotified = [...notifiedCommentIds];
                                      if (!newNotified.includes(n.id)) {
                                        newNotified.push(n.id);
                                        setNotifiedCommentIds(newNotified);
                                        localStorage.setItem('leads_notified_comment_ids', JSON.stringify(newNotified));
                                      }
                                    }}
                                    className="p-2 text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 rounded-xl shrink-0 transition-all border border-emerald-200 dark:border-emerald-900/50 bg-emerald-500/10 cursor-pointer"
                                    title="Complete & Hide"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    )}

        <MasterSettingsHub
          isOpen={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          workspaceId={userId}
          onStagesUpdated={() => loadLeadsAndPreferences(userId)}
        />

        {/* 3D Cream Confirmation Modal: Moving to Booked */}
        {pendingBookingAction && (
          <LeadBookingConfirmationModal
            isOpen={!!pendingBookingAction}
            onClose={() => setPendingBookingAction(null)}
            onConfirm={handleConfirmBooking}
            lead={pendingBookingAction.lead}
            hasFinalQuotation={pendingBookingAction.hasFinalQuotation}
            quotationTitle={pendingBookingAction.quotationTitle}
            packageAmount={pendingBookingAction.packageAmount}
            isSubmitting={isProcessingStageAction}
          />
        )}

        {/* 3D Cream Warning Modal: Moving out of Booked (Unbooking & Trashing) */}
        {pendingUnbookingAction && (
          <LeadUnbookingTrashModal
            isOpen={!!pendingUnbookingAction}
            onClose={() => setPendingUnbookingAction(null)}
            onConfirm={(moveToTrash) => handleConfirmUnbooking(moveToTrash)}
            lead={pendingUnbookingAction.lead}
            targetStageName={pendingUnbookingAction.targetStageName || 'another stage'}
            leadName={pendingUnbookingAction.clientName || pendingUnbookingAction.lead.name || 'This Lead'}
            isSubmitting={isProcessingStageAction}
          />
        )}

      </div>
    </div>
  );
}