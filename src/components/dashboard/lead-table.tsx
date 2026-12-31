'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { motion as motionImport, AnimatePresence as AnimatePresenceImport } from 'framer-motion';
import { 
  Search, Filter, Phone, Mail, Calendar, MapPin, X, Info, 
  HelpCircle, Tag, Columns, ChevronDown, Check, MoreHorizontal, MoreVertical, ArrowUpRight,
  Send, PhoneCall, ExternalLink, FileText, Download, Trash2, 
  UserCheck, CheckSquare, Square, AlertCircle, Plus, Edit2, 
  Trash, ArrowLeft, ArrowRight, LayoutGrid, Clock, User, UserPlus, MessageSquare, MessageCircle, RefreshCw, Users, Database, Globe, FolderOpen, Archive, UserX, Bell,
  Flame, CheckCircle2, Sparkles, Target
} from 'lucide-react';
import { Lead, LeadStatus, LeadScore } from '@/types';
import { supabase } from '@/lib/supabase';
import { LeadInsiderDrawer } from './lead-insider-drawer';
import { TeamTasksManager } from './team-tasks-manager';
import { CRMDropdown, getDynamicBadgeStyle } from './crm-dropdown';
import { LeadQuotationModal } from './lead-quotation-modal';
import { prefetchStudioTemplates } from './quotation-template-selector';
import LeadOwnerSelect from '@/app/workspace/leads/components/LeadOwnerSelect';
import PhoneInputWithCountry from '@/components/ui/PhoneInputWithCountry';
import { LeadWelcomeSequenceModal } from './LeadWelcomeSequenceModal';
import { LeadExecutionTimelineModal } from './LeadExecutionTimelineModal';
import { WorkflowExecutionTimelineModal } from '@/components/integrations/WorkflowExecutionTimelineModal';
import { BulkGroupEnrollModal } from './BulkGroupEnrollModal';
import { GoogleContactSyncModal } from './GoogleContactSyncModal';
import { AssignLeadGroupModal } from './AssignLeadGroupModal';
import { pruneDocumentForListCache, safeLocalStorageSet } from '@/lib/storage-safety';
import { fetchWorkspaceEventTypes, DEFAULT_EVENT_TYPES } from '@/lib/workspace-settings';

const MotionDiv = motionImport.div;
const MotionTr = 'tr' as any;
const MotionTh = 'th' as any;
const MotionTd = 'td' as any;
const MotionButton = motionImport.button;
const MotionA = motionImport.a;
const AnimatePresenceComponent = AnimatePresenceImport;

interface LeadTableProps {
  leads: Lead[];
  stages?: any[];
  onStatusChange?: (leadId: string, newStatus: LeadStatus) => void;
  onLeadUpdate?: (leadId: string, updatedFields: Partial<Lead>) => void;
  onCreateLead?: (newLead: Partial<Lead>) => void;
  initialPreferences?: any;
  onPreferencesChange?: (newPrefs: any) => void;
  userEmail?: string | null;
  renderHeader?: () => React.ReactNode;
  activeLeadId?: string | null;
  onDrawerClose?: () => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  loadingMore?: boolean;
  notifications?: Array<{ id: string; text: string; time: string; read: boolean; leadId?: string; leadName?: string }>;
  unreadNotificationCount?: number;
  onNotificationClick?: () => void;
  isReadOnly?: boolean;
}

interface ColumnConfig {
  id: string;
  label: string;
  visible: boolean;
  type?: 'system' | 'meta' | 'meta_question' | 'custom-dropdown' | 'custom-color' | 'custom-text' | string;
  options?: string[]; // for custom dropdowns
}

// Initial default columns
const INITIAL_COLUMNS: ColumnConfig[] = [
  { id: 'contact', label: 'Contact Details', visible: true, type: 'system' },
  { id: 'source', label: 'Lead Source', visible: true, type: 'system' },
  { id: 'status', label: 'Stages', visible: true, type: 'system' },
  { id: 'lead_owner', label: 'Lead Owner', visible: true, type: 'system' },
  { id: 'company', label: 'Company', visible: false, type: 'system' },
  { id: 'date', label: 'Date Created', visible: true, type: 'system' },
  { id: 'address', label: 'Full Address', visible: false, type: 'system' },
  // Wedding & Event Specifications (Standard Table Columns)
  { id: 'groom_name', label: 'Groom Name', visible: false, type: 'system' },
  { id: 'bride_name', label: 'Bride Name', visible: false, type: 'system' },
  { id: 'event_type', label: 'Event Type', visible: false, type: 'system' },
  { id: 'event_date', label: 'Event Date', visible: false, type: 'system' },
  { id: 'budget', label: 'Budget Range', visible: false, type: 'system' },
  { id: 'location', label: 'Location / City', visible: false, type: 'system' },
  { id: 'venue', label: 'Venue Details', visible: false, type: 'system' },
  // Meta Form & Ad Metadata (toggleable via Columns Engine)
  { id: 'form_name', label: 'Form Name', visible: false, type: 'meta_question' },
  { id: 'ad_name', label: 'Ad Name', visible: false, type: 'meta_question' },
  { id: 'form_id', label: 'Form ID', visible: false, type: 'meta_question' },
  { id: 'page_id', label: 'Page ID', visible: false, type: 'meta_question' },
  { id: 'page_name', label: 'Page Name', visible: false, type: 'meta_question' },
  { id: 'adset_name', label: 'Adset Name', visible: false, type: 'meta_question' },
  // Workflow Tracker columns
  { id: 'wa_group', label: 'WhatsApp Group', visible: false, type: 'system' },
  { id: 'wa_welcome', label: 'WA Welcome Msg', visible: false, type: 'system' },
  { id: 'google_sync', label: 'Google Contact Sync', visible: false, type: 'system' },
  { id: 'wgl_status', label: 'WGL Status', visible: false, type: 'system' },
  { id: 'followup_sched', label: 'Followups', visible: false, type: 'system' },
];

const BLACKLIST = [
  'field_data', 'synced_manually', 'assigned_team_ids', 'leadgen_id', 'attachments', 'owner', 'campaign_name',
  'field data', 'synced manually', 'assigned team ids', 'leadgen id', 'campaign name', 'assigned_team_id', 'assigned team id'
];

const PERMANENTLY_BLOCKED_KEYS = new Set(BLACKLIST);

function PremiumTooltip({ content, children }: { content: string; children: React.ReactNode }) {
  const [hovered, setHovered] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);

  const handleEnter = () => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      setCoords({
        top: rect.top - 8,
        left: rect.left + rect.width / 2,
      });
    }
    setHovered(true);
  };

  return (
    <div 
      ref={triggerRef}
      className="relative inline-flex shrink-0"
      onMouseEnter={handleEnter}
      onMouseLeave={() => setHovered(false)}
    >
      {children}
      {typeof document !== 'undefined' &&
        hovered &&
        coords &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              transform: 'translate(-50%, -100%)',
            }}
            className="z-[999999] px-2.5 py-1.5 text-[10px] font-medium text-white dark:text-[#121110] bg-[#1C1A18] dark:bg-[#FAF8F5] border border-[#2C2926] dark:border-[#E8E5DF] rounded-lg shadow-xl whitespace-nowrap pointer-events-none"
          >
            {content}
          </div>,
          document.body
        )}
    </div>
  );
}

export function RealWhatsAppIcon({ className = "w-2 h-2" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="#25D366">
      <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/>
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────
// Smart Meta Question Header & Key Normalizer
// ─────────────────────────────────────────────────────────────
export function getSmartQuestionHeader(raw: string): { key: string; label: string } {
  if (!raw) return { key: 'custom', label: 'Custom Field' };
  
  const text = raw.trim();
  const lower = text.toLowerCase();

  // 1. Shoot Type / Service
  if (
    lower.includes('shoot') || lower.includes('looking for') || 
    lower.includes('service') || lower.includes('coverage') || 
    lower.includes('kind of') || lower.includes('category')
  ) {
    return { key: 'shoot_type', label: 'Shoot Type' };
  }

  // 2. Wedding Date / Month
  if (
    lower.includes('month') || lower.includes('date') || 
    lower.includes('when') || lower.includes('event date') || 
    lower.includes('wedding date') || lower.includes('shoot date')
  ) {
    return { key: 'event_date', label: 'Wedding Date / Month' };
  }

  // 3. Location / Venue
  if (
    lower.includes('location') || lower.includes('city') || 
    lower.includes('venue') || lower.includes('place') || 
    lower.includes('where') || lower.includes('mumbai') || 
    lower.includes('pune') || lower.includes('destination')
  ) {
    return { key: 'location', label: 'Wedding Location' };
  }

  // 4. Budget
  if (
    lower.includes('budget') || lower.includes('price') || 
    lower.includes('investment') || lower.includes('cost') || 
    lower.includes('package') || lower.includes('amount')
  ) {
    return { key: 'budget', label: 'Max Budget' };
  }

  // 5. Guest Count
  if (
    lower.includes('guest') || lower.includes('people') || 
    lower.includes('gathering') || lower.includes('crowd')
  ) {
    return { key: 'guest_count', label: 'Guest Count' };
  }

  // 6. Functions / Days
  if (
    lower.includes('function') || lower.includes('days') || 
    lower.includes('events') || lower.includes('how many')
  ) {
    return { key: 'functions_count', label: 'Functions / Days' };
  }

  // Clean Fallback label formatting
  const cleanLabel = text
    .replace(/\s*\?\s*$/, '')
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/[\s_]+/)
    .map((w: string) => w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : '')
    .join(' ');

  const cleanKey = text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

  return { key: cleanKey || text, label: cleanLabel || text };
}

export function getResolvedLeadBudget(lead?: any | null): string {
  if (!lead) return '';
  if (lead.budget && String(lead.budget).trim() && String(lead.budget).trim() !== '0') {
    return String(lead.budget).trim();
  }
  const raw = lead.raw_payload || {};
  if (raw.budget && String(raw.budget).trim() && String(raw.budget).trim() !== '0') return String(raw.budget).trim();
  if (raw.preferred_budget_range && String(raw.preferred_budget_range).trim()) return String(raw.preferred_budget_range).trim();
  if (raw.expected_budget && String(raw.expected_budget).trim()) return String(raw.expected_budget).trim();
  if (raw.deal_value && String(raw.deal_value).trim()) return String(raw.deal_value).trim();
  if (raw.package && String(raw.package).trim()) return String(raw.package).trim();
  if (raw.max_budget && String(raw.max_budget).trim()) return String(raw.max_budget).trim();
  if (raw['Max Budget'] && String(raw['Max Budget']).trim()) return String(raw['Max Budget']).trim();

  // Scan raw_payload keys for budget
  for (const [k, v] of Object.entries(raw)) {
    if (v && typeof v === 'string' && v.trim()) {
      const kLower = k.toLowerCase();
      if (kLower.includes('budget') || kLower.includes('investment') || kLower.includes('price_range') || kLower.includes('package_range')) {
        return v.trim();
      }
    }
  }

  // Scan raw_meta_payload
  const metaRaw = lead.raw_meta_payload || {};
  for (const [k, v] of Object.entries(metaRaw)) {
    if (v && typeof v === 'string' && v.trim()) {
      const kLower = k.toLowerCase();
      if (kLower.includes('budget') || kLower.includes('investment') || kLower.includes('price_range')) {
        return v.trim();
      }
    }
  }

  // Check field_data array
  const fd = raw.field_data || metaRaw.field_data;
  if (Array.isArray(fd)) {
    for (const item of fd) {
      const name = (item?.name || item?.key || '').toLowerCase();
      if (name.includes('budget') || name.includes('investment') || name.includes('price')) {
        const val = Array.isArray(item?.values) ? item.values[0] : item?.value ?? item?.val;
        if (val && String(val).trim()) return String(val).trim();
      }
    }
  }

  return '';
}

const sanitizeLeadStagesList = (rawStages: any[]): any[] => {
  if (!Array.isArray(rawStages)) return [];
  const filtered = rawStages.filter((st: any) => {
    const id = String(st?.id || (typeof st === 'string' ? st : '')).toLowerCase().trim();
    const name = String(st?.name || (typeof st === 'string' ? st : '')).toLowerCase().trim();
    if (id === 'won' || id === 'win') return false;
    if (name === 'won' || name.startsWith('won ') || name.includes('won 🎉') || name.includes('won /') || name.includes('win')) return false;
    return true;
  }).map((st: any, idx: number) => {
    if (typeof st === 'string') {
      return { id: `st_${idx}`, name: st, color: '#3b82f6', position: idx };
    }
    return {
      ...st,
      id: st.id || `st_${idx}`,
      position: typeof st.position === 'number' ? st.position : idx
    };
  });

  const hasBooked = filtered.some((st: any) => {
    const id = String(st.id || '').toLowerCase().trim();
    const name = String(st.name || '').toLowerCase().trim();
    return id === 'booked' || name === 'booked';
  });

  if (!hasBooked) {
    const lostIdx = filtered.findIndex((st: any) => {
      const id = String(st.id || '').toLowerCase();
      const name = String(st.name || '').toLowerCase();
      return id === 'lost' || name.includes('lost');
    });
    const bookedStage = { id: 'booked', name: 'Booked', color: '#84cc16', position: lostIdx !== -1 ? lostIdx : filtered.length };
    if (lostIdx !== -1) {
      filtered.splice(lostIdx, 0, bookedStage);
    } else {
      filtered.push(bookedStage);
    }
  }

  return filtered.map((st, i) => ({ ...st, position: i }));
};

function AssignFilterDropdown({
  value,
  onChange,
  teamMembers,
}: {
  value: string;
  onChange: (val: string) => void;
  teamMembers: any[];
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  // Whitelist sales persons or unique team members
  const salesMembers = React.useMemo(() => {
    const map = new Map<string, any>();
    teamMembers.forEach((m: any) => {
      if (m && m.name && !map.has(m.name.toLowerCase())) {
        map.set(m.name.toLowerCase(), m);
      }
    });
    return Array.from(map.values());
  }, [teamMembers]);

  const selectedMember = React.useMemo(() => {
    if (!value || value === 'all' || value === 'Unassigned') return null;
    return salesMembers.find(m => m.name.toLowerCase() === value.toLowerCase());
  }, [value, salesMembers]);

  const displayLabel = React.useMemo(() => {
    if (!value || value === 'all') return 'Assign: All';
    if (value === 'Unassigned') return 'Assign: Unassigned';
    return `Assign: ${value}`;
  }, [value]);

  return (
    <div ref={containerRef} className="relative inline-block font-sans" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className={`h-8 px-2.5 text-xs rounded-full border transition-all duration-200 shadow-2xs inline-flex items-center justify-between gap-1.5 select-none cursor-pointer font-bold ${
          value !== 'all'
            ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 ring-1 ring-amber-400/30'
            : 'bg-white dark:bg-[#121110] border-slate-200/90 dark:border-zinc-800 text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800'
        } ${open ? 'ring-2 ring-blue-500/20 border-blue-500' : ''}`}
      >
        <div className="flex items-center gap-1.5 truncate max-w-[160px]">
          {selectedMember?.avatar_url ? (
            <img
              src={selectedMember.avatar_url}
              alt={selectedMember.name}
              className="w-4 h-4 rounded-full object-cover shrink-0 border border-amber-300"
            />
          ) : value !== 'all' && value !== 'Unassigned' ? (
            <span className="w-4 h-4 rounded-full bg-amber-200 dark:bg-amber-800 text-amber-900 dark:text-amber-100 text-[9px] font-black flex items-center justify-center shrink-0">
              {value.slice(0, 2).toUpperCase()}
            </span>
          ) : (
            <Users className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          )}
          <span className="truncate">{displayLabel}</span>
        </div>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 text-slate-400 ${
            open ? 'rotate-180 text-blue-600' : ''
          }`}
        />
      </button>

      <AnimatePresenceComponent>
        {open && (
          <MotionDiv
            initial={{ opacity: 0, y: 4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={{ duration: 0.12, ease: 'easeOut' }}
            className="absolute left-0 top-full mt-1.5 min-w-[200px] max-h-72 overflow-y-auto z-[999999] rounded-2xl bg-white dark:bg-[#1A1816] border border-slate-200/90 dark:border-zinc-800 p-1.5 shadow-2xl text-xs space-y-0.5 backdrop-blur-md"
          >
            {/* Option: Assign: All */}
            <button
              type="button"
              onClick={() => {
                onChange('all');
                setOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left font-semibold transition cursor-pointer ${
                value === 'all'
                  ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 font-bold'
                  : 'hover:bg-slate-100/80 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200'
              }`}
            >
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 rounded-full bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-slate-500">
                  <Users className="w-3 h-3" />
                </div>
                <span>Assign: All</span>
              </div>
              {value === 'all' && <Check className="w-3.5 h-3.5 text-amber-600" />}
            </button>

            {/* Option: Unassigned */}
            <button
              type="button"
              onClick={() => {
                onChange('Unassigned');
                setOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left font-semibold transition cursor-pointer ${
                value === 'Unassigned'
                  ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200 font-bold'
                  : 'hover:bg-slate-100/80 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200'
              }`}
            >
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 rounded-full bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 flex items-center justify-center text-[10px] font-bold">
                  —
                </div>
                <span>Unassigned</span>
              </div>
              {value === 'Unassigned' && <Check className="w-3.5 h-3.5 text-rose-600" />}
            </button>

            {salesMembers.length > 0 && (
              <div className="pt-1 border-t border-slate-100 dark:border-zinc-800/80 mt-1">
                <div className="px-2.5 py-1 text-[9px] font-bold text-slate-400 dark:text-zinc-500 uppercase tracking-wider">
                  Team Members
                </div>
                {salesMembers.map(m => {
                  const isSelected = value.toLowerCase() === m.name.toLowerCase();
                  return (
                    <button
                      key={m.id || m.name}
                      type="button"
                      onClick={() => {
                        onChange(m.name);
                        setOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-left font-semibold transition cursor-pointer ${
                        isSelected
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 font-bold border border-amber-200 dark:border-amber-800/60'
                          : 'hover:bg-slate-100/80 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {m.avatar_url ? (
                          <img
                            src={m.avatar_url}
                            alt={m.name}
                            className="w-5 h-5 rounded-full object-cover shrink-0 border border-slate-200 dark:border-zinc-700"
                          />
                        ) : (
                          <div className="w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 flex items-center justify-center font-bold text-[9px] shrink-0">
                            {m.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <span className="truncate text-xs font-semibold">{m.name}</span>
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </MotionDiv>
        )}
      </AnimatePresenceComponent>
    </div>
  );
}

export function LeadTable({ 
  leads: initialLeads, 
  stages = [],
  onStatusChange,
  onLeadUpdate,
  onCreateLead,
  initialPreferences,
  onPreferencesChange,
  userEmail,
  renderHeader,
  activeLeadId,
  onDrawerClose,
  onLoadMore,
  hasMore = false,
  loadingMore = false,
  notifications = [],
  unreadNotificationCount = 0,
  onNotificationClick,
  isReadOnly = false
}: LeadTableProps) {
  const [mounted, setMounted] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(104);
  const headerRef = useRef<HTMLDivElement>(null);
  const [leads, setLeads] = useState<Lead[]>(initialLeads);
  const [stagesState, setStagesState] = useState<any[]>(() => sanitizeLeadStagesList(stages || []));

  useEffect(() => {
    if (stages && stages.length > 0) {
      setStagesState(sanitizeLeadStagesList(stages));
    }
  }, [stages]);

  useEffect(() => {
    const handleSettingsSync = async () => {
      const local = localStorage.getItem('leads_workspace_stages');
      if (local) {
        try {
          const parsed = JSON.parse(local);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setStagesState(sanitizeLeadStagesList(parsed));
            return;
          }
        } catch (_) {}
      }
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        const uid = session?.user?.id;
        const url = uid ? `/api/settings?workspace_id=${uid}` : '/api/settings';
        const res = await fetch(url, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        if (res.status === 401) return;
        if (res.ok) {
          const data = await res.json();
          if (data.success && Array.isArray(data.settings?.lead_stages) && data.settings.lead_stages.length > 0) {
            setStagesState(sanitizeLeadStagesList(data.settings.lead_stages));
          }
        }
      } catch (_) {}
    };

    const onStorageSync = (e: Event) => {
      if (e && 'key' in e && (e as StorageEvent).key) {
        const key = (e as StorageEvent).key;
        if (key !== 'settings_updated' && key !== 'sc_lead_stages_updated') return;
      }
      handleSettingsSync();
    };

    handleSettingsSync();

    if (typeof window !== 'undefined') {
      window.addEventListener('settings_updated', handleSettingsSync);
      window.addEventListener('storage', onStorageSync);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('settings_updated', handleSettingsSync);
        window.removeEventListener('storage', onStorageSync);
      }
    };
  }, []);

  useEffect(() => {
    prefetchStudioTemplates();
  }, []);

  useEffect(() => {
    if (activeLeadId) {
      const found = leads.find(l => l.id === activeLeadId);
      if (found) {
        setSelectedLead(found);
        setDrawerMode('comments');
      }
    }
  }, [activeLeadId, leads]);

  const [viewMode, setViewMode] = useState<'table' | 'tasks'>('table');
  const [phoneActionMenu, setPhoneActionMenu] = useState<{
    lead: Lead;
    coords: { top: number; right: number };
  } | null>(null);
  
  // Search and Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [scoreFilter, setScoreFilter] = useState<string>('all');
  const [ownerFilter, setOwnerFilter] = useState<string>('all');

  // Lead Details & Modals State
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [drawerMode, setDrawerMode] = useState<'full' | 'comments'>('full');
  const [timelineLead, setTimelineLead] = useState<Lead | null>(null);
  const [welcomeLead, setWelcomeLead] = useState<Lead | null>(null);
  const [activeTimelineModal, setActiveTimelineModal] = useState<{
    isOpen: boolean;
    workflow: any | null;
    workflowId: string | null;
    leadId: string | null;
    leadName?: string;
    leadPhone?: string;
    groupId?: string | null;
    preferredType?: 'welcome' | 'followup';
  }>({
    isOpen: false,
    workflow: null,
    workflowId: null,
    leadId: null,
  });
  const [waStatuses, setWaStatuses] = useState<Record<string, { welcome: any; followup: any }>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('sc_cached_wa_statuses');
        if (cached) return JSON.parse(cached);
      } catch (_) {}
    }
    return {};
  });
  const [waWorkflowsMap, setWaWorkflowsMap] = useState<Record<string, any>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('sc_cached_wa_workflows');
        if (cached) return JSON.parse(cached);
      } catch (_) {}
    }
    return {};
  });
  const waStatusesRef = useRef(waStatuses);
  waStatusesRef.current = waStatuses;
  const waWorkflowsMapRef = useRef(waWorkflowsMap);
  waWorkflowsMapRef.current = waWorkflowsMap;
  const [quotationModalLead, setQuotationModalLead] = useState<Lead | null>(null);

  useEffect(() => {
    const onLeadIdResolved = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail?.tempId || !detail?.realLead) return;
      setQuotationModalLead(prev => (prev && prev.id === detail.tempId ? { ...prev, ...detail.realLead } : prev));
    };
    window.addEventListener('lead_id_resolved', onLeadIdResolved);
    return () => window.removeEventListener('lead_id_resolved', onLeadIdResolved);
  }, []);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [bulkGroupModalOpen, setBulkGroupModalOpen] = useState(false);

  // Double-direction synced scrollbar refs & state
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const stickyScrollbarRef = useRef<HTMLDivElement>(null);
  const [tableScrollWidth, setTableScrollWidth] = useState(0);
  const [isScrollable, setIsScrollable] = useState(false);

  // Infinite Scroll & Pagination replacements
  const [visibleCount, setVisibleCount] = useState(100);
  const headerContainerRef = useRef<HTMLDivElement>(null);
  const [enableHeaderFilters, setEnableHeaderFilters] = useState(false);
  const [filterDropdownRect, setFilterDropdownRect] = useState<{ top: number; left: number } | null>(null);
  const [tempStartDate, setTempStartDate] = useState<string>('');
  const [tempEndDate, setTempEndDate] = useState<string>('');
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);
  const [calMonth, setCalMonth] = useState(new Date().getMonth());
  const [calYear, setCalYear] = useState(new Date().getFullYear());
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');

  const searchParams = useSearchParams();
  const stageParam = searchParams?.get('stage') || searchParams?.get('filter') || searchParams?.get('view') || '';
  const studioParam = searchParams?.get('studio') || searchParams?.get('ws') || null;

  const sidebarFilter: 'overview' | 'lost' | 'archive' = 
    stageParam === 'lost' ? 'lost' : 
    (stageParam === 'archived' || stageParam === 'archive') ? 'archive' : 
    'overview';

  const [sidebarWidth, setSidebarWidth] = useState(0);
  const [rowActionMenu, setRowActionMenu] = useState<{
    lead: Lead;
    coords: { top: number; right: number };
  } | null>(null);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  // Quotation Status Map: Maps lead.id -> { count, hasFinal, finalVersion, versions }
  const [quotationSummaryMap, setQuotationSummaryMap] = useState<Record<string, {
    count: number;
    hasFinal: boolean;
    finalVersion?: number;
    versions: any[];
  }>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = localStorage.getItem('sc_quotation_summary_map');
        if (stored) {
          const parsed = JSON.parse(stored);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch (_) {}
    }
    return {};
  });

  useEffect(() => {
    let isCancelled = false;
    const currentStudio = studioParam || searchParams?.get('studio') || searchParams?.get('ws') || null;
    const impId = typeof window !== 'undefined' ? localStorage.getItem('impersonated_tenant_id') : null;
    const leadWs = (initialLeads || [])[0]?.workspace_id;
    const activeWs = typeof window !== 'undefined' ? (localStorage.getItem('sc_active_workspace_id') || localStorage.getItem('wg_last_active_user_id')) : null;
    const resolvedWs = currentStudio || impId || leadWs || activeWs;

    const fetchQuotationSummaries = async (force = false) => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        const uid = session?.user?.id;
        const targetWs = resolvedWs || uid;
        if (!targetWs) return;

        const url = `/api/quotations/lead-summary?workspace_id=${targetWs}${force ? '&refresh=true' : ''}`;
        const res = await fetch(url, {
          headers: token ? { Authorization: `Bearer ${token}` } : {}
        });
        if (res.ok) {
          const json = await res.json();
          if (!isCancelled && json.success && json.summary) {
            setQuotationSummaryMap(prev => {
              const merged = { ...prev };
              for (const [lId, sum] of Object.entries(json.summary as Record<string, any>)) {
                const prevItem = prev[lId];
                const shouldHaveFinal = Boolean(prevItem?.hasFinal || sum.hasFinal);
                const finalVer = prevItem?.finalVersion || sum.finalVersion;
                const prevFinalItem = prevItem?.versions?.find((v: any) => v.is_final);

                // Preserve is_final flag on versions so an optimistic or saved final version is NEVER demoted!
                const preservedVersions = (sum.versions || []).map((v: any) => {
                  const matchesPrevFinal = prevFinalItem && (
                    v.id === prevFinalItem.id ||
                    v.template_id === prevFinalItem.template_id ||
                    (v.template_id && prevFinalItem.template_id && (v.template_id.includes(prevFinalItem.template_id) || prevFinalItem.template_id.includes(v.template_id))) ||
                    (finalVer !== undefined && v.version === finalVer)
                  );
                  return {
                    ...v,
                    is_final: Boolean(v.is_final || matchesPrevFinal)
                  };
                });

                if (shouldHaveFinal) {
                  merged[lId] = {
                    ...sum,
                    hasFinal: true,
                    finalVersion: finalVer,
                    versions: (preservedVersions.length > 0 ? preservedVersions : (prevItem?.versions || sum.versions)).map(pruneDocumentForListCache)
                  };
                } else {
                  merged[lId] = {
                    ...sum,
                    versions: preservedVersions.map(pruneDocumentForListCache)
                  };
                }
              }
              if (typeof window !== 'undefined') {
                safeLocalStorageSet('sc_quotation_summary_map', JSON.stringify(merged));
              }
              return merged;
            });
          }
        }
      } catch (err) {
        console.warn('[LeadTable] Failed to fetch quotation summaries:', err);
      }
    };

    fetchQuotationSummaries();

    const handleQuotationFinalized = () => {
      fetchQuotationSummaries(true);
    };

    const handleQuotationCreated = (e: any) => {
      const detail = e?.detail;
      if (detail?.leadId) {
        setQuotationSummaryMap(prev => {
          const prevItem = prev[detail.leadId] || { count: 0, hasFinal: false, versions: [] };
          const existingVersions = Array.isArray(prevItem.versions) ? prevItem.versions : [];
          const qId = detail.quotationId ? String(detail.quotationId) : '';
          const alreadyExists = qId
            ? existingVersions.some((v: any) => String(v.id || v.template_id || '').toUpperCase() === qId.toUpperCase())
            : true;
          const maxVer = existingVersions.reduce((mx: number, v: any) => Math.max(mx, Number(v?.version) || 0), 0);
          const resolvedVer = (typeof detail.version === 'number' && detail.version > 0)
            ? detail.version
            : (maxVer + 1);
          const newEntry = pruneDocumentForListCache({
            id: qId,
            template_id: qId,
            lead_id: detail.leadId,
            version: resolvedVer,
            version_label: `V${resolvedVer}`,
            is_final: false,
            created_at: new Date().toISOString()
          });
          const mergedVersions = (!alreadyExists && qId)
            ? [newEntry, ...existingVersions]
            : existingVersions;
          const updated = {
            ...prev,
            [detail.leadId]: {
              ...prevItem,
              count: Math.max(prevItem.count || 0, mergedVersions.length),
              versions: mergedVersions.map(pruneDocumentForListCache)
            }
          };
          if (typeof window !== 'undefined') {
            safeLocalStorageSet('sc_quotation_summary_map', JSON.stringify(updated));
          }
          return updated;
        });
      }
      fetchQuotationSummaries(true);
    };

    // ⚡ REALTIME MULTI-DEVICE SYNCHRONIZATION (<50ms)
    // Synchronizes quotation badges (Grey -> Orange -> Green) across all PCs in real time!
    const effectiveWs = resolvedWs || activeWs;

    let realtimeChannel: any = null;
    if (effectiveWs) {
      realtimeChannel = supabase.channel(`realtime-sync-${effectiveWs}`)
        .on('broadcast', { event: 'QUOTATION_SYNC' }, (msg: any) => {
          const payload = msg?.payload;
          if (!payload?.leadId) return;

          setQuotationSummaryMap(prev => {
            const prevItem = prev[payload.leadId] || { count: 0, hasFinal: false, versions: [] };
            let updatedItem = { ...prevItem };

            if (payload.action === 'final' || payload.isFinal === true) {
              updatedItem.hasFinal = true;
              if (payload.version !== undefined) updatedItem.finalVersion = payload.version;
              updatedItem.count = Math.max(updatedItem.count || 0, 1);
            } else if (payload.action === 'unmark' || payload.unmark === true) {
              updatedItem.hasFinal = false;
              updatedItem.finalVersion = undefined;
            } else if (payload.action === 'create' || payload.action === 'update') {
              const existingVersions = Array.isArray(updatedItem.versions) ? updatedItem.versions : [];
              const qId = payload.quotationId ? String(payload.quotationId) : '';
              if (qId && !existingVersions.some((v: any) => String(v.id || v.template_id || '').toUpperCase() === qId.toUpperCase())) {
                const maxVer = existingVersions.reduce((mx: number, v: any) => Math.max(mx, Number(v?.version) || 0), 0);
                const resolvedVer = (typeof payload.version === 'number' && payload.version > 0) ? payload.version : (maxVer + 1);
                updatedItem.versions = [
                  pruneDocumentForListCache({ id: qId, template_id: qId, lead_id: payload.leadId, version: resolvedVer, version_label: `V${resolvedVer}`, is_final: false }),
                  ...existingVersions.map(pruneDocumentForListCache)
                ];
              } else {
                updatedItem.versions = existingVersions.map(pruneDocumentForListCache);
              }
              updatedItem.count = Math.max(updatedItem.count || 0, updatedItem.versions.length, 1);
            }

            const updatedMap = {
              ...prev,
              [payload.leadId]: updatedItem
            };

            if (typeof window !== 'undefined') {
              safeLocalStorageSet('sc_quotation_summary_map', JSON.stringify(updatedMap));
            }
            return updatedMap;
          });

          // Background authoritative fetch
          fetchQuotationSummaries(true);
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'quotation_documents' }, () => {
          fetchQuotationSummaries(true);
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'quotations' }, () => {
          fetchQuotationSummaries(true);
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'leads' }, (payload: any) => {
          const newLead = payload?.new;
          if (newLead?.id) {
            if (newLead.final_quotation_id) {
              setQuotationSummaryMap(prev => {
                const prevItem = prev[newLead.id] || { count: 1, hasFinal: false, versions: [] };
                const updated = {
                  ...prev,
                  [newLead.id]: {
                    ...prevItem,
                    hasFinal: true,
                    versions: (prevItem.versions || []).map(pruneDocumentForListCache)
                  }
                };
                if (typeof window !== 'undefined') {
                  safeLocalStorageSet('sc_quotation_summary_map', JSON.stringify(updated));
                }
                return updated;
              });
            }
            fetchQuotationSummaries(true);
          }
        })
        .subscribe();
    }

    const handleTabRevisit = () => {
      if (typeof window !== 'undefined') {
        try {
          const stored = localStorage.getItem('sc_quotation_summary_map');
          if (stored) {
            const parsed = JSON.parse(stored);
            if (parsed && typeof parsed === 'object') {
              setQuotationSummaryMap(prev => ({ ...prev, ...parsed }));
            }
          }
        } catch (_) {}
      }
      fetchQuotationSummaries(true);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') handleTabRevisit();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('quotation_finalized', handleQuotationFinalized);
      window.addEventListener('quotation_created', handleQuotationCreated);
      window.addEventListener('quotation_updated', handleQuotationCreated);
      window.addEventListener('wg_quotations_updated', handleQuotationCreated);
      window.addEventListener('focus', handleTabRevisit);
      window.addEventListener('pageshow', handleTabRevisit);
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    return () => {
      isCancelled = true;
      if (realtimeChannel) {
        supabase.removeChannel(realtimeChannel);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('quotation_finalized', handleQuotationFinalized);
        window.removeEventListener('quotation_created', handleQuotationCreated);
        window.removeEventListener('quotation_updated', handleQuotationCreated);
        window.removeEventListener('wg_quotations_updated', handleQuotationCreated);
        window.removeEventListener('focus', handleTabRevisit);
        window.removeEventListener('pageshow', handleTabRevisit);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [searchParams]);

  // ⚡ Live WhatsApp Workflow Status Synchronization (Welcome + Follow-up)
  const leadsRef = useRef(leads);
  leadsRef.current = leads;
  const lastWaSyncSigRef = useRef<string>('');

  const fetchWaStatuses = useCallback(async (leadList: Lead[]) => {
    if (!leadList || leadList.length === 0) return;
    const leadIds = leadList.map(l => l.id).filter(Boolean);
    if (leadIds.length === 0) return;
    try {
      const activeWs = leadList[0]?.workspace_id || '';
      const res = await fetch('/api/workflows/lead-whatsapp-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead_ids: leadIds, workspace_id: activeWs }),
      });
      const data = await res.json();
      if (data.success && data.workflows) {
        setWaWorkflowsMap(prev => {
          const mergedWfs = { ...prev, ...data.workflows };
          waWorkflowsMapRef.current = mergedWfs;
          if (typeof window !== 'undefined') {
            try {
              localStorage.setItem('sc_cached_wa_workflows', JSON.stringify(mergedWfs));
            } catch (_) {}
          }
          return mergedWfs;
        });
      }
      if (data.success && data.statuses) {
        setWaStatuses(prev => {
          const merged = { ...prev, ...data.statuses };
          waStatusesRef.current = merged;
          if (typeof window !== 'undefined') {
            try {
              localStorage.setItem('sc_cached_wa_statuses', JSON.stringify(merged));
            } catch (_) {}
          }
          return merged;
        });
      }
    } catch (_) {}
  }, []);

  // Modal for unassigned lead WhatsApp group selection
  const [assignGroupModalState, setAssignGroupModalState] = useState<{
    isOpen: boolean;
    lead: Lead | null;
    targetAction: 'welcome' | 'followup' | null;
  }>({
    isOpen: false,
    lead: null,
    targetAction: null,
  });

  const handleGroupAssignedToLead = (leadId: string, groupId: string) => {
    setLeads(prev => prev.map(l => l.id === leadId ? { ...l, whatsapp_group_id: groupId } : l));
    if (onLeadUpdate) {
      onLeadUpdate(leadId, { whatsapp_group_id: groupId });
    }
    const updatedLead = leads.find(l => l.id === leadId);
    if (updatedLead) {
      fetchWaStatuses([{ ...updatedLead, whatsapp_group_id: groupId }]);
    }
  };

  const resolveCachedGroupWorkflow = (
    groupId: string | null | undefined,
    type: 'welcome' | 'followup',
    workflowsMap: Record<string, any>
  ) => {
    if (!groupId || !workflowsMap) return null;
    const wfsForGroup = Object.values(workflowsMap).filter((w: any) => w?.target_group_id === groupId);
    if (wfsForGroup.length === 0) return null;
    const welcomeWf =
      wfsForGroup.find((w: any) =>
        (w.workflow_name || '').toLowerCase().includes('welcome') ||
        (w.workflow_name || '').toLowerCase().startsWith('wm')
      ) || wfsForGroup[0];
    if (type === 'welcome') return welcomeWf || null;
    const followupWf =
      wfsForGroup.find((w: any) =>
        (w.workflow_name || '').toLowerCase().includes('follow') ||
        (w.workflow_name || '').toLowerCase().startsWith('fu')
      ) || (wfsForGroup.length > 1 ? wfsForGroup.find((w: any) => w.id !== welcomeWf?.id) : wfsForGroup[0]);
    return followupWf || null;
  };

  // Open Unified Timeline Modal for Welcome or Followup — 0ms instant open (no blocking await)
  const handleOpenWelcomeTimeline = useCallback((lead: Lead) => {
    if (!lead.whatsapp_group_id) {
      setAssignGroupModalState({
        isOpen: true,
        lead,
        targetAction: 'welcome',
      });
      return;
    }

    const stat = waStatusesRef.current[lead.id]?.welcome;
    let wfId: string | null = stat?.workflow_id || null;
    let wf: any = stat?.workflow || (wfId ? waWorkflowsMapRef.current[wfId] : null) || null;

    if (!wf && !wfId) {
      wf = resolveCachedGroupWorkflow(lead.whatsapp_group_id, 'welcome', waWorkflowsMapRef.current);
      wfId = wf?.id || null;
    }

    setActiveTimelineModal({
      isOpen: true,
      workflow: wf,
      workflowId: wfId,
      leadId: lead.id,
      leadName: lead.name || undefined,
      leadPhone: lead.phone || undefined,
      groupId: lead.whatsapp_group_id,
      preferredType: 'welcome',
    });
  }, []);

  const handleOpenFollowupTimeline = useCallback((lead: Lead) => {
    if (!lead.whatsapp_group_id) {
      setAssignGroupModalState({
        isOpen: true,
        lead,
        targetAction: 'followup',
      });
      return;
    }

    const stat = waStatusesRef.current[lead.id]?.followup;
    let wfId: string | null = stat?.workflow_id || null;
    let wf: any = stat?.workflow || (wfId ? waWorkflowsMapRef.current[wfId] : null) || null;

    if (!wf && !wfId) {
      wf = resolveCachedGroupWorkflow(lead.whatsapp_group_id, 'followup', waWorkflowsMapRef.current);
      wfId = wf?.id || null;
    }

    setActiveTimelineModal({
      isOpen: true,
      workflow: wf,
      workflowId: wfId,
      leadId: lead.id,
      leadName: lead.name || undefined,
      leadPhone: lead.phone || undefined,
      groupId: lead.whatsapp_group_id,
      preferredType: 'followup',
    });
  }, []);

  useEffect(() => {
    if (!leads || leads.length === 0) return;
    const activeWs = leads[0]?.workspace_id || '';
    const sig = `${activeWs}::${leads.map(l => `${l.id}:${l.whatsapp_group_id || ''}`).join('|')}`;
    if (lastWaSyncSigRef.current !== sig) {
      lastWaSyncSigRef.current = sig;
      fetchWaStatuses(leads);
    }
  }, [leads, fetchWaStatuses]);

  const workspaceIdForWaRealtime = leads[0]?.workspace_id || '';

  useEffect(() => {
    if (!workspaceIdForWaRealtime) return;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(workspaceIdForWaRealtime);
    const pendingLeadIds = new Set<string>();
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let needsFullRefresh = false;

    const flush = () => {
      debounceTimer = null;
      const currentLeads = leadsRef.current;
      if (!currentLeads || currentLeads.length === 0) return;
      if (needsFullRefresh || pendingLeadIds.size === 0 || pendingLeadIds.size > 20) {
        pendingLeadIds.clear();
        needsFullRefresh = false;
        fetchWaStatuses(currentLeads);
        return;
      }
      const targetIds = new Set(pendingLeadIds);
      pendingLeadIds.clear();
      const matched = currentLeads.filter(l => targetIds.has(l.id));
      if (matched.length > 0) {
        fetchWaStatuses(matched);
      }
    };

    const pgFilter: any = {
      event: '*',
      schema: 'public',
      table: 'whatsapp_workflow_logs',
      ...(isUuid ? { filter: `tenant_id=eq.${workspaceIdForWaRealtime}` } : {}),
    };

    const ch = supabase
      .channel(`lead-table-wa-logs-sync-${workspaceIdForWaRealtime}`)
      .on('postgres_changes', pgFilter, (payload: any) => {
        const changedLeadId = payload?.new?.lead_id || payload?.old?.lead_id;
        if (changedLeadId) pendingLeadIds.add(changedLeadId);
        else needsFullRefresh = true;

        if (!debounceTimer) {
          debounceTimer = setTimeout(flush, 800);
        }
      })
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(ch);
    };
  }, [workspaceIdForWaRealtime, fetchWaStatuses]);

  const handleQuotationChange = React.useCallback((leadId: string, updatedVersions: any[]) => {
    const versions = updatedVersions.map(pruneDocumentForListCache);
    const hasFinal = versions.some(v => v.is_final);
    const finalItem = versions.find(v => v.is_final);

    setQuotationSummaryMap(prev => {
      const updated = {
        ...prev,
        [leadId]: {
          count: versions.length,
          hasFinal,
          finalVersion: finalItem?.version,
          versions
        }
      };
      if (typeof window !== 'undefined') {
        safeLocalStorageSet('sc_quotation_summary_map', JSON.stringify(updated));
      }
      return updated;
    });

    const updatedFinalId = hasFinal ? (finalItem?.template_id || finalItem?.id || 'final') : null;

    // Synchronize lead row directly so lead.final_quotation_id reflects immediately in 0ms without changing stage
    if (hasFinal) {
      setLeads(prev => {
        const updated = prev.map(l => {
          if (l.id === leadId) {
            return {
              ...l,
              final_quotation_id: updatedFinalId,
              raw_payload: {
                ...l.raw_payload,
                final_quotation_id: updatedFinalId
              }
            };
          }
          return l;
        });

        if (typeof window !== 'undefined') {
          safeLocalStorageSet('sc_cached_leads', JSON.stringify(updated));
        }

        return updated;
      });

      if (onLeadUpdate) {
        onLeadUpdate(leadId, {
          final_quotation_id: updatedFinalId
        });
      }
    } else {
      setLeads(prev => {
        const updated = prev.map(l => {
          if (l.id === leadId) {
            return {
              ...l,
              final_quotation_id: null,
              raw_payload: {
                ...l.raw_payload,
                final_quotation_id: null
              }
            };
          }
          return l;
        });

        if (typeof window !== 'undefined') {
          safeLocalStorageSet('sc_cached_leads', JSON.stringify(updated));
        }

        return updated;
      });

      if (onLeadUpdate) {
        onLeadUpdate(leadId, {
          final_quotation_id: null
        });
      }
    }
  }, [stagesState, onLeadUpdate]);

  // Helper to map lead.stage_id (even UUIDs) and lead.status to stagesState option id
  const resolveLeadStageValue = useCallback((lead: Lead) => {
    const rawStatus = String(lead.status || '').trim();
    const lowerStatus = rawStatus.toLowerCase();

    // 1. Direct status matching takes precedence if status is a known active stage name
    if (rawStatus) {
      const exactMatch = stagesState.find(s => 
        s.id === rawStatus || 
        s.id?.toLowerCase() === lowerStatus ||
        s.name?.toLowerCase() === lowerStatus
      );
      if (exactMatch) return exactMatch.id;

      // 1b. Standard keywords in status
      if (lowerStatus.includes('new') || lowerStatus.includes('inquiry') || lowerStatus.includes('fresh') || lowerStatus.includes('uncontacted')) {
        const match = stagesState.find(s => {
          const sn = (s.name || '').toLowerCase();
          return sn.includes('new') || sn.includes('inquiry') || sn.includes('fresh');
        });
        if (match) return match.id;
      }

      if (lowerStatus.includes('contact') || lowerStatus.includes('connect') || lowerStatus.includes('call')) {
        const match = stagesState.find(s => {
          const sn = (s.name || '').toLowerCase();
          return sn.includes('contact') || sn.includes('connect') || sn.includes('call');
        });
        if (match) return match.id;
      }

      if (lowerStatus.includes('cool') || lowerStatus.includes('warm') || lowerStatus.includes('meeting')) {
        const match = stagesState.find(s => {
          const sn = (s.name || '').toLowerCase();
          return sn.includes('cool') || sn.includes('warm') || sn.includes('meeting');
        });
        if (match) return match.id;
      }

      if (lowerStatus.includes('hot')) {
        const match = stagesState.find(s => {
          const sn = (s.name || '').toLowerCase();
          return sn.includes('hot');
        });
        if (match) return match.id;
      }

      if (lowerStatus.includes('lost') || lowerStatus.includes('drop') || lowerStatus.includes('reject') || lowerStatus.includes('cancel')) {
        const match = stagesState.find(s => {
          const sn = (s.name || '').toLowerCase();
          return sn.includes('lost') || sn.includes('drop') || sn.includes('reject');
        });
        if (match) return match.id;
      }
    }

    // 2. Direct match by stage_id if present
    if (lead.stage_id) {
      const match = stagesState.find(s => s.id === lead.stage_id);
      if (match) return match.id;
    }

    // 3. Explicitly booked status on lead record
    const isExplicitlyBooked = Boolean(
      (lead.raw_payload as any)?.is_booked === true ||
      lead.status === 'closed' || 
      lowerStatus.includes('booked') ||
      lowerStatus.includes('closed') ||
      lowerStatus.includes('won') ||
      (lead.raw_payload?.stage === 'booked')
    );
    if (isExplicitlyBooked) {
      const bookedStage = stagesState.find(s => 
        s.id === 'booked' || 
        s.name?.toLowerCase().includes('book') || 
        s.id?.toLowerCase().includes('book') ||
        s.name?.toLowerCase().includes('closed') ||
        s.id?.toLowerCase().includes('closed') ||
        s.name?.toLowerCase().includes('won')
      );
      if (bookedStage) return bookedStage.id;
    }

    if (lowerStatus.includes('lost') || lowerStatus.includes('drop') || lowerStatus.includes('reject')) {
      const match = stagesState.find(s => {
        const sn = (s.name || '').toLowerCase();
        return sn.includes('lost') || sn.includes('drop') || sn.includes('reject');
      });
      if (match) return match.id;
    }

    // 4. Substring includes either way
    const subMatch = stagesState.find(s => {
      const sn = (s.name || '').toLowerCase();
      return sn.includes(lowerStatus) || lowerStatus.includes(sn);
    });
    if (subMatch) return subMatch.id;

    return lead.stage_id || lead.status || (stagesState[0]?.id || '');
  }, [stagesState, quotationSummaryMap]);

  // Columns & Configurations state (lazily loaded from localStorage to prevent resetting on remount)
  const [columns, setColumns] = useState<ColumnConfig[]>(() => {
    if (typeof window === 'undefined') return INITIAL_COLUMNS;
    try {
      const local = localStorage.getItem('leads_table_column_preferences') || 
                    localStorage.getItem('leads_table_preferences');
      if (local) {
        const parsed = JSON.parse(local);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return INITIAL_COLUMNS.map(col => {
            if (typeof parsed[col.id] === 'boolean') {
              return { ...col, visible: parsed[col.id] };
            }
            if (typeof parsed[col.id]?.visible === 'boolean') {
              return { ...col, visible: parsed[col.id].visible };
            }
            return col;
          });
        }
      }
    } catch (_) {}
    return INITIAL_COLUMNS;
  });

  const getFilteredColumns = (cols: ColumnConfig[]) => {
    return cols.filter(col => {
      const norm = col.id.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      
      // Permanently block blacklisted columns
      if (PERMANENTLY_BLOCKED_KEYS.has(col.id.toLowerCase()) || PERMANENTLY_BLOCKED_KEYS.has(norm)) {
        return false;
      }
      
      // If it's a dynamic meta column but maps to a standard/system column, filter it out (prevent duplicate columns)
      if ((col.type === 'meta' || col.type === 'meta_question') && (
        SYSTEM_AND_METADATA_KEYS.has(col.id.toLowerCase()) || 
        SYSTEM_AND_METADATA_KEYS.has(norm) ||
        SYSTEM_AND_METADATA_KEYS.has(col.id.toLowerCase().replace(/^meta_/, '')) ||
        SYSTEM_AND_METADATA_KEYS.has(norm.replace(/^meta_/, ''))
      )) {
        return false;
      }
      
      return true;
    });
  };
  const [showManageCols, setShowManageCols] = useState(false);
  const [draggedColIdx, setDraggedColIdx] = useState<number | null>(null);
  const [dragOverColIdx, setDragOverColIdx] = useState<number | null>(null);

  // Form Names Map (form_id -> form_name)
  const [formNameMap, setFormNameMap] = useState<Map<string, string>>(new Map());

  useEffect(() => {
    const fetchFormNamesMap = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user?.id) return;

        let formsQuery = supabase.from('fb_lead_forms').select('form_id, form_name');
        let mappingsQuery = supabase.from('fb_form_mappings').select('form_id, form_name');

        const [leadFormsRes, mappingsRes] = await Promise.all([
          Promise.resolve(formsQuery).catch(() => ({ data: null })),
          Promise.resolve(mappingsQuery).catch(() => ({ data: null }))
        ]);

        const leadForms = leadFormsRes?.data;
        const mappings = mappingsRes?.data;

        const map = new Map<string, string>();
        if (leadForms) {
          leadForms.forEach((f: any) => {
            if (f.form_id && f.form_name) map.set(String(f.form_id), f.form_name);
          });
        }
        if (mappings) {
          mappings.forEach((f: any) => {
            if (f.form_id && f.form_name) map.set(String(f.form_id), f.form_name);
          });
        }
        setFormNameMap(map);
      } catch (_) {}
    };
    fetchFormNamesMap();
  }, []);

  // System keys that are strictly internal or standard table columns (not auto-discoverable meta questions)
  const SYSTEM_AND_METADATA_KEYS = new Set([
    'name', 'full_name', 'first_name', 'last_name', 'email', 'phone', 'phone_number', 'mobile', 'contact', 
    'source', 'stage_id', 'status', 'created_at', 'updated_at', 'workspace_id', 'id', 
    'owner', 'lead_owner', 'assigned_team_ids', 'synced_manually', 'field_data', 'leadgen_id', 'attachments', 'campaign_name',
    'groom_name', 'bride_name', 'event_type', 'event_date', 'budget', 'location', 'city', 'venue', 'address', 'company',
    'budget_range', 'location_city', 'venue_details',
    'custom_color', 'score', 'score_reason', 'notes', 'unread_comments_count', 
    'whatsapp_group_id', 'wa_welcome_sent', 'google_synced', 'wgl_dispatched', 'google_resource_name',
    'meta_lead_id', 'is_organic', 'platform', 'created_time', 'raw_payload', 'raw_meta_payload', 
    'source_form_id', 'custom_fields', 'tags', 'labels', 'metadata', 'mock_attachment'
  ]);

  // Auto-discover Meta Form Custom Questions from active Meta forms DB + lead payloads
  useEffect(() => {
    const fetchFormQuestionsAndAutoDiscover = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.user?.id) return;

        const { data: leadForms } = await supabase
          .from('fb_lead_forms')
          .select('form_id, form_name, questions')
          .eq('workspace_id', session.user.id);

        const formQuestionCols: ColumnConfig[] = [];
        const addedKeys = new Set<string>();

        const getSavedVisibility = (colId: string) => {
          try {
            const local = localStorage.getItem('leads_table_column_preferences');
            if (local) {
              const parsed = JSON.parse(local);
              if (typeof parsed[colId] === 'boolean') return parsed[colId];
            }
          } catch (_) {}
          return false;
        };

        if (leadForms) {
          leadForms.forEach((form: any) => {
            let qList: any[] = [];
            if (Array.isArray(form.questions)) {
              qList = form.questions;
            } else if (typeof form.questions === 'string') {
              try { qList = JSON.parse(form.questions); } catch (e) {}
            }

            qList.forEach((q: any) => {
              const rawKey = q.key || q.id || q.label || '';
              const qType = String(q.type || 'CUSTOM').toUpperCase();
              if (
                rawKey && 
                !SYSTEM_AND_METADATA_KEYS.has(rawKey.toLowerCase()) && 
                !['FULL_NAME', 'FIRST_NAME', 'LAST_NAME', 'EMAIL', 'PHONE', 'PHONE_NUMBER'].includes(qType)
              ) {
                const smart = getSmartQuestionHeader(rawKey || q.label);
                if (!addedKeys.has(rawKey) && !addedKeys.has(smart.key)) {
                  addedKeys.add(rawKey);
                  addedKeys.add(smart.key);
                  formQuestionCols.push({
                    id: rawKey,
                    label: smart.label,
                    visible: getSavedVisibility(rawKey),
                    type: 'meta_question'
                  });
                }
              }
            });
          });
        }

        // Discover from lead payloads excluding system/metadata keys
        const discoveredKeys = new Set<string>();
        if (leads && leads.length > 0) {
          leads.forEach(l => {
            const payloads = [l.raw_payload, (l as any).raw_meta_payload];
            payloads.forEach(payload => {
              if (payload) {
                // 1. Unpack field_data array if present from Meta Graph API
                if (Array.isArray(payload.field_data)) {
                  payload.field_data.forEach((fd: any) => {
                    const fieldName = fd.name || fd.key || '';
                    if (fieldName) {
                      const normKey = fieldName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
                      if (
                        !SYSTEM_AND_METADATA_KEYS.has(fieldName.toLowerCase()) && 
                        !SYSTEM_AND_METADATA_KEYS.has(normKey) &&
                        !PERMANENTLY_BLOCKED_KEYS.has(fieldName.toLowerCase()) &&
                        !PERMANENTLY_BLOCKED_KEYS.has(normKey)
                      ) {
                        discoveredKeys.add(fieldName);
                      }
                    }
                  });
                }

                // 2. Scan top-level keys
                Object.keys(payload).forEach(k => {
                  const normKey = k.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
                  if (
                    !SYSTEM_AND_METADATA_KEYS.has(k.toLowerCase()) && 
                    !SYSTEM_AND_METADATA_KEYS.has(normKey) &&
                    !PERMANENTLY_BLOCKED_KEYS.has(k.toLowerCase()) &&
                    !PERMANENTLY_BLOCKED_KEYS.has(normKey) &&
                    !k.startsWith('mock_')
                  ) {
                    discoveredKeys.add(k);
                  }
                });
              }
            });
          });
        }

        discoveredKeys.forEach(k => {
          const smart = getSmartQuestionHeader(k);
          const normKey = k.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
          if (
            !addedKeys.has(k) && 
            !addedKeys.has(smart.key) &&
            !PERMANENTLY_BLOCKED_KEYS.has(k.toLowerCase()) &&
            !PERMANENTLY_BLOCKED_KEYS.has(normKey)
          ) {
            addedKeys.add(k);
            addedKeys.add(smart.key);
            formQuestionCols.push({
              id: k,
              label: smart.label,
              visible: getSavedVisibility(k),
              type: 'meta_question'
            });
          }
        });

        if (formQuestionCols.length > 0) {
          setColumns(prev => {
            const existingIds = new Set(prev.map(c => c.id));
            const toAdd = formQuestionCols.filter(c => !existingIds.has(c.id));
            return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
          });
        }
      } catch (err) {
        console.error('Error auto-discovering form questions:', err);
      }
    };

    fetchFormQuestionsAndAutoDiscover();
  }, [leads]);


  const [googleModalLead, setGoogleModalLead] = useState<Lead | null>(null);
  const [isGoogleModalOpen, setIsGoogleModalOpen] = useState<boolean>(false);

  const handleOpenGoogleContactsModal = (lead: Lead) => {
    setGoogleModalLead(lead);
    setIsGoogleModalOpen(true);
  };

  const handleGoogleContactsSyncSuccess = (leadId: string, contactId?: string) => {
    setLeads(prev => prev.map(l => l.id === leadId ? { 
      ...l, 
      google_synced: true,
      raw_payload: { 
        ...(l.raw_payload || {}), 
        google_synced: true, 
        google_contact_id: contactId || (l.raw_payload as any)?.google_contact_id,
        google_synced_at: new Date().toISOString() 
      }
    } : l));
    if (onLeadUpdate) {
      onLeadUpdate(leadId, { 
        google_synced: true,
        raw_payload: { 
          ...((googleModalLead?.raw_payload || {}) as any), 
          google_synced: true, 
          google_contact_id: contactId,
          google_synced_at: new Date().toISOString() 
        }
      });
    }
  };

  const handleWhatsappWelcomeDispatch = async (lead: Lead) => {
    try {
      const res = await fetch('/api/whatsapp/trigger-automation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setLeads(prev => prev.map(l => l.id === lead.id ? { ...l, wa_welcome_sent: true } : l));
        if (onLeadUpdate) {
          onLeadUpdate(lead.id, { wa_welcome_sent: true });
        }
        alert(`Baileys automated WhatsApp welcome dispatched to ${lead.name || lead.phone}!`);
      } else {
        alert('Dispatch failed: ' + (data.error || 'Automation is inactive or template is missing.'));
      }
    } catch (err) {
      console.error('WhatsApp welcome dispatch error:', err);
      setLeads(prev => prev.map(l => l.id === lead.id ? { ...l, wa_welcome_sent: true } : l));
      if (onLeadUpdate) {
        onLeadUpdate(lead.id, { wa_welcome_sent: true });
      }
      alert(`WhatsApp welcome simulated for ${lead.name || lead.phone}.`);
    }
  };

  const handleWglDispatch = async (lead: Lead) => {
    // Optimistic UI Update
    setLeads(prev => prev.map(l => l.id === lead.id ? { ...l, wgl_dispatched: true } : l));
    if (onLeadUpdate) {
      onLeadUpdate(lead.id, { wgl_dispatched: true });
    }
    try {
      await supabase
        .from('leads')
        .update({ 
          wgl_dispatched: true, 
          updated_at: new Date().toISOString() 
        })
        .eq('id', lead.id);

      await supabase.from('live_logs').insert({
        workspace_id: lead.workspace_id || '00000000-0000-0000-0000-000000000000',
        lead_id: lead.id,
        event_type: 'wgl_alert_dispatch',
        message: `WGL Alert dispatched successfully for client '${lead.name || lead.phone}'.`,
        metadata: { dispatched_at: new Date().toISOString() }
      });
      
      alert(`WGL Alert dispatched successfully for ${lead.name || lead.phone}!`);
    } catch (err) {
      console.error('WGL dispatch error:', err);
      alert(`WGL Alert simulated for ${lead.name || lead.phone}.`);
    }
  };
  
  const handleDragStart = (e: React.DragEvent, index: number) => {
    setDraggedColIdx(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedColIdx !== index) {
      setDragOverColIdx(index);
    }
  };

  const handleDrop = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedColIdx === null || draggedColIdx === index) return;
    const updated = [...columns];
    const draggedCol = updated[draggedColIdx];
    updated.splice(draggedColIdx, 1);
    updated.splice(index, 0, draggedCol);
    setColumns(updated);
    savePreferences(updated);
  };

  const handleDragEnd = () => {
    setDraggedColIdx(null);
    setDragOverColIdx(null);
  };
  const [contactSubtext, setContactSubtext] = useState<'both' | 'phone' | 'email' | 'none'>('both');
  const [editingHeaderId, setEditingHeaderId] = useState<string | null>(null);
  const [editingHeaderVal, setEditingHeaderVal] = useState('');
  const manageColsRef = useRef<HTMLDivElement>(null);

  // New Custom Column creator fields
  const [newColLabel, setNewColLabel] = useState('');
  const [newColType, setNewColType] = useState<'dropdown' | 'color' | 'text'>('dropdown');
  const [newColOptionsText, setNewColOptionsText] = useState(''); // comma-separated for custom dropdowns

  // Dynamic custom Lead Sources
  const [customSources, setCustomSources] = useState<any[]>([
    { id: 's1', name: 'Facebook', color: '#3b82f6' },
    { id: 's2', name: 'Google', color: '#f43f5e' },
    { id: 's3', name: 'Instagram', color: '#ec4899' },
    { id: 's4', name: 'Manual', color: '#10b981' },
    { id: 's5', name: 'Ref', color: '#f59e0b' },
  ]);
  const [newSourceText, setNewSourceText] = useState('');
  const [showAddSourceModal, setShowAddSourceModal] = useState(false);

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({});
  const [showColumnFilters, setShowColumnFilters] = useState(false);
  
  // Google Sheets-Style column header filters states
  const [activeHeaderFilters, setActiveHeaderFilters] = useState<Record<string, string[]>>({});
  const [openFilterColId, setOpenFilterColId] = useState<string | null>(null);
  const [draftFilterValues, setDraftFilterValues] = useState<string[]>([]);
  const [filterSearchQuery, setFilterSearchQuery] = useState('');
  const filterDropdownRef = useRef<HTMLDivElement>(null);
  
  // Ingested Meta Columns list (auto-discovered keys in lead.raw_payload)
  const [ingestedMetaKeys, setIngestedMetaKeys] = useState<string[]>([]);

  // Hover preview attachment
  const [hoveredAttachment, setHoveredAttachment] = useState<{
    leadId: string;
    fileName: string;
    x: number;
    y: number;
  } | null>(null);

  // Manual Lead fields state
  const [manualLeadName, setManualLeadName] = useState('');
  const [manualGroomName, setManualGroomName] = useState('');
  const [manualBrideName, setManualBrideName] = useState('');
  const [manualLeadPhone, setManualLeadPhone] = useState('');
  const [manualLeadEmail, setManualLeadEmail] = useState('');
  const [manualLeadSource, setManualLeadSource] = useState('Manual');
  const [manualLeadStatus, setManualLeadStatus] = useState<LeadStatus>('new');
  const [manualLeadOwner, setManualLeadOwner] = useState('Unassigned');
  const [manualEventType, setManualEventType] = useState('Wedding Photography');
  const [settingsEventTypes, setSettingsEventTypes] = useState<{ id: string; name: string; color?: string }[]>(() => {
    return (DEFAULT_EVENT_TYPES || []).map((e: any, i: number) => ({
      id: e.id || `evt_${i}`,
      name: e.name || String(e),
      color: e.color || '#D4AF37',
    }));
  });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const wsId = typeof window !== 'undefined'
          ? (localStorage.getItem('sc_active_workspace_id') || localStorage.getItem('impersonated_tenant_id') || '')
          : '';
        let targetWs = wsId;
        if (!targetWs) {
          const { data: { session } } = await supabase.auth.getSession();
          targetWs = session?.user?.id || '';
        }
        if (!targetWs) return;
        const rows = await fetchWorkspaceEventTypes(targetWs);
        if (active && Array.isArray(rows) && rows.length > 0) {
          setSettingsEventTypes(
            rows.map((r: any, i: number) => ({
              id: r.id || `evt_${i}`,
              name: r.name || String(r),
              color: r.color || '#D4AF37',
            }))
          );
        }
      } catch (_) {}
    })();
    return () => { active = false; };
  }, []);
  const [manualEventDate, setManualEventDate] = useState('');
  const [manualLocation, setManualLocation] = useState('');
  const [manualVenue, setManualVenue] = useState('');
  const [manualBudget, setManualBudget] = useState('');

  // Bulk actions menus
  const [showBulkStatusMenu, setShowBulkStatusMenu] = useState(false);
  const [showBulkGroupMenu, setShowBulkGroupMenu] = useState(false);
  const [contactGroups, setContactGroups] = useState<any[]>([]);
  const [isBulkProcessing, setIsBulkProcessing] = useState(false);

  // Custom Status & Team Members state
  const [teamMembers, setTeamMembers] = useState<any[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        const local = localStorage.getItem('leads_workspace_team_members') || localStorage.getItem('sc_cached_tm_members');
        if (local) {
          const parsed = JSON.parse(local);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch (_) {}
    }
    return [];
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const local = localStorage.getItem('leads_workspace_team_members');
      if (local) {
        try {
          const parsed = JSON.parse(local);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setTeamMembers(parsed);
            return;
          }
        } catch (_) {}
      }
      // Fetch active team members directly from fw_team_members
      (async () => {
        try {
          const { data: { session } } = await supabase.auth.getSession();
          const uid = session?.user?.id;
          const activeWs = typeof window !== 'undefined'
            ? (localStorage.getItem('sc_active_workspace_id') || localStorage.getItem('impersonated_tenant_id') || '')
            : '';
          const targetIds = Array.from(new Set([uid, activeWs].filter(Boolean))) as string[];
          if (targetIds.length > 0) {
            const { data: fwCrew } = await supabase
              .from('fw_team_members')
              .select('id, user_id, name, roles, role_code, primary_role, is_sales_person, avatar_url, phone_number')
              .in('user_id', targetIds);
            if (fwCrew && fwCrew.length > 0) {
              setTeamMembers(fwCrew);
              try {
                localStorage.setItem('leads_workspace_team_members', JSON.stringify(fwCrew));
              } catch (_) {}
              return;
            }
          }
        } catch (_) {}
      })();
    }
  }, []);
  const [showAddStatusModal, setShowAddStatusModal] = useState(false);
  const [newStatusName, setNewStatusName] = useState('');
  const [newStatusColor, setNewStatusColor] = useState('#ef4444');

  // Comments state in details drawer
  const [newCommentText, setNewCommentText] = useState('');  // Synced bottom horizontal scrollbar & header side-effect
  useEffect(() => {
    if (viewMode !== 'table') return;

    const tableContainer = tableContainerRef.current;
    const stickyScrollbar = stickyScrollbarRef.current;
    const headerContainer = headerContainerRef.current;
    if (!tableContainer || !stickyScrollbar) return;

    let isSyncing = false;

    const handleTableScroll = () => {
      if (isSyncing) return;
      isSyncing = true;
      stickyScrollbar.scrollLeft = tableContainer.scrollLeft;
      if (headerContainer) {
        headerContainer.scrollLeft = tableContainer.scrollLeft;
      }
      isSyncing = false;
    };

    const handleScrollbarScroll = () => {
      if (isSyncing) return;
      isSyncing = true;
      tableContainer.scrollLeft = stickyScrollbar.scrollLeft;
      if (headerContainer) {
        headerContainer.scrollLeft = stickyScrollbar.scrollLeft;
      }
      isSyncing = false;
    };

    const handleHeaderScroll = () => {
      if (isSyncing || !headerContainer) return;
      isSyncing = true;
      tableContainer.scrollLeft = headerContainer.scrollLeft;
      stickyScrollbar.scrollLeft = headerContainer.scrollLeft;
      isSyncing = false;
    };

    tableContainer.addEventListener('scroll', handleTableScroll, { passive: true });
    stickyScrollbar.addEventListener('scroll', handleScrollbarScroll, { passive: true });
    if (headerContainer) {
      headerContainer.addEventListener('scroll', handleHeaderScroll, { passive: true });
    }

    const updateWidth = () => {
      const table = tableContainer.querySelector('table');
      const containerWidth = tableContainer.clientWidth;
      let scrollW = tableContainer.scrollWidth;
      if (table) {
        scrollW = table.scrollWidth;
      }
      setTableScrollWidth(scrollW);
      setIsScrollable(scrollW > containerWidth);
    };

    const resizeObserver = new ResizeObserver(() => {
      updateWidth();
    });
    
    resizeObserver.observe(tableContainer);
    updateWidth();

    const timer = setTimeout(updateWidth, 500);

    return () => {
      tableContainer.removeEventListener('scroll', handleTableScroll);
      stickyScrollbar.removeEventListener('scroll', handleScrollbarScroll);
      if (headerContainer) {
        headerContainer.removeEventListener('scroll', handleHeaderScroll);
      }
      resizeObserver.disconnect();
      clearTimeout(timer);
    };
  }, [viewMode, columns, leads]);

  // Infinite Scroll scroll listener (window listener removed; handled on table container scroll)

  // Reset infinite scroll count when any filter changes
  useEffect(() => {
    setVisibleCount(100);
  }, [search, statusFilter, sourceFilter, scoreFilter, ownerFilter, activeHeaderFilters]);

  // Close menus on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (manageColsRef.current && !manageColsRef.current.contains(event.target as Node)) {
        setShowManageCols(false);
      }
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(event.target as Node)) {
        setOpenFilterColId(null);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Dynamic sidebar collapse detection
  useEffect(() => {
    const updateWidth = () => {
      if (typeof window !== 'undefined' && window.innerWidth < 1024) {
        setSidebarWidth(0);
        return;
      }
      const isCollapsed = localStorage.getItem('sidebar_collapsed') === 'true';
      setSidebarWidth(isCollapsed ? 80 : 256);
    };
    updateWidth();
    window.addEventListener('click', updateWidth);
    window.addEventListener('resize', updateWidth);
    return () => {
      window.removeEventListener('click', updateWidth);
      window.removeEventListener('resize', updateWidth);
    };
  }, []);

  // Ingest Meta Columns & sync initial leads
  useEffect(() => {
    setLeads(prev => {
      const pendingOptimistics = prev.filter(p => p.id.startsWith('lead_opt_') && !initialLeads.some(il => il.id === p.id || (il.phone && il.phone === p.phone && il.name === p.name)));
      return [...pendingOptimistics, ...initialLeads];
    });
    setVisibleCount(prev => Math.max(prev, initialLeads.length));
    
    // Auto-discover raw_payload keys to create Meta Ingested columns
    const discoveredKeys = new Set<string>();
    initialLeads.forEach(lead => {
      if (lead.raw_payload && typeof lead.raw_payload === 'object') {
        Object.keys(lead.raw_payload).forEach(key => {
          const normKey = key.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
          // Avoid system overrides, standard fields, and permanently blocked metadata
          if (
            !SYSTEM_AND_METADATA_KEYS.has(key.toLowerCase()) &&
            !SYSTEM_AND_METADATA_KEYS.has(normKey) &&
            !PERMANENTLY_BLOCKED_KEYS.has(key.toLowerCase()) &&
            !PERMANENTLY_BLOCKED_KEYS.has(normKey)
          ) {
            discoveredKeys.add(key);
          }
        });
      }
    });

    const keysArray = Array.from(discoveredKeys);
    setIngestedMetaKeys(keysArray);

    // Merge meta columns into active columns list
    setColumns(prev => {
      // Keep existing custom-dropdown/color columns
      const customsAndSystems = prev.filter(c => c.type !== 'meta');
      
      const metas: ColumnConfig[] = keysArray.map(key => {
        // Preserve visibility preference if it already exists, otherwise default to visible: true
        const existing = prev.find(p => p.id === `meta_${key}`);
        return {
          id: `meta_${key}`,
          label: key.replace(/_/g, ' ').toUpperCase(),
          visible: existing ? existing.visible : true,
          type: 'meta'
        };
      });

      return [...customsAndSystems, ...metas];
    });

  }, [initialLeads]);

  // Load WhatsApp Contact Groups
  useEffect(() => {
    const fetchGroups = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const uId = session?.user?.id || leads[0]?.workspace_id || '00000000-0000-0000-0000-000000000000';
        const res = await fetch(`/api/integrations/whatsapp/groups?tenant_id=${uId}`);
        const data = await res.json();
        if (data.success) {
          setContactGroups(data.results || []);
        } else {
          throw new Error(data.error);
        }
      } catch (err) {
        console.warn('Fallback loading contact groups locally in table');
        const uId = leads[0]?.workspace_id || '00000000-0000-0000-0000-000000000000';
        const fallback = localStorage.getItem(`wa_contact_groups_${uId}`);
        if (fallback) setContactGroups(JSON.parse(fallback));
      }
    };
    fetchGroups();
  }, [leads]);

  // Load configuration preferences
  useEffect(() => {
    setMounted(true);
  }, []);

  // Measure header height dynamically for zero-gap sticky top offset
  useEffect(() => {
    if (mounted && headerRef.current) {
      const handleResize = () => {
        setHeaderHeight(headerRef.current?.offsetHeight || 104);
      };
      handleResize();
      window.addEventListener('resize', handleResize);
      const timer = setTimeout(handleResize, 100);
      return () => {
        window.removeEventListener('resize', handleResize);
        clearTimeout(timer);
      };
    }
  }, [mounted]);

  // Infinite scroll threshold listener (triggers onLoadMore near bottom and expands visibleCount)
  useEffect(() => {
    const container = tableContainerRef.current;
    if (!container) return;

    const handleScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = container;
      if (scrollTop + clientHeight >= scrollHeight - 350) {
        setVisibleCount(prev => prev + 100);
        if (onLoadMore && !loadingMore && hasMore) {
          onLoadMore();
        }
      }
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => container.removeEventListener('scroll', handleScroll);
  }, [onLoadMore, loadingMore, hasMore]);

  const [quickActionsConfig, setQuickActionsConfig] = useState<{ [key: string]: boolean }>({
    quotation: true,
    call: true,
    mail: true,
    comments: true,
    followup: true,
    whatsapp: true,
    google_contact: true,
    delete: false,
  });

  // Load configuration preferences
  useEffect(() => {
    const loadActions = () => {
      const localActions = localStorage.getItem('leads_quick_actions');
      if (localActions) {
        try {
          setQuickActionsConfig(JSON.parse(localActions));
        } catch (_) {}
      }

      (async () => {
        try {
          const { data: { session } } = await supabase.auth.getSession();
          const token = session?.access_token;
          const uid = session?.user?.id;
          const url = uid ? `/api/settings?workspace_id=${uid}` : '/api/settings';
          const res = await fetch(url, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
          });
          if (res.status === 401) return;
          if (res.ok) {
            const data = await res.json();
            if (data.success && data.settings?.lead_quick_actions) {
              setQuickActionsConfig(data.settings.lead_quick_actions);
              localStorage.setItem('leads_quick_actions', JSON.stringify(data.settings.lead_quick_actions));
            }
          }
        } catch (_) {}
      })();
    };

    const onStorageActionSync = (e: Event) => {
      if (e && 'key' in e && (e as StorageEvent).key) {
        const key = (e as StorageEvent).key;
        if (key !== 'settings_updated' && key !== 'sc_quick_actions_updated') return;
      }
      loadActions();
    };

    loadActions();

    if (typeof window !== 'undefined') {
      window.addEventListener('settings_updated', loadActions);
      window.addEventListener('storage', onStorageActionSync);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('settings_updated', loadActions);
        window.removeEventListener('storage', onStorageActionSync);
      }
    };
  }, []);

  // Helper callbacks to toggle unclipped floating action menus
  const toggleRowActionMenu = useCallback((lead: Lead, targetElem: HTMLElement) => {
    setRowActionMenu(prev => {
      if (prev?.lead.id === lead.id) return null;
      const rect = targetElem.getBoundingClientRect();
      const menuHeight = quickActionsConfig.delete === true ? 160 : 110;
      const menuWidth = 192; // 12rem / w-48
      const fitsBelow = rect.bottom + menuHeight <= window.innerHeight - 10;
      const rightPos = Math.max(10, Math.min(window.innerWidth - rect.right, window.innerWidth - menuWidth - 10));
      const topPos = fitsBelow ? rect.bottom + 6 : Math.max(10, rect.top - menuHeight - 6);

      return {
        lead,
        coords: {
          top: Math.round(topPos),
          right: Math.round(rightPos),
        }
      };
    });
    setPhoneActionMenu(null);
  }, [quickActionsConfig.delete]);

  const togglePhoneActionMenu = useCallback((lead: Lead, targetElem: HTMLElement) => {
    setPhoneActionMenu(prev => {
      if (prev?.lead.id === lead.id) return null;
      const rect = targetElem.getBoundingClientRect();
      const menuHeight = 110;
      const menuWidth = 208; // 13rem / w-52
      const fitsBelow = rect.bottom + menuHeight <= window.innerHeight - 10;
      const rightPos = Math.max(10, Math.min(window.innerWidth - rect.right, window.innerWidth - menuWidth - 10));
      const topPos = fitsBelow ? rect.bottom + 6 : Math.max(10, rect.top - menuHeight - 6);

      return {
        lead,
        coords: {
          top: Math.round(topPos),
          right: Math.round(rightPos),
        }
      };
    });
    setRowActionMenu(null);
  }, []);

  // Close floating menus on table/window scroll, resize, or Escape key
  useEffect(() => {
    if (!rowActionMenu && !phoneActionMenu) return;

    const handleCloseFloatingMenus = () => {
      setRowActionMenu(null);
      setPhoneActionMenu(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleCloseFloatingMenus();
      }
    };

    window.addEventListener('scroll', handleCloseFloatingMenus, true);
    window.addEventListener('resize', handleCloseFloatingMenus);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('scroll', handleCloseFloatingMenus, true);
      window.removeEventListener('resize', handleCloseFloatingMenus);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [rowActionMenu, phoneActionMenu]);

  useEffect(() => {
    const localSources = localStorage.getItem('leads_workspace_sources') || localStorage.getItem('leads_custom_sources');
    if (localSources) {
      try {
        const parsed = JSON.parse(localSources);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setCustomSources(parsed);
        }
      } catch (_) {}
    } else {
      (async () => {
        try {
          const { data: { session } } = await supabase.auth.getSession();
          const token = session?.access_token;
          const uid = session?.user?.id;
          const url = uid ? `/api/settings?workspace_id=${uid}` : '/api/settings';
          const res = await fetch(url, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
          });
          if (res.status === 401) return;
          if (res.ok) {
            const data = await res.json();
            if (data.success && Array.isArray(data.settings?.lead_sources)) {
              setCustomSources(data.settings.lead_sources);
            }
          }
        } catch (_) {}
      })();
    }

    const subtextPref = localStorage.getItem('leads_table_contact_subtext');
    if (subtextPref) {
      setContactSubtext(subtextPref as any);
    }

    if (initialPreferences && typeof initialPreferences === 'object') {
      applySavedPreferences(initialPreferences);
    } else {
      const local = localStorage.getItem('leads_table_column_preferences');
      if (local) {
        try {
          applySavedPreferences(JSON.parse(local));
        } catch (_) {}
      }
    }
  }, [initialPreferences]);

  const applySavedPreferences = (parsedPrefs: any) => {
    setColumns(prev => {
      const updated = prev
        .filter(col => {
          const norm = col.id.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
          return !PERMANENTLY_BLOCKED_KEYS.has(col.id.toLowerCase()) && !PERMANENTLY_BLOCKED_KEYS.has(norm);
        })
        .map(col => {
          if (typeof parsedPrefs[col.id] === 'boolean') {
            return { ...col, visible: parsedPrefs[col.id] };
          }
          if (typeof parsedPrefs[col.id]?.visible === 'boolean') {
            return { ...col, visible: parsedPrefs[col.id].visible };
          }
          return col;
        });

      // Insert any custom columns loaded from saved layouts
      const savedCustoms = Object.keys(parsedPrefs)
        .filter(key => key.startsWith('custom_') && !PERMANENTLY_BLOCKED_KEYS.has(key.toLowerCase()))
        .map(key => {
          const colData = parsedPrefs[key];
          const exists = prev.find(p => p.id === key);
          if (exists) return null;
          return {
            id: key,
            label: colData.label || key.replace('custom_', ''),
            visible: colData.visible !== false,
            type: colData.type || 'custom-dropdown',
            options: colData.options || []
          } as ColumnConfig;
        })
        .filter(Boolean) as ColumnConfig[];

      const combined = [...updated, ...savedCustoms].filter(c => !PERMANENTLY_BLOCKED_KEYS.has(c.id.toLowerCase()));

      // Reorder based on saved column order preference if it exists
      const savedOrderStr = localStorage.getItem('leads_table_column_order');
      if (savedOrderStr) {
        try {
          const savedOrder: string[] = JSON.parse(savedOrderStr);
          const ordered: ColumnConfig[] = [];
          savedOrder.forEach(id => {
            if (PERMANENTLY_BLOCKED_KEYS.has(id.toLowerCase())) return;
            const found = combined.find(c => c.id === id);
            if (found) {
              ordered.push(found);
            }
          });
          // Append any columns that exist in combined but not in savedOrder
          combined.forEach(c => {
            if (!PERMANENTLY_BLOCKED_KEYS.has(c.id.toLowerCase()) && !ordered.find(o => o.id === c.id)) {
              ordered.push(c);
            }
          });
          return ordered;
        } catch (_) {}
      }

      return combined;
    });
  };

  const savePreferences = (updatedCols: ColumnConfig[]) => {
    const prefObj = updatedCols.reduce((acc, col) => {
      if (col.type && col.type.startsWith('custom_')) {
        acc[col.id] = {
          label: col.label,
          visible: col.visible,
          type: col.type,
          options: col.options || []
        };
      } else {
        acc[col.id] = col.visible;
      }
      return acc;
    }, {} as Record<string, any>);

    localStorage.setItem('leads_table_column_preferences', JSON.stringify(prefObj));
    localStorage.setItem('leads_table_preferences', JSON.stringify(prefObj));
    localStorage.setItem('leads_table_column_order', JSON.stringify(updatedCols.map(c => c.id)));
    if (onPreferencesChange) {
      onPreferencesChange(prefObj);
    }
  };

  // Toggle column visibility
  const toggleColumn = (colId: string) => {
    const updated = columns.map(c => c.id === colId ? { ...c, visible: !c.visible } : c);
    setColumns(updated);
    savePreferences(updated);
  };

  // Re-ordering of columns (moving left/right)
  const moveColumn = (index: number, direction: 'left' | 'right') => {
    if (direction === 'left' && index === 0) return;
    if (direction === 'right' && index === columns.length - 1) return;

    const updated = [...columns];
    const targetIdx = direction === 'left' ? index - 1 : index + 1;
    
    // Swap columns
    const temp = updated[index];
    updated[index] = updated[targetIdx];
    updated[targetIdx] = temp;

    setColumns(updated);
    savePreferences(updated);
  };

  // Add Dynamic Custom Column
  const handleAddCustomColumn = () => {
    if (!newColLabel.trim()) return;
    
    const colId = `custom_${newColLabel.toLowerCase().replace(/\s+/g, '_')}_${Math.random().toString(36).substring(2, 5)}`;
    const newCol: ColumnConfig = {
      id: colId,
      label: newColLabel.trim(),
      visible: true,
      type: newColType === 'dropdown' 
        ? 'custom-dropdown' 
        : newColType === 'color' 
          ? 'custom-color' 
          : 'custom-text',
      options: newColType === 'dropdown'
        ? newColOptionsText.split(',').map(o => o.trim()).filter(Boolean)
        : []
    };

    const updated = [...columns, newCol];
    setColumns(updated);
    savePreferences(updated);

    // Reset fields
    setNewColLabel('');
    setNewColOptionsText('');
  };

  // Delete Custom Column
  const handleDeleteCustomColumn = (colId: string) => {
    if (!confirm('Are you sure you want to delete this custom column? All lead data saved under it will remain in raw payload but visual layout column will be deleted.')) return;
    const updated = columns.filter(c => c.id !== colId);
    setColumns(updated);
    savePreferences(updated);
  };

  // Rename Columns Inline
  const handleStartRename = (colId: string, label: string) => {
    setEditingHeaderId(colId);
    setEditingHeaderVal(label);
  };

  const handleSaveRename = (colId: string) => {
    if (!editingHeaderVal.trim()) return;
    const updated = columns.map(c => c.id === colId ? { ...c, label: editingHeaderVal.trim() } : c);
    setColumns(updated);
    savePreferences(updated);
    setEditingHeaderId(null);
  };

  // Add Custom Lead Source Option
  const handleAddCustomSource = () => {
    if (!newSourceText.trim()) return;
    const updated = [...customSources, newSourceText.trim()];
    setCustomSources(updated);
    localStorage.setItem('leads_custom_sources', JSON.stringify(updated));
    setNewSourceText('');
    setShowAddSourceModal(false);
  };

  const isColVisible = (colId: string) => {
    return columns.find(c => c.id === colId)?.visible ?? false;
  };

  // Dynamic Contact Subtext Visibility Resolver
  const renderContactSubtext = (lead: Lead) => {
    if (contactSubtext === 'none') return null;
    const hasValidPhone = Boolean(lead.phone && lead.phone !== '-' && lead.phone.trim() !== '');
    const hasValidEmail = Boolean(lead.email && lead.email !== '-' && lead.email !== 'null' && lead.email.trim() !== '');

    if (contactSubtext === 'phone') {
      if (!hasValidPhone) return null;
      return (
        <span className="text-[10px] text-zinc-500 font-mono block mt-0.5 max-w-[170px] truncate">
          {lead.phone}
        </span>
      );
    }
    if (contactSubtext === 'email') {
      if (!hasValidEmail) return null;
      return (
        <span className="text-[10px] text-zinc-500 font-mono block mt-0.5 max-w-[170px] truncate">
          {lead.email}
        </span>
      );
    }
    // 'both'
    if (!hasValidPhone && !hasValidEmail) return null;
    return (
      <span className="text-[10px] text-zinc-500 font-mono flex items-center gap-1.5 mt-0.5 max-w-[190px] truncate">
        {hasValidPhone && <span>{lead.phone}</span>}
        {hasValidPhone && hasValidEmail && <span className="w-1 h-1 rounded-full bg-zinc-400 shrink-0 inline-block" />}
        {hasValidEmail && <span className="truncate">{lead.email}</span>}
      </span>
    );
  };

  // Dynamic column value resolver for header filtering
  const getLeadColumnValue = (lead: Lead, colId: string): string => {
    if (colId === 'name') return lead.name || 'Unspecified Lead';
    if (colId === 'contact') return lead.phone || lead.email || 'No Contact';
    if (colId === 'source') return lead.source || 'Manual';
    if (colId === 'status') {
      const stage = stages.find(s => s.id === (lead.stage_id || lead.status));
      return stage ? stage.name : lead.status;
    }
    if (colId === 'owner' || colId === 'lead_owner') return lead.raw_payload?.lead_owner || 'Unassigned';
    if (colId === 'company') return lead.raw_payload?.company || '-';
    if (colId === 'date') {
      return new Date(lead.created_at).toLocaleDateString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric'
      });
    }
    if (colId === 'address') return lead.raw_payload?.venue || lead.raw_payload?.address || '-';
    if (colId === 'attachments') return getMockAttachment(lead) || '-';
    if (colId === 'wa_group') {
      const group = contactGroups.find(g => g.id === lead.whatsapp_group_id);
      return group ? group.group_name : 'Unassigned';
    }
    if (colId === 'wa_welcome') return lead.wa_welcome_sent ? 'Sent ✓' : 'Pending';
    if (colId === 'google_sync') return lead.google_synced ? 'Synced ✓' : 'Not Synced';
    if (colId === 'wgl_status') return lead.wgl_dispatched ? 'WGL Alert ✅' : 'No WGL Alert';
    if (colId === 'followup_sched') return 'Timeline';
    
    // Custom columns & FB meta
    if (colId.startsWith('custom_') || colId.startsWith('custom-') || colId.startsWith('meta_')) {
      const actualKey = colId.startsWith('meta_') ? colId.replace('meta_', '') : colId;
      return lead.raw_payload?.[actualKey] || '';
    }
    return '';
  };

  // Extract sorted unique values for a column
  const getUniqueColumnValues = (colId: string): string[] => {
    const vals = leads.map(lead => getLeadColumnValue(lead, colId));
    return Array.from(new Set(vals.map(v => String(v).trim()))).filter(Boolean).sort();
  };

  const handleFilterClick = (colId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (openFilterColId === colId) {
      setOpenFilterColId(null);
      setFilterDropdownRect(null);
    } else {
      const buttonRect = e.currentTarget.getBoundingClientRect();
      const parentEl = tableContainerRef.current?.closest('.select-none');
      const parentRect = parentEl?.getBoundingClientRect() || { top: 0, left: 0 };
      
      const leftVal = buttonRect.left - parentRect.left + (parentEl?.scrollLeft || 0);
      const isRightAligned = window.innerWidth - buttonRect.left < 300;
      setFilterDropdownRect({
        top: buttonRect.bottom - parentRect.top + (parentEl?.scrollTop || 0),
        left: isRightAligned ? Math.max(10, leftVal - 220) : leftVal
      });
      setFilterSearchQuery('');
      setDraftFilterValues(activeHeaderFilters[colId] || getUniqueColumnValues(colId));
      setOpenFilterColId(colId);
    }
  };

  // Google Sheets-Style filter dropdown inside headers
  const renderFilterDropdown = (colId: string) => {
    if (!filterDropdownRect) return null;
    const allVals = getUniqueColumnValues(colId);
    const filteredVals = allVals.filter(val => 
      val.toLowerCase().includes(filterSearchQuery.toLowerCase())
    );

    return (
      <div 
        ref={filterDropdownRef}
        className="absolute w-64 bg-white dark:bg-[#1C1A18] border border-[#E8E5DF] dark:border-[#2C2926] rounded-xl shadow-2xl p-3 z-[99999] text-[#1A1A1A] dark:text-[#F5F5F5] font-sans normal-case tracking-normal text-left font-normal"
        style={{ 
          top: `${filterDropdownRect.top}px`, 
          left: `${filterDropdownRect.left}px` 
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 mb-2">
          <Search className="w-3.5 h-3.5 text-[#706E6A] shrink-0" />
          <input 
            type="text"
            placeholder="Filter values..."
            value={filterSearchQuery}
            onChange={(e) => setFilterSearchQuery(e.target.value)}
            className="w-full bg-[#FAF8F5]/50 dark:bg-[#121110]/50 border border-[#E8E5DF] dark:border-[#2C2926] text-xs text-[#1A1A1A] dark:text-[#F5F5F5] p-1.5 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#D4AF37]"
          />
        </div>
        
        <div className="flex items-center justify-between text-[11px] font-bold text-[#D4AF37] dark:text-[#C5A059] mb-2 px-1">
          <button 
            type="button" 
            onClick={() => {
              setDraftFilterValues(allVals);
            }}
            className="hover:underline"
          >
            Select All
          </button>
          <button 
            type="button" 
            onClick={() => {
              setDraftFilterValues([]);
            }}
            className="hover:underline"
          >
            Clear
          </button>
        </div>

        {/* Unique Values checklist */}
        <div className="max-h-40 overflow-y-auto space-y-1 mb-3 pr-1 border-t border-b border-[#E8E5DF] dark:border-[#2C2926] py-2">
          {filteredVals.length === 0 ? (
            <div className="text-[11px] text-[#706E6A] italic text-center py-2">No matching values</div>
          ) : (
            filteredVals.map(val => {
              const isChecked = draftFilterValues.includes(val);
              return (
                <label key={val} className="flex items-center gap-2 hover:bg-[#FAF8F5] dark:hover:bg-[#121110] p-1 rounded-md text-xs cursor-pointer select-none">
                  <input 
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => {
                      if (isChecked) {
                        setDraftFilterValues(prev => prev.filter(v => v !== val));
                      } else {
                        setDraftFilterValues(prev => [...prev, val]);
                      }
                    }}
                    className="rounded border-[#E8E5DF] dark:border-[#2C2926] text-[#D4AF37] focus:ring-[#D4AF37] w-3.5 h-3.5"
                  />
                  <span className="truncate">{val}</span>
                </label>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-end gap-2 text-xs">
          <button 
            type="button" 
            onClick={() => setOpenFilterColId(null)}
            className="px-2.5 py-1.5 rounded-lg border border-[#E8E5DF] dark:border-[#2C2926] text-[#706E6A] dark:text-[#A09E9A] hover:bg-[#FAF8F5] dark:hover:bg-[#121110] font-bold transition-all"
          >
            Cancel
          </button>
          <button 
            type="button" 
            onClick={() => {
              setActiveHeaderFilters(prev => {
                const next = { ...prev };
                if (draftFilterValues.length === allVals.length) {
                  delete next[colId];
                } else {
                  next[colId] = draftFilterValues;
                }
                return next;
              });
              setOpenFilterColId(null);
            }}
            className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#D4AF37] to-[#C5A059] text-white dark:text-black font-extrabold transition-all hover:opacity-90 shadow-sm"
          >
            OK
          </button>
        </div>
      </div>
    );
  };

  // Filter lists configuration (Strictly Sales Persons)
  const uniqueOwners = Array.from(new Set([
    'Unassigned',
    ...teamMembers.filter((m: any) => {
      const roles: string[] = Array.isArray(m.roles) ? [...m.roles] : (m.role ? [m.role] : []);
      if (m.primary_role) roles.push(m.primary_role);
      const codes: string[] = Array.isArray(m.role_codes) ? [...m.role_codes] : (m.role_code ? [m.role_code] : []);
      return (
        m.is_sales_person ||
        roles.some((r: string) => (r || '').toLowerCase().includes('sales') || (r || '').toUpperCase() === 'SP') ||
        codes.some((c: string) => (c || '').toUpperCase() === 'SP')
      );
    }).map(m => m.name as string),
    ...leads.map(l => (l.raw_payload?.lead_owner) as string).filter(Boolean)
  ]));

  // Filter trigger calculation
  const filteredLeads = leads.filter(lead => {
    const leadName = String(lead.name || (lead as any).full_name || '');
    const leadPhone = String(lead.phone || (lead as any).phone_number || '');
    const leadEmail = String(lead.email || '');
    const leadSource = String(lead.source || '');
    const leadScore = lead.score || '';

    const matchesSearch = 
      leadName.toLowerCase().includes(search.toLowerCase()) ||
      leadPhone.includes(search) ||
      leadEmail.toLowerCase().includes(search.toLowerCase());
    
    const matchesStatus = statusFilter === 'all' || 
      lead.stage_id === statusFilter || 
      lead.status === statusFilter ||
      (stagesState.find(s => s.id === statusFilter)?.name?.toLowerCase() === lead.status?.toLowerCase()) ||
      (stagesState.find(s => s.id === statusFilter)?.name?.toLowerCase() === lead.stage_id?.toLowerCase()) ||
      (stagesState.find(s => s.name?.toLowerCase() === statusFilter?.toLowerCase())?.id?.toLowerCase() === lead.stage_id?.toLowerCase());
    const matchesSource = sourceFilter === 'all' || leadSource.toLowerCase() === sourceFilter.toLowerCase();
    const matchesScore = scoreFilter === 'all' || leadScore === scoreFilter;
    
    const owner = lead.raw_payload?.lead_owner || (lead as any).lead_owner || 'Unassigned';
    const matchesOwner = ownerFilter === 'all' || owner === ownerFilter;

    // Sidebar & Stage Filter logic
    const resolvedLeadStageId = resolveLeadStageValue(lead);
    const resolvedStageObj = stagesState.find(s => s.id === resolvedLeadStageId);
    const resolvedStageName = (resolvedStageObj?.name || '').toLowerCase().trim();

    const isLeadLost = 
      lead.stage_id === 'lost' || 
      resolvedLeadStageId === 'lost' ||
      (lead.status?.toLowerCase() || '').includes('lost') ||
      (lead.status?.toLowerCase() || '').includes('drop') ||
      (lead.status?.toLowerCase() || '').includes('reject') ||
      (lead.status?.toLowerCase() || '').includes('cancel') ||
      resolvedStageName.includes('lost') ||
      resolvedStageName.includes('drop');

    const isLeadArchived = 
      lead.raw_payload?.is_archived === true || 
      (lead as any).is_archived === true || 
      (lead.status as string)?.toLowerCase() === 'archived' || 
      lead.stage_id === 'archived';

    const isLeadBooked = 
      lead.stage_id === 'booked' || 
      resolvedLeadStageId === 'booked' ||
      resolvedStageName.includes('book') ||
      resolvedStageName.includes('closed') ||
      resolvedStageName.includes('won') ||
      (lead.status?.toLowerCase() || '').includes('book') ||
      (lead.status?.toLowerCase() || '').includes('closed') ||
      (lead.status?.toLowerCase() || '').includes('won') ||
      Boolean((lead as any).stage?.toLowerCase?.()?.includes('book')) ||
      Boolean((lead.raw_payload as any)?.is_booked === true);

    let matchesSidebar = true;
    if (statusFilter === 'archived' || sidebarFilter === 'archive' || stageParam === 'archived' || stageParam === 'archive') {
      if (!isLeadArchived) matchesSidebar = false;
    } else if (statusFilter === 'lost' || sidebarFilter === 'lost' || stageParam === 'lost') {
      if (!isLeadLost || isLeadArchived) matchesSidebar = false;
    } else if (stageParam === 'booked') {
      if (!isLeadBooked || isLeadArchived) matchesSidebar = false;
    } else if (stageParam && stageParam !== 'all' && stageParam !== 'overview') {
      // Stage sub-menu selected (e.g. stage=new, stage=contacted, stage=cool, stage=hot)
      const target = stageParam.toLowerCase().trim();
      const leadStage = (lead.stage_id || '').toLowerCase().trim();
      const leadStatus = (lead.status || '').toLowerCase().trim();
      
      let matchesStage = false;

      if (target === 'new') {
        matchesStage = 
          leadStage === 'new' ||
          leadStatus.includes('new') ||
          leadStatus.includes('inquiry') ||
          leadStatus.includes('fresh') ||
          leadStatus.includes('uncontacted') ||
          resolvedStageName.includes('new') ||
          resolvedStageName.includes('inquiry') ||
          resolvedStageName.includes('fresh') ||
          resolvedLeadStageId === stagesState[0]?.id;
      } else if (target === 'contacted' || target === 'connected') {
        matchesStage = 
          leadStage === 'contacted' ||
          leadStage === 'connected' ||
          leadStatus.includes('contact') ||
          leadStatus.includes('connect') ||
          leadStatus.includes('call') ||
          resolvedStageName.includes('contact') ||
          resolvedStageName.includes('connect') ||
          resolvedStageName.includes('call');
      } else if (target === 'cool' || target === 'warm') {
        matchesStage = 
          leadStage === 'cool' ||
          leadStage === 'warm' ||
          leadStatus.includes('cool') ||
          leadStatus.includes('warm') ||
          leadStatus.includes('meeting') ||
          leadStatus.includes('follow') ||
          resolvedStageName.includes('cool') ||
          resolvedStageName.includes('warm') ||
          resolvedStageName.includes('meeting') ||
          resolvedStageName.includes('follow');
      } else if (target === 'hot') {
        matchesStage = 
          leadStage === 'hot' ||
          leadStatus.includes('hot') ||
          resolvedStageName.includes('hot');
      } else {
        // Fallback for custom stages
        const matchingStageObj = stagesState.find(s => 
          s.id?.toLowerCase() === target || 
          s.name?.toLowerCase().includes(target)
        );
        matchesStage = 
          leadStage === target || 
          leadStatus === target ||
          leadStatus.includes(target) ||
          resolvedLeadStageId === target ||
          (matchingStageObj && (
            leadStage === matchingStageObj.id?.toLowerCase() || 
            resolvedLeadStageId === matchingStageObj.id ||
            leadStatus === matchingStageObj.name?.toLowerCase() ||
            leadStatus.includes(matchingStageObj.name?.toLowerCase() || '___none___') ||
            resolvedStageName.includes(matchingStageObj.name?.toLowerCase() || '___none___')
          ));
      }

      if (!matchesStage || isLeadArchived) {
        matchesSidebar = false;
      }
    } else {
      // "All Leads": Leads from ALL stages are visible (New, Contacted, Cool, Hot, Booked, Lost, etc.)
      // Only archived leads are kept out of active views unless specifically viewing Archived
      if (isLeadArchived) {
        matchesSidebar = false;
      }
    }

    // Column-level Google Sheets-style multi-select filters check
    let matchesColumnFilters = true;
    for (const [colId, selectedVals] of Object.entries(activeHeaderFilters)) {
      const leadVal = getLeadColumnValue(lead, colId);
      if (!selectedVals.includes(String(leadVal).trim())) {
        matchesColumnFilters = false;
        break;
      }
    }

    // Date Range Filter check (Start Date & End Date)
    const matchesDateRange = (() => {
      if (!startDate && !endDate) return true;
      if (!lead.created_at) return false;
      const leadTime = new Date(lead.created_at).getTime();
      
      if (startDate) {
        const startMs = new Date(startDate + 'T00:00:00').getTime();
        if (leadTime < startMs) return false;
      }
      if (endDate) {
        const endMs = new Date(endDate + 'T23:59:59').getTime();
        if (leadTime > endMs) return false;
      }
      return true;
    })();

    return matchesSearch && matchesStatus && matchesSource && matchesScore && matchesOwner && matchesColumnFilters && matchesDateRange && matchesSidebar;
  }).sort((a, b) => {
    const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
    const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
    return timeB - timeA;
  });

  // Pagination lists replaced with Infinite Scroll
  const totalLeads = filteredLeads.length;
  const paginatedLeads = filteredLeads.slice(0, visibleCount);

  // Manual Lead Creation Trigger (Instant 0ms Optimistic UI)
  const handleSaveManualLead = () => {
    if (!manualLeadName.trim() || !manualLeadPhone.trim()) {
      alert('Lead Name and Mobile Number are required.');
      return;
    }

    const currentStudio = studioParam || searchParams?.get('studio') || searchParams?.get('ws') || null;
    const impId = typeof window !== 'undefined' ? localStorage.getItem('impersonated_tenant_id') : null;
    const leadWs = (leads || initialLeads || [])[0]?.workspace_id;
    const activeStoredWs = typeof window !== 'undefined' ? (localStorage.getItem('sc_active_workspace_id') || localStorage.getItem('wg_last_active_user_id')) : null;
    const targetWs = currentStudio || impId || leadWs || activeStoredWs || '';

    const stagesPool = (stagesState && stagesState.length > 0) ? stagesState : (stages || []);
    const selectedStage = stagesPool.find(s => s.id === manualLeadStatus || s.name?.toLowerCase() === manualLeadStatus?.toLowerCase()) || stagesPool[0];
    const targetStageId = selectedStage ? selectedStage.id : 'new';
    const resolvedStatus = (selectedStage?.name?.toLowerCase() === 'inquiry' ? 'new' :
                            selectedStage?.name?.toLowerCase() === 'contacted' ? 'contacted' :
                            selectedStage?.name?.toLowerCase() === 'meeting scheduled' ? 'warm' :
                            selectedStage?.name?.toLowerCase() === 'proposal sent' ? 'hot' :
                            selectedStage?.name?.toLowerCase() === 'contract signed' ? 'closed' :
                            selectedStage?.name?.toLowerCase() === 'closed/lost' ? 'lost' :
                            (selectedStage?.name ? selectedStage.name.toLowerCase() : manualLeadStatus)) as LeadStatus;

    const optId = `lead_opt_${Date.now()}_${Math.random().toString(36).substring(5)}`;
    const nowIso = new Date().toISOString();

    const newLead: Lead = {
      id: optId,
      workspace_id: targetWs,
      name: manualLeadName.trim(),
      phone: manualLeadPhone.trim(),
      email: manualLeadEmail.trim() || null,
      source: manualLeadSource || 'Manual',
      status: resolvedStatus,
      stage_id: targetStageId,
      score: 'Warm 👍',
      score_reason: 'Manually created lead.',
      budget: manualBudget.trim() || null,
      location: manualLocation.trim() || null,
      city: manualLocation.trim() || null,
      event_date: manualEventDate || null,
      created_at: nowIso,
      updated_at: nowIso,
      raw_payload: {
        groom_name: manualGroomName.trim(),
        bride_name: manualBrideName.trim(),
        lead_owner: manualLeadOwner,
        event_type: manualEventType,
        event_date: manualEventDate,
        city: manualLocation.trim(),
        location: manualLocation.trim(),
        venue: manualVenue.trim(),
        budget: manualBudget.trim() || null,
        preferred_budget_range: manualBudget.trim() || null,
        'what_is_your_preferred_budget_range?': manualBudget.trim() || null,
      }
    };

    // ⚡ INSTANT 0ms OPTIMISTIC UPDATE: Add directly to table state
    setLeads(prev => [newLead, ...prev]);

    // Ensure table does not hide it due to active source filter or search query
    if (sourceFilter !== 'all' && sourceFilter.toLowerCase() !== (newLead.source || '').toLowerCase()) {
      setSourceFilter('all');
    }
    if (search.trim()) {
      setSearch('');
    }

    if (onCreateLead) {
      onCreateLead(newLead);
    }

    // Reset fields
    setManualLeadName('');
    setManualGroomName('');
    setManualBrideName('');
    setManualLeadPhone('');
    setManualLeadEmail('');
    setManualLeadSource('Manual');
    setManualLeadStatus('new');
    setManualEventType('Wedding Photography');
    setManualEventDate('');
    setManualLocation('');
    setManualVenue('');
    setManualBudget('');
    setCreateModalOpen(false);
  };

  const handleInlineLeadEdit = (fields: Partial<Lead>, leadId?: string) => {
    const targetId = leadId || selectedLead?.id;
    if (!targetId) return;

    if (selectedLead && selectedLead.id === targetId) {
      setSelectedLead(prev => prev ? { ...prev, ...fields } : null);
    }

    // Update local table leads state immediately
    setLeads(prev => prev.map(l => l.id === targetId ? { ...l, ...fields, updated_at: new Date().toISOString() } : l));

    // Sync back to database
    if (onLeadUpdate) {
      onLeadUpdate(targetId, fields);
    }
  };

  const handleInlineRawPayloadEdit = (key: string, val: any, leadId?: string) => {
    const targetId = leadId || selectedLead?.id;
    if (!targetId) return;

    const targetLead = leads.find(l => l.id === targetId);
    if (!targetLead) return;

    const updatedPayload = { ...targetLead.raw_payload, [key]: val };
    handleInlineLeadEdit({ raw_payload: updatedPayload }, targetId);
  };

  const handleAddComment = () => {
    if (!selectedLead || !newCommentText.trim()) return;
    
    const newComment = {
      text: newCommentText.trim(),
      timestamp: new Date().toISOString()
    };
    
    const commentsList = (selectedLead as any).comments || [];
    const updatedComments = [...commentsList, newComment];

    handleInlineLeadEdit({ comments: updatedComments } as any);
    setNewCommentText('');
  };

  // Row selection triggers
  const handleSelectAll = () => {
    if (selectedLeadIds.length === paginatedLeads.length) {
      setSelectedLeadIds([]);
    } else {
      setSelectedLeadIds(paginatedLeads.map(l => l.id));
    }
  };

  const handleSelectRow = (leadId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (selectedLeadIds.includes(leadId)) {
      setSelectedLeadIds(prev => prev.filter(id => id !== leadId));
    } else {
      setSelectedLeadIds(prev => [...prev, leadId]);
    }
  };

  // Bulk Actions
  const handleBulkUpdateStatus = async (status: LeadStatus) => {
    setIsBulkProcessing(true);
    try {
      setLeads(prev => prev.map(l => selectedLeadIds.includes(l.id) ? { ...l, status, updated_at: new Date().toISOString() } : l));
      
      // Update in Supabase
      await supabase
        .from('leads')
        .update({ status, updated_at: new Date().toISOString() })
        .in('id', selectedLeadIds);

      setShowBulkStatusMenu(false);
      setSelectedLeadIds([]);
    } catch (err) {
      console.error(err);
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleBulkAssignGroup = async (groupId: string | null) => {
    setIsBulkProcessing(true);
    try {
      setLeads(prev => prev.map(l => selectedLeadIds.includes(l.id) ? { 
        ...l, 
        whatsapp_group_id: groupId, 
        updated_at: new Date().toISOString() 
      } : l));
      
      await supabase
        .from('leads')
        .update({ 
          whatsapp_group_id: groupId, 
          updated_at: new Date().toISOString() 
        })
        .in('id', selectedLeadIds);

      if (onLeadUpdate) {
        selectedLeadIds.forEach(id => {
          onLeadUpdate(id, { whatsapp_group_id: groupId });
        });
      }

      setShowBulkGroupMenu(false);
      setSelectedLeadIds([]);
      alert('Selected leads assigned to WhatsApp Contact Group successfully.');
    } catch (err) {
      console.error('Failed to bulk assign group:', err);
      setShowBulkGroupMenu(false);
      setSelectedLeadIds([]);
    } finally {
      setIsBulkProcessing(false);
    }
  };

  const handleBulkExport = () => {
    const selectedLeads = leads.filter(l => selectedLeadIds.includes(l.id));
    const csvRows = [
      ['ID', 'Name', 'Phone', 'Email', 'Source', 'Status', 'Score', 'Owner', 'Ingestion Date'],
      ...selectedLeads.map(l => [
        l.id,
        l.name || 'Unspecified',
        l.phone,
        l.email || '',
        l.source,
        l.status,
        l.score,
        l.raw_payload?.lead_owner || 'Chad Thunderclock',
        l.created_at
      ])
    ];

    const csvContent = "data:text/csv;charset=utf-8," 
      + csvRows.map(e => e.map(val => `"${val.replace(/"/g, '""')}"`).join(",")).join("\n");
    
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `fw_leads_export_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setSelectedLeadIds([]);
  };

  const handleBulkDelete = async () => {
    if (!confirm(`Are you sure you want to delete the ${selectedLeadIds.length} selected leads?`)) return;
    setIsBulkProcessing(true);
    const idsToDelete = [...selectedLeadIds];
    try {
      setLeads(prev => prev.filter(l => !idsToDelete.includes(l.id)));
      setSelectedLeadIds([]);

      // Purge via atomic delete-lead endpoint (cleans baileys_action_queue + workflow logs + leads)
      try {
        const targetWsId = leads[0]?.workspace_id || '';
        await fetch(`/api/integrations/whatsapp/workflows/delete-lead?tenant_id=${targetWsId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ leadIds: idsToDelete })
        });
      } catch {}

      // Guarantee removal from leads & client_leads
      await supabase.from('leads').delete().in('id', idsToDelete);
      try { await supabase.from('client_leads').delete().in('id', idsToDelete); } catch {}
    } catch (err) {
      console.error(err);
    } finally {
      setIsBulkProcessing(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 min-w-0 w-full flex flex-col relative overflow-hidden">
      {/* Fixed Non-Scrolling Top Header Controls Bar (Constrained to Screen Viewport) */}
      <div className="shrink-0 w-full max-w-full overflow-visible relative border-b border-[#E8E5DF] dark:border-[#2C2926] bg-white dark:bg-[#0c0c0e] z-30">
        {renderHeader && (
          <div className="bg-[#FAF8F5] dark:bg-[#070708] px-3 sm:px-4 md:px-6 pt-3 sm:pt-4 pb-2">
            {renderHeader()}
          </div>
        )}

        <div ref={headerRef} className="px-3 sm:px-4 md:px-6 pb-2 pt-2">
          {/* Active View Indicator for Stage or Vault views */}
          {Boolean(stageParam && stageParam !== 'all' && stageParam !== 'overview') ? (
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-zinc-800/80">
              <div className="flex items-center gap-2">
                {stageParam === 'lost' ? (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 rounded-full text-xs font-black">
                    <UserX className="w-3.5 h-3.5" />
                    <span>Lost Leads Vault</span>
                    <span className="ml-1 px-1.5 py-0.5 bg-rose-500/20 rounded-full text-[10px] font-black">{filteredLeads.length} Leads</span>
                  </div>
                ) : (stageParam === 'archived' || stageParam === 'archive') ? (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 rounded-full text-xs font-black">
                    <Archive className="w-3.5 h-3.5" />
                    <span>Archived Leads Vault</span>
                    <span className="ml-1 px-1.5 py-0.5 bg-blue-500/20 rounded-full text-[10px] font-black">{filteredLeads.length} Leads</span>
                  </div>
                ) : stageParam === 'booked' ? (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 rounded-full text-xs font-black">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Booked Leads</span>
                    <span className="ml-1 px-1.5 py-0.5 bg-emerald-500/20 rounded-full text-[10px] font-black">{filteredLeads.length} Leads</span>
                  </div>
                ) : stageParam === 'hot' ? (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 rounded-full text-xs font-black">
                    <Flame className="w-3.5 h-3.5 text-rose-500" />
                    <span>Hot Leads</span>
                    <span className="ml-1 px-1.5 py-0.5 bg-rose-500/20 rounded-full text-[10px] font-black">{filteredLeads.length} Leads</span>
                  </div>
                ) : stageParam === 'new' ? (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-indigo-500/10 text-indigo-700 dark:text-indigo-400 border border-indigo-500/20 rounded-full text-xs font-black">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    <span>New Leads</span>
                    <span className="ml-1 px-1.5 py-0.5 bg-indigo-500/20 rounded-full text-[10px] font-black">{filteredLeads.length} Leads</span>
                  </div>
                ) : (stageParam === 'contacted' || stageParam === 'connected') ? (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-purple-500/10 text-purple-700 dark:text-purple-400 border border-purple-500/20 rounded-full text-xs font-black">
                    <PhoneCall className="w-3.5 h-3.5 text-purple-500" />
                    <span>Contacted / Connected Leads</span>
                    <span className="ml-1 px-1.5 py-0.5 bg-purple-500/20 rounded-full text-[10px] font-black">{filteredLeads.length} Leads</span>
                  </div>
                ) : (stageParam === 'cool' || stageParam === 'warm') ? (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-cyan-500/10 text-cyan-700 dark:text-cyan-400 border border-cyan-500/20 rounded-full text-xs font-black">
                    <Clock className="w-3.5 h-3.5 text-cyan-500" />
                    <span>Cool / Warm Leads</span>
                    <span className="ml-1 px-1.5 py-0.5 bg-cyan-500/20 rounded-full text-[10px] font-black">{filteredLeads.length} Leads</span>
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20 rounded-full text-xs font-black capitalize">
                    <Target className="w-3.5 h-3.5" />
                    <span>{stageParam} Leads</span>
                    <span className="ml-1 px-1.5 py-0.5 bg-amber-500/20 rounded-full text-[10px] font-black">{filteredLeads.length} Leads</span>
                  </div>
                )}
              </div>
              <Link 
                href={searchParams?.get('studio') ? `/leads?studio=${searchParams.get('studio')}` : '/leads'}
                className="text-xs font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white underline flex items-center gap-1 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to All Active Leads
              </Link>
            </div>
          ) : (
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 dark:border-zinc-800/80">
              <div className="flex items-center gap-2">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20 rounded-full text-xs font-black">
                  <Target className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  <span>All Active Leads</span>
                  <span className="ml-1 px-1.5 py-0.5 bg-amber-500/20 rounded-full text-[10px] font-black">{filteredLeads.length} Leads</span>
                </div>
              </div>
            </div>
          )}

          {/* Advanced In-Header Filters Row */}
          <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center justify-between mb-3 bg-white dark:bg-[#0c0c0e] py-1">
        
            {/* Search & Date Range & Mobile Filter Buttons */}
            <div className="flex items-center gap-2 w-full md:w-auto flex-1">
              {/* Search */}
              <div className="relative flex-1 md:w-80">
                <Search className="absolute left-3.5 top-2.5 w-4 h-4 text-[#706E6A] dark:text-[#A09E9A]" />
                <input
                  type="text"
                  placeholder="Search leads, contact, number..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm bg-white dark:bg-[#0c0c0e] border border-[#E8E5DF] dark:border-[#2C2926] rounded-xl text-[#1A1A1A] dark:text-[#F5F5F5] placeholder-[#706E6A] dark:placeholder-[#A09E9A] focus:outline-none focus:ring-1 focus:ring-[#D4AF37] focus:border-[#D4AF37] transition-all font-sans"
                />
              </div>

              {/* Calendar Range Picker Trigger Button */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowDatePickerModal(!showDatePickerModal);
                    setTempStartDate(startDate);
                    setTempEndDate(endDate);
                  }}
                  className={`p-2 sm:p-2.5 rounded-xl border transition-all flex items-center justify-center relative shadow-xs hover:scale-105 cursor-pointer ${
                    startDate || endDate
                      ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-[#D4AF37] dark:text-[#C5A059]'
                      : 'bg-white hover:bg-slate-50 dark:bg-[#121110] dark:hover:bg-[#1C1A18] border-[#E8E5DF] dark:border-[#2C2926] text-zinc-500 dark:text-zinc-400'
                  }`}
                  title="Filter by Date Range"
                >
                  <Calendar className="w-4 h-4" />
                  {(startDate || endDate) && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-[#D4AF37] rounded-full border border-white" />
                  )}
                </button>

                {/* Custom Centered Date Range Picker Modal with Backdrop */}
                {showDatePickerModal && (
                  <div className="fixed inset-0 z-[999999] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs select-none">
                    <div 
                      className="w-full max-w-[320px] bg-white dark:bg-[#1C1A18] border border-[#E8E5DF] dark:border-[#2C2926] p-4 rounded-3xl shadow-2xl flex flex-col gap-3 transition-all animate-in fade-in zoom-in-95 duration-150"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {/* Calendar Header: Month Selector & Close Button */}
                      <div className="flex items-center justify-between border-b border-[#E8E5DF] dark:border-[#2C2926] pb-2.5">
                        <div className="flex items-center gap-1.5">
                          <button 
                            type="button"
                            onClick={() => {
                              if (calMonth === 0) {
                                setCalMonth(11);
                                setCalYear(calYear - 1);
                              } else {
                                setCalMonth(calMonth - 1);
                              }
                            }}
                            className="p-1.5 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg text-zinc-600 dark:text-zinc-350 transition-colors cursor-pointer"
                          >
                            <ArrowLeft className="w-4 h-4" />
                          </button>
                          <span className="text-xs font-bold text-slate-800 dark:text-zinc-200">
                            {["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][calMonth]} {calYear}
                          </span>
                          <button 
                            type="button"
                            onClick={() => {
                              if (calMonth === 11) {
                                setCalMonth(0);
                                setCalYear(calYear + 1);
                              } else {
                                setCalMonth(calMonth + 1);
                              }
                            }}
                            className="p-1.5 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg text-zinc-600 dark:text-zinc-350 transition-colors cursor-pointer"
                          >
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => setShowDatePickerModal(false)}
                          className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-400 hover:text-slate-700 dark:hover:text-white transition-colors cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Days of Week Row */}
                      <div className="grid grid-cols-7 gap-1 text-center">
                        {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                          <span key={d} className="text-[10px] font-bold text-zinc-400 dark:text-zinc-555 uppercase">
                            {d}
                          </span>
                        ))}
                      </div>

                      {/* Days Grid */}
                      <div className="grid grid-cols-7 gap-1 text-center">
                        {(() => {
                          const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
                          const firstDayIdx = new Date(calYear, calMonth, 1).getDay();
                          const cells = [];
                          
                          for (let i = 0; i < firstDayIdx; i++) {
                            cells.push(<div key={`empty-${i}`} className="w-8 h-8" />);
                          }
                          
                          for (let d = 1; d <= daysInMonth; d++) {
                            const curDateStr = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                            const isSelectedStart = tempStartDate === curDateStr;
                            const isSelectedEnd = tempEndDate === curDateStr;
                            const isInRange = tempStartDate && tempEndDate && curDateStr > tempStartDate && curDateStr < tempEndDate;
                            
                            cells.push(
                              <button
                                key={d}
                                type="button"
                                onClick={() => {
                                  if (!tempStartDate || (tempStartDate && tempEndDate)) {
                                    setTempStartDate(curDateStr);
                                    setTempEndDate('');
                                  } else {
                                    if (curDateStr < tempStartDate) {
                                      setTempStartDate(curDateStr);
                                    } else {
                                      setTempEndDate(curDateStr);
                                    }
                                  }
                                }}
                                className={`w-8 h-8 text-[11px] font-bold rounded-lg flex items-center justify-center transition-all cursor-pointer ${
                                  isSelectedStart || isSelectedEnd
                                    ? 'bg-[#D4AF37] text-white rounded-full font-black shadow-md'
                                    : isInRange
                                      ? 'bg-[#D4AF37]/15 text-[#D4AF37]'
                                      : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
                                }`}
                              >
                                {d}
                              </button>
                            );
                          }
                          return cells;
                        })()}
                      </div>

                      {/* Date Boxes Preview */}
                      <div className="grid grid-cols-2 gap-2 text-left pt-2 border-t border-[#E8E5DF] dark:border-[#2C2926]">
                        <div>
                          <span className="text-[9px] uppercase font-bold text-zinc-400 dark:text-zinc-500">Start Date</span>
                          <div className="bg-[#FAF8F5]/80 dark:bg-[#121110]/80 border border-[#E8E5DF] dark:border-[#2C2926] p-1.5 rounded-lg text-[10px] font-semibold text-slate-800 dark:text-zinc-300">
                            {tempStartDate ? new Date(tempStartDate).toLocaleDateString('en-IN') : 'dd-mm-yyyy'}
                          </div>
                        </div>
                        <div>
                          <span className="text-[9px] uppercase font-bold text-zinc-400 dark:text-zinc-500">End Date</span>
                          <div className="bg-[#FAF8F5]/80 dark:bg-[#121110]/80 border border-[#E8E5DF] dark:border-[#2C2926] p-1.5 rounded-lg text-[10px] font-semibold text-slate-800 dark:text-zinc-300">
                            {tempEndDate ? new Date(tempEndDate).toLocaleDateString('en-IN') : 'dd-mm-yyyy'}
                          </div>
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div className="flex gap-2 justify-end pt-2 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => {
                            setStartDate('');
                            setEndDate('');
                            setTempStartDate('');
                            setTempEndDate('');
                            setShowDatePickerModal(false);
                          }}
                          className="px-3 py-1.5 text-zinc-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer"
                        >
                          Clear Filter
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setStartDate(tempStartDate);
                            setEndDate(tempEndDate);
                            setShowDatePickerModal(false);
                          }}
                          className="px-3.5 py-1.5 bg-[#D4AF37] hover:bg-[#D4AF37]/90 text-white rounded-lg transition-colors shadow-sm cursor-pointer font-bold"
                        >
                          Apply Filter
                        </button>
                      </div>

                    </div>
                  </div>
                )}
              </div>

              {/* MOBILE ONLY: Single Filters Toggle Button (Icon Only, No Text) */}
              <button
                type="button"
                onClick={() => setMobileFilterOpen(!mobileFilterOpen)}
                className={`md:hidden flex items-center justify-center p-2 sm:p-2.5 rounded-xl border text-xs font-bold transition-all shrink-0 cursor-pointer relative shadow-xs ${
                  mobileFilterOpen || statusFilter !== 'all' || sourceFilter !== 'all' || ownerFilter !== 'all'
                    ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-[#D4AF37] dark:text-[#C5A059]'
                    : 'bg-white dark:bg-[#121110] border-[#E8E5DF] dark:border-[#2C2926] text-zinc-600 dark:text-zinc-300'
                }`}
                title="Toggle Filters"
              >
                <Filter className="w-4 h-4" />
                {(statusFilter !== 'all' || sourceFilter !== 'all' || ownerFilter !== 'all') && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-[#D4AF37] rounded-full border border-white dark:border-zinc-900" />
                )}
              </button>

              {/* MOBILE ONLY: Notification Bell Button (Right before Add button) */}
              {onNotificationClick && (
                <button
                  type="button"
                  onClick={onNotificationClick}
                  className="md:hidden flex items-center justify-center p-2 sm:p-2.5 rounded-xl border border-[#E8E5DF] dark:border-[#2C2926] bg-white dark:bg-[#121110] text-zinc-600 dark:text-zinc-300 transition-all shrink-0 cursor-pointer relative shadow-xs hover:bg-slate-50 dark:hover:bg-zinc-800"
                  title="Workspace Reminders"
                >
                  <Bell className="w-4 h-4" />
                  {(unreadNotificationCount || 0) > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 bg-rose-500 text-white text-[8px] font-black rounded-full flex items-center justify-center animate-pulse border border-white dark:border-zinc-900">
                      {unreadNotificationCount}
                    </span>
                  )}
                </button>
              )}

              {/* MOBILE ONLY: Quick Add Lead Button */}
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(true)}
                  className="md:hidden shrink-0 px-3.5 py-2 text-xs bg-gradient-to-r from-[#D4AF37] to-[#C5A059] text-white font-extrabold rounded-xl transition-all shadow-xs flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[3]" />
                  <span>Add</span>
                </button>
              )}
            </div>

            {/* Filters Panel (Collapsible on Mobile, Full row on Desktop) */}
            <div className={`${mobileFilterOpen ? 'flex' : 'hidden'} md:flex flex-wrap items-center gap-2 w-full md:w-auto justify-start md:justify-end pt-2 md:pt-0 border-t md:border-t-0 border-slate-100 dark:border-zinc-800`}>
              
              {/* Clear Column Filters Button */}
              {Object.keys(activeHeaderFilters).length > 0 && (
                <button
                  onClick={() => setActiveHeaderFilters({})}
                  className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-red-200/60 dark:border-red-900/40 bg-red-50/50 dark:bg-red-950/10 text-red-600 dark:text-red-400 hover:bg-red-100/50 dark:hover:bg-red-950/20 transition-all text-[11px] font-bold"
                  title="Clear all header column filters"
                >
                  <X className="w-3.5 h-3.5 stroke-[2.5]" />
                  Clear Filters
                </button>
              )}

              {/* Main Google Sheets Filter Toggle Button */}
              <button
                onClick={() => {
                  setEnableHeaderFilters(!enableHeaderFilters);
                  setOpenFilterColId(null);
                  setFilterDropdownRect(null);
                }}
                className={`p-2 rounded-xl border transition-all hidden md:flex items-center justify-center ${
                  enableHeaderFilters 
                    ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-[#D4AF37] dark:text-[#C5A059]' 
                    : 'bg-white hover:bg-slate-50 dark:bg-[#121110] dark:hover:bg-[#1C1A18] border-[#E8E5DF] dark:border-[#2C2926] text-zinc-500 dark:text-zinc-400'
                }`}
                title="Toggle Column Header Filters"
              >
                <Filter className="w-4 h-4" />
              </button>

              {/* Status Filter */}
              <div className="flex items-center gap-1">
                <CRMDropdown
                  value={statusFilter}
                  placeholder="Stages: All"
                  allowCustomAdd={false}
                  options={[
                    { value: 'all', label: 'Stages: All' },
                    ...stagesState.map(s => ({
                      value: s.id,
                      label: s.name,
                      color: s.color,
                    })),
                    { value: 'archived', label: '🗄️ Archived Leads', color: '#6366f1' },
                  ]}
                  onChange={(val) => setStatusFilter(val)}
                />
              </div>

              {/* Assign Filter */}
              <div className="flex items-center gap-1 font-sans">
                <AssignFilterDropdown
                  value={ownerFilter}
                  onChange={(val) => setOwnerFilter(val)}
                  teamMembers={teamMembers}
                />
              </div>

              {/* Columns Config Trigger */}
              <div className="relative" ref={manageColsRef}>
                <button
                  onClick={() => setShowManageCols(!showManageCols)}
                  className="select-sheets text-xs font-semibold flex items-center gap-2"
                >
                  <Columns className="w-3.5 h-3.5 text-slate-500" />
                  Columns Engine
                  <ChevronDown className="w-3 h-3 text-[#706E6A] dark:text-[#A09E9A]" />
                </button>

                <AnimatePresenceComponent>
                  {showManageCols && (
                    <MotionDiv
                      initial={{ opacity: 0, y: 10, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 10, scale: 0.95 }}
                      transition={{ duration: 0.15 }}
                      className="max-sm:fixed max-sm:inset-x-3 max-sm:top-20 max-sm:w-auto max-sm:max-w-md max-sm:mx-auto max-sm:z-[1000000] sm:absolute sm:right-0 sm:mt-2.5 sm:w-72 max-h-[420px] overflow-y-auto z-[999999] rounded-2xl bg-white dark:bg-[#1C1A18] border border-[#E8E5DF] dark:border-[#2C2926] p-4 shadow-xl dark:shadow-2xl backdrop-blur-md space-y-4 text-[#1A1A1A] dark:text-[#F5F5F5]"
                    >
                      {/* Contact subtext layout config */}
                      <div className="space-y-1.5 pb-2 border-b border-[#E8E5DF] dark:border-[#2C2926]">
                        <span className="text-[10px] uppercase font-bold text-[#706E6A] dark:text-[#A09E9A] tracking-wider">Contact Sub-text Layout</span>
                        <select
                          value={contactSubtext}
                          onChange={(e) => {
                            setContactSubtext(e.target.value as any);
                            localStorage.setItem('leads_table_contact_subtext', e.target.value);
                          }}
                          className="w-full bg-[#FAF8F5]/60 dark:bg-[#121110]/60 text-xs text-[#1A1A1A] dark:text-[#F5F5F5] rounded-lg p-1.5 border border-[#E8E5DF] dark:border-[#2C2926]"
                        >
                          <option value="both" className="bg-[#FAF8F5] dark:bg-[#121110]">Show Phone & Email</option>
                          <option value="phone" className="bg-[#FAF8F5] dark:bg-[#121110]">Show Phone Only</option>
                          <option value="email" className="bg-[#FAF8F5] dark:bg-[#121110]">Show Email Only</option>
                          <option value="none" className="bg-[#FAF8F5] dark:bg-[#121110]">Hide Sub-text</option>
                        </select>
                      </div>

                      {/* Columns Toggles */}
                      <div className="space-y-3">
                        {/* 1. Standard Fields */}
                        <div>
                          <span className="text-[10px] uppercase font-bold text-[#706E6A] dark:text-[#A09E9A] tracking-wider block mb-1">Standard Table Columns</span>
                          {columns.filter(c => {
                            const norm = c.id.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
                            return (!c.type || c.type === 'system') && !PERMANENTLY_BLOCKED_KEYS.has(c.id.toLowerCase()) && !PERMANENTLY_BLOCKED_KEYS.has(norm);
                          }).map(col => (
                            <div key={col.id} className="w-full flex items-center justify-between p-1 hover:bg-[#FAF8F5] dark:hover:bg-[#121110] rounded-lg text-xs text-[#1A1A1A] dark:text-[#F5F5F5]">
                              <button
                                onClick={() => toggleColumn(col.id)}
                                className="flex items-center gap-2 flex-1 text-left py-0.5"
                              >
                                <div className={`w-3.5 h-3.5 rounded-md flex items-center justify-center border transition-all ${
                                  col.visible 
                                    ? 'bg-gradient-to-r from-[#D4AF37] to-[#C5A059] border-transparent text-white' 
                                    : 'border-[#E8E5DF] dark:border-[#2C2926] bg-transparent text-transparent'
                                }`}>
                                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                                </div>
                                <span className="truncate max-w-[170px] font-semibold">{col.label}</span>
                              </button>
                            </div>
                          ))}
                        </div>

                        {/* 2. Meta Form Custom Questions Sync */}
                        {columns.some(c => {
                          const norm = c.id.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
                          return c.type === 'meta_question' && !SYSTEM_AND_METADATA_KEYS.has(c.id.toLowerCase()) && !SYSTEM_AND_METADATA_KEYS.has(norm) && !PERMANENTLY_BLOCKED_KEYS.has(c.id.toLowerCase()) && !PERMANENTLY_BLOCKED_KEYS.has(norm);
                        }) && (
                          <div className="pt-2 border-t border-[#E8E5DF] dark:border-[#2C2926]">
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-[10px] uppercase font-bold text-blue-600 dark:text-blue-400 tracking-wider flex items-center gap-1">
                                <Tag className="w-3 h-3" />
                                Meta Form Custom Questions
                              </span>
                              <span className="text-[9px] font-extrabold px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
                                Auto Synced
                              </span>
                            </div>
                            {columns.filter(c => {
                              const norm = c.id.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
                              return c.type === 'meta_question' && !SYSTEM_AND_METADATA_KEYS.has(c.id.toLowerCase()) && !SYSTEM_AND_METADATA_KEYS.has(norm) && !PERMANENTLY_BLOCKED_KEYS.has(c.id.toLowerCase()) && !PERMANENTLY_BLOCKED_KEYS.has(norm);
                            }).map(col => (
                              <div key={col.id} className="w-full flex items-center justify-between p-1 hover:bg-blue-50/50 dark:hover:bg-blue-950/20 rounded-lg text-xs text-[#1A1A1A] dark:text-[#F5F5F5]">
                                <button
                                  onClick={() => toggleColumn(col.id)}
                                  className="flex items-center gap-2 flex-1 text-left py-0.5"
                                >
                                  <div className={`w-3.5 h-3.5 rounded-md flex items-center justify-center border transition-all ${
                                    col.visible 
                                      ? 'bg-blue-600 border-transparent text-white' 
                                      : 'border-[#E8E5DF] dark:border-[#2C2926] bg-transparent text-transparent'
                                  }`}>
                                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                                  </div>
                                  <span className="truncate max-w-[170px] font-semibold">{col.label}</span>
                                </button>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* 3. Custom User Columns */}
                        {columns.some(c => c.type && c.type.startsWith('custom_') && !PERMANENTLY_BLOCKED_KEYS.has(c.id.toLowerCase())) && (
                          <div className="pt-2 border-t border-[#E8E5DF] dark:border-[#2C2926]">
                            <span className="text-[10px] uppercase font-bold text-amber-600 dark:text-amber-400 tracking-wider block mb-1">Custom User Columns</span>
                            {columns.filter(c => c.type && c.type.startsWith('custom_') && !PERMANENTLY_BLOCKED_KEYS.has(c.id.toLowerCase())).map(col => (
                              <div key={col.id} className="w-full flex items-center justify-between p-1 hover:bg-[#FAF8F5] dark:hover:bg-[#121110] rounded-lg text-xs text-[#1A1A1A] dark:text-[#F5F5F5]">
                                <button
                                  onClick={() => toggleColumn(col.id)}
                                  className="flex items-center gap-2 flex-1 text-left py-0.5"
                                >
                                  <div className={`w-3.5 h-3.5 rounded-md flex items-center justify-center border transition-all ${
                                    col.visible 
                                      ? 'bg-gradient-to-r from-[#D4AF37] to-[#C5A059] border-transparent text-white' 
                                      : 'border-[#E8E5DF] dark:border-[#2C2926] bg-transparent text-transparent'
                                  }`}>
                                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                                  </div>
                                  <span className="truncate max-w-[140px] font-semibold">{col.label}</span>
                                </button>
                                <button 
                                  onClick={() => handleDeleteCustomColumn(col.id)}
                                  className="p-1 text-[#706E6A] hover:text-red-400 rounded transition-colors"
                                >
                                  <Trash className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </MotionDiv>
                  )}
                </AnimatePresenceComponent>
              </div>

              {/* Desktop Manual lead creation */}
              {!isReadOnly && (
                <button
                  onClick={() => setCreateModalOpen(true)}
                  className="hidden md:flex shrink-0 px-3.5 py-1.5 text-xs bg-gradient-to-r from-[#D4AF37] to-[#C5A059] hover:opacity-95 text-white font-extrabold rounded-xl transition-all shadow-[0_4px_12px_rgba(212,175,55,0.2)] items-center gap-1.5 hover:scale-105 font-sans"
                >
                  <Plus className="w-4 h-4 stroke-[3]" />
                  Add New Lead
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Scrollable Main Viewport Container */}
      <div className="flex-1 min-h-0 min-w-0 w-full max-w-full overflow-y-auto overflow-x-auto relative" style={{ maxHeight: 'calc(100vh - 180px)' }} ref={tableContainerRef}>
        {/* Main View Mode rendering */}
        {viewMode === 'table' ? (
          <>
      {/* ───────────────────────────────────────────────────────────── */}
      {/* MOBILE / TABLET RESPONSIVE COMPACT CARD GRID (< 768px)         */}
      {/* ───────────────────────────────────────────────────────────── */}
      <div className="block md:hidden space-y-3 p-3">
        {paginatedLeads.length === 0 ? (
          <div className="py-12 text-center text-zinc-500 bg-white dark:bg-zinc-900/50 rounded-3xl border border-zinc-200 dark:border-zinc-800">
            <AlertCircle className="w-8 h-8 mx-auto text-amber-500 mb-2" />
            <p className="text-xs font-bold">No photography leads match your filter criteria</p>
          </div>
        ) : (
          paginatedLeads.map((lead) => {
            const isSelected = selectedLeadIds.includes(lead.id);
            const currentAssignedOwner = lead.raw_payload?.lead_owner || 'Unassigned';

            // Extract Initials for Profile Circle
            const getLeadInitials = (name?: string) => {
              if (!name || !name.trim()) return 'LD';
              const parts = name.trim().split(/\s+/).filter(Boolean);
              if (parts.length === 1) {
                return parts[0].substring(0, 2).toUpperCase();
              }
              return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
            };

            const getAvatarStyle = (name?: string) => {
              const styles = [
                { bg: 'bg-amber-500/15 dark:bg-amber-500/25', text: 'text-amber-700 dark:text-amber-300', border: 'border-amber-500/30' },
                { bg: 'bg-emerald-500/15 dark:bg-emerald-500/25', text: 'text-emerald-700 dark:text-emerald-300', border: 'border-emerald-500/30' },
                { bg: 'bg-blue-500/15 dark:bg-blue-500/25', text: 'text-blue-700 dark:text-blue-300', border: 'border-blue-500/30' },
                { bg: 'bg-purple-500/15 dark:bg-purple-500/25', text: 'text-purple-700 dark:text-purple-300', border: 'border-purple-500/30' },
                { bg: 'bg-rose-500/15 dark:bg-rose-500/25', text: 'text-rose-700 dark:text-rose-300', border: 'border-rose-500/30' },
                { bg: 'bg-cyan-500/15 dark:bg-cyan-500/25', text: 'text-cyan-700 dark:text-cyan-300', border: 'border-cyan-500/30' },
                { bg: 'bg-indigo-500/15 dark:bg-indigo-500/25', text: 'text-indigo-700 dark:text-indigo-300', border: 'border-indigo-500/30' },
              ];
              let sum = 0;
              for (let i = 0; i < (name || '').length; i++) {
                sum += (name || '').charCodeAt(i);
              }
              return styles[sum % styles.length];
            };

            const formatProperDate = (dateStr?: string | null) => {
              if (!dateStr) return 'Recent';
              try {
                const d = new Date(dateStr);
                return d.toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true
                });
              } catch (_) {
                return 'Recent';
              }
            };

            const getBudgetValue = (l: Lead) => {
              const raw = getResolvedLeadBudget(l);
              if (raw) {
                let s = String(raw).trim();
                s = s.replace(/^\?+/, '').trim();
                s = s.replace(/-\s*\?+/, '- ₹').trim();
                if (s.startsWith('₹') || s.startsWith('$')) return s;
                return `₹${s}`;
              }
              return '—';
            };

            const initials = getLeadInitials(lead.name || '');
            const avStyle = getAvatarStyle(lead.name || '');
            const cleanPhone = (lead.phone || '').replace(/[^0-9]/g, '');

            return (
              <div 
                key={lead.id}
                className={`bg-gradient-to-b from-[#FFFDF7] via-[#FFFBF0] to-[#FFF6E5] dark:from-[#1C1A14] dark:via-[#171510] dark:to-[#12100C] border border-amber-200/80 dark:border-amber-900/35 rounded-3xl p-4 shadow-[0_4px_20px_-2px_rgba(217,160,25,0.07)] hover:shadow-[0_8px_30px_-4px_rgba(217,160,25,0.14)] transition-all space-y-3 relative z-10 focus-within:z-40 hover:z-30 ${
                  isSelected ? 'ring-2 ring-[#D4AF37]' : ''
                }`}
              >
                {/* 1. TOP ROW: Avatar + Name + Mobile & Email directly below name (No Form Name) + Open Arrow ↗ */}
                <div className="flex items-start justify-between gap-3">
                  <div 
                    className="flex items-start gap-3 min-w-0 flex-1 cursor-pointer select-none"
                    onClick={() => {
                      setSelectedLead(lead);
                      setDrawerMode('full');
                    }}
                  >
                    {/* Avatar Circle with initials */}
                    <div className={`w-11 h-11 rounded-full ${avStyle.bg} ${avStyle.border} ${avStyle.text} border flex items-center justify-center font-extrabold text-sm shrink-0 shadow-2xs tracking-wider mt-0.5`}>
                      {initials}
                    </div>

                    {/* Name & Contact Info (Mobile + Email right below Name, NO Form Name) */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="text-sm font-extrabold text-slate-900 dark:text-white leading-tight truncate">
                          {lead.name || 'Unspecified Lead'}
                        </h4>
                        {lead.raw_payload?.duplicate_tag && (
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-black uppercase tracking-wider bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                            Duplicate
                          </span>
                        )}
                      </div>

                      {/* Mobile Phone & Email directly under Name */}
                      <div className="flex flex-col gap-0.5 mt-1 text-[11px] font-mono">
                        {lead.phone && (
                          <div className="flex items-center gap-1.5 font-bold text-slate-700 dark:text-zinc-300">
                            <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate">{lead.phone}</span>
                          </div>
                        )}
                        {lead.email && (
                          <div className="flex items-center gap-1.5 text-slate-500 dark:text-zinc-400 text-[10px]">
                            <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate">{lead.email}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Detail Open Arrow Button ↗ */}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLead(lead);
                      setDrawerMode('full');
                    }}
                    className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors shrink-0 cursor-pointer mt-0.5"
                    title="Open Details"
                  >
                    <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
                  </button>
                </div>

                {/* 2. MIDDLE ROW: Proper Lead Arrival Date & Lead Owner */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-zinc-850 text-xs">
                  {/* Proper Creation Date & Time */}
                  <div className="flex items-center gap-1.5 min-w-0 text-[10.5px] font-mono text-slate-500 dark:text-zinc-400 truncate">
                    <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">{formatProperDate(lead.created_at)}</span>
                  </div>

                  {/* Lead Owner */}
                  <div className="flex items-center gap-1.5 min-w-0 text-[10.5px] text-slate-500 dark:text-zinc-400 truncate justify-end">
                    <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate font-medium">{currentAssignedOwner}</span>
                  </div>
                </div>

                {/* 3. BOTTOM ROW: Status Pill Dropdown (Left) + Deal Value & 4 Action Icons (Right) */}
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800/80" onClick={(e) => e.stopPropagation()}>
                  {/* Status Dropdown Pill */}
                  <div className="min-w-0 flex-1">
                    <CRMDropdown
                      value={resolveLeadStageValue(lead)}
                      placeholder="Select status"
                      compact={false}
                      disabled={isReadOnly}
                      className="w-full"
                      customAddTitle="Add Custom Status"
                      options={[
                        ...stagesState.map(s => ({
                          value: s.id,
                          label: s.name,
                          color: s.color,
                          isCustom: s.is_custom,
                          created_at: s.created_at
                        })),
                        { value: 'archived', label: '🗄️ Archive Lead', color: '#6366f1' }
                      ]}
                      onAddCustomOption={async (name, color) => {
                        const newStageObj = {
                          id: name.toLowerCase().replace(/[^a-z0-9]/g, '_'),
                          name: name,
                          color: color || '#0866FF',
                          is_custom: true,
                          created_at: new Date().toISOString(),
                          position: stagesState.length
                        };
                        const updated = [...stagesState, newStageObj];
                        setStagesState(updated);
                        if (onPreferencesChange) onPreferencesChange({ stages: updated });
                        if (onLeadUpdate) {
                          onLeadUpdate(lead.id, {
                            stage_id: newStageObj.id,
                            status: newStageObj.name as any
                          });
                        }
                      }}
                      onChange={(val) => {
                        const foundStage = stagesState.find(s => s.id === val || s.name === val);
                        const targetStageId = val === 'archived' ? 'archived' : (foundStage?.id || val);
                        const targetStatus = val === 'archived' ? ('archived' as any) : ((foundStage?.name || val) as any);
                        const updatedRaw = val === 'archived' ? { ...(lead.raw_payload || {}), is_archived: true } : undefined;

                        const isBookedVal = (idOrName?: string | null) => {
                          if (!idOrName) return false;
                          const s = String(idOrName).toLowerCase();
                          if (s === 'booked' || s.includes('book')) return true;
                          const st = stagesState.find(x => x.id === idOrName || x.name === idOrName);
                          return Boolean(st?.name?.toLowerCase().includes('book'));
                        };

                        const isCurrentBooked = isBookedVal(lead.stage_id) || isBookedVal(lead.status) || lead.status === 'closed' || Boolean((lead.raw_payload as any)?.stage?.toLowerCase?.()?.includes('book'));
                        const isTargetBooked = isBookedVal(targetStageId) || isBookedVal(targetStatus);

                        // Only optimistically update local state if NOT transitioning into or out of Booked (which requires modal confirmation)
                        if (!isCurrentBooked && !isTargetBooked) {
                          setLeads(prev => prev.map(l => l.id === lead.id ? { 
                            ...l, 
                            stage_id: targetStageId, 
                            status: targetStatus, 
                            ...(updatedRaw ? { raw_payload: updatedRaw } : {}) 
                          } : l));
                        }

                        if (onLeadUpdate) {
                          onLeadUpdate(lead.id, {
                            stage_id: targetStageId,
                            status: targetStatus,
                            ...(updatedRaw ? { raw_payload: updatedRaw } : {})
                          } as any);
                        }
                      }}
                    />
                  </div>

                  {/* Right: 4 Action Icons strictly on Mobile: Call, Direct WhatsApp, Comments, Quotation (No budget amount) */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* 1. Call Action */}
                    <a 
                      href={`tel:${lead.phone}`}
                      className="w-8 h-8 rounded-full bg-blue-500/10 hover:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center transition-all active:scale-95 border border-blue-200 dark:border-blue-900/50 cursor-pointer shrink-0"
                      title={`Call ${lead.name}`}
                    >
                      <Phone className="w-3.5 h-3.5" />
                    </a>

                    {/* 2. Direct WhatsApp Action (Opens https://wa.me/ directly) */}
                    {(() => {
                      const rawPhone = lead.phone ? String(lead.phone).replace(/[^0-9]/g, '') : '';
                      const waPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
                      return (
                        <a
                          href={`https://wa.me/${waPhone}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-8 h-8 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 text-[#25D366] flex items-center justify-center transition-all active:scale-95 border border-emerald-300 dark:border-emerald-800 cursor-pointer shrink-0"
                          title={`WhatsApp ${lead.name}`}
                        >
                          <RealWhatsAppIcon className="w-4 h-4" />
                        </a>
                      );
                    })()}

                    {/* 3. Comments & Notes Action (Opens drawer in comments mode) */}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedLead(lead);
                        setDrawerMode('comments');
                      }}
                      className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-300 flex items-center justify-center transition-all active:scale-95 border border-slate-200 dark:border-zinc-700 cursor-pointer shrink-0"
                      title="Comments & Notes"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                    </button>

                    {/* 4. Quotation Action (3-State: Final green, Drafts amber, Create gray) */}
                    {(() => {
                      const qSummary = quotationSummaryMap[lead.id];
                      const isFinal = Boolean(
                        qSummary?.hasFinal === true ||
                        lead.final_quotation_id ||
                        lead.raw_payload?.final_quotation_id
                      );
                      const cachedLeadQuotes = typeof window !== 'undefined'
                        ? (sessionStorage.getItem(`lead_quotes_cache_${lead.id}`) || localStorage.getItem(`lead_quotes_cache_${lead.id}`))
                        : null;
                      const hasCachedQuotes = Boolean(cachedLeadQuotes && cachedLeadQuotes !== '[]' && cachedLeadQuotes !== 'null');
                      const hasQuotes = (qSummary?.count || 0) > 0 || (qSummary?.versions?.length || 0) > 0 || isFinal || hasCachedQuotes || Boolean(lead.final_quotation_id || lead.raw_payload?.final_quotation_id || lead.raw_payload?.quotation_id || (lead as any).quotation_id);

                      const mobileBtnStyle = isFinal
                        ? 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 border border-emerald-300/90 shadow-2xs font-bold'
                        : hasQuotes
                          ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-400 border border-amber-300/90 shadow-2xs font-bold'
                          : 'bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700';

                      return (
                        <button
                          type="button"
                          onClick={() => setQuotationModalLead(lead)}
                          className={`w-8 h-8 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${mobileBtnStyle} shrink-0`}
                          title={isFinal ? `Final Quotation (V${qSummary?.finalVersion || 1})` : hasQuotes ? `Quotations (${qSummary?.count})` : 'Create Quotation'}
                        >
                          <FileText className="w-3.5 h-3.5" />
                        </button>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

    {/* DESKTOP GRID TABLE VIEW (MD AND UP) */}
    <div className="hidden md:block w-full relative transition-all">
      <table className="w-max min-w-full text-left border-collapse text-slate-700 dark:text-zinc-350 table-fixed">
        
        <colgroup>
          <col className="w-[50px]" />
          <col className="w-[240px]" />
          {getFilteredColumns(columns).filter(col => col.visible).map(col => {
            if (col.id === 'contact') return <col key={col.id} className="w-[280px]" />;
            if (col.id === 'form_name') return <col key={col.id} className="w-[250px]" />;
            if (col.id === 'status') return <col key={col.id} className="w-[230px]" />;
            if (col.id === 'source') return <col key={col.id} className="w-[230px]" />;
            if (col.id === 'wa_group') return <col key={col.id} className="w-[210px]" />;
            if (col.id === 'owner' || col.id === 'lead_owner') return <col key={col.id} className="w-[195px]" />;
            if (col.id === 'date') return <col key={col.id} className="w-[190px]" />;
            if (col.id === 'groom_name' || col.id === 'bride_name') return <col key={col.id} className="w-[190px]" />;
            if (col.id === 'event_type') return <col key={col.id} className="w-[220px]" />;
            if (col.id === 'event_date') return <col key={col.id} className="w-[170px]" />;
            if (col.id === 'budget') return <col key={col.id} className="w-[190px]" />;
            if (col.id === 'location' || col.id === 'venue') return <col key={col.id} className="w-[220px]" />;
            if (col.id === 'followup_sched') return <col key={col.id} className="w-[170px]" />;
            if (col.id === 'form_id' || col.id === 'page_id') return <col key={col.id} className="w-[170px]" />;
            if (col.id === 'ad_name' || col.id === 'page_name' || col.id === 'adset_name') return <col key={col.id} className="w-[230px]" />;
            if (col.id === 'campaign_name') return <col key={col.id} className="w-[250px]" />;
            if (col.id === 'company') return <col key={col.id} className="w-[190px]" />;
            if (col.type === 'meta_question') return <col key={col.id} className="w-[240px]" />;
            return <col key={col.id} className="w-[210px]" />;
          })}
          <col style={{
            width: `${Math.max(160, [
              quickActionsConfig.quotation !== false,
              quickActionsConfig.whatsapp !== false,
              quickActionsConfig.google_contact !== false,
              quickActionsConfig.wgl_alert === true,
              quickActionsConfig.followup !== false,
              quickActionsConfig.call !== false,
              quickActionsConfig.mail !== false,
              quickActionsConfig.comments !== false,
              true
            ].filter(Boolean).length * 34 + 28)}px`
          }} />
        </colgroup>

        <thead>
          <tr className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-zinc-200 bg-[#EAE6DF] dark:bg-[#1C1A18] border-b border-[#E8E5DF] dark:border-[#2C2926]">
            <th 
              className="py-4 pl-6 pr-4 text-center sticky top-0 left-0 bg-[#EAE6DF] dark:bg-[#1C1A18] z-20"
            >
              <button onClick={handleSelectAll} className="text-[#706E6A] dark:text-[#A09E9A] hover:text-[#D4AF37] dark:hover:text-[#C5A059] transition-colors">
                {selectedLeadIds.length === paginatedLeads.length && paginatedLeads.length > 0 ? (
                  <CheckSquare className="w-4.5 h-4.5 text-[#D4AF37]" />
                ) : (
                  <Square className="w-4.5 h-4.5" />
                )}
              </button>
            </th>
            
            {/* Frozen Column Name (Sticky Top & Left) */}
            <th 
              className="py-4 pl-6 pr-4 text-xs font-black sticky top-0 left-[50px] bg-[#EAE6DF] dark:bg-[#1C1A18] z-20 border-r border-[#E8E5DF] dark:border-[#2C2926] text-slate-800 dark:text-zinc-200 relative group/header select-none"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span>Lead Name</span>
                {enableHeaderFilters && (
                  <button
                    onClick={(e) => handleFilterClick('name', e)}
                    className={`p-1 rounded hover:bg-slate-50 dark:hover:bg-zinc-800 transition-colors ml-auto shrink-0 ${
                      activeHeaderFilters['name'] ? 'text-[#D4AF37] dark:text-[#C5A059]' : 'text-zinc-400 opacity-40 group-hover/header:opacity-100 hover:opacity-100'
                    }`}
                    title="Filter Name"
                  >
                    <Filter className="w-3 h-3 fill-current" />
                  </button>
                )}
              </div>
            </th>
            
            {/* Dynamic Columns headers (Sticky Top) */}
            {getFilteredColumns(columns).map((col, idx) => {
              if (!col.visible) return null;
              return (
                <th
                key={col.id}
                className={`py-4 px-4 text-xs font-black sticky top-0 bg-[#EAE6DF] dark:bg-[#1C1A18] z-10 relative group/header cursor-grab active:cursor-grabbing transition-all select-none text-slate-800 dark:text-zinc-200 ${
                  draggedColIdx === idx ? 'opacity-40 bg-[#EAE6DF]/80 dark:bg-[#1C1A18]/80 border-dashed border border-[#D4AF37]' : ''
                } ${
                  dragOverColIdx === idx ? 'border-l-2 border-l-[#D4AF37]' : ''
                }`}
                draggable
                onDragStart={(e) => handleDragStart(e, idx)}
                onDragOver={(e) => handleDragOver(e, idx)}
                onDragEnd={handleDragEnd}
                onDrop={(e) => handleDrop(e, idx)}
              >
                <div className="flex items-center justify-between gap-1.5 w-full">
                  
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    {editingHeaderId === col.id ? (
                      <input 
                        type="text"
                        value={editingHeaderVal}
                        onChange={(e) => setEditingHeaderVal(e.target.value)}
                        onBlur={() => handleSaveRename(col.id)}
                        onKeyDown={(e) => e.key === 'Enter' && handleSaveRename(col.id)}
                        className="bg-[#EAE6DF] dark:bg-[#1C1A18] text-xs text-[#1A1A1A] dark:text-[#F5F5F5] p-1 rounded w-24 focus:outline-none border border-[#E8E5DF] dark:border-[#2C2926]"
                        autoFocus
                        onClick={(e) => e.stopPropagation()}
                      />
                    ) : (
                      <span 
                        onDoubleClick={() => handleStartRename(col.id, col.label)} 
                        className="cursor-pointer hover:text-[#D4AF37] dark:hover:text-[#D4AF37] border-b border-dashed border-transparent hover:border-[#D4AF37] select-text truncate flex-1 block"
                        title="Double click to rename"
                      >
                        {col.label}
                      </span>
                    )}

                    <div className="hidden group-hover/header:flex items-center gap-0.5 ml-0.5 shrink-0">
                      <button 
                        onClick={(e) => { e.stopPropagation(); moveColumn(idx, 'left'); }}
                        className="p-0.5 hover:bg-[#FAF8F5] dark:hover:bg-[#121110] text-[#706E6A] dark:text-[#A09E9A] hover:text-[#D4AF37] rounded"
                        title="Move column left"
                      >
                        <ArrowLeft className="w-2.5 h-2.5" />
                      </button>
                      <button 
                        onClick={(e) => { e.stopPropagation(); moveColumn(idx, 'right'); }}
                        className="p-0.5 hover:bg-[#FAF8F5] dark:hover:bg-[#121110] text-[#706E6A] dark:text-[#A09E9A] hover:text-[#D4AF37] rounded"
                        title="Move column right"
                      >
                        <ArrowRight className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  </div>

                  {enableHeaderFilters && (
                    <button
                      onClick={(e) => handleFilterClick(col.id, e)}
                      className={`p-1 rounded hover:bg-slate-50 dark:hover:bg-zinc-800 transition-colors shrink-0 ${
                        activeHeaderFilters[col.id] ? 'text-[#D4AF37] dark:text-[#C5A059]' : 'text-zinc-400 opacity-40 group-hover/header:opacity-100 hover:opacity-100'
                      }`}
                      title={`Filter ${col.label}`}
                    >
                      <Filter className="w-3 h-3 fill-current" />
                    </button>
                  )}

                </div>
              </th>
            ); })}

            {/* Frozen Column Actions (Sticky Top & Right Dynamic Width) */}
            <th 
              className="py-4 px-4 text-center sticky top-0 right-0 bg-[#EAE6DF] dark:bg-[#1C1A18] z-20 border-l border-[#E8E5DF] dark:border-[#2C2926] text-slate-800 dark:text-zinc-200 shadow-[-8px_0_15px_rgba(0,0,0,0.06)] dark:shadow-[-8px_0_15px_rgba(0,0,0,0.4)]"
              style={{
                width: `${Math.max(160, [
                  quickActionsConfig.quotation !== false,
                  quickActionsConfig.whatsapp !== false,
                  quickActionsConfig.google_contact !== false,
                  quickActionsConfig.wgl_alert === true,
                  quickActionsConfig.followup !== false,
                  quickActionsConfig.call !== false,
                  quickActionsConfig.mail !== false,
                  quickActionsConfig.comments !== false,
                  true
                ].filter(Boolean).length * 34 + 28)}px`,
                minWidth: `${Math.max(160, [
                  quickActionsConfig.quotation !== false,
                  quickActionsConfig.whatsapp !== false,
                  quickActionsConfig.google_contact !== false,
                  quickActionsConfig.wgl_alert === true,
                  quickActionsConfig.followup !== false,
                  quickActionsConfig.call !== false,
                  quickActionsConfig.mail !== false,
                  quickActionsConfig.comments !== false,
                  true
                ].filter(Boolean).length * 34 + 28)}px`
              }}
            >
              Actions
            </th>
          </tr>
        </thead>

        <tbody className="divide-y divide-zinc-900 text-sm">
                {paginatedLeads.length === 0 ? (
                  <tr>
                    <td colSpan={columns.filter(c => c.visible && !PERMANENTLY_BLOCKED_KEYS.has(c.id.toLowerCase())).length + 3} className="py-16 text-center text-zinc-500 bg-[#0c0c0e]/30">
                      <div className="flex flex-col items-center gap-2">
                        <AlertCircle className="w-8 h-8 text-zinc-650" />
                        <p className="text-sm font-semibold">No photography leads match your filter criteria</p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedLeads.map((lead, rowIdx) => {
                    const isSelected = selectedLeadIds.includes(lead.id);
                    const mockOwner = getMockOwner(lead);
                    const mockCompany = getMockCompany(lead);
                    const mockAttachment = getMockAttachment(lead);
                    const activeColor = lead.custom_color;

                    return (
                      <tr 
                        key={lead.id}
                        onClick={() => {
                          setSelectedLead(lead);
                          setDrawerMode('full');
                        }}
                        className={`hover:bg-slate-50 dark:hover:bg-zinc-900/20 transition-all cursor-pointer group/row border-b border-slate-200 dark:border-zinc-900 ${
                          isSelected ? 'bg-slate-100 dark:bg-zinc-900/30' : ''
                        }`}
                      >
                        {/* Checkbox Selector */}
                        <td 
                          className={`py-2 pl-6 pr-4 text-center sticky left-0 z-10 transition-colors ${
                            isSelected 
                              ? 'bg-[#E8E4DA] dark:bg-[#1F1C1A]' 
                              : 'bg-white dark:bg-[#0c0c0e] group-hover/row:bg-slate-50 dark:group-hover/row:bg-zinc-900/20'
                          }`}
                          onClick={(e) => handleSelectRow(lead.id, e)}
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4.5 h-4.5 text-orange-500 mx-auto" />
                          ) : (
                            <Square className="w-4.5 h-4.5 text-zinc-750 group-hover/row:text-zinc-500 transition-colors mx-auto" />
                          )}
                        </td>

                        {/* Sticky Left: Lead Name Column */}
                        <td className={`py-2 pl-6 pr-4 sticky left-[50px] z-10 border-r border-slate-200 dark:border-zinc-900/60 shadow-[5px_0_10px_rgba(0,0,0,0.02)] dark:shadow-[5px_0_10px_rgba(0,0,0,0.3)] text-slate-800 dark:text-zinc-300 transition-colors overflow-hidden ${
                          isSelected 
                            ? 'bg-[#EAE8E3] dark:bg-[#1F1C1A]' 
                            : 'bg-[#F6F5F2] dark:bg-[#141211] group-hover/row:bg-[#EDEBE7] dark:group-hover/row:bg-[#1C1A18]'
                        }`}>
                          <div className="min-w-0 overflow-hidden">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span 
                                style={{ color: activeColor || 'inherit' }}
                                className="font-black text-slate-900 dark:text-white group-hover/row:text-orange-500 transition-colors truncate block text-sm max-w-[200px]"
                              >
                                {lead.name || 'Unspecified Lead'}
                              </span>
                              {lead.raw_payload?.duplicate_tag && (
                                <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-black uppercase tracking-wider bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 shrink-0">
                                  Duplicate
                                </span>
                              )}
                            </div>
                            {/* Granular Subtext visibility rendering */}
                            {renderContactSubtext(lead)}
                          </div>
                        </td>

                        {/* Dynamic Column content mapping */}
                        {getFilteredColumns(columns).map(col => {
                          if (!col.visible) return null;

                          // 1. System Columns
                          if (col.type === 'system') {
                            switch (col.id) {
                              case 'contact':
                                return (
                                  <MotionTd key={col.id} className="py-2 px-4">
                                    <div className="space-y-1.5 my-0.5">
                                      <span className="text-xs text-slate-900 dark:text-zinc-100 font-semibold font-sans flex items-center gap-1.5 whitespace-nowrap select-all">
                                        <Phone className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 shrink-0" />
                                        {lead.phone}
                                      </span>
                                      {lead.email && (
                                        <span className="text-xs text-slate-900 dark:text-zinc-100 font-semibold font-sans flex items-center gap-1.5 whitespace-nowrap select-all">
                                          <Mail className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 shrink-0" />
                                          {lead.email}
                                        </span>
                                      )}
                                    </div>
                                  </MotionTd>
                                );
                              case 'source':
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5 whitespace-nowrap text-center" onClick={(e) => e.stopPropagation()}>
                                    <CRMDropdown
                                      value={lead.source}
                                      placeholder="Select source"
                                      customAddTitle="Add Custom Lead Source"
                                      options={customSources.map(src => {
                                        const isObj = typeof src === 'object' && src !== null;
                                        const val = isObj ? (src.name || src.value) : String(src);
                                        const col = isObj ? (src.color || '#3b82f6') : '#3b82f6';
                                        return { value: val, label: val, color: col };
                                      })}
                                      onAddCustomOption={(name, color) => {
                                        if (!name.trim()) return;
                                        const trimmedName = name.trim();
                                        const newObj = { id: 'src_' + Date.now(), name: trimmedName, color: color || '#3b82f6' };
                                        const updated = [newObj, ...customSources];
                                        setCustomSources(updated as any);
                                        localStorage.setItem('leads_workspace_sources', JSON.stringify(updated));
                                        const oldSource = lead.source || 'None';
                                        handleInlineLeadEdit({ source: trimmedName }, lead.id);
                                        if (trimmedName !== oldSource) {
                                          fetch(`/api/leads/${lead.id}/activities`, {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({
                                              message: `${userEmail?.split('@')[0] || 'Studio Admin'} updated lead source from "${oldSource}" to "${trimmedName}"`,
                                              action_type: 'source_change',
                                              actor_name: userEmail?.split('@')[0] || 'Studio Admin',
                                              old_value: oldSource,
                                              new_value: trimmedName
                                            })
                                          }).then(() => {
                                            if (typeof window !== 'undefined') {
                                              window.dispatchEvent(new CustomEvent('lead_activity_logged', { detail: { leadId: lead.id } }));
                                            }
                                          }).catch(() => {});
                                        }
                                      }}
                                      onChange={(val) => {
                                        const oldSource = lead.source || 'None';
                                        handleInlineLeadEdit({ source: val }, lead.id);
                                        if (val && val !== oldSource) {
                                          fetch(`/api/leads/${lead.id}/activities`, {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({
                                              message: `${userEmail?.split('@')[0] || 'Studio Admin'} updated lead source from "${oldSource}" to "${val}"`,
                                              action_type: 'source_change',
                                              actor_name: userEmail?.split('@')[0] || 'Studio Admin',
                                              old_value: oldSource,
                                              new_value: val
                                            })
                                          }).then(() => {
                                            if (typeof window !== 'undefined') {
                                              window.dispatchEvent(new CustomEvent('lead_activity_logged', { detail: { leadId: lead.id } }));
                                            }
                                          }).catch(() => {});
                                        }
                                      }}
                                    />
                                  </MotionTd>
                                );
                              case 'form_name':
                                const rawFormId = lead.raw_payload?.form_id || (lead as any).source_form_id;
                                const rawFormName = lead.raw_payload?.form_name;

                                let formNameVal = rawFormName;
                                if (!formNameVal || /^Form #?\d+$/i.test(formNameVal) || /^\d+$/.test(formNameVal)) {
                                  if (rawFormId && formNameMap.has(String(rawFormId))) {
                                    formNameVal = formNameMap.get(String(rawFormId));
                                  }
                                }

                                if (!formNameVal) {
                                  formNameVal = rawFormId ? `Form ${rawFormId}` : (lead.source !== 'Facebook' && lead.source !== 'Google' ? lead.source : 'Meta Lead Form');
                                }

                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-blue-50 dark:bg-blue-950/60 text-[#0866FF] dark:text-blue-400 border border-blue-200 dark:border-blue-800 shadow-2xs">
                                      <Globe className="w-3.5 h-3.5 text-[#0866FF] shrink-0" />
                                      {formNameVal}
                                    </span>
                                  </MotionTd>
                                );
                              case 'status':
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5 whitespace-nowrap text-center" onClick={(e) => e.stopPropagation()}>
                                    <CRMDropdown
                                      value={resolveLeadStageValue(lead)}
                                      placeholder="Select status"
                                      disabled={isReadOnly}
                                      customAddTitle="Add Custom Status"
                                      options={[
                                        ...stagesState.map(s => ({
                                          value: s.id,
                                          label: s.name,
                                          color: s.color,
                                          isCustom: s.is_custom,
                                          created_at: s.created_at
                                        })),
                                        { value: 'archived', label: '🗄️ Archive Lead', color: '#6366f1' }
                                      ]}
                                      onAddCustomOption={async (name, color) => {
                                        const newStageObj = {
                                          id: name.toLowerCase().replace(/[^a-z0-9]/g, '_'),
                                          name: name,
                                          color: color || '#0866FF',
                                          is_custom: true,
                                          created_at: new Date().toISOString(),
                                          position: stagesState.length
                                        };
                                        const updated = [newStageObj, ...stagesState];
                                        setStagesState(updated);
                                        if (onPreferencesChange) {
                                          onPreferencesChange({ stages: updated });
                                        }
                                        const rawOldStage = lead.status || resolveLeadStageValue(lead) || 'None';
                                        const oldStageObj = stagesState.find(s => s.id === rawOldStage || s.name === rawOldStage);
                                        const oldStageName = oldStageObj?.name || rawOldStage;
                                        if (onLeadUpdate) {
                                          onLeadUpdate(lead.id, {
                                            stage_id: newStageObj.id,
                                            status: newStageObj.name as any
                                          });
                                        }
                                        fetch(`/api/leads/${lead.id}/activities`, {
                                          method: 'POST',
                                          headers: { 'Content-Type': 'application/json' },
                                          body: JSON.stringify({
                                            message: `${userEmail?.split('@')[0] || 'Studio Admin'} moved stage from "${oldStageName}" to "${newStageObj.name}"`,
                                            action_type: 'stage_change',
                                            actor_name: userEmail?.split('@')[0] || 'Studio Admin',
                                            old_value: oldStageName,
                                            new_value: newStageObj.name
                                          })
                                        }).catch(() => {});
                                      }}
                                       onChange={(val) => {
                                        const foundStage = stagesState.find(s => s.id === val || s.name === val);
                                        const targetStageId = val === 'archived' ? 'archived' : (foundStage?.id || val);
                                        const targetStatus = val === 'archived' ? ('archived' as any) : ((foundStage?.name || val) as any);
                                        const updatedRaw = val === 'archived' ? { ...(lead.raw_payload || {}), is_archived: true } : undefined;

                                        const isBookedVal = (idOrName?: string | null) => {
                                          if (!idOrName) return false;
                                          const s = String(idOrName).toLowerCase();
                                          if (s === 'booked' || s.includes('book')) return true;
                                          const st = stagesState.find(x => x.id === idOrName || x.name === idOrName);
                                          return Boolean(st?.name?.toLowerCase().includes('book'));
                                        };

                                        const isCurrentBooked = isBookedVal(lead.stage_id) || isBookedVal(lead.status) || lead.status === 'closed' || Boolean((lead.raw_payload as any)?.stage?.toLowerCase?.()?.includes('book'));
                                        const isTargetBooked = isBookedVal(targetStageId) || isBookedVal(targetStatus);

                                        // Only optimistically update local state if NOT transitioning into or out of Booked (which requires modal confirmation)
                                        if (!isCurrentBooked && !isTargetBooked) {
                                          setLeads(prev => prev.map(l => l.id === lead.id ? { 
                                            ...l, 
                                            stage_id: targetStageId, 
                                            status: targetStatus, 
                                            ...(updatedRaw ? { raw_payload: updatedRaw } : {}) 
                                          } : l));
                                        }

                                        if (onLeadUpdate) {
                                          onLeadUpdate(lead.id, {
                                            stage_id: targetStageId,
                                            status: targetStatus,
                                            ...(updatedRaw ? { raw_payload: updatedRaw } : {})
                                          } as any);
                                        }

                                        const rawOldStage = lead.status || resolveLeadStageValue(lead) || 'None';
                                        const oldStageObj = stagesState.find(s => s.id === rawOldStage || s.name === rawOldStage);
                                        const oldStageName = oldStageObj?.name || rawOldStage;
                                        if (targetStatus && targetStatus !== oldStageName) {
                                          fetch(`/api/leads/${lead.id}/activities`, {
                                            method: 'POST',
                                            headers: { 'Content-Type': 'application/json' },
                                            body: JSON.stringify({
                                              message: `${userEmail?.split('@')[0] || 'Studio Admin'} moved stage from "${oldStageName}" to "${targetStatus}"`,
                                              action_type: 'stage_change',
                                              actor_name: userEmail?.split('@')[0] || 'Studio Admin',
                                              old_value: oldStageName,
                                              new_value: targetStatus
                                            })
                                          }).then(() => {
                                            if (typeof window !== 'undefined') {
                                              window.dispatchEvent(new CustomEvent('lead_activity_logged', { detail: { leadId: lead.id } }));
                                            }
                                          }).catch(() => {});
                                        }
                                      }}
                                    />
                                  </MotionTd>
                                );
                              case 'company':
                                return (
                                  <MotionTd key={col.id} className="py-2 px-4 whitespace-nowrap">
                                    <span className="text-sm text-slate-800 dark:text-zinc-200 font-semibold block">{lead.raw_payload?.company || mockCompany}</span>
                                  </MotionTd>
                                );
                              case 'date':
                                const dateObj = new Date(lead.created_at);
                                const formattedDate = dateObj.toLocaleDateString('en-IN', {
                                  day: '2-digit', month: 'short', year: 'numeric'
                                });
                                const formattedTime = dateObj.toLocaleTimeString('en-IN', {
                                  hour: '2-digit', minute: '2-digit', hour12: true
                                });
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5">
                                    <div className="space-y-0.5 whitespace-nowrap leading-tight">
                                      <span className="block text-xs text-slate-800 dark:text-zinc-200 font-bold">{formattedDate}</span>
                                      <span className="block text-[10px] text-zinc-500 dark:text-zinc-400 font-semibold">{formattedTime}</span>
                                    </div>
                                  </MotionTd>
                                );
                              case 'address':
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5 text-sm text-slate-800 dark:text-zinc-200 font-semibold whitespace-nowrap">
                                    {lead.raw_payload?.venue || lead.raw_payload?.address || '-'}
                                  </MotionTd>
                                );
                              case 'lead_owner':
                                const currentAssignedOwner = lead.raw_payload?.lead_owner || 'Unassigned';
                                return (
                                  <MotionTd key={col.id} className="py-2 px-3 whitespace-nowrap text-left" onClick={(e) => e.stopPropagation()}>
                                    <LeadOwnerSelect
                                      value={currentAssignedOwner}
                                      leadId={lead.id}
                                      teamMembers={teamMembers}
                                      disabled={isReadOnly}
                                      onChange={(val) => {
                                        if (isReadOnly) return;
                                        handleInlineRawPayloadEdit('lead_owner', val, lead.id);
                                      }}
                                    />
                                  </MotionTd>
                                );
                              case 'groom_name':
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5 text-xs text-slate-900 dark:text-white font-bold whitespace-nowrap">
                                    {lead.raw_payload?.groom_name || '—'}
                                  </MotionTd>
                                );
                              case 'bride_name':
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5 text-xs text-slate-900 dark:text-white font-bold whitespace-nowrap">
                                    {lead.raw_payload?.bride_name || '—'}
                                  </MotionTd>
                                );
                              case 'event_type':
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 shadow-2xs">
                                      💍 {lead.raw_payload?.event_type || 'Wedding Photography'}
                                    </span>
                                  </MotionTd>
                                );
                              case 'event_date': {
                                const rawDate = (lead as any).event_date || lead.raw_payload?.event_date || lead.raw_payload?.wedding_date || lead.raw_payload?.shoot_date || lead.raw_payload?.date;
                                let displayDate = '—';
                                if (rawDate) {
                                  if (!isNaN(Date.parse(rawDate))) {
                                    displayDate = new Date(rawDate).toLocaleDateString('en-IN');
                                  } else {
                                    displayDate = String(rawDate);
                                  }
                                }
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5 text-xs text-slate-800 dark:text-zinc-200 font-semibold whitespace-nowrap">
                                    {displayDate}
                                  </MotionTd>
                                );
                              }
                              case 'budget': {
                                const resolved = getResolvedLeadBudget(lead);
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5 text-xs text-emerald-700 dark:text-emerald-400 font-bold whitespace-nowrap">
                                    {resolved || '—'}
                                  </MotionTd>
                                );
                              }
                              case 'location':
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5 text-xs text-slate-800 dark:text-zinc-200 font-semibold whitespace-nowrap">
                                    {(lead as any).location || (lead as any).city || lead.raw_payload?.location || lead.raw_payload?.city || lead.raw_payload?.event_location || lead.raw_payload?.wedding_location || '—'}
                                  </MotionTd>
                                );
                              case 'venue':
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5 text-xs text-slate-800 dark:text-zinc-200 font-semibold whitespace-nowrap">
                                    {lead.raw_payload?.venue || '—'}
                                  </MotionTd>
                                );
                              case 'attachments':
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5" onClick={(e) => e.stopPropagation()}>
                                    {mockAttachment ? (
                                      <div 
                                        className="relative inline-flex items-center gap-1.5 text-xs text-orange-400 hover:text-orange-350 underline transition-all font-mono"
                                        onMouseEnter={(e) => {
                                          const rect = e.currentTarget.getBoundingClientRect();
                                          setHoveredAttachment({
                                            leadId: lead.id,
                                            fileName: mockAttachment,
                                            x: rect.left,
                                            y: rect.top - 180
                                          });
                                        }}
                                        onMouseLeave={() => setHoveredAttachment(null)}
                                      >
                                        <FileText className="w-3.5 h-3.5 text-zinc-650 shrink-0" />
                                        <span className="whitespace-nowrap">{mockAttachment}</span>
                                      </div>
                                    ) : (
                                      <span className="text-slate-800 dark:text-zinc-200 text-sm font-semibold">-</span>
                                    )}
                                  </MotionTd>
                                );
                              
                              // SaaS Automation workflow trackers
                              case 'wa_group':
                                return (
                                  <MotionTd key={col.id} className="py-2.5 px-3.5 whitespace-nowrap text-center" onClick={(e) => e.stopPropagation()}>
                                    <CRMDropdown
                                      value={lead.whatsapp_group_id || ''}
                                      placeholder="Unassigned"
                                      allowCustomAdd={false}
                                      disabled={isReadOnly}
                                      options={[
                                        { value: '', label: 'Unassigned', color: '#64748b' },
                                        ...contactGroups.map(g => ({ value: g.id, label: `💬 ${g.group_name}`, color: '#0866ff' }))
                                      ]}
                                      onChange={(val) => {
                                        if (isReadOnly) return;
                                        const newGrp = val || null;
                                        handleInlineLeadEdit({ whatsapp_group_id: newGrp }, lead.id);
                                        fetchWaStatuses([{ ...lead, whatsapp_group_id: newGrp }]);
                                      }}
                                    />
                                  </MotionTd>
                                );
                              case 'wa_welcome':
                                const ws = (lead as any).wa_welcome_sent ?? false;
                                return (
                                  <MotionTd key={col.id} className="py-2 px-4">
                                    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9px] font-extrabold tracking-wide border uppercase ${
                                      ws ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400' : 'bg-[#FAF8F5] dark:bg-[#1C1A18] border-[#E8E5DF] dark:border-[#2C2926] text-zinc-500 dark:text-zinc-400'
                                    }`}>
                                      {ws ? 'Sent ✓' : 'Pending'}
                                    </span>
                                  </MotionTd>
                                );
                              case 'google_sync':
                                const isGoogleSynced = Boolean((lead as any).google_synced || lead.raw_payload?.google_synced);
                                return (
                                  <MotionTd key={col.id} className="py-2 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                                    <button
                                      onClick={() => handleOpenGoogleContactsModal(lead)}
                                      title={isGoogleSynced ? "Already Synced to Google Contacts (Click to view details)" : "Click to Sync Google Contact"}
                                      className={`inline-flex px-1.5 py-1.5 rounded-lg border transition-all cursor-pointer ${
                                        isGoogleSynced 
                                          ? 'bg-blue-500/10 hover:bg-blue-500/20 dark:bg-blue-950/80 border-blue-200 dark:border-blue-700 text-blue-600 dark:text-blue-400 ring-1 ring-blue-400/40 shadow-2xs' 
                                          : 'bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white shadow-2xs'
                                      }`}
                                    >
                                      <UserCheck className={`w-3.5 h-3.5 ${isGoogleSynced ? 'text-blue-600 dark:text-blue-400' : 'text-zinc-500 dark:text-zinc-400'}`} />
                                    </button>
                                  </MotionTd>
                                );
                              case 'wgl_status':
                                const wg = (lead as any).wgl_dispatched ?? false;
                                return (
                                  <MotionTd key={col.id} className="py-2 px-4">
                                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[9px] font-extrabold tracking-wide uppercase border ${
                                      wg ? 'bg-green-600/15 border-green-500/20 text-green-600 dark:text-green-400' : 'bg-white dark:bg-[#1C1A18] border-[#E8E5DF] dark:border-[#2C2926] text-zinc-400 dark:text-zinc-500'
                                    }`}>
                                      {wg ? 'WGL Alert ✅' : 'No WGL Alert'}
                                    </span>
                                  </MotionTd>
                                );
                              case 'followup_sched':
                                return (
                                  <MotionTd key={col.id} className="py-2 px-4" onClick={(e) => e.stopPropagation()}>
                                    <button
                                      onClick={() => handleOpenFollowupTimeline(lead)}
                                      className="p-1 px-2 text-[10px] font-extrabold tracking-wide uppercase bg-white dark:bg-[#1C1A18] hover:bg-[#FAF8F5] dark:hover:bg-[#2C2926] hover:text-[#1A1A1A] dark:hover:text-white border border-[#E8E5DF] dark:border-[#2C2926] rounded-lg text-zinc-500 dark:text-zinc-400 flex items-center gap-1 shadow-sm transition-all"
                                    >
                                      <Clock className="w-3 h-3 text-[#D4AF37]" />
                                      Timeline
                                    </button>
                                  </MotionTd>
                                );
                              default:
                                return <td key={col.id} className="py-2 px-4">-</td>;
                            }
                          }

                          // 2. Facebook Form Field & Custom Questions Ingested Auto-Columns
                          if (col.type === 'meta' || col.type === 'meta_question') {
                            const metaKey = col.id.replace(/^meta_/, '');
                            const getMetaVal = () => {
                              const payload = lead.raw_payload || {};
                              const metaPayload = (lead as any).raw_meta_payload || {};

                              // Special column handlers
                              if (col.id === 'field_data') {
                                const fd = payload.field_data || metaPayload.field_data;
                                if (Array.isArray(fd)) {
                                  const summary = fd
                                    .map((item: any) => {
                                      const n = item?.name || item?.key || '';
                                      const v = Array.isArray(item?.values) ? item.values[0] : item?.value ?? item?.val ?? '';
                                      return n && v ? `${n}: ${v}` : '';
                                    })
                                    .filter(Boolean)
                                    .join(' | ');
                                  return summary || '—';
                                }
                                if (typeof fd === 'object' && fd !== null) {
                                  return JSON.stringify(fd);
                                }
                                return String(fd || '—');
                              }

                              if (col.id === 'form_name') {
                                const rawFormId = payload.form_id || (lead as any).source_form_id;
                                let nameVal = payload.form_name;
                                if (!nameVal || /^Form #?\d+$/i.test(nameVal) || /^\d+$/.test(nameVal)) {
                                  if (rawFormId && formNameMap.has(String(rawFormId))) {
                                    nameVal = formNameMap.get(String(rawFormId));
                                  }
                                }
                                return nameVal || (rawFormId ? `Form ${rawFormId}` : 'Meta Lead Form');
                              }
                              if (col.id === 'ad_name') {
                                return payload.ad_name || payload.ad_id || metaPayload.ad_name || '—';
                              }
                              if (col.id === 'form_id') {
                                return payload.form_id || (lead as any).source_form_id || '—';
                              }
                              if (col.id === 'page_id') {
                                return payload.page_id || '—';
                              }
                              if (col.id === 'page_name') {
                                return payload.page_name || '—';
                              }
                              if (col.id === 'adset_name') {
                                return payload.adset_name || payload.adset_id || metaPayload.adset_name || '—';
                              }
                              if (col.id === 'campaign_name') {
                                return payload.campaign_name || payload.campaign_id || metaPayload.campaign_name || '—';
                              }
                              const smart = getSmartQuestionHeader(col.id);

                              // If column represents budget, resolve via unified helper
                              if (smart.key === 'budget' || col.id.toLowerCase().includes('budget') || col.id.toLowerCase().includes('price')) {
                                const resolvedB = getResolvedLeadBudget(lead);
                                if (resolvedB) return resolvedB;
                              }
                              const extractFromFieldData = (fdArray: any[]) => {
                                if (!Array.isArray(fdArray)) return null;
                                const colLower = col.id.toLowerCase().replace(/[^a-z0-9]/g, '');
                                for (const item of fdArray) {
                                  const fieldName = item?.name || item?.key || '';
                                  const fLower = fieldName.toLowerCase().replace(/[^a-z0-9]/g, '');
                                  const val = Array.isArray(item?.values) ? item.values[0] : item?.value ?? item?.val;
                                  if (val !== undefined && val !== null && val !== '') {
                                    if (fLower === colLower || (smart.key && fLower.includes(smart.key))) {
                                      return String(val);
                                    }
                                  }
                                }
                                return null;
                              };

                              const fromFd = extractFromFieldData(payload.field_data) || extractFromFieldData(metaPayload.field_data);
                              if (fromFd) return fromFd;

                              if (payload[col.id] !== undefined && payload[col.id] !== null) return payload[col.id];
                              if (metaPayload[col.id] !== undefined && metaPayload[col.id] !== null) return metaPayload[col.id];

                              if (payload[metaKey] !== undefined && payload[metaKey] !== null) return payload[metaKey];
                              if (metaPayload[metaKey] !== undefined && metaPayload[metaKey] !== null) return metaPayload[metaKey];

                              if (payload[smart.key] !== undefined && payload[smart.key] !== null) return payload[smart.key];
                              if (metaPayload[smart.key] !== undefined && metaPayload[smart.key] !== null) return metaPayload[smart.key];

                              // Fuzzy match key in raw_payload
                              const colLower = col.id.toLowerCase().replace(/[^a-z0-9]/g, '');
                              for (const k of Object.keys(payload)) {
                                if (k === 'field_data') continue;
                                const kLower = k.toLowerCase().replace(/[^a-z0-9]/g, '');
                                if (kLower === colLower || (smart.key && kLower.includes(smart.key))) {
                                  return payload[k];
                                }
                              }

                              return '—';
                            };

                            const rawMetaVal = getMetaVal();
                            let metaVal: string;
                            if (typeof rawMetaVal === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(rawMetaVal)) {
                              const parsedDate = new Date(rawMetaVal);
                              const fDate = parsedDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
                              const fTime = parsedDate.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
                              return (
                                <MotionTd key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                  <div className="space-y-0.5 whitespace-nowrap leading-tight">
                                    <span className="block text-xs text-slate-800 dark:text-zinc-200 font-bold">{fDate}</span>
                                    <span className="block text-[10px] text-zinc-500 dark:text-zinc-400 font-semibold">{fTime}</span>
                                  </div>
                                </MotionTd>
                              );
                            }
                            metaVal = String(rawMetaVal);
                            return (
                              <MotionTd key={col.id} className="py-2.5 px-3.5 whitespace-nowrap">
                                <span className="inline-flex items-center px-2.5 py-1 rounded-xl text-xs font-bold bg-slate-100 dark:bg-zinc-800/80 text-slate-800 dark:text-zinc-200 border border-slate-200/60 dark:border-zinc-700/50 shadow-2xs">
                                  {metaVal}
                                </span>
                              </MotionTd>
                            );
                          }

                          // 3. User Defined Custom Columns
                          if (col.type && col.type.startsWith('custom_')) {
                            const customVal = lead.raw_payload?.[col.id] || '';
                            
                            // Color Picker highlight type
                            if (col.type === 'custom-color') {
                              return (
                                <MotionTd key={col.id} className="py-2 px-4" onClick={(e) => e.stopPropagation()}>
                                  <div className="flex items-center gap-2">
                                    <input 
                                      type="color"
                                      value={customVal || '#71717a'}
                                      onChange={(e) => {
                                        // Save to raw payload
                                        handleInlineRawPayloadEdit(col.id, e.target.value, lead.id);
                                        // Highlight name color directly
                                        handleInlineLeadEdit({ custom_color: e.target.value }, lead.id);
                                      }}
                                      className="w-6 h-6 border-none bg-transparent cursor-pointer shrink-0"
                                      title="Click to color highlight lead name text"
                                    />
                                    <span className="text-[10px] font-mono text-zinc-500 uppercase">{customVal || 'Select Color'}</span>
                                  </div>
                                </MotionTd>
                              );
                            }

                            // Dynamic Dropdown options list type
                            if (col.type === 'custom-dropdown') {
                              return (
                                <MotionTd key={col.id} className="py-2.5 px-3.5 whitespace-nowrap text-center" onClick={(e) => e.stopPropagation()}>
                                  <CRMDropdown
                                    value={customVal}
                                    placeholder="Select option"
                                    allowCustomAdd={false}
                                    options={(col.options || []).map(opt => ({ value: opt, label: opt }))}
                                    onChange={(val) => handleInlineRawPayloadEdit(col.id, val, lead.id)}
                                  />
                                </MotionTd>
                              );
                            }

                            // Custom Text field type
                            return (
                              <MotionTd key={col.id} className="py-2 px-4" onClick={(e) => e.stopPropagation()}>
                                <input 
                                  type="text"
                                  placeholder="..."
                                  value={customVal}
                                  onChange={(e) => handleInlineRawPayloadEdit(col.id, e.target.value, lead.id)}
                                  className="bg-slate-50 dark:bg-zinc-950/50 border border-[#E8E5DF] dark:border-[#2C2926] hover:border-slate-450 dark:hover:border-zinc-700 focus:border-slate-400 dark:focus:border-zinc-700 text-sm font-semibold text-slate-900 dark:text-white p-1 rounded w-auto min-w-[120px] focus:outline-none"
                                />
                              </MotionTd>
                            );
                          }

                          return null;
                        })}

                        {/* Sticky Right: Column Actions (Dynamic Width) */}
                        <td 
                          className={`py-2 px-3 text-right sticky right-0 z-10 border-l border-[#E8E5DF] dark:border-[#2C2926] shadow-[-8px_0_15px_rgba(0,0,0,0.06)] dark:shadow-[-8px_0_15px_rgba(0,0,0,0.4)] transition-colors whitespace-nowrap ${
                            isSelected 
                              ? 'bg-[#EAE8E3] dark:bg-[#1F1C1A]' 
                              : 'bg-[#FAF8F5] dark:bg-[#121110] group-hover/row:bg-[#EAE6DF] dark:group-hover/row:bg-[#1C1A18]'
                          }`}
                          style={{
                            width: `${Math.max(160, [
                              quickActionsConfig.quotation !== false,
                              quickActionsConfig.whatsapp !== false,
                              quickActionsConfig.google_contact !== false,
                              quickActionsConfig.wgl_alert === true,
                              quickActionsConfig.followup !== false,
                              quickActionsConfig.call !== false,
                              quickActionsConfig.mail !== false,
                              quickActionsConfig.comments !== false,
                              true
                            ].filter(Boolean).length * 34 + 28)}px`,
                            minWidth: `${Math.max(160, [
                              quickActionsConfig.quotation !== false,
                              quickActionsConfig.whatsapp !== false,
                              quickActionsConfig.google_contact !== false,
                              quickActionsConfig.wgl_alert === true,
                              quickActionsConfig.followup !== false,
                              quickActionsConfig.call !== false,
                              quickActionsConfig.mail !== false,
                              quickActionsConfig.comments !== false,
                              true
                            ].filter(Boolean).length * 34 + 28)}px`
                          }}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-end gap-1 w-full flex-nowrap">
                            
                            {/* Lead Quotations Management Action (3-State: Default dark gray, Draft orange, Final green) */}
                            {quickActionsConfig.quotation !== false && (() => {
                              const qSummary = quotationSummaryMap[lead.id];
                              const isFinal = Boolean(
                                qSummary?.hasFinal === true ||
                                lead.final_quotation_id ||
                                lead.raw_payload?.final_quotation_id
                              );
                              const cachedLeadQuotes = typeof window !== 'undefined'
                        ? (sessionStorage.getItem(`lead_quotes_cache_${lead.id}`) || localStorage.getItem(`lead_quotes_cache_${lead.id}`))
                        : null;
                              const hasCachedQuotes = Boolean(cachedLeadQuotes && cachedLeadQuotes !== '[]' && cachedLeadQuotes !== 'null');
                              const hasQuotes = (qSummary?.count || 0) > 0 || (qSummary?.versions?.length || 0) > 0 || isFinal || hasCachedQuotes || Boolean(lead.final_quotation_id || lead.raw_payload?.final_quotation_id || lead.raw_payload?.quotation_id || (lead as any).quotation_id);

                              const btnClass = isFinal
                                ? 'border-emerald-300/80 dark:border-emerald-700/60 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 text-emerald-600 dark:text-emerald-400 shadow-2xs font-bold'
                                : hasQuotes
                                  ? 'border-amber-300/80 dark:border-amber-700/60 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 text-amber-600 dark:text-amber-400 shadow-2xs font-bold'
                                  : 'border-slate-200 dark:border-zinc-700 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-300';

                              const tooltipText = isFinal
                                ? `Final Quotation (V${qSummary?.finalVersion || 1})`
                                : hasQuotes
                                  ? `Quotations (${qSummary?.count || qSummary?.versions?.length || 1} versions)`
                                  : 'Create Quotation';

                              return (
                                <PremiumTooltip content={tooltipText}>
                                  <MotionButton 
                                    whileHover={{ scale: 1.1 }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setQuotationModalLead(lead);
                                    }}
                                    className={`w-7 h-7 inline-flex items-center justify-center shrink-0 rounded-lg border transition-all cursor-pointer ${btnClass}`}
                                  >
                                    <FileText className="w-3.5 h-3.5 shrink-0" />
                                  </MotionButton>
                                </PremiumTooltip>
                              );
                            })()}

                            {/* WhatsApp Welcome Message Quick Action */}
                            {quickActionsConfig.whatsapp !== false && (() => {
                              const hasGroup = Boolean(lead.whatsapp_group_id);
                              const waStat = hasGroup ? waStatuses[lead.id]?.welcome : null;
                              const isStopped = waStat?.status === 'stopped';
                              const isFailed = !isStopped && waStat?.status === 'failed';
                              const isPending = !isStopped && waStat?.status === 'pending';
                              const isSent = !isStopped && (waStat?.status === 'sent' || (!waStat && hasGroup && Boolean(lead.wa_welcome_sent || lead.raw_payload?.wa_welcome_sent)));

                              const statusColorClass = !hasGroup
                                ? 'bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-500 dark:text-zinc-400 border-slate-200 dark:border-zinc-700'
                                : isStopped
                                  ? 'bg-rose-600/15 hover:bg-rose-600/25 dark:bg-rose-950/90 text-rose-700 dark:text-rose-300 border-rose-400 dark:border-rose-700 ring-1 ring-rose-500/50 shadow-2xs'
                                : isFailed
                                  ? 'bg-red-100 hover:bg-red-200 dark:bg-red-950/80 text-red-600 dark:text-red-400 border-red-300 dark:border-red-800 ring-1 ring-red-400/40 shadow-2xs'
                                  : isPending
                                    ? 'bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 border-amber-300 dark:border-amber-800 ring-1 ring-amber-400/40 shadow-2xs'
                                    : isSent
                                      ? 'bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800 ring-1 ring-emerald-400/40 shadow-2xs'
                                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-500 dark:text-zinc-400 border-slate-200 dark:border-zinc-700';

                              const tooltipText = !hasGroup
                                ? 'WhatsApp Welcome Message: Unassigned (No contact group)'
                                : isStopped
                                  ? '⛔ Stopped Workflow (Welcome Flow Stopped — Click to view/resume)'
                                : isFailed
                                  ? 'WhatsApp Welcome Message: Failed (Click for Timeline)'
                                  : isPending
                                    ? 'WhatsApp Welcome Message: Scheduled / Pending (Click for Timeline)'
                                    : isSent
                                      ? 'WhatsApp Welcome Message: Sent ✓ (Click for Timeline)'
                                      : 'WhatsApp Welcome Message: Not sent (Click for Timeline)';

                              return (
                                <PremiumTooltip content={tooltipText}>
                                  <button
                                    onClick={() => handleOpenWelcomeTimeline(lead)}
                                    className={`relative w-7 h-7 inline-flex items-center justify-center shrink-0 rounded-lg border transition-all cursor-pointer ${statusColorClass}`}
                                    title={tooltipText}
                                  >
                                    <div className="relative flex items-center justify-center w-4 h-4">
                                      <Send className="w-3.5 h-3.5" />
                                      <div className="absolute -bottom-1 -right-1 bg-white dark:bg-zinc-900 rounded-full p-[0.5px] shadow-2xs leading-none">
                                        {isStopped ? (
                                          <span className="block w-2.5 h-2.5 rounded-full bg-rose-600 text-[7px] text-white font-black flex items-center justify-center leading-none">✕</span>
                                        ) : (
                                          <RealWhatsAppIcon className="w-2 h-2" />
                                        )}
                                      </div>
                                    </div>
                                  </button>
                                </PremiumTooltip>
                              );
                            })()}

                            {/* Google Contact Sync Quick Action */}
                            {quickActionsConfig.google_contact !== false && (
                              (() => {
                                const isGoogleSynced = Boolean((lead as any).google_synced || lead.raw_payload?.google_synced);
                                return (
                                  <PremiumTooltip content={isGoogleSynced ? "Already Synced to Google Contacts (Click to view)" : "Sync Lead to Google Contacts"}>
                                    <button
                                      onClick={() => handleOpenGoogleContactsModal(lead)}
                                      className={`w-7 h-7 inline-flex items-center justify-center shrink-0 rounded-lg border transition-all cursor-pointer ${
                                        isGoogleSynced 
                                          ? 'bg-blue-500/10 hover:bg-blue-500/20 dark:bg-blue-950/80 border-blue-200 dark:border-blue-700 text-blue-600 dark:text-blue-400 ring-1 ring-blue-400/40 shadow-2xs' 
                                          : 'bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                                      }`}
                                    >
                                      <UserCheck className={`w-3.5 h-3.5 shrink-0 ${isGoogleSynced ? 'text-blue-600 dark:text-blue-400' : 'text-slate-700 dark:text-zinc-400'}`} />
                                    </button>
                                  </PremiumTooltip>
                                );
                              })()
                            )}

                            {/* WGL Status / Dispatch Quick Action */}
                            {quickActionsConfig.wgl_alert === true && (
                              <PremiumTooltip content={(lead as any).wgl_dispatched ? "WGL Alert Active" : "Dispatch WGL Alert"}>
                                <button
                                  onClick={() => handleWglDispatch(lead)}
                                  className={`w-7 h-7 inline-flex items-center justify-center shrink-0 rounded-lg border transition-all ${
                                    (lead as any).wgl_dispatched 
                                      ? 'bg-amber-100 dark:bg-amber-950 border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-400' 
                                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:text-amber-600'
                                  }`}
                                >
                                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                </button>
                              </PremiumTooltip>
                            )}

                            {/* WA Follow-up Quick Action */}
                            {quickActionsConfig.followup !== false && (() => {
                              const hasGroup = Boolean(lead.whatsapp_group_id);
                              const fStat = hasGroup ? waStatuses[lead.id]?.followup : null;
                              const stoppedList: any[] = (waStatuses[lead.id] as any)?.stoppedWorkflows || [];
                              const isStopped = fStat?.status === 'stopped' || stoppedList.length > 0;
                              const isFailed = !isStopped && (fStat?.status === 'failed' || (fStat?.failedSteps && fStat.failedSteps > 0));
                              const isRunning = !isStopped && (fStat?.status === 'running' || (fStat?.pendingSteps && fStat.pendingSteps > 0));
                              const isCompleted = !isStopped && fStat?.status === 'completed' && !isRunning && !isFailed;
                              const stoppedNames = stoppedList.map((s: any) => s.workflow_name).filter(Boolean).join(', ');

                              const statusColorClass = !hasGroup
                                ? 'bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-500 dark:text-zinc-400 border-slate-200 dark:border-zinc-700'
                                : isStopped
                                  ? 'bg-rose-600/15 hover:bg-rose-600/25 dark:bg-rose-950/90 text-rose-700 dark:text-rose-300 border-rose-400 dark:border-rose-700 ring-1 ring-rose-500/50 shadow-2xs'
                                : isFailed
                                  ? 'bg-red-100 hover:bg-red-200 dark:bg-red-950/80 text-red-600 dark:text-red-400 border-red-300 dark:border-red-800 ring-1 ring-red-400/40 shadow-2xs'
                                  : isRunning
                                    ? 'bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/80 text-amber-600 dark:text-amber-400 border-amber-300 dark:border-amber-800 ring-1 ring-amber-400/40 shadow-2xs'
                                    : isCompleted
                                      ? 'bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800 ring-1 ring-emerald-400/40 shadow-2xs'
                                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-500 dark:text-zinc-400 border-slate-200 dark:border-zinc-700';

                              const tooltipText = !hasGroup
                                ? 'WA Follow-up: Unassigned (No contact group)'
                                : isStopped
                                  ? `⛔ Stopped Flow${stoppedNames ? ` (${stoppedNames})` : ''} — Click to view/resume`
                                : isFailed
                                  ? 'WA Follow-up: Failed Steps (Click for Timeline)'
                                  : isRunning
                                    ? `WA Follow-up: In Progress (${fStat?.pendingSteps ?? '—'} pending) (Click for Timeline)`
                                    : isCompleted
                                      ? 'WA Follow-up: All Completed ✓ (Click for Timeline)'
                                      : 'WA Follow-up: Not started (Click for Timeline)';

                              return (
                                <PremiumTooltip content={tooltipText}>
                                  <button
                                    onClick={() => handleOpenFollowupTimeline(lead)}
                                    className={`relative w-7 h-7 inline-flex items-center justify-center shrink-0 rounded-lg border transition-all cursor-pointer ${statusColorClass}`}
                                    title={tooltipText}
                                  >
                                    <div className="relative flex items-center justify-center w-4 h-4">
                                      <Clock className="w-3.5 h-3.5 shrink-0" />
                                      <div className="absolute -bottom-1 -right-1 bg-white dark:bg-zinc-900 rounded-full p-[0.5px] shadow-2xs leading-none">
                                        {isStopped ? (
                                          <span className="block w-2.5 h-2.5 rounded-full bg-rose-600 text-[7px] text-white font-black flex items-center justify-center leading-none">✕</span>
                                        ) : (
                                          <RealWhatsAppIcon className="w-2 h-2" />
                                        )}
                                      </div>
                                    </div>
                                  </button>
                                </PremiumTooltip>
                              );
                            })()}

                            <div className="h-4 w-[1px] bg-slate-200 dark:bg-zinc-800 mx-1 shrink-0" />

                            {/* PhoneCall Selector */}
                            {quickActionsConfig.call !== false && (
                              <div className="relative shrink-0">
                                <PremiumTooltip content="Call / WhatsApp Options">
                                  <button 
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      togglePhoneActionMenu(lead, e.currentTarget);
                                    }}
                                    className={`w-7 h-7 inline-flex items-center justify-center shrink-0 rounded-lg border transition-all ${
                                      phoneActionMenu?.lead.id === lead.id
                                        ? 'bg-emerald-100 dark:bg-emerald-950 border-emerald-400 text-emerald-600 ring-2 ring-emerald-500/20'
                                        : 'border-slate-200 dark:border-zinc-700 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 hover:text-emerald-600'
                                    }`}
                                  >
                                    <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                                  </button>
                                </PremiumTooltip>
                              </div>
                            )}

                            {/* Mail Lead */}
                            {quickActionsConfig.mail !== false && (
                              <PremiumTooltip content={lead.email ? "Email Lead" : "No Email Address"}>
                                {lead.email ? (
                                  <a 
                                    href={`mailto:${lead.email}`}
                                    className="w-7 h-7 inline-flex items-center justify-center shrink-0 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 hover:text-blue-500 transition-all"
                                  >
                                    <Mail className="w-3.5 h-3.5 shrink-0" />
                                  </a>
                                ) : (
                                  <button 
                                    disabled
                                    className="w-7 h-7 inline-flex items-center justify-center shrink-0 rounded-lg border border-slate-200/50 dark:border-zinc-800 bg-slate-100/50 dark:bg-zinc-900 text-zinc-400 dark:text-zinc-600 cursor-not-allowed"
                                  >
                                    <Mail className="w-3.5 h-3.5 shrink-0" />
                                  </button>
                                )}
                              </PremiumTooltip>
                            )}

                            {/* Comments Logger Quick Action */}
                            {quickActionsConfig.comments !== false && (
                              <PremiumTooltip content="Comments & Reminders Timeline">
                                <MotionButton 
                                  whileHover={{ scale: 1.1 }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedLead(lead);
                                    setDrawerMode('comments');
                                  }}
                                  className="w-7 h-7 inline-flex items-center justify-center shrink-0 rounded-lg border border-[#E8E5DF] dark:border-[#2C2926] bg-white hover:bg-slate-50 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-[#1A1A1A] dark:text-zinc-200 hover:text-[#D4AF37] dark:hover:text-[#C5A059] transition-all"
                                >
                                  <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                                </MotionButton>
                              </PremiumTooltip>
                            )}

                            {/* Proper 3-Dots Dropdown Context Menu */}
                            <div className="relative shrink-0">
                              <PremiumTooltip content="More Actions">
                                <MotionButton 
                                  whileHover={{ scale: 1.1 }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleRowActionMenu(lead, e.currentTarget);
                                  }}
                                  className={`w-7 h-7 inline-flex items-center justify-center shrink-0 rounded-lg border transition-all cursor-pointer ${
                                    rowActionMenu?.lead.id === lead.id
                                      ? 'border-[#D4AF37] dark:border-[#C5A059] bg-amber-50 dark:bg-amber-950/40 text-[#D4AF37] dark:text-[#C5A059] ring-2 ring-[#D4AF37]/30'
                                      : 'border-[#E8E5DF] dark:border-[#2C2926] bg-white hover:bg-slate-50 dark:bg-zinc-900 dark:hover:bg-zinc-800 text-[#1A1A1A] dark:text-zinc-200 hover:text-[#D4AF37] dark:hover:text-[#C5A059]'
                                  }`}
                                >
                                  <MoreHorizontal className="w-3.5 h-3.5 shrink-0" />
                                </MotionButton>
                              </PremiumTooltip>
                            </div>
                          </div>
                        </td>

                      </tr>
                    );
                  })
                )}
              </tbody>

            </table>

          {/* Synced scrollbar removed from here to escape backdrop-filter containing block context */}

          {/* Infinite Scroll Loading & Status Indicator */}
          {loadingMore && (
            <div className="py-3 px-4 flex items-center justify-center gap-2.5 text-xs font-bold text-amber-600 dark:text-amber-400 bg-amber-50/90 dark:bg-amber-950/60 border-t border-amber-200 dark:border-amber-900/50 sticky bottom-0 z-20 backdrop-blur-md shadow-lg">
              <RefreshCw className="w-4 h-4 animate-spin text-amber-500" />
              <span>Loading 100 more leads...</span>
            </div>
          )}

          {/* Pagination replaced by Load Info for Infinite Scroll */}
          <div className="flex items-center justify-between mt-4 text-xs text-slate-500 dark:text-zinc-500 px-4 py-3 border-t border-slate-200 dark:border-zinc-900/40">
            <div className="font-semibold text-slate-600 dark:text-zinc-400">
              Showing {leads.length} leads
            </div>
            {hasMore && !loadingMore && (
              <div className="text-amber-600 dark:text-amber-400 animate-pulse font-medium flex items-center gap-1.5">
                <span>Scroll down to load next 100 leads</span>
              </div>
            )}
          </div>
        </div>
      </>
    ) : (
      
      /* ---------------------------------------------------- */
      /* TEAM TASKS GRID VIEW                                 */
      /* ---------------------------------------------------- */
      <div className="p-6 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 shadow-xl dark:shadow-2xl space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-zinc-900">
          <div>
            <h3 className="text-sm font-black uppercase text-orange-500 tracking-wider">Workspace Team Tasks Command Grid</h3>
            <p className="text-[10px] text-zinc-500 font-mono mt-0.5">Vector Isolation: Personal, Project-Specific, Field Assignments</p>
          </div>
        </div>
        <TeamTasksManager 
          workspaceId={leads[0]?.workspace_id || '00000000-0000-0000-0000-000000000000'} 
          userEmail={userEmail} 
        />
      </div>
    )}
  </div>

      {/* Bulk Actions Sliding Dock */}
      <AnimatePresenceComponent>
        {selectedLeadIds.length > 0 && (
          <MotionDiv
            initial={{ y: 80, opacity: 0, x: '-50%' }}
            animate={{ y: 0, opacity: 1, x: '-50%' }}
            exit={{ y: 80, opacity: 0, x: '-50%' }}
            transition={{ type: 'spring', damping: 22, stiffness: 200 }}
            className="fixed bottom-6 left-1/2 z-40 bg-white/95 dark:bg-[#121110]/95 border border-[#E8E5DF] dark:border-[#2C2926] text-[#1A1A1A] dark:text-[#F5F5F5] shadow-[0_20px_50px_rgba(0,0,0,0.12)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.8)] px-5 py-3.5 rounded-2xl flex items-center gap-5 backdrop-blur-md w-[90%] max-w-xl justify-between"
          >
            <div className="flex items-center gap-2">
              <div className="w-5 h-5 rounded-full bg-[#D4AF37] dark:bg-[#C5A059] text-white flex items-center justify-center text-[10px] font-black">
                {selectedLeadIds.length}
              </div>
              <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">Selected</span>
            </div>

            {/* Actions panel */}
            <div className="flex items-center gap-2">
              
              {/* Bulk Status Update */}
              <div className="relative">
                <button
                  onClick={() => setShowBulkStatusMenu(!showBulkStatusMenu)}
                  className="px-3 py-1.5 bg-[#FAF8F5]/80 hover:bg-[#FAF8F5]/95 dark:bg-[#1C1A18]/80 dark:hover:bg-[#23201D] border border-[#E8E5DF] dark:border-[#2C2926] rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 text-slate-700 dark:text-zinc-350"
                >
                  <Tag className="w-3.5 h-3.5 text-[#D4AF37] dark:text-[#C5A059]" />
                  Stage
                  <ChevronDown className="w-3 h-3 text-zinc-400 dark:text-zinc-500" />
                </button>
                
                {showBulkStatusMenu && (
                  <div className="absolute bottom-11 right-0 w-36 bg-white dark:bg-[#121110] border border-[#E8E5DF] dark:border-[#2C2926] rounded-xl p-1.5 shadow-2xl flex flex-col gap-1 z-50">
                    {['new', 'contacted', 'warm', 'hot', 'closed', 'lost'].map(st => (
                      <button
                        key={st}
                        disabled={isBulkProcessing}
                        onClick={() => handleBulkUpdateStatus(st as LeadStatus)}
                        className="w-full text-left p-1.5 hover:bg-[#FAF8F5] dark:hover:bg-zinc-900 rounded-md text-[11px] font-semibold text-slate-600 dark:text-zinc-400 capitalize transition-colors"
                      >
                        {st === 'contacted' ? 'Open' : st === 'warm' ? 'In Progress' : st}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Bulk Group Update */}
              <button
                onClick={() => setBulkGroupModalOpen(true)}
                className="px-3 py-1.5 bg-[#FAF8F5]/80 hover:bg-[#FAF8F5]/95 dark:bg-[#1C1A18]/80 dark:hover:bg-[#23201D] border border-[#E8E5DF] dark:border-[#2C2926] rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 text-slate-700 dark:text-zinc-350 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                WA Group
              </button>

              {/* Bulk Export */}
              <button
                onClick={handleBulkExport}
                className="px-3 py-1.5 bg-[#FAF8F5]/80 hover:bg-[#FAF8F5]/95 dark:bg-[#1C1A18]/80 dark:hover:bg-[#23201D] border border-[#E8E5DF] dark:border-[#2C2926] rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 text-slate-700 dark:text-zinc-350"
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </button>

              {/* Bulk Delete */}
              <button
                onClick={handleBulkDelete}
                disabled={isBulkProcessing}
                className="p-1.5 bg-white hover:bg-rose-50 dark:bg-zinc-900 dark:hover:bg-rose-950/20 border border-[#E8E5DF] dark:border-[#2C2926] hover:border-rose-300 dark:hover:border-rose-900/30 text-rose-500 rounded-lg transition-colors"
              >
                <Trash2 className="w-4 h-4" />
              </button>

              <div className="h-5 w-[1px] bg-[#E8E5DF] dark:bg-[#2C2926] mx-1" />

              {/* Dismiss selection */}
              <button
                onClick={() => setSelectedLeadIds([])}
                className="p-1.5 hover:bg-slate-100 dark:hover:bg-zinc-900 rounded-lg text-zinc-400 hover:text-slate-900 dark:hover:text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>

            </div>
          </MotionDiv>
        )}
      </AnimatePresenceComponent>

      {/* Manual Lead Creation Modal Dialog */}
      <AnimatePresenceComponent>
        {createModalOpen && (
          <>
            <MotionDiv 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setCreateModalOpen(false)}
              className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-md transition-all"
            />
            <MotionDiv
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              className="fixed inset-0 m-auto z-50 w-full max-w-2xl h-fit max-h-[92vh] bg-[#FAF8F5] dark:bg-[#1C1A18] border border-[#E8E5DF] dark:border-[#2C2926] p-6 md:p-7 rounded-3xl shadow-[0_25px_70px_rgba(0,0,0,0.18)] overflow-y-auto space-y-6 text-slate-800 dark:text-zinc-100 font-sans"
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-4 border-b border-[#E8E5DF] dark:border-[#2C2926]">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#D4AF37]/20 to-[#C5A059]/40 border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37] shadow-sm">
                    <UserPlus className="w-5 h-5 stroke-[2.5]" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white tracking-tight">
                      Add New Lead Record
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 font-medium">
                      Enter client details, contact information, and event specifications
                    </p>
                  </div>
                </div>
                <button 
                  onClick={() => setCreateModalOpen(false)} 
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-[#EAE6DF] dark:hover:bg-[#252320] transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-5 text-xs">
                
                {/* 1. Client Details Section */}
                <div className="space-y-3">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#D4AF37] dark:text-[#C5A059] flex items-center gap-1.5">
                    👤 Client Contact Information
                  </span>
                  
                  {/* Lead Name */}
                  <div className="space-y-1">
                    <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold">
                      Lead Name <span className="text-red-500">*</span>
                    </label>
                    <input 
                      type="text" 
                      placeholder="e.g. Rahul Sharma"
                      value={manualLeadName}
                      onChange={(e) => setManualLeadName(e.target.value)}
                      className="w-full bg-white dark:bg-[#121110] border border-[#E8E5DF] dark:border-[#2C2926] px-3.5 py-2.5 rounded-xl text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-[#D4AF37] shadow-xs placeholder-slate-400"
                    />
                  </div>

                  {/* Groom Name & Bride Name */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold">
                        Groom Name
                      </label>
                      <input 
                        type="text" 
                        placeholder="e.g. Rahul Sharma"
                        value={manualGroomName}
                        onChange={(e) => setManualGroomName(e.target.value)}
                        className="w-full bg-white dark:bg-[#121110] border border-[#E8E5DF] dark:border-[#2C2926] px-3.5 py-2.5 rounded-xl text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-[#D4AF37] shadow-xs placeholder-slate-400"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold">
                        Bride Name
                      </label>
                      <input 
                        type="text" 
                        placeholder="e.g. Ananya Patel"
                        value={manualBrideName}
                        onChange={(e) => setManualBrideName(e.target.value)}
                        className="w-full bg-white dark:bg-[#121110] border border-[#E8E5DF] dark:border-[#2C2926] px-3.5 py-2.5 rounded-xl text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-[#D4AF37] shadow-xs placeholder-slate-400"
                      />
                    </div>
                  </div>

                  {/* Mobile & Email */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold">
                        Mobile Number <span className="text-red-500">*</span>
                      </label>
                      <PhoneInputWithCountry
                        required
                        placeholder="98765 43210"
                        value={manualLeadPhone}
                        onChange={(val) => setManualLeadPhone(val)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold">
                        Email Address
                      </label>
                      <input 
                        type="email" 
                        placeholder="e.g. rahul@example.com"
                        value={manualLeadEmail}
                        onChange={(e) => setManualLeadEmail(e.target.value)}
                        className="w-full bg-white dark:bg-[#121110] border border-[#E8E5DF] dark:border-[#2C2926] px-3.5 py-2.5 rounded-xl text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-[#D4AF37] shadow-xs placeholder-slate-400 font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Source, Status & Assignment */}
                <div className="space-y-3 pt-2 border-t border-[#E8E5DF] dark:border-[#2C2926]">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#D4AF37] dark:text-[#C5A059] flex items-center gap-1.5">
                    📊 Lead Source & Assignment Status
                  </span>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* Lead Source */}
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold block">
                        Lead Source
                      </label>
                      <CRMDropdown
                        value={manualLeadSource}
                        placeholder="Select source"
                        customAddTitle="Add Lead Source"
                        options={customSources.map((src) => {
                          const isObj = typeof src === 'object' && src !== null;
                          const val = isObj ? (src.name || src.value) : String(src);
                          const col = isObj ? (src.color || '#3b82f6') : '#3b82f6';
                          return { value: val, label: val, color: col };
                        })}
                        onChange={(val) => setManualLeadSource(val)}
                        onAddCustomOption={(name, color) => {
                          const trimmedName = (name || '').trim();
                          if (!trimmedName) return;
                          const newObj = { id: 'src_' + Date.now(), name: trimmedName, color: color || '#3b82f6' };
                          const updated = [newObj, ...customSources];
                          setCustomSources(updated as any);
                          try { localStorage.setItem('leads_workspace_sources', JSON.stringify(updated)); } catch (_) {}
                          if (onPreferencesChange) {
                            onPreferencesChange({ sources: updated });
                          }
                          setManualLeadSource(trimmedName);
                        }}
                        className="w-full"
                      />
                    </div>

                    {/* Status */}
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold block">
                        Status / Stage
                      </label>
                      <CRMDropdown
                        value={manualLeadStatus}
                        placeholder="Select status"
                        customAddTitle="Add Status"
                        options={stagesState.map((s) => ({
                          value: s.id,
                          label: s.name,
                          color: s.color || '#0866FF',
                          isCustom: s.is_custom,
                          created_at: s.created_at,
                        }))}
                        onChange={(val) => setManualLeadStatus(val as LeadStatus)}
                        onAddCustomOption={(name, color) => {
                          const trimmedName = (name || '').trim();
                          if (!trimmedName) return;
                          const newStageObj = {
                            id: trimmedName.toLowerCase().replace(/[^a-z0-9]/g, '_'),
                            name: trimmedName,
                            color: color || '#0866FF',
                            is_custom: true,
                            created_at: new Date().toISOString(),
                            position: stagesState.length,
                          };
                          const updated = [newStageObj, ...stagesState];
                          setStagesState(updated);
                          if (onPreferencesChange) {
                            onPreferencesChange({ stages: updated });
                          }
                          setManualLeadStatus(newStageObj.id as LeadStatus);
                        }}
                        className="w-full"
                      />
                    </div>

                    {/* Assign Lead */}
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold block">
                        Assign Lead Owner (Sales Person)
                      </label>
                      <LeadOwnerSelect
                        value={manualLeadOwner}
                        teamMembers={teamMembers}
                        onChange={(val) => setManualLeadOwner(val)}
                      />
                    </div>
                  </div>
                </div>

                {/* 3. Event & Shoot Specifications */}
                <div className="space-y-3 pt-2 border-t border-[#E8E5DF] dark:border-[#2C2926]">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#D4AF37] dark:text-[#C5A059] flex items-center gap-1.5">
                    💍 Event & Shoot Specifications
                  </span>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* Event Type (3D Colored Dropdown synced with Settings) */}
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold block">
                        Event Type
                      </label>
                      <CRMDropdown
                        value={manualEventType}
                        placeholder="Select event type"
                        customAddTitle="Add Event Type"
                        options={settingsEventTypes.map((evt, i) => ({
                          value: evt.name,
                          label: evt.name,
                          color: evt.color || ['#D4AF37', '#EC4899', '#8B5CF6', '#0EA5E9', '#10B981', '#F97316'][i % 6],
                        }))}
                        onChange={(val) => setManualEventType(val)}
                        onAddCustomOption={(name, color) => {
                          const trimmedName = (name || '').trim();
                          if (!trimmedName) return;
                          const next = [
                            { id: 'evt_' + Date.now(), name: trimmedName, color: color || '#D4AF37' },
                            ...settingsEventTypes,
                          ];
                          setSettingsEventTypes(next);
                          setManualEventType(trimmedName);
                        }}
                        className="w-full"
                      />
                    </div>

                    {/* Event Date (DD-MM-YYYY) */}
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold flex items-center justify-between">
                        <span>Event Date</span>
                        {manualEventDate && /^\d{4}-\d{2}-\d{2}/.test(manualEventDate) && (
                          <span className="text-[10px] font-mono font-bold text-amber-700 dark:text-amber-400">
                            {manualEventDate.split('T')[0].split('-').reverse().join('-')}
                          </span>
                        )}
                      </label>
                      <input 
                        type="date" 
                        value={manualEventDate}
                        onChange={(e) => setManualEventDate(e.target.value)}
                        className="w-full bg-white dark:bg-[#121110] border border-[#E8E5DF] dark:border-[#2C2926] px-3.5 py-2.5 rounded-xl text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-[#D4AF37] shadow-xs"
                      />
                    </div>

                    {/* Budget Range (Custom Text Input) */}
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold block">
                        Budget Range
                      </label>
                      <input 
                        type="text" 
                        placeholder="e.g. ₹1.5 Lakh - ₹2.5 Lakh"
                        value={manualBudget}
                        onChange={(e) => setManualBudget(e.target.value)}
                        className="w-full bg-white dark:bg-[#121110] border border-[#E8E5DF] dark:border-[#2C2926] px-3.5 py-2.5 rounded-xl text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-[#D4AF37] shadow-xs placeholder-slate-400"
                      />
                    </div>
                  </div>

                  {/* Location & Venue */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold">
                        Location / City
                      </label>
                      <input 
                        type="text" 
                        placeholder="e.g. Mumbai, Udaipur, Goa"
                        value={manualLocation}
                        onChange={(e) => setManualLocation(e.target.value)}
                        className="w-full bg-white dark:bg-[#121110] border border-[#E8E5DF] dark:border-[#2C2926] px-3.5 py-2.5 rounded-xl text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-[#D4AF37] shadow-xs placeholder-slate-400"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-slate-600 dark:text-zinc-300 font-bold">
                        Venue Details
                      </label>
                      <input 
                        type="text" 
                        placeholder="e.g. Ritz-Carlton, Mumbai"
                        value={manualVenue}
                        onChange={(e) => setManualVenue(e.target.value)}
                        className="w-full bg-white dark:bg-[#121110] border border-[#E8E5DF] dark:border-[#2C2926] px-3.5 py-2.5 rounded-xl text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:border-[#D4AF37] shadow-xs placeholder-slate-400"
                      />
                    </div>
                  </div>
                </div>

              </div>

              {/* Modal Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E8E5DF] dark:border-[#2C2926]">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl border border-[#E8E5DF] dark:border-[#2C2926] bg-[#EAE6DF] dark:bg-[#252320] text-slate-700 dark:text-zinc-300 text-xs font-bold hover:bg-[#DDD8CF] dark:hover:bg-[#2F2C28] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveManualLead}
                  className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#C5A059] text-white text-xs font-extrabold shadow-md hover:opacity-95 transition-opacity flex items-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  Create Lead
                </button>
              </div>
            </MotionDiv>
          </>
        )}
      </AnimatePresenceComponent>

      {/* WhatsApp Workflow Execution Timeline Modal (Unified 100% Identical Modal for Welcome & Follow-up) */}
      {activeTimelineModal.isOpen && (
        <WorkflowExecutionTimelineModal
          isOpen={activeTimelineModal.isOpen}
          onClose={() => {
            const finishedLeadId = activeTimelineModal.leadId;
            setActiveTimelineModal(prev => ({ ...prev, isOpen: false }));
            if (finishedLeadId) {
              const activeWs = leads.find(l => l.id === finishedLeadId)?.workspace_id || leads[0]?.workspace_id || '';
              fetch('/api/workflows/lead-whatsapp-status', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ lead_ids: [finishedLeadId], workspace_id: activeWs }),
              })
                .then(r => r.json())
                .then(data => {
                  if (data.success && data.workflows) {
                    setWaWorkflowsMap(prev => ({ ...prev, ...data.workflows }));
                  }
                  if (data.success && data.statuses) {
                    setWaStatuses(prev => ({ ...prev, ...data.statuses }));
                  }
                })
                .catch(() => {});
            }
          }}
          workflow={activeTimelineModal.workflow}
          workflowId={activeTimelineModal.workflowId}
          initialLeadId={activeTimelineModal.leadId}
          leadName={activeTimelineModal.leadName}
          leadPhone={activeTimelineModal.leadPhone}
          groupId={activeTimelineModal.groupId}
          preferredType={activeTimelineModal.preferredType}
        />
      )}

      {/* Bulk WhatsApp Group & Workflow Enrollment Modal */}
      <BulkGroupEnrollModal
        isOpen={bulkGroupModalOpen}
        onClose={() => setBulkGroupModalOpen(false)}
        selectedLeadIds={selectedLeadIds}
        leads={leads}
        contactGroups={contactGroups}
        workspaceId={leads[0]?.workspace_id || '00000000-0000-0000-0000-000000000000'}
        onComplete={() => {
          setSelectedLeadIds([]);
          if (leads.length > 0) {
            fetchWaStatuses(leads);
          }
        }}
      />

      {/* Google Contacts Sync Modal */}
      <GoogleContactSyncModal
        isOpen={isGoogleModalOpen}
        onClose={() => {
          setIsGoogleModalOpen(false);
          setGoogleModalLead(null);
        }}
        lead={googleModalLead}
        workspaceId={googleModalLead?.workspace_id || leads[0]?.workspace_id || ''}
        onSyncSuccess={handleGoogleContactsSyncSuccess}
      />

      {/* Assign WhatsApp Group Modal for unassigned leads */}
      <AssignLeadGroupModal
        isOpen={assignGroupModalState.isOpen}
        onClose={() => setAssignGroupModalState({ isOpen: false, lead: null, targetAction: null })}
        lead={assignGroupModalState.lead}
        targetAction={assignGroupModalState.targetAction}
        contactGroups={contactGroups}
        workspaceId={assignGroupModalState.lead?.workspace_id || leads[0]?.workspace_id || ''}
        onAssigned={handleGroupAssignedToLead}
      />

      {/* Premium LeadInsiderDrawer workspace sheet */}
      <AnimatePresenceComponent>
        {selectedLead && (
          <LeadInsiderDrawer
            lead={selectedLead}
            onClose={() => {
              setSelectedLead(null);
              if (onDrawerClose) onDrawerClose();
            }}
            onLeadUpdate={(leadId, updatedFields) => {
              setLeads(prev => prev.map(l => l.id === leadId ? { ...l, ...updatedFields } : l));
              if (selectedLead && selectedLead.id === leadId) {
                setSelectedLead(prev => prev ? { ...prev, ...updatedFields } : null);
              }
              if (onLeadUpdate) {
                onLeadUpdate(leadId, updatedFields);
              }
            }}
            stages={stages}
            customSources={customSources}
            userEmail={userEmail}
            commentsOnlyMode={drawerMode === 'comments'}
            initialQuotations={selectedLead ? (quotationSummaryMap[selectedLead.id]?.versions || []) : []}
            onQuotationChange={handleQuotationChange}
            isReadOnly={isReadOnly}
            quickActionsConfig={quickActionsConfig}
            waStatuses={waStatuses}
            onOpenWelcomeTimeline={handleOpenWelcomeTimeline}
            onOpenFollowupTimeline={handleOpenFollowupTimeline}
            onOpenGoogleSync={(l) => { setGoogleModalLead(l); setIsGoogleModalOpen(true); }}
            onOpenQuotationModal={(l) => setQuotationModalLead(l)}
            onOpenGroupModal={(l) => setAssignGroupModalState({ isOpen: true, lead: l, targetAction: 'view' })}
          />
        )}
      </AnimatePresenceComponent>

      {/* Floating Hover Attachment preview */}
      <AnimatePresenceComponent>
        {hoveredAttachment && (
          <MotionDiv
            initial={{ opacity: 0, scale: 0.9, y: 15 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 15 }}
            style={{ 
              position: 'fixed',
              left: `${hoveredAttachment.x}px`,
              top: `${hoveredAttachment.y}px`,
            }}
            className="z-50 w-72 rounded-2xl bg-zinc-950 border border-zinc-850 p-4 shadow-[0_20px_40px_rgba(0,0,0,0.8)] backdrop-blur-md text-white"
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center text-orange-500 shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h5 className="text-xs font-bold text-white truncate">{hoveredAttachment.fileName}</h5>
                <span className="text-[10px] text-zinc-500 block mt-0.5 font-mono">PDF File • 1.4 MB • Ready</span>
              </div>
            </div>

            <div className="mt-3.5 border border-zinc-900 bg-zinc-950 p-2.5 rounded-xl font-sans relative overflow-hidden select-none">
              <div className="text-[7px] uppercase tracking-wider font-extrabold text-zinc-650">WEDDING CONTRACT PROPOSAL</div>
              <div className="text-[9px] font-bold text-zinc-350 mt-1">Taj Lake Palace, Udaipur</div>
              <div className="w-full h-[1px] bg-zinc-900 my-1.5" />
              <div className="space-y-1">
                <div className="h-1 w-[80%] bg-zinc-900 rounded" />
                <div className="h-1 w-[90%] bg-zinc-900 rounded" />
                <div className="h-1 w-[50%] bg-zinc-900 rounded" />
              </div>
              <div className="flex items-center justify-between mt-3">
                <span className="text-[7px] text-zinc-500">Proposed Total Cost:</span>
                <span className="text-[9px] font-black text-orange-400">₹2,50,000</span>
              </div>
            </div>

            <div className="mt-3 flex items-center gap-1.5">
              <button className="flex-1 py-1.5 bg-white hover:bg-zinc-200 text-black text-[10px] font-black rounded-lg flex items-center justify-center gap-1 transition-all">
                <Download className="w-3 h-3" />
                Download PDF
              </button>
              <button className="p-1.5 border border-zinc-850 hover:border-zinc-700 bg-zinc-900 hover:text-white text-zinc-550 rounded-lg transition-colors">
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          </MotionDiv>
        )}
      </AnimatePresenceComponent>

      {/* Add Custom Source Modal */}
      <AnimatePresenceComponent>
        {showAddSourceModal && (
          <>
            <MotionDiv 
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.5 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowAddSourceModal(false)}
              className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs"
            />
            <MotionDiv
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="fixed inset-0 m-auto z-50 w-full max-w-sm h-fit bg-zinc-950 border border-zinc-850 p-5 rounded-2xl shadow-2xl space-y-4 text-white"
            >
              <h4 className="text-sm font-bold flex items-center gap-2">
                <Plus className="w-4 h-4 text-orange-500" />
                Add Custom Lead Source
              </h4>
              <input 
                type="text" 
                placeholder="e.g. WedMeGood, Justdial"
                value={newSourceText}
                onChange={(e) => setNewSourceText(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-850 p-2 rounded-xl text-xs text-white focus:outline-none focus:border-zinc-700 placeholder-zinc-650"
              />
              <div className="flex justify-end gap-2 text-xs pt-1">
                <button 
                  onClick={() => setShowAddSourceModal(false)}
                  className="px-3 py-1.5 border border-zinc-850 hover:bg-zinc-900 rounded-lg text-zinc-400"
                >
                  Cancel
                </button>
                <button 
                  onClick={handleAddCustomSource}
                  className="px-3 py-1.5 bg-orange-500 hover:bg-orange-400 text-black font-extrabold rounded-lg"
                >
                  Save Option
                </button>
              </div>
            </MotionDiv>
          </>
        )}
      </AnimatePresenceComponent>

      {/* 3D Add Custom Status Modal */}
      <AnimatePresenceComponent>
        {showAddStatusModal && (
          <>
            <MotionDiv 
              initial={{ opacity: 0 }} 
              animate={{ opacity: 1 }} 
              exit={{ opacity: 0 }}
              onClick={() => setShowAddStatusModal(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[99990]" 
            />
            <MotionDiv
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-80 bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-5 rounded-2xl shadow-2xl z-[99995] space-y-4"
            >
              <div className="flex items-center justify-between">
                <h4 className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <Tag className="w-4 h-4 text-orange-500" /> Add Custom Status
                </h4>
                <button onClick={() => setShowAddStatusModal(false)} className="text-zinc-400 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="text-[10px] uppercase font-bold text-slate-400">Status Name</label>
                  <input 
                    type="text"
                    placeholder="e.g. Hot Lead 🔥, Follow-up 📞"
                    value={newStatusName}
                    onChange={(e) => setNewStatusName(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-2.5 rounded-xl font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-orange-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] uppercase font-bold text-slate-400">Badge Theme Color</label>
                  <div className="flex gap-2">
                    {['#ef4444', '#06b6d4', '#10b981', '#f43f5e', '#8b5cf6', '#6366f1', '#f59e0b'].map(c => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setNewStatusColor(c)}
                        style={{ backgroundColor: c }}
                        className={`w-6 h-6 rounded-full border-2 transition-all ${newStatusColor === c ? 'scale-125 border-white shadow-md' : 'border-transparent opacity-80'}`}
                      />
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    if (!newStatusName.trim()) return;
                    const newStageObj = {
                      id: newStatusName.toLowerCase().replace(/[^a-z0-9]/g, '_'),
                      name: newStatusName.trim(),
                      color: newStatusColor,
                      position: stagesState.length
                    };
                    const updated = [...stagesState, newStageObj];
                    setStagesState(updated);
                    if (onPreferencesChange) {
                      onPreferencesChange({ stages: updated });
                    }
                    setShowAddStatusModal(false);
                    setNewStatusName('');
                    try {
                      const uId = leads[0]?.workspace_id || '00000000-0000-0000-0000-000000000000';
                      await supabase.from('crm_stages').insert({
                        workspace_id: uId,
                        name: newStageObj.name,
                        color: newStageObj.color,
                        position: newStageObj.position
                      });
                    } catch (_) {}
                  }}
                  className="w-full py-2.5 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-extrabold rounded-xl shadow-lg transition-all"
                >
                  Save New Status
                </button>
              </div>
            </MotionDiv>
          </>
        )}
      </AnimatePresenceComponent>

      {/* Dynamic Column Filter Dropdown at root level to prevent clipping */}
      {viewMode === 'table' && openFilterColId && renderFilterDropdown(openFilterColId)}

      {/* Floating Row Actions (3-Dots) Menu Portal - Escapes table clipping */}
      {mounted && typeof document !== 'undefined' && rowActionMenu && createPortal(
        <>
          {/* Fullscreen transparent backdrop for click-outside */}
          <div 
            className="fixed inset-0 z-[999998] cursor-default bg-transparent"
            onClick={(e) => {
              e.stopPropagation();
              setRowActionMenu(null);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setRowActionMenu(null);
            }}
          />

          {/* Floating Action Menu */}
          <div 
            style={{
              position: 'fixed',
              top: `${rowActionMenu.coords.top}px`,
              right: `${rowActionMenu.coords.right}px`,
              zIndex: 999999,
            }}
            className="w-48 bg-white dark:bg-[#1C1A18] border border-[#E8E5DF] dark:border-[#2C2926] rounded-2xl p-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.18)] dark:shadow-[0_12px_40px_rgba(0,0,0,0.6)] flex flex-col gap-1 text-left backdrop-blur-md animate-in fade-in zoom-in-95 duration-100 font-sans select-none"
            onClick={(e) => e.stopPropagation()}
          >
            <button 
              type="button"
              onClick={() => {
                const targetLead = rowActionMenu.lead;
                setRowActionMenu(null);
                setSelectedLead(targetLead);
                setDrawerMode('full');
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-[#FAF8F5] dark:hover:bg-[#2C2926] rounded-xl text-xs font-bold text-zinc-700 dark:text-zinc-350 hover:text-[#1A1A1A] dark:hover:text-white transition-colors cursor-pointer"
            >
              <Info className="w-4 h-4 text-blue-500 shrink-0" />
              <span>Details</span>
            </button>

            {rowActionMenu.lead.raw_payload?.is_archived ? (
              <button 
                type="button"
                onClick={() => {
                  const targetLead = rowActionMenu.lead;
                  setRowActionMenu(null);
                  const updatedPayload = { ...targetLead.raw_payload, is_archived: false };
                  handleInlineLeadEdit({ raw_payload: updatedPayload }, targetLead.id);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-[#FAF8F5] dark:hover:bg-[#2C2926] rounded-xl text-xs font-bold text-zinc-700 dark:text-zinc-350 hover:text-[#1A1A1A] dark:hover:text-white transition-colors cursor-pointer"
              >
                <FolderOpen className="w-4 h-4 text-blue-500 shrink-0" />
                <span>Unarchive Lead</span>
              </button>
            ) : (
              <button 
                type="button"
                onClick={() => {
                  const targetLead = rowActionMenu.lead;
                  setRowActionMenu(null);
                  const updatedPayload = { ...targetLead.raw_payload, is_archived: true };
                  handleInlineLeadEdit({ raw_payload: updatedPayload }, targetLead.id);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-[#FAF8F5] dark:hover:bg-[#2C2926] rounded-xl text-xs font-bold text-zinc-700 dark:text-zinc-350 hover:text-[#1A1A1A] dark:hover:text-white transition-colors cursor-pointer"
              >
                <Archive className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Archive Lead</span>
              </button>
            )}

            {quickActionsConfig.delete === true && (
              <>
                <div className="h-[1px] bg-slate-100 dark:bg-zinc-800 my-0.5" />
                <button 
                  type="button"
                  onClick={async () => {
                    const targetLead = rowActionMenu.lead;
                    setRowActionMenu(null);
                    if (confirm('Are you sure you want to delete this lead?')) {
                      try {
                        const targetLeadId = targetLead.id;
                        setLeads(prev => prev.filter(l => l.id !== targetLeadId));
                        
                        try {
                          const targetWsId = targetLead.workspace_id || leads[0]?.workspace_id || '';
                          await fetch(`/api/integrations/whatsapp/workflows/delete-lead?tenant_id=${targetWsId}`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ leadId: targetLeadId })
                          });
                        } catch {}

                        await supabase.from('leads').delete().eq('id', targetLeadId);
                        try { await supabase.from('client_leads').delete().eq('id', targetLeadId); } catch {}
                        setSelectedLeadIds(prev => prev.filter(id => id !== targetLeadId));
                      } catch (err: any) {
                        alert('Error deleting lead: ' + err.message);
                      }
                    }
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 transition-colors cursor-pointer"
                >
                  <Trash className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>Delete Lead</span>
                </button>
              </>
            )}
          </div>
        </>,
        document.body
      )}

      {/* Floating Phone Actions Menu Portal - Escapes table clipping */}
      {mounted && typeof document !== 'undefined' && phoneActionMenu && createPortal(
        <>
          {/* Fullscreen transparent backdrop for click-outside */}
          <div 
            className="fixed inset-0 z-[999998] cursor-default bg-transparent"
            onClick={(e) => {
              e.stopPropagation();
              setPhoneActionMenu(null);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              setPhoneActionMenu(null);
            }}
          />

          {/* Floating Phone Action Menu */}
          <div 
            style={{
              position: 'fixed',
              top: `${phoneActionMenu.coords.top}px`,
              right: `${phoneActionMenu.coords.right}px`,
              zIndex: 999999,
            }}
            className="w-52 bg-white dark:bg-[#1C1A18] border border-[#E8E5DF] dark:border-[#2C2926] rounded-2xl p-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.18)] dark:shadow-[0_12px_40px_rgba(0,0,0,0.6)] flex flex-col gap-1 text-left backdrop-blur-md animate-in fade-in zoom-in-95 duration-100 font-sans select-none"
            onClick={(e) => e.stopPropagation()}
          >
            <a 
              href={`tel:${phoneActionMenu.lead.phone}`}
              onClick={() => setPhoneActionMenu(null)}
              className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-[#FAF8F5] dark:hover:bg-[#2C2926] rounded-xl text-xs font-bold text-zinc-700 dark:text-zinc-350 hover:text-[#1A1A1A] dark:hover:text-white transition-colors"
            >
              <Phone className="w-4 h-4 text-blue-500 shrink-0" />
              <span>Device Dialer Call</span>
            </a>
            <a
              href={(() => {
                const digits = String(phoneActionMenu.lead.phone || '').replace(/\D/g, '');
                const waDigits = digits.length === 10 ? `91${digits}` : digits;
                return `https://wa.me/${waDigits}`;
              })()}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setPhoneActionMenu(null)}
              className="w-full flex items-center gap-2.5 px-3 py-2 hover:bg-[#FAF8F5] dark:hover:bg-[#2C2926] rounded-xl text-xs font-bold text-zinc-700 dark:text-zinc-350 hover:text-[#1A1A1A] dark:hover:text-white transition-colors cursor-pointer"
            >
              <RealWhatsAppIcon className="w-4 h-4 shrink-0" />
              <span>WhatsApp</span>
            </a>
          </div>
        </>,
        document.body
      )}

      {/* Synced horizontal scrollbar directly at root level of LeadTable JSX */}
      {viewMode === 'table' && (
        <div 
          ref={stickyScrollbarRef} 
          className="fixed bottom-0 right-0 h-4 bg-white dark:bg-[#0c0c0e] border-t border-[#E8E5DF] dark:border-[#2C2926] overflow-x-auto" 
          style={{ left: `${sidebarWidth}px`, zIndex: 99999 }}
        >
          <div style={{ width: tableScrollWidth || '150vw', height: '1px' }} />
        </div>
      )}


      {/* Lead Quotation History & Versioning Modal */}
      <LeadQuotationModal 
        isOpen={!!quotationModalLead} 
        onClose={() => setQuotationModalLead(null)} 
        lead={quotationModalLead} 
        initialQuotations={(() => {
          if (!quotationModalLead) return [];
          const fromMap = quotationSummaryMap[quotationModalLead.id]?.versions;
          if (Array.isArray(fromMap) && fromMap.length > 0) return fromMap;
          if (typeof window !== 'undefined') {
            try {
              const rawCache = sessionStorage.getItem(`lead_quotes_cache_${quotationModalLead.id}`) || localStorage.getItem(`lead_quotes_cache_${quotationModalLead.id}`);
              if (rawCache) {
                const parsed = JSON.parse(rawCache);
                if (Array.isArray(parsed) && parsed.length > 0) return parsed;
              }
            } catch (_) {}
          }
          return [];
        })()}
        onQuotationChange={handleQuotationChange}
        isReadOnly={isReadOnly}
        onFinalSet={(q) => {
          if (quotationModalLead) {
            const currentVersions = quotationSummaryMap[quotationModalLead.id]?.versions || [];
            const isTarget = (item: any) =>
              (q.template_id && item.template_id === q.template_id) ||
              (q.id && item.id === q.id) ||
              (q.version !== undefined && item.version === q.version);
            const updated = currentVersions.map((item: any) => ({
              ...item,
              is_final: isTarget(item)
            }));
            if (!updated.some((item: any) => item.is_final)) {
              updated.push({ ...q, is_final: true });
            }
            handleQuotationChange(quotationModalLead.id, updated);
          }
        }}
      />
    </div>
  );
}

// Internal Helper functions inside file to generate mock company, owner and attachment
function getMockOwner(lead: Lead) {
  const owners = [
    { name: 'Chad Thunderclock', avatar: 'CT', color: 'from-amber-400 to-orange-500' },
    { name: 'Sarah Jenkins', avatar: 'SJ', color: 'from-emerald-400 to-teal-500' },
    { name: 'John Kuy', avatar: 'JK', color: 'from-blue-400 to-indigo-500' },
    { name: 'Elena Rostova', avatar: 'ER', color: 'from-pink-400 to-rose-500' },
  ];
  let hash = 0;
  const key = lead.email || lead.name || lead.id;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) & 0xfffff;
  return owners[Math.abs(hash) % owners.length];
}

function getMockCompany(lead: Lead) {
  const companies = ['Google', 'Facebook', 'Amazon', 'Vercel', 'Apple', 'Meta'];
  let hash = 0;
  const key = lead.email || lead.name || lead.id;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) & 0xfffff;
  return companies[Math.abs(hash) % companies.length];
}

function getMockAttachment(lead: Lead) {
  const files = ['proposal_v2.pdf', 'invoice_june.pdf', 'moodboard_wedding.pdf', 'quotation_draft.pdf', 'raw_spec.docx'];
  let hash = 0;
  const key = lead.email || lead.name || lead.id;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) & 0xfffff;
  if (hash % 5 === 0) return null;
  return files[Math.abs(hash) % files.length];
}

function getStatusBadgeConfig(status: LeadStatus) {
  switch (status) {
    case 'new': return { label: 'New', dot: 'bg-blue-400', bg: 'bg-blue-500/5 text-blue-400 border-blue-500/15' };
    case 'contacted': return { label: 'Open', dot: 'bg-purple-400', bg: 'bg-purple-500/5 text-purple-400 border-purple-500/15' };
    case 'warm': return { label: 'In Progress', dot: 'bg-lime-400', bg: 'bg-lime-500/5 text-lime-400 border-lime-500/15' };
    case 'hot': return { label: 'Priority', dot: 'bg-red-400', bg: 'bg-red-500/5 text-red-400 border-red-500/15' };
    case 'closed': return { label: 'Closed/Won', dot: 'bg-emerald-400', bg: 'bg-emerald-500/5 text-emerald-400 border-emerald-500/15' };
    case 'lost': return { label: 'Lost', dot: 'bg-zinc-500', bg: 'bg-zinc-500/5 text-zinc-500 border-zinc-800' };
    default: return { label: status, dot: 'bg-zinc-400', bg: 'bg-zinc-500/5 text-zinc-450 border-zinc-800' };
  }
}

function getIngestionTime(dateStr: string) {
  const date = new Date(dateStr);
  const diffMs = Date.now() - date.getTime();
  const diffHours = diffMs / (1000 * 3600);
  
  if (diffHours < 1) {
    const min = Math.max(1, Math.floor(diffMs / 60000));
    return `${min} min ago`;
  }
  if (diffHours < 24) {
    return `${Math.floor(diffHours)} hours ago`;
  }
  if (diffHours < 48) {
    return 'Yesterday';
  }
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}