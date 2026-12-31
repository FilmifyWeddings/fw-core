'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import dynamic from 'next/dynamic';
import { 
  X, FileText, Plus, ExternalLink, Calendar, RefreshCw, AlertCircle, 
  Send, Download, CheckCircle2, DollarSign, Copy, Check, Sparkles, Loader2, 
  ArrowRight, ChevronDown, LayoutTemplate, Eye, Pencil, Crown, ShieldCheck
} from 'lucide-react';
import { Lead } from '@/types';
import { supabase } from '@/lib/supabase';
import StudioCoreLiquidLoader from '@/components/ui/StudioCoreLiquidLoader';
import { broadcastQuotationSync } from '@/lib/realtime-quotations';
import { DEFAULT_AIRY_PROPOSAL, isPlaceholderCoupleName } from '@/lib/quotation-defaults';
import { pruneDocumentForListCache, safeLocalStorageSet, safeSessionStorageSet } from '@/lib/storage-safety';

const AiQuotationModal = dynamic(
  () => import('./ai-quotation-modal').then(m => m.AiQuotationModal),
  { ssr: false }
);

const QuotationDocumentCanvas = dynamic(
  () => import('@/components/QuotationDocumentCanvas'),
  { ssr: false }
);
import { 
  QuotationTemplateSelector, 
  StudioTemplateItem, 
  getSynchronousCachedTemplates, 
  persistTemplatesToCache,
  prefetchStudioTemplates
} from './quotation-template-selector';

interface QuotationVersionItem {
  id?: string;
  template_id: string;
  lead_id?: string;
  version: number;
  version_label: string;
  title: string;
  couple_name?: string;
  is_final?: boolean;
  updated_at?: string;
  created_at?: string;
  public_token?: string;
  responseBadge?: {
    type: 'accepted' | 'budget_discussion';
    label: string;
    budgetAmount?: number;
  };
  content_json?: any;
}

interface LeadQuotationModalProps {
  isOpen: boolean;
  onClose: () => void;
  lead: Lead | null;
  initialQuotations?: QuotationVersionItem[];
  onFinalSet?: (quotation: QuotationVersionItem) => void;
  onQuotationChange?: (leadId: string, updatedVersions: QuotationVersionItem[]) => void;
  isReadOnly?: boolean;
}

function safeSessionSet(key: string, data: any) {
  if (typeof window === 'undefined') return;
  const payload = Array.isArray(data) ? data.map(pruneDocumentForListCache) : data;
  try {
    const serialized = JSON.stringify(payload);
    if (!safeSessionStorageSet(key, serialized)) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k !== key && (k.startsWith('lead_quotes_cache_') || k.startsWith('studio_templates_cache_'))) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach(k => sessionStorage.removeItem(k));
      safeSessionStorageSet(key, serialized);
    }
  } catch (_) {}
}

function safeSessionGet(key: string) {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

export function LeadQuotationModal({ 
  isOpen, 
  onClose, 
  lead, 
  initialQuotations = [],
  onFinalSet,
  onQuotationChange,
  isReadOnly = false
}: LeadQuotationModalProps) {
  const router = useRouter();
  const [quotations, setQuotations] = useState<QuotationVersionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [openingQuotation, setOpeningQuotation] = useState<{ id: string; title: string; step: string } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [settingFinalId, setSettingFinalId] = useState<string | null>(null);
  const [confirmingFinalQuotation, setConfirmingFinalQuotation] = useState<QuotationVersionItem | null>(null);
  const [unmarkingFinalQuotation, setUnmarkingFinalQuotation] = useState<QuotationVersionItem | null>(null);

  // Template Picker state (Synchronous initialization from 0ms cache - User designs + System Main Design)
  const [availableTemplates, setAvailableTemplates] = useState<StudioTemplateItem[]>(() => {
    return getSynchronousCachedTemplates(lead?.workspace_id);
  });
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(() => {
    const initial = getSynchronousCachedTemplates(lead?.workspace_id);
    const def = initial.find(t => t.is_default) || initial[0];
    return def ? def.id : null;
  });
  const [showTemplateMenu, setShowTemplateMenu] = useState(false);

  // AI Quotation Modal state
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiTargetQuotationId, setAiTargetQuotationId] = useState<string | null>(null);

  // Share Link Modal state
  const [activeShareModal, setActiveShareModal] = useState<{ quotationId: string; url: string } | null>(null);
  const [generatingLink, setGeneratingLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // PDF Export state
  const [downloadingPdf, setDownloadingPdf] = useState<string | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStatusText, setExportStatusText] = useState('');
  const [exportCanvasDoc, setExportCanvasDoc] = useState<any | null>(null);

  useEffect(() => {
    if (isOpen && lead?.id) {
      const cacheKey = `lead_quotes_cache_${lead.id}`;

      let targetFinalId = lead.final_quotation_id || (lead as any).raw_payload?.final_quotation_id;
      let summaryFinalVersion: number | undefined = undefined;
      let summaryEntry: any = null;

      if (typeof window !== 'undefined') {
        try {
          const summaryMapStr = localStorage.getItem('sc_quotation_summary_map');
          if (summaryMapStr) {
            const summaryMap = JSON.parse(summaryMapStr);
            summaryEntry = summaryMap?.[lead.id] || null;
            if (summaryEntry?.hasFinal) {
              summaryFinalVersion = summaryEntry?.finalVersion;
              if (!targetFinalId && summaryEntry?.versions?.length > 0) {
                const fv = summaryEntry.versions.find((v: any) => v.is_final);
                if (fv?.template_id) targetFinalId = fv.template_id;
              }
            }
          }
        } catch (_) {}

        if (!targetFinalId) {
          try {
            const cachedLeadsStr = localStorage.getItem('sc_cached_leads');
            if (cachedLeadsStr) {
              const cachedLeads = JSON.parse(cachedLeadsStr);
              const found = Array.isArray(cachedLeads) ? cachedLeads.find((l: any) => l.id === lead.id) : null;
              if (found?.final_quotation_id) targetFinalId = found.final_quotation_id;
            }
          } catch (_) {}
        }
      }

      // Gather all potential sources of cached versions for instant 0ms render
      const localSummaryVersions: any[] = Array.isArray(summaryEntry?.versions) ? summaryEntry.versions : [];

      let localQuotesCache: any[] = [];
      try {
        const lqcStr = localStorage.getItem(cacheKey);
        if (lqcStr) {
          const parsedLqc = JSON.parse(lqcStr);
          if (Array.isArray(parsedLqc)) localQuotesCache = parsedLqc;
        }
      } catch (_) {}

      const sessionCache = safeSessionGet(cacheKey);
      const rawPayloadVersions = (lead as any).raw_payload?.quotation_versions || (lead as any).quotation_versions || [];

      // Union ALL 5 cached sources keyed by uppercase template_id/id so no newly created version is ever masked by a stale partial cache
      const unionMap = new Map<string, any>();
      const allSources = [
        ...(Array.isArray(rawPayloadVersions) ? rawPayloadVersions : []),
        ...(Array.isArray(localSummaryVersions) ? localSummaryVersions : []),
        ...(Array.isArray(initialQuotations) ? initialQuotations : []),
        ...(Array.isArray(localQuotesCache) ? localQuotesCache : []),
        ...(Array.isArray(sessionCache) ? sessionCache : []),
      ];

      for (const item of allSources) {
        if (!item || typeof item !== 'object') continue;
        if (item.lead_id && item.lead_id !== lead.id) continue;
        const tidRaw = String(item.template_id || item.id || '').trim();
        if (!tidRaw) continue;
        const tid = tidRaw.toUpperCase();
        const prev = unionMap.get(tid);
        if (!prev) {
          unionMap.set(tid, { ...item });
        } else {
          const prevTitle = String(prev.title || '').trim();
          const curTitle = String(item.title || '').trim();
          const betterTitle =
            (curTitle && !curTitle.startsWith('FW-') && curTitle !== 'Wedding - Design 1')
              ? curTitle
              : (prevTitle || curTitle);
          unionMap.set(tid, {
            ...prev,
            ...item,
            id: item.id || prev.id || tidRaw,
            template_id: item.template_id || prev.template_id || tidRaw,
            version: Math.max(Number(prev.version) || 0, Number(item.version) || 0) || 1,
            title: betterTitle,
            couple_name: item.couple_name || prev.couple_name,
            public_token: item.public_token || prev.public_token,
            responseBadge: item.responseBadge || prev.responseBadge,
            is_final: Boolean(prev.is_final || item.is_final),
            updated_at: item.updated_at || prev.updated_at,
            created_at: item.created_at || prev.created_at,
          });
        }
      }

      const candidateVersions = Array.from(unionMap.values()).sort(
        (a, b) => (Number(b.version) || 0) - (Number(a.version) || 0)
      );

      // Check if we already know this lead has 0 quotations from summary map or lead payload
      const knownHasZero = Boolean(
        summaryEntry && (summaryEntry.count === 0 || (Array.isArray(summaryEntry.versions) && summaryEntry.versions.length === 0))
      );

      const hasDefinitiveZeroKnowledge = knownHasZero || (Array.isArray(initialQuotations) && initialQuotations.length === 0 && Boolean((lead as any).raw_payload || lead.id));

      if (candidateVersions.length > 0) {
        const reconciled = candidateVersions.map((item: any) => ({
          ...item,
          template_id: item.template_id || item.id,
          id: item.id || item.template_id,
          version: item.version || 1,
          version_label: item.version_label || `V${item.version || 1}`,
          title: item.title || `${item.couple_name || lead.name || 'Quotation'} - Wedding`,
          is_final: Boolean(
            (targetFinalId && (
              item.template_id === targetFinalId || 
              item.id === targetFinalId || 
              (item.template_id && (targetFinalId.includes(item.template_id) || item.template_id.includes(targetFinalId)))
            )) ||
            (summaryFinalVersion !== undefined && item.version === summaryFinalVersion) ||
            item.is_final
          )
        }));
        setQuotations(reconciled);
        setLoading(false);
      } else if (hasDefinitiveZeroKnowledge) {
        // ⚡ INSTANT 0ms ZERO STATE! If this lead has 0 quotations, show "No quotation created yet" immediately with 0ms delay!
        setQuotations([]);
        setLoading(false);
      } else {
        setQuotations([]);
        setLoading(true);
      }

      // Silent background refresh to fetch public tokens and update badges
      loadQuotations(candidateVersions.length > 0 || hasDefinitiveZeroKnowledge);
      loadAvailableTemplates();
    } else {
      setQuotations([]);
      setErrorMsg(null);
      setActiveShareModal(null);
      setOpeningQuotation(null);
      setShowTemplateMenu(false);
      setSettingFinalId(null);
    }
  }, [isOpen, lead?.id]);

  const loadAvailableTemplates = async () => {
    try {
      const cached = getSynchronousCachedTemplates(lead?.workspace_id);
      if (cached.length > 0) {
        setAvailableTemplates(cached);
        const activeDefault = cached.find((t: StudioTemplateItem) => t.is_default) || cached[0];
        if (activeDefault) {
          setSelectedTemplateId(prev => prev || activeDefault.id);
        }
      }

      const fresh = await prefetchStudioTemplates(lead?.workspace_id);
      if (Array.isArray(fresh) && fresh.length > 0) {
        setAvailableTemplates(fresh);
        setSelectedTemplateId(prev => {
          if (prev && fresh.some((t: StudioTemplateItem) => t.id === prev)) {
            return prev; // Strictly preserve current user selection!
          }
          const activeDefault = fresh.find((t: StudioTemplateItem) => t.is_default) || fresh[0];
          return activeDefault ? activeDefault.id : prev;
        });
      }
    } catch (e) {
      console.warn('[LeadQuotationModal] Templates fetch warning:', e);
    }
  };

  const loadQuotations = async (silent: boolean = false) => {
    if (!lead?.id) return;
    setErrorMsg(null);

    const cacheKey = `lead_quotes_cache_${lead.id}`;
    let targetFinalId = lead.final_quotation_id || (lead as any).raw_payload?.final_quotation_id;
    let summaryFinalVersion: number | undefined = undefined;

    if (typeof window !== 'undefined') {
      try {
        const summaryMapStr = localStorage.getItem('sc_quotation_summary_map');
        if (summaryMapStr) {
          const summaryMap = JSON.parse(summaryMapStr);
          if (summaryMap[lead.id]?.hasFinal) {
            summaryFinalVersion = summaryMap[lead.id]?.finalVersion;
            if (!targetFinalId && summaryMap[lead.id]?.versions?.length > 0) {
              const fv = summaryMap[lead.id].versions.find((v: any) => v.is_final);
              if (fv?.template_id) targetFinalId = fv.template_id;
            }
          }
        }
      } catch (_) {}

      if (!targetFinalId) {
        try {
          const cachedLeadsStr = localStorage.getItem('sc_cached_leads');
          if (cachedLeadsStr) {
            const cachedLeads = JSON.parse(cachedLeadsStr);
            const found = Array.isArray(cachedLeads) ? cachedLeads.find((l: any) => l.id === lead.id) : null;
            if (found?.final_quotation_id) targetFinalId = found.final_quotation_id;
          }
        } catch (_) {}
      }
    }

    if (!silent) {
      const cachedData = safeSessionGet(cacheKey);
      if (cachedData && Array.isArray(cachedData) && cachedData.length > 0) {
        const leadScoped = cachedData.filter((item: any) => !item.lead_id || item.lead_id === lead.id);
        const reconciled = leadScoped.map((item: QuotationVersionItem) => ({
          ...item,
          is_final: Boolean(
            (targetFinalId && (
              item.template_id === targetFinalId || 
              item.id === targetFinalId || 
              (item.template_id && (targetFinalId.includes(item.template_id) || item.template_id.includes(targetFinalId)))
            )) ||
            (summaryFinalVersion !== undefined && item.version === summaryFinalVersion) ||
            item.is_final
          )
        }));
        setQuotations(reconciled);
        setLoading(false);
      } else if (quotations.length === 0) {
        setLoading(true);
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      const res = await fetch(`/api/leads/${lead.id}/quotations`, {
        signal: controller.signal,
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });
      clearTimeout(timeoutId);

      const text = await res.text();
      let json: any = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch (_) {
        json = {};
      }

      if (json.success && Array.isArray(json.quotations)) {
        const leadScoped = json.quotations.filter((item: any) => !item.lead_id || item.lead_id === lead.id);
        const serverIds = new Set(leadScoped.map((s: any) => String(s.template_id || s.id).toUpperCase()));
        
        // Retain any locally created versions (AI / New Version) that might still be in-flight to Supabase
        const localOnly = quotations.filter(q => {
          const tid = String(q.template_id || q.id || '').toUpperCase();
          return tid && !serverIds.has(tid);
        });
        const mergedCandidate = [...leadScoped, ...localOnly];

        // Deduplicate strictly by canonical uppercase template_id so same-version distinct docs are NEVER collapsed
        const seenIdSet = new Set<string>();
        const deduplicated: QuotationVersionItem[] = [];

        for (const item of mergedCandidate) {
          const tid = String(item.template_id || item.id || '').toUpperCase();
          if (!tid || seenIdSet.has(tid)) continue;
          seenIdSet.add(tid);
          deduplicated.push(item);
        }
        deduplicated.sort((a, b) => {
          const vDiff = (Number(b.version) || 0) - (Number(a.version) || 0);
          if (vDiff !== 0) return vDiff;
          return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
        });

        const finalizedList = deduplicated.map((item: QuotationVersionItem) => ({
          ...item,
          is_final: Boolean(
            (targetFinalId && (
              item.template_id === targetFinalId || 
              item.id === targetFinalId || 
              (item.template_id && (targetFinalId.includes(item.template_id) || item.template_id.includes(targetFinalId)))
            )) ||
            (summaryFinalVersion !== undefined && item.version === summaryFinalVersion) ||
            item.is_final
          )
        }));
        const prunedList = finalizedList.map(pruneDocumentForListCache);
        setQuotations(prunedList);
        safeSessionSet(cacheKey, prunedList);
        safeLocalStorageSet(cacheKey, JSON.stringify(prunedList));
        if (onQuotationChange) {
          queueMicrotask(() => {
            onQuotationChange(lead.id, prunedList);
          });
        }

        json.quotations.forEach((q: QuotationVersionItem) => {
          if (q.template_id) router.prefetch(`/workspace/quotations/builder/templet/${q.template_id}`);
        });
      } else if (!silent) {
        setQuotations([]);
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.error('[LeadQuotationModal] Fetch error:', err);
      }
    } finally {
      clearTimeout(timeoutId);
      setLoading(false);
    }
  };

  const handleSetFinalQuotation = async (q: QuotationVersionItem, unmark: boolean = false) => {
    if (!lead?.id || settingFinalId) return;
    setSettingFinalId(q.template_id);
    setErrorMsg(null);
    setConfirmingFinalQuotation(null);
    setUnmarkingFinalQuotation(null);

    // ⚡ INSTANT 0ms OPTIMISTIC UPDATE
    const previousQuotations = [...quotations];
    const isTargetItem = (item: QuotationVersionItem) => {
      if (q.template_id && item.template_id && item.template_id === q.template_id) return true;
      if (q.id && item.id && item.id === q.id) return true;
      if (q.version !== undefined && item.version !== undefined && item.version === q.version) return true;
      return false;
    };

    const hadPreviousFinal = quotations.some(
      (item) => item.is_final && !isTargetItem(item)
    );
    const updated = quotations.map(item => ({
      ...item,
      is_final: unmark ? false : isTargetItem(item)
    }));
    setQuotations(updated);
    const cacheKey = `lead_quotes_cache_${lead.id}`;
    safeSessionSet(cacheKey, updated);
    if (onQuotationChange) {
      onQuotationChange(lead.id, updated);
    }
    if (onFinalSet && !unmark) {
      onFinalSet({ ...q, is_final: true });
    }

    // ⚡ Update sc_quotation_summary_map & sc_cached_leads immediately so the table row turns green in 0ms and stays green on refresh!
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('sc_quotation_summary_map');
        const map = stored ? JSON.parse(stored) : {};
        map[lead.id] = {
          count: updated.length,
          hasFinal: !unmark,
          finalVersion: unmark ? undefined : q.version,
          versions: updated.map(pruneDocumentForListCache)
        };
        safeLocalStorageSet('sc_quotation_summary_map', JSON.stringify(map));

        const cachedLeadsStr = localStorage.getItem('sc_cached_leads');
        if (cachedLeadsStr) {
          const cachedLeads = JSON.parse(cachedLeadsStr);
          if (Array.isArray(cachedLeads)) {
            const updatedLeads = cachedLeads.map((l: any) => {
              if (l.id === lead.id) {
                return {
                  ...l,
                  final_quotation_id: unmark ? null : q.template_id,
                  raw_payload: {
                    ...(l.raw_payload || {}),
                    final_quotation_id: unmark ? null : q.template_id
                  }
                };
              }
              return l;
            });
            safeLocalStorageSet('sc_cached_leads', JSON.stringify(updatedLeads));
          }
        }
      } catch (_) {}
    }
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      const res = await fetch('/api/quotations/set-final', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          quotationId: q.template_id,
          leadId: lead.id,
          unmark,
          reSyncCards: !unmark ? true : false,
          replacePreviousFinal: !unmark && hadPreviousFinal,
          version: q.version,
          actor_name: session?.user?.email?.split('@')[0] || 'Studio Admin'
        })
      });

      const text = await res.text();
      let json: any = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch (_) {
        json = {};
      }

      if (res.ok && json.success) {
        if (typeof window !== 'undefined') {
          try {
            localStorage.removeItem('sc_cached_finance_records');
            localStorage.removeItem('sc_cached_finance_clients');
            localStorage.removeItem('sc_cached_clients');
            localStorage.removeItem('sc_cached_tm_projects');
            localStorage.removeItem('sc_cached_pp_projects');
            localStorage.removeItem('sc_cached_team_events');
            localStorage.removeItem('sc_cached_bookings');
            localStorage.setItem('post_production_updated', Date.now().toString());
          } catch (_) {}
          window.dispatchEvent(new CustomEvent('quotation_finalized', { 
            detail: { leadId: lead.id, quotationId: q.template_id || q.id, unmark } 
          }));
          window.dispatchEvent(new CustomEvent('finance_updated', {
            detail: { leadId: lead.id, quotationId: q.template_id || q.id }
          }));
          window.dispatchEvent(new CustomEvent('client_created', {
            detail: { leadId: lead.id }
          }));
          window.dispatchEvent(new CustomEvent('client_updated', {
            detail: { leadId: lead.id }
          }));
          window.dispatchEvent(new CustomEvent('team_events_updated', {
            detail: { leadId: lead.id, quotationId: q.template_id || q.id }
          }));
          window.dispatchEvent(new CustomEvent('post_production_updated', {
            detail: { leadId: lead.id, quotationId: q.template_id || q.id }
          }));
          window.dispatchEvent(new CustomEvent('project_created', {
            detail: { leadId: lead.id }
          }));

          // ⚡ Multi-device instant broadcast sync across all PCs (<50ms)
          broadcastQuotationSync(lead.workspace_id, {
            leadId: lead.id,
            quotationId: q.template_id || q.id,
            action: unmark ? 'unmark' : 'final',
            isFinal: !unmark,
            version: q.version,
            unmark: Boolean(unmark)
          });
        }
      } else {
        // Rollback on server error
        setQuotations(previousQuotations);
        safeSessionSet(cacheKey, previousQuotations);
        if (onQuotationChange) {
          onQuotationChange(lead.id, previousQuotations);
        }
        setErrorMsg(json.error || 'Failed to update final quotation status.');
      }
    } catch (e: any) {
      console.error('Error setting final quotation:', e);
      setQuotations(previousQuotations);
      safeSessionSet(cacheKey, previousQuotations);
      if (onQuotationChange) {
        onQuotationChange(lead.id, previousQuotations);
      }
      setErrorMsg('Failed to update final quotation.');
    } finally {
      setSettingFinalId(null);
    }
  };

  const handleCreateNewQuotation = async () => {
    if (!lead?.id || creating) return;
    setCreating(true);
    setErrorMsg(null);
    setShowTemplateMenu(false);

    // ⚡ INSTANT 0ms CLIENT-SIDE RESOLUTION (<50ms):
    const chosenTemplate = availableTemplates.find(t => t.id === selectedTemplateId) || 
      availableTemplates.find(t => !t.is_system_template) || 
      availableTemplates[0] || null;
    const chosenTemplateId = chosenTemplate?.id || selectedTemplateId || 'FW-AIRY-DEFAULT';

    let maxExistingVer = quotations.length > 0 ? Math.max(...quotations.map(q => Number(q.version) || 0)) : 0;
    if (typeof window !== 'undefined') {
      try {
        const lqcRaw = localStorage.getItem(`lead_quotes_cache_${lead.id}`);
        const lqcArr = lqcRaw ? JSON.parse(lqcRaw) : [];
        if (Array.isArray(lqcArr)) {
          for (const v of lqcArr) maxExistingVer = Math.max(maxExistingVer, Number(v?.version) || 0);
        }
      } catch (_) {}
      try {
        const smRaw = localStorage.getItem('sc_quotation_summary_map');
        const smObj = smRaw ? JSON.parse(smRaw) : {};
        const smVers = smObj?.[lead.id]?.versions;
        if (Array.isArray(smVers)) {
          for (const v of smVers) maxExistingVer = Math.max(maxExistingVer, Number(v?.version) || 0);
        }
      } catch (_) {}
    }
    const rawVers = (lead as any)?.raw_payload?.quotation_versions;
    if (Array.isArray(rawVers)) {
      for (const v of rawVers) maxExistingVer = Math.max(maxExistingVer, Number(v?.version) || 0);
    }

    const nextVersion = maxExistingVer + 1;
    const shortLeadId = String(lead.id).replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase();
    const randSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
    const qId = `FW-Q-${shortLeadId}-V${nextVersion}-${randSuffix}`;

    const candidateOpening = [
      lead.raw_payload?.couple_name,
      lead.raw_payload?.couple_names,
      lead.client_name,
      lead.name,
    ].find((c) => {
      const s = String(c || '').trim();
      return Boolean(s && !isPlaceholderCoupleName(s));
    });
    const openingCouple = candidateOpening ? String(candidateOpening).trim() : 'Client';
    const baseDoc = chosenTemplate?.content_json || (typeof window !== 'undefined' ? getSynchronousCachedTemplates(lead.workspace_id)[0]?.content_json : null) || DEFAULT_AIRY_PROPOSAL;
    const clonedDoc = JSON.parse(JSON.stringify(baseDoc));
    clonedDoc.id = qId;
    clonedDoc.lead_id = lead.id;
    clonedDoc.lead_version = nextVersion;
    if (!clonedDoc.cover) clonedDoc.cover = {};
    clonedDoc.cover.coupleName = openingCouple;
    if (openingCouple.includes('&')) {
      const cParts = openingCouple.split('&').map((s: string) => s.trim()).filter(Boolean);
      clonedDoc.cover.groomName = cParts[0] || openingCouple;
      clonedDoc.cover.brideName = cParts[1] || '';
    } else {
      clonedDoc.cover.groomName = openingCouple;
      clonedDoc.cover.brideName = '';
    }

    const eventType = (clonedDoc.cover?.eventType || 'Wedding').replace(/quotation/i, '').trim() || 'Wedding';
    const quotationTitle = `${openingCouple} - ${eventType}`;
    clonedDoc.designName = quotationTitle;
    clonedDoc.title = quotationTitle;

    setOpeningQuotation({ id: qId, title: quotationTitle, step: 'Creating with Selected Template...' });

    let finalDocument = clonedDoc;
    let resolvedQId = qId;
    let resolvedVer = nextVersion;

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';
      const resolvedLeadId = (typeof window !== 'undefined' && (window as any).__resolvedLeadIds?.[lead.id]) || lead.id;
      const createRes = await fetch('/api/quotations/create-for-lead', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + token
        },
        body: JSON.stringify({
          leadId: resolvedLeadId,
          leadName: lead.name,
          leadPhone: lead.phone,
          leadEmail: lead.email,
          workspaceId: lead.workspace_id,
          quotationId: qId,
          clientName: openingCouple,
          version: nextVersion,
          explicitTemplateId: chosenTemplateId,
          initialDocument: clonedDoc,
          actor_name: session?.user?.email?.split('@')[0] || 'Studio Admin'
        })
      });

      if (createRes.ok) {
        const createJson = await createRes.json().catch(() => ({}));
        resolvedQId = createJson.quotationId || createJson.templateId || qId;
        if (typeof createJson.leadVersion === 'number' && createJson.leadVersion > 0) {
          resolvedVer = createJson.leadVersion;
        } else if (typeof createJson.version === 'number' && createJson.version > 0) {
          resolvedVer = createJson.version;
        }
        if (createJson.document) {
          finalDocument = {
            ...createJson.document,
            id: resolvedQId,
            lead_id: lead.id,
            lead_version: resolvedVer
          };
        } else {
          finalDocument.id = resolvedQId;
          finalDocument.lead_version = resolvedVer;
        }
      }
    } catch (createErr) {
      console.warn('[CreateQuotation] Error calling create-for-lead, using local document:', createErr);
    }

    // Synchronously prime sessionStorage & localStorage with authoritative template document (<1ms)
    try {
      safeSessionStorageSet(`current_quotation_doc_${resolvedQId}`, JSON.stringify(finalDocument));
      safeSessionStorageSet('current_active_quotation_doc', JSON.stringify({ id: resolvedQId, document: finalDocument }));
      safeLocalStorageSet(`wg_proposal_draft_${resolvedQId}`, JSON.stringify(finalDocument));

      const { cacheDocumentLocal } = await import('@/lib/indexeddb-cache');
      await cacheDocumentLocal(resolvedQId, finalDocument, resolvedVer);

      const newVer = pruneDocumentForListCache({
        id: resolvedQId,
        template_id: resolvedQId,
        lead_id: lead.id,
        version: resolvedVer,
        version_label: `V${resolvedVer}`,
        title: quotationTitle,
        couple_name: openingCouple,
        is_final: false,
        created_at: new Date().toISOString()
      });

      const updatedCache = [
        newVer,
        ...quotations
          .filter((v: any) => String(v.id || v.template_id).toUpperCase() !== resolvedQId.toUpperCase())
          .map(pruneDocumentForListCache)
      ];
      setQuotations(updatedCache);
      const cacheKey = `lead_quotes_cache_${lead.id}`;
      safeSessionSet(cacheKey, updatedCache);
      safeLocalStorageSet(cacheKey, JSON.stringify(updatedCache));

      if (onQuotationChange) {
        onQuotationChange(lead.id, updatedCache);
      }

      const stored = localStorage.getItem('sc_quotation_summary_map');
      const map = stored ? JSON.parse(stored) : {};
      const prev = map[lead.id] || { count: 0, hasFinal: false, versions: [] };
      const existingVersions = Array.isArray(prev.versions) ? prev.versions.map(pruneDocumentForListCache) : [];
      const mergedVersions = [
        newVer,
        ...existingVersions.filter((v: any) => String(v.id || v.template_id).toUpperCase() !== resolvedQId.toUpperCase())
      ];
      map[lead.id] = {
        count: Math.max((prev.count || 0) + 1, mergedVersions.length),
        hasFinal: prev.hasFinal || false,
        finalVersion: prev.finalVersion,
        versions: mergedVersions
      };
      safeLocalStorageSet('sc_quotation_summary_map', JSON.stringify(map));
      window.dispatchEvent(new CustomEvent('quotation_created', { detail: { leadId: lead.id, quotationId: resolvedQId, version: resolvedVer } }));

      broadcastQuotationSync(lead.workspace_id, {
        leadId: lead.id,
        quotationId: resolvedQId,
        action: 'create',
        version: resolvedVer,
        isFinal: false
      });
    } catch (_) {}

    setCreating(false);

    // Navigate to builder immediately with 100% template fidelity!
    router.push(`/workspace/quotations/builder/templet/${resolvedQId}`);
  };

  const handleBranchAndEdit = async (q: QuotationVersionItem) => {
    if (!lead?.id || creating) return;
    setCreating(true);
    setOpeningQuotation({
      id: q.template_id,
      title: q.title || `Quotation V${q.version}`,
      step: `Branching Version ${q.version} into new version for editing...`
    });

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      const res = await fetch(`/api/leads/${lead.id}/quotations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          sourceQuotationId: q.template_id,
          mode: 'edit_branch'
        })
      });

      const json = await res.json().catch(() => ({}));

      if (res.ok && json.success && json.templateId) {
        const qId = json.templateId;
        const maxLocalVer = quotations.length > 0 ? Math.max(...quotations.map(x => Number(x.version) || 0)) : 1;
        const newVerNum = json.leadVersion || json.version || (maxLocalVer + 1);

        const newVer: QuotationVersionItem = pruneDocumentForListCache({
          id: qId,
          template_id: qId,
          lead_id: lead.id,
          version: newVerNum,
          version_label: `V${newVerNum}`,
          title: `${q.couple_name || lead.name || 'Client'} - Quotation V${newVerNum}`,
          couple_name: q.couple_name || lead.name,
          is_final: false,
          created_at: new Date().toISOString()
        });

        const updatedList = [
          newVer,
          ...quotations
            .filter(v => String(v.template_id || v.id).toUpperCase() !== String(qId).toUpperCase())
            .map(pruneDocumentForListCache)
        ];
        setQuotations(updatedList);

        const cacheKey = `lead_quotes_cache_${lead.id}`;
        safeSessionSet(cacheKey, updatedList);
        safeLocalStorageSet(cacheKey, JSON.stringify(updatedList));
        try {
          if (json.quotation) {
            safeSessionStorageSet(`current_quotation_doc_${qId}`, JSON.stringify(json.quotation));
            safeLocalStorageSet(`wg_proposal_draft_${qId}`, JSON.stringify(json.quotation));
          }
          const stored = localStorage.getItem('sc_quotation_summary_map');
          const map = stored ? JSON.parse(stored) : {};
          const prev = map[lead.id] || { count: 0, hasFinal: false, versions: [] };
          const existingVersions = Array.isArray(prev.versions) ? prev.versions.map(pruneDocumentForListCache) : [];
          const mergedVersions = [
            newVer,
            ...existingVersions.filter((v: any) => String(v.id || v.template_id).toUpperCase() !== String(qId).toUpperCase())
          ];
          map[lead.id] = {
            count: Math.max((prev.count || 0) + 1, mergedVersions.length),
            hasFinal: prev.hasFinal || false,
            finalVersion: prev.finalVersion,
            versions: mergedVersions
          };
          safeLocalStorageSet('sc_quotation_summary_map', JSON.stringify(map));
          window.dispatchEvent(new CustomEvent('quotation_created', { detail: { leadId: lead.id, quotationId: qId, version: newVerNum } }));
        } catch (_) {}

        if (onQuotationChange) {
          onQuotationChange(lead.id, updatedList);
        }

        router.prefetch(`/workspace/quotations/builder/templet/${qId}`);
        router.push(`/workspace/quotations/builder/templet/${qId}`);
      } else {
        console.warn('[handleBranchAndEdit] Branching note, opening directly:', json?.error);
        handleOpenQuotation(q.template_id, q.title);
      }
    } catch (err) {
      console.error('[handleBranchAndEdit] Error:', err);
      handleOpenQuotation(q.template_id, q.title);
    } finally {
      setCreating(false);
    }
  };

  const handleOpenQuotation = (templateId: string, versionTitle?: string) => {
    setOpeningQuotation({
      id: templateId,
      title: versionTitle || 'Quotation Document',
      step: 'Loading Design Tokens & Page Sequence...'
    });

    router.prefetch(`/workspace/quotations/builder/templet/${templateId}`);
    fetch(`/api/templates/${templateId}`).catch(() => {});

    setTimeout(() => {
      router.push(`/workspace/quotations/builder/templet/${templateId}`);
      // Keep opening overlay active until Next.js unmounts page - no flash of CRM table!
    }, 150);
  };

  const getQuotationClientUrl = (q: QuotationVersionItem): string => {
    const origin = typeof window !== 'undefined' && window.location.origin.includes('localhost')
      ? window.location.origin
      : 'https://studiocore.in';
    const targetToken = q.public_token || q.template_id || q.id;
    if (q.public_token) {
      return `${origin}/p/quotation/${q.public_token}`;
    }
    return `${origin}/workspace/quotations/builder/templet/${q.template_id || q.id}?preview=public&token=${targetToken}`;
  };

  const handleSendLink = async (q: QuotationVersionItem) => {
    setGeneratingLink(q.template_id);
    try {
      const previewUrl = getQuotationClientUrl(q);
      setActiveShareModal({ quotationId: q.template_id, url: previewUrl });
    } catch (err) {
      console.error('Error generating send link:', err);
      setErrorMsg('Network error generating preview link.');
    } finally {
      setGeneratingLink(null);
    }
  };

  const handleDownloadPDF = async (q: QuotationVersionItem) => {
    const templateId = q.template_id;
    if (downloadingPdf === templateId) return;

    setDownloadingPdf(templateId);
    setIsExportingPdf(true);
    setExportProgress(15);
    setExportStatusText('Hydrating complete quotation document & typography...');
    setErrorMsg(null);

    const progressTimer = setInterval(() => {
      setExportProgress(prev => (prev < 90 ? prev + 10 : prev));
    }, 250);

    try {
      const { downloadServerChromiumPdf, exportClientCanvasToPDF } = await import('@/lib/pdf-export-engine');
      const { loadCustomFontsFromAPI, preloadActiveFont } = await import('@/lib/font-loader');

      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token || '';

      let fullContentJson = q.content_json;
      if (!fullContentJson?.aboutUs || !fullContentJson?.pageSequence || !fullContentJson?.functionsPage) {
        try {
          const res = await fetch(`/api/templates/${templateId}`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
          });
          if (res.ok) {
            const tmplJson = await res.json();
            if (tmplJson?.document?.content_json) {
              fullContentJson = tmplJson.document.content_json;
            } else if (tmplJson?.template?.content_json) {
              fullContentJson = tmplJson.template.content_json;
            }
          }
        } catch (_) {}
      }

      setExportProgress(50);
      setExportStatusText('Generating high-speed Vector A4 PDF...');

      const cleanTitle = (q.title || `${q.couple_name || lead?.name || 'Quotation'} - Wedding`).replace(/\.pdf$/i, '').trim();
      const filename = `${cleanTitle}.pdf`;

      try {
        // Primary: Fast server-side Vector Chromium PDF engine (1-4s vs 30s+ client rasterizer)
        await downloadServerChromiumPdf({
          templateId,
          quotationId: templateId,
          filename,
          content_json: fullContentJson,
          userAccessToken: token,
          onProgress: (statusMsg: string) => {
            setExportStatusText(statusMsg);
            setExportProgress(prev => Math.min(prev + 10, 95));
          }
        });
      } catch (serverErr) {
        console.warn('[LeadModal Server PDF warning, falling back to client canvas exporter]:', serverErr);
        try {
          loadCustomFontsFromAPI();
          if (fullContentJson?.primaryFont) preloadActiveFont(fullContentJson.primaryFont);
          if (fullContentJson?.secondaryFont) preloadActiveFont(fullContentJson.secondaryFont);
        } catch (_) {}

        setExportCanvasDoc(fullContentJson);
        await new Promise(resolve => setTimeout(resolve, 300));
        if (typeof document !== 'undefined' && document.fonts) {
          try {
            await Promise.race([
              document.fonts.ready,
              new Promise(resolve => setTimeout(resolve, 1200))
            ]);
          } catch (_) {}
        }

        await exportClientCanvasToPDF('quotation-full-canvas', filename, (statusMsg: string) => {
          setExportStatusText(statusMsg);
          setExportProgress(prev => Math.min(prev + 5, 95));
        });
      }

      setExportProgress(100);
      setExportStatusText('Download Complete!');
      clearInterval(progressTimer);
    } catch (err: any) {
      clearInterval(progressTimer);
      console.error('[Download PDF Error]:', err);
      setErrorMsg(`PDF export error: ${err?.message || 'Could not export file'}`);
    } finally {
      setExportCanvasDoc(null);
      setTimeout(() => {
        setIsExportingPdf(false);
        setExportProgress(0);
        setDownloadingPdf(null);
      }, 1200);
    }
  };

  const handleCopyLink = () => {
    if (!activeShareModal?.url) return;
    navigator.clipboard.writeText(activeShareModal.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!isOpen || !lead) return null;

  const currentSelectedTemplate = availableTemplates.find(t => t.id === selectedTemplateId) || availableTemplates[0] || null;

  return (
    <>
      <AnimatePresence>
        {isOpen && lead && (
          <motion.div
            key="lead-quotation-modal-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12, ease: 'easeOut' }}
            className="fixed inset-0 z-[1000001] flex items-center justify-center p-4 bg-black/65 select-none"
          >
            <motion.div
              key="lead-quotation-modal-dialog"
              initial={{ opacity: 0, scale: 0.97, y: 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 6 }}
              transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
              style={{ willChange: 'transform, opacity' }}
              className="relative w-full max-w-md bg-white dark:bg-[#1C1A18] rounded-3xl shadow-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800 flex flex-col max-h-[85vh]"
            >
              {/* Header */}
              <div className="p-4 bg-gradient-to-r from-amber-500/10 via-orange-500/5 to-amber-500/10 border-b border-amber-500/20 dark:border-zinc-800 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-zinc-900 dark:text-white">
                      QUOTATIONS
                    </h3>
                    <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400 truncate max-w-[200px]">
                      {lead.raw_payload?.couple_name || lead.raw_payload?.couple_names || (lead as any).couple_names || lead.client_name || lead.name}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-full hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 dark:text-zinc-400 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Opening Quotation Screen Overlay with Official StudioCore 3D Liquid Loader */}
              {openingQuotation && (
                <div className="fixed inset-0 z-[100003] bg-white/95 dark:bg-[#1C1A18]/95 backdrop-blur-md flex flex-col items-center justify-center p-6 space-y-4 animate-in fade-in duration-150">
                  <StudioCoreLiquidLoader label={openingQuotation.step || "Opening StudioCore Quotation..."} fullscreen={false} />
                  <div className="text-center space-y-1">
                    <h4 className="text-sm font-black text-zinc-900 dark:text-white uppercase tracking-wider">
                      {openingQuotation.title}
                    </h4>
                  </div>
                </div>
              )}

              {/* Quotations List Body */}
              <div className="p-4 overflow-y-auto overflow-x-hidden flex-1 space-y-3 quotation-dropdown-scroll">
                {errorMsg && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-400 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {/* SKELETON LOADING STATE FOR VERSIONS LIST */}
                {loading ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="p-3.5 rounded-2xl bg-zinc-100/80 dark:bg-zinc-900/60 border border-zinc-200/50 dark:border-zinc-800 animate-pulse space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <div className="w-9 h-7 rounded-lg bg-amber-500/20" />
                            <div className="space-y-1.5">
                              <div className="w-36 h-3.5 rounded-md bg-zinc-300 dark:bg-zinc-700" />
                              <div className="w-24 h-2.5 rounded-md bg-zinc-200 dark:bg-zinc-800" />
                            </div>
                          </div>
                          <div className="w-16 h-5 rounded-full bg-zinc-200 dark:bg-zinc-800" />
                        </div>
                        <div className="flex items-center justify-between pt-1">
                          <div className="w-28 h-7 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
                          <div className="flex gap-2">
                            <div className="w-7 h-7 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
                            <div className="w-7 h-7 rounded-xl bg-zinc-200 dark:bg-zinc-800" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : quotations.length === 0 ? (
                  <div className="py-12 text-center flex flex-col items-center justify-center gap-2 text-zinc-500 dark:text-zinc-400">
                    <FileText className="w-8 h-8 opacity-30 text-amber-500" />
                    <p className="text-xs font-bold text-zinc-700 dark:text-zinc-300">No quotations created yet.</p>
                    <p className="text-[10px] text-zinc-400">Click below to create the first version for {lead?.name}.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {quotations.map((q, idx) => {
                      const formatDateTime = (dateStr?: string) => {
                        if (!dateStr) return 'Recent';
                        const d = new Date(dateStr);
                        if (isNaN(d.getTime())) return 'Recent';
                        const datePart = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
                        const timePart = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
                        return `${datePart} • ${timePart}`;
                      };

                      const updatedDateStr = formatDateTime(q.created_at || q.updated_at);
                      const itemKey = q.template_id || q.id || `quote_ver_${q.version || idx}_${idx}`;

                      return (
                        <div
                          key={itemKey}
                          onMouseEnter={() => {
                            if (q.template_id) {
                              router.prefetch(`/workspace/quotations/builder/templet/${q.template_id}`);
                              fetch(`/api/templates/${q.template_id}`).catch(() => {});
                            }
                          }}
                          className={`p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-900/60 border transition-all space-y-2.5 group ${
                            q.is_final
                              ? 'border-emerald-400 dark:border-emerald-500/80 bg-emerald-50/20 dark:bg-emerald-950/10 shadow-xs'
                              : 'border-zinc-200/80 dark:border-zinc-800 hover:border-amber-300'
                          }`}
                        >
                          {(() => {
                            const displayTitle = (() => {
                              // 1. If q.title is already well-formed and not a placeholder/ID, use it directly to prevent flicker!
                              if (q.title && !q.title.startsWith('FW-') && q.title !== 'Wedding - Design 1') {
                                if (q.is_final) {
                                  if (q.title.includes('Final Quotation')) return q.title;
                                  return q.title.replace(/quotation/i, 'Final Quotation');
                                }
                                return q.title;
                              }

                              const content = q.content_json || {};
                              const cover = content.cover || {};
                              const coupleFromCover = cover.coupleName 
                                || (cover.groomName && cover.brideName ? `${cover.groomName} & ${cover.brideName}` : (cover.groomName || cover.brideName || ''));

                              const isPlaceholder = isPlaceholderCoupleName(coupleFromCover);

                              const leadCouple = 
                                (q as any).couple_name ||
                                (q as any).couple_names ||
                                (!isPlaceholder && coupleFromCover ? coupleFromCover : null) ||
                                lead?.raw_payload?.couple_name ||
                                lead?.raw_payload?.couple_names ||
                                (lead as any)?.couple_names ||
                                (lead?.name && !isPlaceholderCoupleName(lead.name) ? lead.name : '') ||
                                (lead?.client_name && !isPlaceholderCoupleName(lead.client_name) ? lead.client_name : '');

                              const coupleName = (!isPlaceholder && coupleFromCover)
                                ? coupleFromCover
                                : (leadCouple || 'Couple');

                              const cleanEventType = (cover.eventType || (q as any).event_type || content.eventGroup || (lead as any)?.event_type || 'Wedding').replace(/quotation/i, '').trim() || 'Wedding';

                              if (q.is_final) {
                                return `${coupleName} - Final Quotation`;
                              }

                              return `${coupleName} - ${cleanEventType} Quotation`;
                            })();

                            return (
                              <div className="flex items-start justify-between gap-2.5">
                                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                  <span className={`px-2 py-1 rounded-lg text-[10px] font-black shrink-0 ${
                                    q.is_final 
                                      ? 'bg-emerald-600 text-white shadow-2xs' 
                                      : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                                  }`}>
                                    V{q.version}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <h4 className="text-xs font-black text-zinc-900 dark:text-white truncate" title={displayTitle}>
                                      {displayTitle}
                                    </h4>
                                    <div className="flex items-center gap-1 text-[10px] text-zinc-400 mt-0.5">
                                      <Calendar className="w-3 h-3" />
                                      <span>{updatedDateStr}</span>
                                    </div>
                                  </div>
                                </div>

                                {/* Top Right: Final Quotation Toggle / Badge */}
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {q.is_final ? (
                                    isReadOnly ? (
                                      <div
                                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[10px] font-black bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm border border-emerald-400 shrink-0"
                                        title="Final Quotation (Locked)"
                                      >
                                        <CheckCircle2 className="w-3 h-3 text-emerald-100" />
                                        <span>Final Quotation (Locked)</span>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setUnmarkingFinalQuotation(q);
                                        }}
                                        disabled={settingFinalId === q.template_id}
                                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[10px] font-black bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm border border-emerald-400 hover:brightness-110 transition cursor-pointer shrink-0"
                                        title="Click to Unlock / Unmark Final Quotation"
                                      >
                                        <CheckCircle2 className="w-3 h-3 text-emerald-100" />
                                        <span>Final Quotation (Locked)</span>
                                      </button>
                                    )
                                  ) : !isReadOnly ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setConfirmingFinalQuotation(q);
                                      }}
                                      disabled={settingFinalId === q.template_id}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-white dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:text-amber-700 hover:bg-amber-50 hover:border-amber-400 border border-zinc-200 dark:border-zinc-700 shadow-2xs transition-all cursor-pointer shrink-0 group/btn"
                                      title="Mark this version as Final (Syncs to Finance & Payments)"
                                    >
                                      {settingFinalId === q.template_id ? (
                                        <RefreshCw className="w-3 h-3 animate-spin text-amber-600" />
                                      ) : (
                                        <CheckCircle2 className="w-3 h-3 text-zinc-400 group-hover/btn:text-amber-600" />
                                      )}
                                      <span>Mark as Final</span>
                                    </button>
                                  ) : null}

                                  {/* Client Response Badge if present */}
                                  {q.responseBadge && (
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider shrink-0 ${
                                        q.responseBadge.type === 'accepted'
                                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20'
                                          : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20'
                                      }`}
                                    >
                                      {q.responseBadge.label}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })()}

                          {/* Version Action Buttons (Icon-only with hover tooltips) */}
                          <div className="flex items-center justify-between pt-2 border-t border-zinc-200/50 dark:border-zinc-800/60">
                            <div className="flex items-center gap-1.5">
                              {/* Review Client View Button */}
                              <button
                                type="button"
                                onClick={() => {
                                  const clientUrl = getQuotationClientUrl(q);
                                  window.open(clientUrl, '_blank');
                                }}
                                className="p-2 rounded-xl bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 border border-zinc-200/80 dark:border-zinc-700 transition-all cursor-pointer flex items-center justify-center hover:scale-105"
                                title="Review Client Preview"
                              >
                                <Eye className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                              </button>

                              {/* Edit Builder Button (Auto-branches into new Version) */}
                              {!isReadOnly && (
                                <button
                                  type="button"
                                  disabled={creating}
                                  onClick={() => handleBranchAndEdit(q)}
                                  className="p-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white shadow-xs transition-all cursor-pointer flex items-center justify-center hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed"
                                  title="Edit in Builder (Creates new Version)"
                                >
                                  <Pencil className="w-4 h-4 text-white" />
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              {/* Download PDF Button */}
                              <button
                                type="button"
                                onClick={() => handleDownloadPDF(q)}
                                disabled={downloadingPdf === q.template_id}
                                className="p-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white shadow-xs transition-all cursor-pointer flex items-center justify-center hover:scale-105 disabled:opacity-50"
                                title="Download PDF Copy"
                              >
                                {downloadingPdf === q.template_id ? (
                                  <RefreshCw className="w-4 h-4 animate-spin text-white" />
                                ) : (
                                  <Download className="w-4 h-4 text-white" />
                                )}
                              </button>

                              {/* Shareable Link Button */}
                              <button
                                type="button"
                                onClick={() => handleSendLink(q)}
                                disabled={generatingLink === q.template_id}
                                className="p-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/30 transition-all cursor-pointer flex items-center justify-center hover:scale-105 disabled:opacity-50"
                                title="Share Quotation Link"
                              >
                                {generatingLink === q.template_id ? (
                                  <RefreshCw className="w-4 h-4 animate-spin text-amber-600" />
                                ) : (
                                  <Send className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* TEMPLATE PICKER DROPDOWN BAR */}
              {!isReadOnly && (
                <div className="px-4 py-2 border-t border-zinc-200 dark:border-zinc-800/80 bg-amber-500/5 relative">
                  <div className="flex items-center justify-between text-xs font-bold text-zinc-700 dark:text-zinc-300">
                    <span className="text-[10px] uppercase font-black tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                      <LayoutTemplate className="w-3.5 h-3.5" /> Template to Use:
                    </span>
                    <QuotationTemplateSelector
                      templates={availableTemplates}
                      selectedId={selectedTemplateId}
                      onSelect={(id) => setSelectedTemplateId(id)}
                      workspaceId={lead?.workspace_id}
                      placement="top"
                      align="right"
                    />
                  </div>
                </div>
              )}

              {/* Modal Footer Actions */}
              {!isReadOnly && (
                <div className="p-4 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50 flex items-center justify-between gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAiModalOpen(true)}
                    className="px-3.5 py-2 rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-black text-xs uppercase tracking-wider shadow-md hover:shadow-lg transition-all cursor-pointer flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-300 animate-pulse" />
                    <span>Create with AI</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCreateNewQuotation}
                    disabled={creating}
                    className="px-4 py-2 rounded-2xl bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-900 font-black text-xs uppercase tracking-wider shadow-md transition-all cursor-pointer flex items-center gap-1.5"
                  >
                    {creating ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>Creating...</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3.5 h-3.5 stroke-[3]" />
                        <span>New Version</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* AI Quotation Creator Modal - Conditionally mounted for 0ms lag-free opening */}
      {aiModalOpen && (
        <AiQuotationModal
          isOpen={true}
          onClose={() => setAiModalOpen(false)}
          lead={lead}
          quotationId={aiTargetQuotationId}
          selectedTemplateId={selectedTemplateId || currentSelectedTemplate?.id}
          availableTemplates={availableTemplates}
          currentDocumentData={currentSelectedTemplate?.content_json}
          onApplied={(updatedDoc, targetQId) => {
            setAiModalOpen(false);
            const rawDocCouple = String(updatedDoc?.cover?.coupleName || '').trim();
            const candidateOverlayCouple =
              (rawDocCouple && !isPlaceholderCoupleName(rawDocCouple) ? rawDocCouple : '') ||
              [lead?.raw_payload?.couple_name, lead?.client_name, lead?.name]
                .map((c) => String(c || '').trim())
                .find((c) => Boolean(c && !isPlaceholderCoupleName(c))) ||
              'Client';
            const openingCouple = candidateOverlayCouple;
            const eventType = (updatedDoc?.cover?.eventType || 'Wedding').replace(/quotation/i, '').trim() || 'Wedding';
            const quotationTitle = `${openingCouple} - ${eventType}`;
            const maxLocalVer = quotations.length > 0 ? Math.max(...quotations.map(q => Number(q.version) || 0)) : 0;
            const resolvedVer = Number(updatedDoc?.lead_version || updatedDoc?.version) || (maxLocalVer + 1);
            setOpeningQuotation({
              id: targetQId,
              title: quotationTitle,
              step: 'Opening AI Generated Quotation in Builder...'
            });
            if (updatedDoc) {
              try {
                const docSerialized = JSON.stringify(updatedDoc);
                safeSessionStorageSet(`current_quotation_doc_${targetQId}`, docSerialized);
                safeSessionStorageSet('current_active_quotation_doc', JSON.stringify({ id: targetQId, document: updatedDoc }));
                safeLocalStorageSet(`wg_proposal_draft_${targetQId}`, docSerialized);
              } catch (_) {}
            }
            if (lead?.id) {
              try {
                const newVer: QuotationVersionItem = pruneDocumentForListCache({
                  id: targetQId,
                  template_id: targetQId,
                  lead_id: lead.id,
                  version: resolvedVer,
                  version_label: `V${resolvedVer}`,
                  title: quotationTitle,
                  couple_name: openingCouple,
                  is_final: false,
                  created_at: new Date().toISOString()
                });
                const updatedCache = [
                  newVer,
                  ...quotations
                    .filter(v => String(v.template_id || v.id).toUpperCase() !== String(targetQId).toUpperCase())
                    .map(pruneDocumentForListCache)
                ];
                setQuotations(updatedCache);
                const cacheKey = `lead_quotes_cache_${lead.id}`;
                safeSessionSet(cacheKey, updatedCache);
                safeLocalStorageSet(cacheKey, JSON.stringify(updatedCache));
                if (onQuotationChange) onQuotationChange(lead.id, updatedCache);

                // ⚡ FIX FOR PROBLEM 9: Synchronously persist to sc_quotation_summary_map AND broadcast across tabs!
                const stored = localStorage.getItem('sc_quotation_summary_map');
                const map = stored ? JSON.parse(stored) : {};
                const prev = map[lead.id] || { count: 0, hasFinal: false, versions: [] };
                const existingVersions = Array.isArray(prev.versions) ? prev.versions.map(pruneDocumentForListCache) : [];
                const mergedVersions = [
                  newVer,
                  ...existingVersions.filter((v: any) => String(v.id || v.template_id).toUpperCase() !== String(targetQId).toUpperCase())
                ];
                map[lead.id] = {
                  count: Math.max((prev.count || 0) + 1, mergedVersions.length),
                  hasFinal: prev.hasFinal || false,
                  finalVersion: prev.finalVersion,
                  versions: mergedVersions
                };
                safeLocalStorageSet('sc_quotation_summary_map', JSON.stringify(map));
                window.dispatchEvent(new CustomEvent('quotation_created', { detail: { leadId: lead.id, quotationId: targetQId, version: resolvedVer } }));
                broadcastQuotationSync(lead.workspace_id, {
                  leadId: lead.id,
                  quotationId: targetQId,
                  action: 'create',
                  version: resolvedVer,
                  isFinal: false
                });
              } catch (_) {}
            }
            router.push(`/workspace/quotations/builder/templet/${targetQId}`);
            // Keep opening overlay active until Next.js unmounts page - no flash of CRM table!
          }}
        />
      )}


      {/* ─── 3D CONFIRMATION MODAL: MARK AS FINAL QUOTATION ─── */}
      {confirmingFinalQuotation && (
        <div className="fixed inset-0 z-[1000010] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 15 }}
            className="bg-[#FEFDF8] border-2 border-amber-300 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4 text-center relative overflow-hidden"
          >
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-b from-amber-400 to-amber-600 border border-amber-300 text-white flex items-center justify-center mx-auto shadow-lg">
              <Crown className="w-7 h-7" />
            </div>

            {(() => {
              const previousFinal = quotations.find(
                (v) => v.is_final && v.template_id !== confirmingFinalQuotation.template_id
              );
              const hasExistingCards = Boolean(previousFinal || lead?.client_id);
              return (
                <div>
                  <h3 className="text-lg font-black text-amber-950">
                    {previousFinal
                      ? `Replace Final Quotation (V${previousFinal.version} → V${confirmingFinalQuotation.version})?`
                      : hasExistingCards
                        ? `Update Synced Cards to Version ${confirmingFinalQuotation.version}?`
                        : 'Set as Final Quotation'}
                  </h3>
                  <p className="text-xs font-semibold text-zinc-600 mt-1.5 leading-relaxed">
                    {hasExistingCards ? (
                      <>
                        {previousFinal ? (
                          <><span className="font-bold text-rose-700">Version {previousFinal.version}</span> is currently marked as Final. </>
                        ) : (
                          <>Existing synced cards already exist for this client. </>
                        )}
                        Setting <span className="font-bold text-amber-900">Version {confirmingFinalQuotation.version}</span> as Final will remove previous extra events, crew slots &amp; deliverables and rebuild all cards from{' '}
                        <span className="font-bold text-amber-900">V{confirmingFinalQuotation.version}</span>.
                      </>
                    ) : (
                      <>
                        Do you want to set <span className="font-bold text-amber-900">Version {confirmingFinalQuotation.version}</span> as the Final Quotation and sync all workspace cards for <span className="font-bold text-zinc-900">{lead?.name || 'this client'}</span>?
                      </>
                    )}
                  </p>
                  <div className="p-3 bg-amber-50/70 border border-amber-200/90 rounded-2xl text-[11px] font-medium text-amber-950 mt-3 text-left space-y-1.5">
                    <div className="flex items-start gap-1.5 font-bold text-amber-900">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>
                        {previousFinal
                          ? `Replaces V${previousFinal.version} data across Client Directory, Finance, Team & Events, Post-Production & Storage.`
                          : 'Syncs Client Directory, Finance & Payments, Team & Events, Post-Production, and Storage.'}
                      </span>
                    </div>
                    <div className="flex items-start gap-1.5 font-bold text-emerald-800">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>
                        {previousFinal
                          ? 'Only V' + confirmingFinalQuotation.version + ' will keep the Final Quotation tag; recorded payments & retained crew are preserved.'
                          : 'Existing assigned crew members in Team Manager/Bookings are safely preserved!'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmingFinalQuotation(null)}
                className="px-5 py-2.5 rounded-2xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 font-bold text-xs cursor-pointer transition"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(settingFinalId)}
                onClick={() => handleSetFinalQuotation(confirmingFinalQuotation, false)}
                className="px-6 py-2.5 rounded-2xl bg-gradient-to-b from-emerald-500 via-emerald-600 to-emerald-700 hover:from-emerald-600 hover:to-emerald-800 text-white font-black text-xs shadow-md shadow-emerald-500/30 flex items-center gap-2 cursor-pointer transition active:translate-y-0.5"
              >
                {settingFinalId ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Re-Syncing Cards...</span>
                  </>
                ) : (
                  <>
                    <Crown className="w-4 h-4 text-emerald-100" />
                    <span>Confirm & Re-Sync Cards</span>
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* ─── 3D UNMARK MODAL: UNLOCK FINAL QUOTATION ─── */}
      {unmarkingFinalQuotation && (
        <div className="fixed inset-0 z-[1000010] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 15 }}
            className="bg-[#FEFDF8] border-2 border-amber-300 rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4 text-center relative overflow-hidden"
          >
            <div className="w-14 h-14 rounded-2xl bg-amber-100 border border-amber-300 text-amber-800 flex items-center justify-center mx-auto shadow-md">
              <AlertCircle className="w-7 h-7 text-amber-600" />
            </div>

            <div>
              <h3 className="text-lg font-black text-amber-950">Unmark Final Quotation?</h3>
              <p className="text-xs font-semibold text-zinc-600 mt-1.5 leading-relaxed">
                Do you want to unlock this quotation? The linked booking cards will remain in draft status.
              </p>
            </div>

            <div className="flex items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setUnmarkingFinalQuotation(null)}
                className="px-5 py-2.5 rounded-2xl bg-zinc-100 hover:bg-zinc-200 text-zinc-700 font-bold text-xs cursor-pointer transition"
              >
                Keep Final
              </button>
              <button
                type="button"
                disabled={Boolean(settingFinalId)}
                onClick={() => handleSetFinalQuotation(unmarkingFinalQuotation, true)}
                className="px-6 py-2.5 rounded-2xl bg-gradient-to-b from-amber-500 to-amber-700 hover:from-amber-600 hover:to-amber-800 text-white font-black text-xs shadow-md shadow-amber-600/30 flex items-center gap-2 cursor-pointer transition active:translate-y-0.5"
              >
                {settingFinalId ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Unlocking...</span>
                  </>
                ) : (
                  <span>Unmark & Unlock</span>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Share Link Drawer Modal */}
      {activeShareModal && (
        <div className="fixed inset-0 z-[1000010] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
          <div className="w-full max-w-sm bg-white dark:bg-[#1C1A18] rounded-2xl p-5 border border-zinc-200 dark:border-zinc-800 shadow-2xl space-y-4 text-center">
            <div className="w-10 h-10 rounded-full bg-emerald-500/20 text-emerald-500 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-black text-zinc-900 dark:text-white uppercase tracking-wider">
              Shareable Link Ready
            </h4>
            <input
              type="text"
              readOnly
              value={activeShareModal.url}
              className="w-full p-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-mono text-zinc-700 dark:text-zinc-300 focus:outline-none"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => window.open(activeShareModal.url, '_blank')}
                className="flex-1 py-2 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 text-zinc-800 dark:text-zinc-200 font-extrabold text-xs uppercase flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5 text-amber-500" />
                <span>Open View</span>
              </button>
              <button
                type="button"
                onClick={handleCopyLink}
                className="flex-1 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-xs uppercase flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Copied!' : 'Copy Link'}</span>
              </button>
            </div>

            {/* Direct WhatsApp Share Button */}
            <a
              href={`https://api.whatsapp.com/send?text=${encodeURIComponent(
                `Hi! Here is your personalized quotation & service proposal:\n${activeShareModal.url}`
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-2.5 rounded-xl bg-[#25D366] hover:bg-[#20bd5a] text-white font-extrabold text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-md transition hover:scale-[1.02] active:scale-[0.98]"
            >
              <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
              </svg>
              <span>Share on WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={() => setActiveShareModal(null)}
              className="w-full py-1.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 text-xs font-bold transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* ── 100% IDENTICAL OFF-SCREEN CONTINUOUS CANVAS FOR PDF EXPORT ── */}
      {exportCanvasDoc && (
        <div
          id="lead-modal-quotation-wrapper"
          style={{
            position: 'fixed',
            left: '-99999px',
            top: 0,
            width: '794px',
            zIndex: -99999,
            opacity: 0,
            pointerEvents: 'none',
            visibility: 'visible',
          }}
        >
          <QuotationDocumentCanvas documentData={exportCanvasDoc} />
        </div>
      )}
    </>
  );
}
