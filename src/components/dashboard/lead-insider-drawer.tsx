'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  X, Check, User, DollarSign, IndianRupee, Globe, FileText, Lock, Users, Briefcase, Plus, Calendar, Tag, Mail, Phone,
  FileIcon, ChevronRight, CheckSquare, AlarmClock, Trash2, Edit2, Clock, Shield, MoreVertical, MessageCircle, ArrowUpRight, Sparkles,
  CornerDownRight, CheckCircle2, MessageSquare, Reply, AlertCircle, ArrowLeft, ArrowRight, Gift,
  FolderOpen, Archive, Search, RefreshCw, Activity, UserCheck, Send, PhoneCall, Zap, ExternalLink
} from 'lucide-react';
import { Lead, LeadStatus, LeadScore } from '@/types';
import { supabase } from '@/lib/supabase';
import { TeamTasksManager } from './team-tasks-manager';
import { CRMDropdown } from './crm-dropdown';
import LeadOwnerSelect from '@/app/workspace/leads/components/LeadOwnerSelect';
import AiMicButton from '@/components/AiMicButton';
import { LeadDrawerQuotationsTab } from './lead-drawer-quotations-tab';
import { RealWhatsAppIcon } from './lead-table';

interface LeadInsiderDrawerProps {
  lead: Lead | null;
  onClose: () => void;
  onLeadUpdate?: (leadId: string, updatedFields: Partial<Lead>) => void;
  stages?: any[];
  customSources?: any[];
  userEmail?: string | null;
  commentsOnlyMode?: boolean;
  initialQuotations?: any[];
  onQuotationChange?: (leadId: string, updatedVersions: any[]) => void;
  isReadOnly?: boolean;
  waStatuses?: Record<string, any>;
  quickActionsConfig?: Record<string, any>;
  onOpenWelcomeTimeline?: (lead: Lead) => void;
  onOpenFollowupTimeline?: (lead: Lead) => void;
  onOpenQuotationModal?: (lead: Lead) => void;
  onOpenGoogleSync?: (lead: Lead) => void;
  onOpenGroupModal?: (lead: Lead, mode?: 'welcome' | 'followup' | 'view' | null) => void;
}

const MOCK_TEAM_MEMBERS = [
  { id: 't1', name: 'Rahul Sharma', role: 'Lead Photographer' },
  { id: 't2', name: 'Karan Singh', role: 'Cinematographer' },
  { id: 't3', name: 'Sneha Reddy', role: 'Main Editor' },
  { id: 't4', name: 'Amit Patel', role: 'Drone Operator' }
];

interface LeadComment {
  id: string;
  text: string;
  authorName: string;
  authorRole: string;
  createdAt: string;
  alert_flag?: boolean;
  followup_at?: string | null;
  replies?: Array<{
    id: string;
    text: string;
    authorName: string;
    authorRole: string;
    createdAt: string;
  }>;
}

const parseLeadComment = (comm: any, createdByEmail?: string | null): LeadComment => {
  if (comm && typeof comm === 'object') {
    return {
      id: comm.id || 'comm_' + Math.random().toString(36).substring(7),
      text: comm.text || comm.comment_text || '',
      authorName: comm.authorName || (createdByEmail === 'sushantnawale700@gmail.com' ? 'Sushant Nawale' : 'Rahul Sharma'),
      authorRole: comm.authorRole || (createdByEmail === 'sushantnawale700@gmail.com' ? 'Super Admin' : 'Lead Photographer'),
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
      return parseLeadComment(parsed, createdByEmail);
    }
  } catch (_) {}

  return {
    id: 'comm_' + Math.random().toString(36).substring(7),
    text: String(comm),
    authorName: createdByEmail === 'sushantnawale700@gmail.com' ? 'Sushant Nawale' : 'Rahul Sharma',
    authorRole: createdByEmail === 'sushantnawale700@gmail.com' ? 'Super Admin' : 'Lead Photographer',
    createdAt: new Date().toISOString(),
    alert_flag: false,
    followup_at: null,
    replies: []
  };
};

const getAuthorFromEmail = (email: string | null | undefined) => {
  if (!email) {
    return {
      name: 'Sushant Nawale',
      role: 'Super Admin',
      avatar: 'SN',
      color: 'from-amber-500 to-amber-600'
    };
  }
  
  const emailLower = email.toLowerCase();
  if (emailLower === 'sushantnawale700@gmail.com') {
    return {
      name: 'Sushant Nawale',
      role: 'Super Admin',
      avatar: 'SN',
      color: 'from-amber-500 to-amber-600'
    };
  }
  if (emailLower.startsWith('rahul')) {
    return {
      name: 'Rahul Sharma',
      role: 'Lead Photographer',
      avatar: 'RS',
      color: 'from-blue-500 to-indigo-600'
    };
  }
  if (emailLower.startsWith('sneha')) {
    return {
      name: 'Sneha Reddy',
      role: 'Main Editor',
      avatar: 'SR',
      color: 'from-emerald-500 to-teal-600'
    };
  }
  if (emailLower.startsWith('karan')) {
    return {
      name: 'Karan Singh',
      role: 'Cinematographer',
      avatar: 'KS',
      color: 'from-rose-500 to-pink-600'
    };
  }

  const prefix = email.split('@')[0];
  const name = prefix.split(/[\._-]/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
  const avatar = prefix.slice(0, 2).toUpperCase();
  return {
    name,
    role: 'Team Member',
    avatar,
    color: 'from-slate-500 to-zinc-600'
  };
};

export const formatDisplayBudget = (rawBudget?: any): string => {
  if (
    !rawBudget || 
    String(rawBudget).trim() === '' || 
    String(rawBudget).trim() === '₹' || 
    String(rawBudget).trim() === '-' ||
    String(rawBudget).trim() === '0'
  ) {
    return '₹0';
  }
  let str = String(rawBudget).trim();
  // Strip corrupted leading question marks like ??? or ????
  str = str.replace(/^\?+/, '').trim();
  // Strip inner ??? like "- ???" or "- ??? 2.5"
  str = str.replace(/-\s*\?+/, '- ₹').trim();
  if (str === '' || str === '₹') return '₹0';
  if (str.startsWith('₹') || str.startsWith('$')) return str;
  return `₹${str}`;
};

export function LeadInsiderDrawer({
  lead,
  onClose,
  onLeadUpdate,
  stages = [],
  customSources = [],
  userEmail,
  commentsOnlyMode = false,
  initialQuotations = [],
  onQuotationChange,
  isReadOnly = false,
  waStatuses = {},
  quickActionsConfig = {},
  onOpenWelcomeTimeline,
  onOpenFollowupTimeline,
  onOpenQuotationModal,
  onOpenGoogleSync,
  onOpenGroupModal,
}: LeadInsiderDrawerProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'comments_timeline' | 'quotes' | 'actions' | 'activity_log'>('overview');
  const [isMounted, setIsMounted] = useState(false);
  const [commentText, setCommentText] = useState('');

  const [teamMembersState, setTeamMembersState] = useState<any[]>(() => {
    if (typeof window !== 'undefined') {
      const local = localStorage.getItem('leads_workspace_team_members');
      if (local) {
        try {
          return JSON.parse(local);
        } catch (_) {}
      }
    }
    return [
      { id: 't1', name: 'Rahul Sharma', role: 'Lead Photographer' },
      { id: 't2', name: 'Karan Singh', role: 'Cinematographer' },
      { id: 't3', name: 'Sneha Reddy', role: 'Main Editor' },
      { id: 't4', name: 'Amit Patel', role: 'Drone Operator' },
      { id: 't5', name: 'Sushant Nawale', role: 'Lead Owner' },
      { id: 't6', name: 'Sahil Dhonde', role: 'Manager' }
    ];
  });

  const [showAddMember, setShowAddMember] = useState(false);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('Team Member');

  const handleAddTeamMember = (name: string, role: string) => {
    if (!name.trim()) return;
    const newMember = {
      id: `t_${Date.now()}`,
      name: name.trim(),
      role: role.trim() || 'Team Member'
    };
    const updated = [...teamMembersState, newMember];
    setTeamMembersState(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem('leads_workspace_team_members', JSON.stringify(updated));
    }
  };
  
  // Audited Comments State
  const [commentsList, setCommentsList] = useState<LeadComment[]>([]);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [enableFollowup, setEnableFollowup] = useState(false);
  const [followupDate, setFollowupDate] = useState('');
  const [followupTime, setFollowupTime] = useState('');

  // Date and Time typing values
  const [followupDateInput, setFollowupDateInput] = useState('');
  const [followupTimeInput, setFollowupTimeInput] = useState('');

  // Custom 3D Reminder Date & Time selection states
  const [showRemDatePicker, setShowRemDatePicker] = useState(false);
  const [showRemTimePicker, setShowRemTimePicker] = useState(false);
  const [remMonth, setRemMonth] = useState(new Date().getMonth());
  const [remYear, setRemYear] = useState(new Date().getFullYear());

  const [selectedHour, setSelectedHour] = useState('12');
  const [selectedMinute, setSelectedMinute] = useState('00');
  const [selectedPeriod, setSelectedPeriod] = useState('PM');

  const [replyTexts, setReplyTexts] = useState<Record<string, string>>({});
  const [filterMode, setFilterMode] = useState<'all' | 'comments' | 'reminders'>('all');

  // Resolve user profile automatically based on auth email
  const authorProfile = getAuthorFromEmail(userEmail);

  // Check role
  const isAdmin = userEmail === 'sushantnawale700@gmail.com' || userEmail?.includes('admin') || userEmail?.includes('owner');
  const isShooter = !isAdmin && userEmail?.includes('shooter');

  useEffect(() => {
    setIsMounted(true);
  }, []);

  // Sync comments directly from the lead prop
  useEffect(() => {
    if (lead) {
      const parsed = (lead.comments || []).map((c: any) => parseLeadComment(c, userEmail));
      parsed.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setCommentsList(parsed);

      // Pre-fill today's date & time
      const today = new Date();
      const dd = String(today.getDate()).padStart(2, '0');
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const yyyy = today.getFullYear();
      setFollowupDateInput(`${dd}/${mm}/${yyyy}`);
      setFollowupDate(`${yyyy}-${mm}-${dd}`);

      setFollowupTimeInput('12:00 PM');
      setSelectedHour('12');
      setSelectedMinute('00');
      setSelectedPeriod('PM');
      setFollowupTime('12:00');
    }
  }, [lead?.comments, lead?.id]);

  
  const renderActionsTab = () => {
    if (!lead) return null;
    const rawPhone = lead.phone ? String(lead.phone).replace(/[^0-9]/g, '') : '';
    const cleanWaPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
    const hasGroup = Boolean(lead.whatsapp_group_id);
    const waStat = hasGroup ? waStatuses?.[lead.id]?.welcome : null;
    const isWelcomeSent = waStat?.status === 'sent' || (!waStat && hasGroup && Boolean(lead.wa_welcome_sent || lead.raw_payload?.wa_welcome_sent));
    const isWelcomePending = waStat?.status === 'pending';
    const isWelcomeFailed = waStat?.status === 'failed';

    const fStat = hasGroup ? waStatuses?.[lead.id]?.followup : null;
    const isFollowupFailed = fStat?.status === 'failed' || (fStat?.failedSteps && fStat.failedSteps > 0);
    const isFollowupRunning = fStat?.status === 'running' || (fStat?.pendingSteps && fStat.pendingSteps > 0);
    const isFollowupCompleted = fStat?.status === 'completed' && !isFollowupRunning && !isFollowupFailed;

    const actionTools = [
      {
        id: 'whatsapp_welcome',
        key: 'whatsapp',
        title: 'WhatsApp Welcome Sequence',
        subtitle: 'Official greeting, portfolio gallery & automated intro sequence',
        badge: !hasGroup ? 'Group Needed' : isWelcomeFailed ? 'Failed' : isWelcomePending ? 'Queued' : isWelcomeSent ? 'Sent' : 'Ready',
        badgeColor: !hasGroup 
          ? 'bg-slate-100 dark:bg-zinc-800 text-slate-500 border-slate-200 dark:border-zinc-700'
          : isWelcomeFailed 
            ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-900'
            : isWelcomePending
              ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-900'
              : isWelcomeSent
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900'
                : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900',
        iconBg: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800/60',
        icon: (
          <div className="relative flex items-center justify-center w-5 h-5">
            <Send className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <div className="absolute -bottom-1 -right-1 bg-white dark:bg-zinc-900 rounded-full p-[0.5px] shadow-2xs leading-none">
              <RealWhatsAppIcon className="w-2.5 h-2.5" />
            </div>
          </div>
        ),
        btnText: isWelcomeSent ? 'View Welcome Timeline' : 'Send Welcome Message',
        onClick: () => {
          if (onOpenWelcomeTimeline) onOpenWelcomeTimeline(lead);
          else if (onOpenGroupModal) onOpenGroupModal(lead);
        }
      },
      {
        id: 'whatsapp_followup',
        key: 'followup',
        title: 'WhatsApp Follow-up Automation',
        subtitle: 'Multi-touch scheduled client reminders & sequence tracking',
        badge: !hasGroup ? 'Group Needed' : isFollowupFailed ? 'Failed' : isFollowupRunning ? 'Running' : isFollowupCompleted ? 'Completed' : 'Ready',
        badgeColor: !hasGroup
          ? 'bg-slate-100 dark:bg-zinc-800 text-slate-500 border-slate-200 dark:border-zinc-700'
          : isFollowupFailed
            ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-900'
            : isFollowupRunning
              ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-900'
              : isFollowupCompleted
                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900'
                : 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-200 dark:border-purple-900',
        iconBg: 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-300 dark:border-purple-800/60',
        icon: (
          <div className="relative flex items-center justify-center w-5 h-5">
            <Clock className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            <div className="absolute -bottom-1 -right-1 bg-white dark:bg-zinc-900 rounded-full p-[0.5px] shadow-2xs leading-none">
              <RealWhatsAppIcon className="w-2.5 h-2.5" />
            </div>
          </div>
        ),
        btnText: isFollowupRunning || isFollowupCompleted ? 'View Follow-up Flow' : 'Setup Follow-up Flow',
        onClick: () => {
          if (onOpenFollowupTimeline) onOpenFollowupTimeline(lead);
          else if (onOpenGroupModal) onOpenGroupModal(lead);
        }
      },
      {
        id: 'direct_whatsapp',
        key: 'whatsapp_direct',
        title: 'Direct WhatsApp Chat',
        subtitle: cleanWaPhone ? `Chat on WhatsApp (+${cleanWaPhone})` : 'Open direct client conversation',
        badge: cleanWaPhone ? 'Direct' : 'No Phone',
        badgeColor: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900',
        iconBg: 'bg-emerald-500/15 text-[#25D366] border-emerald-300 dark:border-emerald-800/60',
        icon: <RealWhatsAppIcon className="w-5 h-5" />,
        btnText: 'Open WhatsApp Chat',
        onClick: () => {
          if (cleanWaPhone) {
            window.open(`https://wa.me/${cleanWaPhone}`, '_blank', 'noopener,noreferrer');
          }
        }
      },
      {
        id: 'quotation_mgmt',
        key: 'quotation',
        title: 'Quotation / Proposal',
        subtitle: 'Build custom packages, event line-items & professional PDF quotes',
        badge: lead.final_quotation_id ? 'Finalized' : 'Available',
        badgeColor: lead.final_quotation_id ? 'bg-emerald-500/10 text-emerald-600 border-emerald-200' : 'bg-amber-500/10 text-amber-600 border-amber-200',
        iconBg: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-300 dark:border-amber-800/60',
        icon: <FileText className="w-5 h-5" />,
        btnText: 'Open Quotation Builder',
        onClick: () => {
          if (onOpenQuotationModal) onOpenQuotationModal(lead);
          else setActiveTab('quotes');
        }
      },
      {
        id: 'phone_call',
        key: 'call',
        title: 'Device Dialer Call',
        subtitle: lead.phone ? `Direct mobile call to ${lead.phone}` : 'No phone number configured',
        badge: lead.phone ? 'Phone Active' : 'Missing',
        badgeColor: lead.phone ? 'bg-blue-500/10 text-blue-600 border-blue-200' : 'bg-slate-100 text-slate-500 border-slate-200',
        iconBg: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-300 dark:border-blue-800/60',
        icon: <PhoneCall className="w-5 h-5" />,
        btnText: 'Call Client Now',
        onClick: () => {
          if (lead.phone) window.location.href = `tel:${lead.phone}`;
        }
      },
      {
        id: 'email_outreach',
        key: 'mail',
        title: 'Direct Email Lead',
        subtitle: lead.email ? `Send pre-addressed email to ${lead.email}` : 'No email address registered',
        badge: lead.email ? 'Email Active' : 'Missing',
        badgeColor: lead.email ? 'bg-indigo-500/10 text-indigo-600 border-indigo-200' : 'bg-slate-100 text-slate-500 border-slate-200',
        iconBg: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-300 dark:border-indigo-800/60',
        icon: <Mail className="w-5 h-5" />,
        btnText: 'Compose Email',
        onClick: () => {
          if (lead.email) window.location.href = `mailto:${lead.email}`;
        }
      },
      {
        id: 'google_contacts',
        key: 'google_contact',
        title: 'Google Contacts Sync',
        subtitle: 'Sync lead name, number and studio tag to Google account',
        badge: 'Studio Sync',
        badgeColor: 'bg-sky-500/10 text-sky-600 border-sky-200',
        iconBg: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-300 dark:border-sky-800/60',
        icon: <UserCheck className="w-5 h-5" />,
        btnText: 'Sync to Google Contacts',
        onClick: () => {
          if (onOpenGoogleSync) onOpenGoogleSync(lead);
        }
      },
      {
        id: 'assign_group',
        key: 'group',
        title: 'WhatsApp Group Link',
        subtitle: lead.whatsapp_group_name ? `Linked: ${lead.whatsapp_group_name}` : 'Connect lead to dedicated shoot group',
        badge: lead.whatsapp_group_id ? 'Group Linked' : 'Unassigned',
        badgeColor: lead.whatsapp_group_id ? 'bg-emerald-500/10 text-emerald-600 border-emerald-200' : 'bg-amber-500/10 text-amber-600 border-amber-200',
        iconBg: 'bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-300 dark:border-teal-800/60',
        icon: <Users className="w-5 h-5" />,
        btnText: lead.whatsapp_group_id ? 'Change Assigned Group' : 'Assign WhatsApp Group',
        onClick: () => {
          if (onOpenGroupModal) onOpenGroupModal(lead);
        }
      }
    ];

    const visibleTools = actionTools.filter(tool => {
      if (quickActionsConfig && quickActionsConfig[tool.key] === false) return false;
      return true;
    });

    return (
      <div className="space-y-4">
        <div className="p-3.5 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent border border-amber-500/20 rounded-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Zap className="w-4 h-4 fill-amber-500 text-amber-500" />
            </div>
            <div className="min-w-0">
              <span className="text-xs font-black text-slate-900 dark:text-white block truncate">
                Studio Lead Actions Hub
              </span>
              <span className="text-[10px] text-slate-500 dark:text-zinc-400 font-semibold block truncate">
                1-Click outreach & automation tools for {lead.name}
              </span>
            </div>
          </div>
          <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-700 dark:text-amber-300 shrink-0">
            {visibleTools.length} Tools
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3">
          {visibleTools.map(tool => (
            <div
              key={tool.id}
              onClick={tool.onClick}
              className="p-3.5 rounded-2xl bg-white dark:bg-[#141312] border border-slate-200/90 dark:border-zinc-800 hover:border-amber-400 dark:hover:border-amber-600 shadow-xs hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 border ${tool.iconBg} group-hover:scale-105 transition-transform shadow-2xs`}>
                    {tool.icon}
                  </div>
                  <div className="min-w-0">
                    <span className="text-xs font-extrabold text-slate-900 dark:text-white block group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors">
                      {tool.title}
                    </span>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400 font-medium line-clamp-1 mt-0.5">
                      {tool.subtitle}
                    </p>
                  </div>
                </div>

                <span className={`text-[9.5px] font-bold px-2 py-0.5 rounded-lg border uppercase tracking-wider shrink-0 ${tool.badgeColor}`}>
                  {tool.badge}
                </span>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-zinc-850 flex items-center justify-between">
                <span className="text-[10px] font-extrabold text-amber-600 dark:text-amber-400 flex items-center gap-1 group-hover:underline">
                  <span>{tool.btnText}</span>
                  <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                </span>
                <span className="text-[9px] text-slate-400 font-mono">1-Tap</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  if (!lead) return null;

  const fetchComments = () => {
    if (lead) {
      const parsed = (lead.comments || []).map((c: any) => parseLeadComment(c, userEmail));
      parsed.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setCommentsList(parsed);
    }
  };

  const handleFieldChange = (fields: Partial<Lead>) => {
    if (onLeadUpdate) {
      onLeadUpdate(lead.id, fields);
    }
  };

  const handleRawPayloadChange = (key: string, val: any) => {
    const updatedPayload = { ...lead.raw_payload, [key]: val };
    handleFieldChange({ raw_payload: updatedPayload });
  };

  // Editable fields state (Lead Name, Email, Phone, Max Budget)
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState(lead?.name || '');
  const [isEditingEmail, setIsEditingEmail] = useState(false);
  const [editedEmail, setEditedEmail] = useState(lead?.email || '');
  const [isEditingPhone, setIsEditingPhone] = useState(false);
  const [editedPhone, setEditedPhone] = useState(lead?.phone || '');

  const getResolvedBudget = (l?: Lead | null): string => {
    if (!l) return '';
    // 1. Direct fields
    if ((l as any).budget && String((l as any).budget).trim() && String((l as any).budget).trim() !== '0') {
      return String((l as any).budget).trim();
    }
    const raw = l.raw_payload || {};
    if (raw.budget && String(raw.budget).trim() && String(raw.budget).trim() !== '0') return String(raw.budget).trim();
    if (raw.preferred_budget_range && String(raw.preferred_budget_range).trim()) return String(raw.preferred_budget_range).trim();
    if (raw.expected_budget && String(raw.expected_budget).trim()) return String(raw.expected_budget).trim();
    if (raw.deal_value && String(raw.deal_value).trim()) return String(raw.deal_value).trim();
    if (raw.package && String(raw.package).trim()) return String(raw.package).trim();
    if (raw.max_budget && String(raw.max_budget).trim()) return String(raw.max_budget).trim();
    if (raw['Max Budget'] && String(raw['Max Budget']).trim()) return String(raw['Max Budget']).trim();

    // 2. Scan raw_payload keys for any variation of budget, price, investment, package, range
    for (const [k, v] of Object.entries(raw)) {
      if (v && typeof v === 'string' && v.trim()) {
        const kLower = k.toLowerCase();
        if (kLower.includes('budget') || kLower.includes('investment') || kLower.includes('price_range') || kLower.includes('package_range')) {
          return v.trim();
        }
      }
    }

    // 3. Scan raw_meta_payload
    const metaRaw = (l as any).raw_meta_payload || {};
    for (const [k, v] of Object.entries(metaRaw)) {
      if (v && typeof v === 'string' && v.trim()) {
        const kLower = k.toLowerCase();
        if (kLower.includes('budget') || kLower.includes('investment') || kLower.includes('price_range')) {
          return v.trim();
        }
      }
    }

    // 4. Check field_data array if present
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
  };

  const rawInitialBudget = getResolvedBudget(lead);
  const [isEditingBudget, setIsEditingBudget] = useState(false);
  const [editedBudget, setEditedBudget] = useState(rawInitialBudget);

  // Synchronize with external lead changes
  useEffect(() => {
    if (lead) {
      setEditedName(lead.name || '');
      setEditedEmail(lead.email || '');
      setEditedPhone(lead.phone || '');
      setEditedBudget(getResolvedBudget(lead));
    }
  }, [lead?.id, lead?.name, lead?.email, lead?.phone, lead?.raw_payload?.budget, (lead as any)?.budget]);

  // Activity History & Audit Trail State
  const [activities, setActivities] = useState<any[]>([]);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [activitySearch, setActivitySearch] = useState('');
  const [activityFilter, setActivityFilter] = useState<'all' | 'stage' | 'owner' | 'quote' | 'edit'>('all');

  const fetchActivities = async () => {
    if (!lead?.id) return;
    setLoadingActivities(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}/activities`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.activities)) {
        setActivities(data.activities);
      }
    } catch (err) {
      console.warn('[Fetch Activities Warning]:', err);
    } finally {
      setLoadingActivities(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'activity_log' || activeTab === 'overview') {
      fetchActivities();
    }
  }, [activeTab, lead?.id, lead?.status, lead?.stage_id, lead?.source]);

  // Listen for activity logged events dispatched across components
  useEffect(() => {
    const handleActivityLogged = (e: any) => {
      if (e.detail?.leadId === lead?.id || !e.detail?.leadId) {
        fetchActivities();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('lead_activity_logged', handleActivityLogged);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('lead_activity_logged', handleActivityLogged);
      }
    };
  }, [lead?.id]);

  const handleSaveName = async () => {
    const trimmed = editedName.trim();
    if (trimmed && trimmed !== lead.name) {
      const updatedPayload = { ...(lead.raw_payload || {}), name: trimmed, full_name: trimmed };
      handleFieldChange({ name: trimmed, raw_payload: updatedPayload });
      fetch(`/api/leads/${lead.id}/activities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `${authorProfile.name} updated Lead Name to "${trimmed}"`,
          action_type: 'name_change',
          actor_name: authorProfile.name,
          old_value: lead.name,
          new_value: trimmed
        })
      }).then(() => fetchActivities()).catch(() => {});
    }
    setIsEditingName(false);
  };

  const handleSaveEmail = async () => {
    const trimmed = editedEmail.trim();
    if (trimmed !== (lead.email || '')) {
      const updatedPayload = { ...(lead.raw_payload || {}), email: trimmed };
      handleFieldChange({ email: trimmed, raw_payload: updatedPayload });
      fetch(`/api/leads/${lead.id}/activities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `${authorProfile.name} updated Email to "${trimmed}"`,
          action_type: 'contact_change',
          actor_name: authorProfile.name,
          old_value: lead.email,
          new_value: trimmed
        })
      }).then(() => fetchActivities()).catch(() => {});
    }
    setIsEditingEmail(false);
  };

  const handleSavePhone = async () => {
    const trimmed = editedPhone.trim();
    if (trimmed !== (lead.phone || '')) {
      const updatedPayload = { ...(lead.raw_payload || {}), phone: trimmed, phone_number: trimmed };
      handleFieldChange({ phone: trimmed, raw_payload: updatedPayload });
      fetch(`/api/leads/${lead.id}/activities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `${authorProfile.name} updated Phone to "${trimmed}"`,
          action_type: 'contact_change',
          actor_name: authorProfile.name,
          old_value: lead.phone,
          new_value: trimmed
        })
      }).then(() => fetchActivities()).catch(() => {});
    }
    setIsEditingPhone(false);
  };

  const handleSaveBudget = async () => {
    const trimmed = editedBudget.trim();
    if (trimmed !== rawInitialBudget) {
      const updatedPayload = {
        ...(lead.raw_payload || {}),
        budget: trimmed,
        preferred_budget_range: trimmed,
        'what_is_your_preferred_budget_range?': trimmed
      };
      handleFieldChange({ budget: trimmed as any, raw_payload: updatedPayload });
      fetch(`/api/leads/${lead.id}/activities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `${authorProfile.name} updated Max Budget to "${trimmed || '₹0'}"`,
          action_type: 'budget_change',
          actor_name: authorProfile.name,
          old_value: rawInitialBudget || 'None',
          new_value: trimmed || '₹0'
        })
      }).then(() => fetchActivities()).catch(() => {});
    }
    setIsEditingBudget(false);
  };

  // Dynamic Lead Source Options
  const sourceOptions = useMemo(() => {
    const defaults = ['Facebook Ads', 'Instagram Ads', 'Google Ads', 'Website Inquiry', 'Referral', 'Walk-in / Direct'];
    const seen = new Set<string>();
    const list: { value: string; label: string; color?: string }[] = [];

    (customSources || []).forEach((src: any) => {
      const isObj = typeof src === 'object' && src !== null;
      const val = isObj ? (src.name || src.value) : String(src);
      if (val && !seen.has(val.toLowerCase())) {
        seen.add(val.toLowerCase());
        list.push({ value: val, label: val, color: isObj ? src.color : undefined });
      }
    });

    defaults.forEach(def => {
      if (!seen.has(def.toLowerCase())) {
        seen.add(def.toLowerCase());
        list.push({ value: def, label: def });
      }
    });

    const currentLeadSource = lead?.source || lead?.raw_payload?.source;
    if (currentLeadSource && !seen.has(currentLeadSource.toLowerCase())) {
      list.unshift({ value: currentLeadSource, label: currentLeadSource });
    }

    return list;
  }, [customSources, lead?.source, lead?.raw_payload?.source]);

  const handleSourceChange = (newSource: string) => {
    const oldSource = lead.source || lead.raw_payload?.source || 'None';
    if (newSource === oldSource) return;

    const updatedPayload = {
      ...(lead.raw_payload || {}),
      source: newSource
    };

    handleFieldChange({
      source: newSource,
      raw_payload: updatedPayload
    });

    fetch(`/api/leads/${lead.id}/activities`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `${authorProfile.name} updated Lead Source from "${oldSource || 'None'}" to "${newSource}"`,
        action_type: 'source_change',
        actor_name: authorProfile.name,
        old_value: oldSource,
        new_value: newSource
      })
    }).then(() => fetchActivities()).catch(() => {});
  };

  // 24 Hour Time conversion
  const get24HourTime = (hour: string, minute: string, period: string) => {
    let h = parseInt(hour, 10);
    if (period === 'PM' && h < 12) h += 12;
    if (period === 'AM' && h === 12) h = 0;
    return `${String(h).padStart(2, '0')}:${minute}`;
  };

  const updateFollowupTime = (h: string, m: string, p: string) => {
    setSelectedHour(h);
    setSelectedMinute(m);
    setSelectedPeriod(p);
    const time24 = get24HourTime(h, m, p);
    setFollowupTime(time24);
    setFollowupTimeInput(`${h}:${m} ${p}`);
  };

  // Manual date typing parse
  const handleDateTyping = (val: string) => {
    setFollowupDateInput(val);
    const parts = val.split('/');
    if (parts.length === 3) {
      const d = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10);
      const y = parseInt(parts[2], 10);
      if (!isNaN(d) && !isNaN(m) && !isNaN(y) && d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 2000) {
        const formatted = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        setFollowupDate(formatted);
      }
    }
  };

  // Manual time typing parse
  const handleTimeTyping = (val: string) => {
    setFollowupTimeInput(val);
    const match = val.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (match) {
      const hStr = match[1];
      const mStr = match[2];
      const period = match[3]?.toUpperCase();

      const h = parseInt(hStr, 10);
      const min = parseInt(mStr, 10);
      if (h >= 1 && h <= 12 && min >= 0 && min <= 59 && (period === 'AM' || period === 'PM')) {
        setSelectedHour(hStr.padStart(2, '0'));
        setSelectedMinute(mStr);
        setSelectedPeriod(period);
        const time24 = get24HourTime(hStr.padStart(2, '0'), mStr, period);
        setFollowupTime(time24);
      } else if (h >= 0 && h <= 23 && min >= 0 && min <= 59 && !period) {
        let displayHour = h;
        let p = 'AM';
        if (h >= 12) {
          p = 'PM';
          if (h > 12) displayHour = h - 12;
        }
        if (h === 0) displayHour = 12;
        setSelectedHour(String(displayHour).padStart(2, '0'));
        setSelectedMinute(mStr);
        setSelectedPeriod(p);
        setFollowupTime(`${hStr.padStart(2, '0')}:${mStr}`);
      }
    }
  };

  // Add structured Comment
  const handleAddComment = async () => {
    if (!commentText.trim()) return;

    const newComment: LeadComment = {
      id: 'comm_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      text: commentText.trim(),
      authorName: authorProfile.name,
      authorRole: authorProfile.role,
      createdAt: new Date().toISOString(),
      alert_flag: enableFollowup && followupDate && followupTime ? true : false,
      followup_at: enableFollowup && followupDate && followupTime ? new Date(`${followupDate}T${followupTime}`).toISOString() : null,
      replies: []
    };

    const updatedComments = [...commentsList, newComment];
    handleFieldChange({ comments: updatedComments as any });
    setCommentsList(updatedComments);

    setCommentText('');
    setEnableFollowup(false);

    try {
      const tenantId = lead.tenant_id || lead.workspace_id;
      // Log comment event inside live_logs table with full comment text & author details
      await supabase.from('live_logs').insert({
        workspace_id: tenantId,
        lead_id: lead.id,
        event_type: 'comment_added',
        message: `${authorProfile.name} (${authorProfile.role || 'Team'}) added comment: "${newComment.text}"`,
        metadata: {
          comment_id: newComment.id,
          text: newComment.text,
          actor_name: authorProfile.name,
          actor_role: authorProfile.role || 'Team',
          alert_flag: newComment.alert_flag,
          followup_at: newComment.followup_at
        }
      });
    } catch (err) {
      console.error('Error logging comment:', err);
    }
  };

  // Edit Comment Text
  const handleUpdateComment = async (commentId: string, currentThread: LeadComment) => {
    const nextText = editingCommentText.trim();
    if (!nextText) return;
    const oldText = currentThread.text || '';
    
    const updatedComments = commentsList.map(c => {
      if (c.id === commentId) {
        return { ...c, text: nextText };
      }
      return c;
    });

    handleFieldChange({ comments: updatedComments as any });
    setCommentsList(updatedComments);
    setEditingCommentId(null);
    setEditingCommentText('');

    try {
      const tenantId = lead.tenant_id || lead.workspace_id;
      await supabase.from('live_logs').insert({
        workspace_id: tenantId,
        lead_id: lead.id,
        event_type: 'comment_edited',
        message: `${authorProfile.name} (${authorProfile.role || 'Team'}) edited comment: "${oldText}" → "${nextText}"`,
        metadata: {
          comment_id: commentId,
          old_text: oldText,
          new_text: nextText,
          actor_name: authorProfile.name,
          actor_role: authorProfile.role || 'Team',
        }
      });
    } catch (_) {}
  };

  // Delete Comment Thread
  const handleDeleteComment = async (commentId: string) => {
    if (!confirm('Are you sure you want to delete this comment?')) return;
    const deletedComment = commentsList.find(c => c.id === commentId);
    const deletedText = deletedComment?.text || '';
    
    const updatedComments = commentsList.filter(c => c.id !== commentId);
    handleFieldChange({ comments: updatedComments as any });
    setCommentsList(updatedComments);

    try {
      const tenantId = lead.tenant_id || lead.workspace_id;
      await supabase.from('live_logs').insert({
        workspace_id: tenantId,
        lead_id: lead.id,
        event_type: 'comment_deleted',
        message: `${authorProfile.name} (${authorProfile.role || 'Team'}) deleted comment: "${deletedText}"`,
        metadata: {
          comment_id: commentId,
          deleted_text: deletedText,
          actor_name: authorProfile.name,
          actor_role: authorProfile.role || 'Team',
        }
      });
    } catch (_) {}
  };

  // Add Reply to Thread
  const handleAddReply = async (commentId: string, currentThread: LeadComment) => {
    const replyText = replyTexts[commentId]?.trim();
    if (!replyText) return;

    const newReply = {
      id: 'rep_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
      text: replyText,
      authorName: authorProfile.name,
      authorRole: authorProfile.role,
      authorEmail: userEmail,
      createdAt: new Date().toISOString()
    };

    const updatedComments = commentsList.map(c => {
      if (c.id === commentId) {
        return {
          ...c,
          replies: [...(c.replies || []), newReply]
        };
      }
      return c;
    });

    handleFieldChange({ comments: updatedComments as any });
    setCommentsList(updatedComments);
    setReplyTexts(prev => ({ ...prev, [commentId]: '' }));

    try {
      const tenantId = lead.tenant_id || lead.workspace_id;
      await supabase.from('live_logs').insert({
        workspace_id: tenantId,
        lead_id: lead.id,
        event_type: 'comment_reply_added',
        message: `${authorProfile.name} replied to comment for client '${lead.name || lead.phone}'`,
        metadata: { comment_id: commentId }
      });
    } catch (_) {}
  };

  // Delete Reply from Thread
  const handleDeleteReply = async (commentId: string, currentThread: LeadComment, replyId: string) => {
    if (!confirm('Are you sure you want to delete this reply?')) return;
    
    const updatedComments = commentsList.map(c => {
      if (c.id === commentId) {
        return {
          ...c,
          replies: (c.replies || []).filter((r: any) => r.id !== replyId)
        };
      }
      return c;
    });

    handleFieldChange({ comments: updatedComments as any });
    setCommentsList(updatedComments);
  };

  const toggleAssignee = (memberId: string) => {
    const currentAssignees = lead.raw_payload?.assigned_team_ids || [];
    let updated: string[];
    let newOwnerName = lead.raw_payload?.lead_owner || '';
    
    if (currentAssignees.includes(memberId)) {
      updated = currentAssignees.filter((id: string) => id !== memberId);
      const memberObj = teamMembersState.find(m => m.id === memberId);
      if (memberObj && newOwnerName === memberObj.name) {
        const nextId = updated[0];
        const nextMember = teamMembersState.find(m => m.id === nextId);
        newOwnerName = nextMember ? nextMember.name : '';
      }
    } else {
      updated = [...currentAssignees, memberId];
      const memberObj = teamMembersState.find(m => m.id === memberId);
      if (memberObj) {
        newOwnerName = memberObj.name;
      }
    }
    
    const updatedPayload = { 
      ...lead.raw_payload, 
      assigned_team_ids: updated,
      lead_owner: newOwnerName
    };
    handleFieldChange({ raw_payload: updatedPayload });
  };

  // Formatted Local Date-Time helper
  const formatDateTime = (isoString: string) => {
    const d = new Date(isoString);
    return d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }) + ', ' + d.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  };

  // Upgraded Comments View (Simple Google Sheets style feed)
  const renderCommentsTimeline = () => {
    const filteredComments = commentsList.filter(c => {
      if (filterMode === 'comments') return !c.alert_flag;
      if (filterMode === 'reminders') return !!c.alert_flag;
      return true;
    });

    return (
      <div className="space-y-5">
        {/* Commenting Credentials Badge */}
        <div className="p-3 bg-slate-50/60 dark:bg-zinc-900/40 border border-[#E8E5DF] dark:border-zinc-900 rounded-2xl flex items-center justify-between gap-3 select-none">
          <div className="flex items-center gap-2.5">
            <div className={`w-7.5 h-7.5 rounded-full flex items-center justify-center text-xs font-black text-white shrink-0 bg-gradient-to-tr ${authorProfile.color} shadow-xs`}>
              {authorProfile.avatar}
            </div>
            <div className="text-left">
              <span className="block text-xs font-extrabold text-slate-800 dark:text-zinc-200">Commenting as: {authorProfile.name}</span>
              <span className="block text-[8.5px] text-zinc-500 font-bold uppercase tracking-wider">{authorProfile.role}</span>
            </div>
          </div>
          <span className="px-2 py-0.5 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-450 rounded text-[9px] font-extrabold tracking-wide uppercase select-none">
            Active Session
          </span>
        </div>

        {/* Comment Filter Tabs (All / Comments / Reminders) - only inline when not in commentsOnlyMode */}
        {!commentsOnlyMode && (
          <div className="flex border border-slate-200 dark:border-zinc-900 bg-[#FAF8F5] dark:bg-zinc-950/40 p-1 rounded-xl gap-1 shrink-0">
            {[
              { id: 'all', label: 'All' },
              { id: 'comments', label: 'Comments Only' },
              { id: 'reminders', label: 'Reminders Only' }
            ].map(f => {
              const active = filterMode === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterMode(f.id as any)}
                  className={`flex-1 py-1.5 text-[10px] font-bold rounded-lg transition-all ${
                    active 
                      ? 'bg-white dark:bg-zinc-900 text-[#D4AF37] border border-slate-200 dark:border-zinc-800 shadow-xs' 
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-zinc-350'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Comments Feed list */}
        <div className="space-y-4 max-h-[460px] overflow-y-auto pr-1">
          {filteredComments.length === 0 ? (
            <div className="text-center py-12 border border-dashed border-slate-200 dark:border-zinc-900 rounded-2xl bg-slate-50/20 dark:bg-zinc-950/20">
              <MessageSquare className="w-6 h-6 text-slate-400 dark:text-zinc-650 mx-auto mb-2 opacity-50" />
              <p className="text-xs text-slate-400 font-medium">No comments found.</p>
            </div>
          ) : (
            filteredComments.map((comm) => {
              const replies = comm.replies || [];
              const parentAvatar = getAuthorFromEmail(comm.authorName === 'Sushant Nawale' ? 'sushantnawale700@gmail.com' : 'rahul@gmail.com').avatar;
              const parentColor = getAuthorFromEmail(comm.authorName === 'Sushant Nawale' ? 'sushantnawale700@gmail.com' : 'rahul@gmail.com').color;

              return (
                <div 
                  key={comm.id} 
                  className="border border-[#E8E5DF] dark:border-zinc-900/60 p-4 rounded-2xl space-y-3 bg-white dark:bg-zinc-950/80 shadow-xs hover:shadow-md transition-all relative group"
                >
                  {/* Parent Comment Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-8.5 h-8.5 rounded-full flex items-center justify-center text-xs font-black text-white shrink-0 bg-gradient-to-tr ${parentColor} shadow-xs`}>
                        {parentAvatar}
                      </div>
                      <div className="text-left">
                        <span className="block text-xs font-black text-slate-800 dark:text-zinc-200">{comm.authorName}</span>
                        <span className="block text-[9px] text-zinc-500 font-bold uppercase tracking-wider">{comm.authorRole}</span>
                      </div>
                    </div>
                    
                    {/* Timestamp & Actions */}
                    <div className="flex items-center gap-1.5 text-right">
                      <span className="text-[11px] font-extrabold text-black dark:text-zinc-100 font-mono">
                        {formatDateTime(comm.createdAt)}
                      </span>
                      
                      <div className="flex items-center gap-0.5">
                        {/* Edit Action Icon */}
                        <button
                          onClick={() => {
                            setEditingCommentId(comm.id);
                            setEditingCommentText(comm.text);
                          }}
                          className="p-1 text-zinc-400 hover:text-orange-400 hover:bg-orange-500/5 rounded-md transition-colors"
                          title="Edit Comment"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>

                        {/* Delete Action Icon */}
                        <button
                          onClick={() => handleDeleteComment(comm.id)}
                          className="p-1 text-zinc-400 hover:text-rose-500 hover:bg-rose-500/5 rounded-md transition-colors"
                          title="Delete Comment"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Parent Comment Text Body */}
                  <div className="pl-11">
                    {editingCommentId === comm.id ? (
                      <div className="flex items-center gap-2 mt-1">
                        <input 
                          type="text"
                          value={editingCommentText}
                          onChange={(e) => setEditingCommentText(e.target.value)}
                          className="flex-1 bg-white dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 p-2 rounded-xl text-xs focus:outline-none"
                          autoFocus
                        />
                        <button 
                          onClick={() => handleUpdateComment(comm.id, comm)}
                          className="p-1.5 text-emerald-500 hover:bg-emerald-500/10 rounded-lg"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button 
                          onClick={() => setEditingCommentId(null)}
                          className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded-lg"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <p className="text-slate-800 dark:text-zinc-200 text-xs font-bold leading-relaxed text-left font-sans">
                        {comm.text}
                      </p>
                    )}

                    {/* Alert / Reminder Hook Banner */}
                    {comm.alert_flag && comm.followup_at && (
                      <div className="mt-2.5 p-2 bg-[#D4AF37]/5 dark:bg-[#C5A059]/5 border border-[#D4AF37]/20 dark:border-[#C5A059]/20 rounded-xl flex items-center justify-between text-[10px] text-[#D4AF37] font-semibold">
                        <span className="flex items-center gap-1">
                          <AlarmClock className="w-3.5 h-3.5 animate-bounce shrink-0" />
                          Follow-up Reminder: {formatDateTime(comm.followup_at)}
                        </span>
                        <span className="text-[8px] bg-[#D4AF37]/15 px-1.5 py-0.5 rounded font-mono uppercase tracking-wider">Scheduled</span>
                      </div>
                    )}
                  </div>

                  {/* Replies (Google Sheets Thread Style) */}
                  {replies.length > 0 && (
                    <div className="pl-11 space-y-3 pt-2.5 border-t border-slate-100 dark:border-zinc-900/60">
                      {replies.map((reply: any) => {
                        const replyAvatar = getAuthorFromEmail(reply.authorEmail).avatar;
                        const replyColor = getAuthorFromEmail(reply.authorEmail).color;
                        return (
                          <div key={reply.id} className="flex items-start justify-between gap-2.5 group/reply">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <CornerDownRight className="w-4 h-4 text-slate-300 dark:text-zinc-755 shrink-0 mt-2" />
                              <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-black text-white shrink-0 bg-gradient-to-tr ${replyColor} shadow-xs mt-0.5`}>
                                {replyAvatar}
                              </div>
                              <div className="text-left min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-extrabold text-slate-800 dark:text-zinc-350">{reply.authorName}</span>
                                  <span className="text-[8px] text-zinc-500 font-bold uppercase tracking-wider bg-slate-100 dark:bg-zinc-900 px-1 rounded">{reply.authorRole}</span>
                                </div>
                                <p className="text-slate-800 dark:text-zinc-200 text-xs font-semibold leading-relaxed mt-1 text-left font-sans">{reply.text}</p>
                              </div>
                            </div>
                            
                            <div className="flex items-center gap-1 text-right shrink-0">
                              <span className="text-[10px] font-extrabold text-black dark:text-zinc-100 font-mono">{formatDateTime(reply.createdAt)}</span>
                              <button
                                onClick={() => handleDeleteReply(comm.id, comm, reply.id)}
                                className="p-1 text-zinc-400 hover:text-rose-500 rounded opacity-0 group-hover/reply:opacity-100 transition-opacity"
                                title="Delete Reply"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Inline Reply Input */}
                  <div className="pl-11 pt-1.5">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        placeholder="Reply to this thread..."
                        value={replyTexts[comm.id] || ''}
                        onChange={(e) => setReplyTexts(prev => ({ ...prev, [comm.id]: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleAddReply(comm.id, comm)}
                        className="flex-1 bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-855 p-2 rounded-xl text-xs focus:outline-none placeholder-slate-400 dark:placeholder-zinc-650"
                      />
                      <button
                        onClick={() => handleAddReply(comm.id, comm)}
                        className="p-2 bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 hover:text-orange-500 rounded-xl transition-all"
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* New Comment Thread Creator Box */}
        <div className="pt-4 border-t border-slate-200 dark:border-zinc-900 space-y-3">
          <span className="text-xs font-black text-slate-900 dark:text-white uppercase tracking-wider block text-left">Start New Discussion Thread</span>
          
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <input 
                type="text" 
                placeholder="Type a comment or note..."
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleAddComment()}
                className="flex-1 min-w-0 bg-slate-50 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-850 px-3 py-2 sm:py-2.5 rounded-xl text-xs focus:outline-none placeholder-slate-400 dark:placeholder-zinc-650"
              />
              <AiMicButton
                size="md"
                buttonText="AI Voice"
                onInsertComment={(text) =>
                  setCommentText((prev) => (prev ? `${prev} ${text}` : text))
                }
              />
              <button
                type="button"
                onClick={() => setEnableFollowup(!enableFollowup)}
                title="Set Follow-up Reminder"
                className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl border flex items-center justify-center shrink-0 transition-all ${
                  enableFollowup 
                    ? 'bg-orange-500/15 border-orange-500/40 text-orange-500 font-bold ring-2 ring-orange-500/20' 
                    : 'bg-slate-50 dark:bg-zinc-900 border-slate-200 dark:border-zinc-850 text-slate-500 hover:text-slate-800 dark:hover:text-zinc-300'
                }`}
              >
                <AlarmClock className="w-4 h-4 shrink-0" />
              </button>
              <button 
                type="button"
                onClick={handleAddComment}
                title="Send / Log Comment"
                className="w-9 h-9 sm:w-10 sm:h-10 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-black font-black rounded-xl transition-all shadow-xs flex items-center justify-center shrink-0 active:scale-95 cursor-pointer"
              >
                <Send className="w-4 h-4 shrink-0" />
              </button>
            </div>

            {/* Custom 3D Reminder Date & Time Selection Component */}
            {enableFollowup && (
              <motion.div 
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="p-4 bg-orange-500/5 border border-orange-500/10 rounded-2xl space-y-3.5 shadow-sm text-[#1A1A1A] dark:text-[#F5F5F5] select-none"
              >
                <div className="text-[10px] font-bold text-orange-400 uppercase tracking-wider flex items-center gap-1.5">
                  <AlarmClock className="w-3.5 h-3.5" />
                  Voice Reminder Scheduling (Alert Hook)
                </div>

                <div className="grid grid-cols-2 gap-3.5">
                  {/* Custom 3D Date Input Trigger */}
                  <div className="relative">
                    <label className="text-[9px] uppercase font-bold text-zinc-400 dark:text-zinc-500 block text-left mb-1">Date (DD/MM/YYYY)</label>
                    <div className="flex bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden shadow-xs hover:border-[#D4AF37] transition-all">
                      <input
                        type="text"
                        placeholder="e.g. 05/07/2026"
                        value={followupDateInput}
                        onChange={(e) => handleDateTyping(e.target.value)}
                        className="flex-1 bg-transparent px-3 py-2 text-xs font-mono font-bold focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setShowRemDatePicker(!showRemDatePicker);
                          setShowRemTimePicker(false);
                        }}
                        className="px-2.5 hover:bg-slate-50 dark:hover:bg-zinc-850 text-[#D4AF37] border-l border-slate-200 dark:border-zinc-800"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Custom 3D Date Picker Calendar Dropdown */}
                    {showRemDatePicker && (
                      <div className="absolute left-0 mt-2 z-50 p-3.5 bg-white dark:bg-[#1C1A18] border border-[#E8E5DF] dark:border-[#2C2926] rounded-2xl shadow-xl space-y-3 w-[260px]">
                        {/* Month Select Headers */}
                        <div className="flex items-center justify-between pb-2 border-b border-[#E8E5DF] dark:border-[#2C2926]">
                          <button
                            type="button"
                            onClick={() => {
                              if (remMonth === 0) {
                                setRemMonth(11);
                                setRemYear(remYear - 1);
                              } else {
                                setRemMonth(remMonth - 1);
                              }
                            }}
                            className="p-1 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg text-zinc-650"
                          >
                            <ArrowLeft className="w-4 h-4" />
                          </button>
                          <span className="text-xs font-bold text-slate-800 dark:text-zinc-200">
                            {["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][remMonth]} {remYear}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (remMonth === 11) {
                                setRemMonth(0);
                                setRemYear(remYear + 1);
                              } else {
                                setRemMonth(remMonth + 1);
                              }
                            }}
                            className="p-1 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg text-zinc-650"
                          >
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Calendar Day Header */}
                        <div className="grid grid-cols-7 gap-1 text-center">
                          {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(d => (
                            <span key={d} className="text-[10px] font-bold text-zinc-400 dark:text-zinc-555 uppercase">{d}</span>
                          ))}
                        </div>

                        {/* Calendar Grid */}
                        <div className="grid grid-cols-7 gap-1 text-center">
                          {(() => {
                            const daysInM = new Date(remYear, remMonth + 1, 0).getDate();
                            const startIdx = new Date(remYear, remMonth, 1).getDay();
                            const cells = [];
                            for (let i = 0; i < startIdx; i++) {
                              cells.push(<div key={`empty-${i}`} className="w-7 h-7" />);
                            }
                            for (let d = 1; d <= daysInM; d++) {
                              const curDateS = `${remYear}-${String(remMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                              const isSelected = followupDate === curDateS;
                              cells.push(
                                <button
                                  key={d}
                                  type="button"
                                  onClick={() => {
                                    setFollowupDate(curDateS);
                                    const dd = String(d).padStart(2, '0');
                                    const mm = String(remMonth + 1).padStart(2, '0');
                                    setFollowupDateInput(`${dd}/${mm}/${remYear}`);
                                    setShowRemDatePicker(false);
                                  }}
                                  className={`w-7 h-7 text-[11px] font-bold rounded-lg flex items-center justify-center transition-all ${
                                    isSelected 
                                      ? 'bg-[#D4AF37] text-white rounded-full font-black shadow-md' 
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
                      </div>
                    )}
                  </div>

                  {/* Custom 3D Time Input Trigger */}
                  <div className="relative">
                    <label className="text-[9px] uppercase font-bold text-zinc-400 dark:text-zinc-555 block text-left mb-1">Time (HH:MM AM/PM)</label>
                    <div className="flex bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden shadow-xs hover:border-[#D4AF37] transition-all">
                      <input
                        type="text"
                        placeholder="e.g. 02:59 PM"
                        value={followupTimeInput}
                        onChange={(e) => handleTimeTyping(e.target.value)}
                        className="flex-1 bg-transparent px-3 py-2 text-xs font-mono font-bold focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setShowRemTimePicker(!showRemTimePicker);
                          setShowRemDatePicker(false);
                        }}
                        className="px-2.5 hover:bg-slate-50 dark:hover:bg-zinc-850 text-[#D4AF37] border-l border-slate-200 dark:border-zinc-800"
                      >
                        <Clock className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Custom 3D Time Picker Dropdown Card */}
                    {showRemTimePicker && (
                      <div className="absolute right-0 mt-2 z-50 p-4 bg-white dark:bg-[#1C1A18] border border-[#E8E5DF] dark:border-[#2C2926] rounded-2xl shadow-xl space-y-4 w-[280px]">
                        <div className="text-center font-mono font-black text-slate-800 dark:text-zinc-200 text-sm border-b border-[#E8E5DF] dark:border-[#2C2926] pb-2 flex justify-center gap-1.5 items-center">
                          <span className="text-[#D4AF37]">{selectedHour}</span>
                          <span>:</span>
                          <span className="text-[#D4AF37]">{selectedMinute}</span>
                          <span className="text-[10px] bg-slate-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded font-sans uppercase font-bold text-slate-650">{selectedPeriod}</span>
                        </div>

                        {/* Hours Selector Grid */}
                        <div className="space-y-1.5">
                          <span className="text-[9px] uppercase font-bold text-zinc-400 dark:text-zinc-555 block text-left">Hours</span>
                          <div className="grid grid-cols-6 gap-1">
                            {['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map(h => (
                              <button
                                key={h}
                                type="button"
                                onClick={() => updateFollowupTime(h, selectedMinute, selectedPeriod)}
                                className={`py-1 text-[10px] font-bold rounded ${
                                  selectedHour === h 
                                    ? 'bg-[#D4AF37] text-white font-black shadow-xs' 
                                    : 'bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-350 hover:bg-slate-100 dark:hover:bg-zinc-850'
                                }`}
                              >
                                {parseInt(h, 10)}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Minutes Selector Grid */}
                        <div className="space-y-1.5">
                          <span className="text-[9px] uppercase font-bold text-zinc-400 dark:text-zinc-555 block text-left">Minutes</span>
                          <div className="grid grid-cols-4 gap-1">
                            {['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'].map(m => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => updateFollowupTime(selectedHour, m, selectedPeriod)}
                                className={`py-1 text-[10px] font-bold rounded ${
                                  selectedMinute === m 
                                    ? 'bg-[#D4AF37] text-white font-black shadow-xs' 
                                    : 'bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-350 hover:bg-slate-100 dark:hover:bg-zinc-855'
                                }`}
                              >
                                :{m}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* AM/PM Toggle */}
                        <div className="flex border border-[#E8E5DF] dark:border-[#2C2926] rounded-xl p-1 bg-slate-50 dark:bg-zinc-950">
                          {['AM', 'PM'].map(p => (
                            <button
                              key={p}
                              type="button"
                              onClick={() => {
                                updateFollowupTime(selectedHour, selectedMinute, p);
                                setShowRemTimePicker(false);
                              }}
                              className={`flex-1 py-1 text-xs font-bold rounded-lg transition-all ${
                                selectedPeriod === p 
                                  ? 'bg-white dark:bg-zinc-900 text-slate-900 dark:text-white border border-slate-200 dark:border-zinc-800 shadow-xs' 
                                  : 'text-slate-500 hover:text-slate-800'
                              }`}
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderActivityAuditLog = () => {
    const filteredActivities = activities.filter(act => {
      // 1. Filter chip
      if (activityFilter === 'stage' && act.type !== 'stage_change') return false;
      if (activityFilter === 'owner' && act.type !== 'owner_change') return false;
      if (activityFilter === 'quote' && !act.type.includes('quote') && !act.type.includes('quotation')) return false;
      if (activityFilter === 'edit' && act.type !== 'name_change' && act.type !== 'contact_change' && act.type !== 'budget_change' && act.type !== 'source_change') return false;

      // 2. Search query
      if (activitySearch.trim()) {
        const q = activitySearch.toLowerCase();
        const msg = (act.message || '').toLowerCase();
        const actor = (act.actor || '').toLowerCase();
        const type = (act.type || '').toLowerCase();
        return msg.includes(q) || actor.includes(q) || type.includes(q);
      }
      return true;
    });

    const getActivityIcon = (type: string) => {
      switch (type) {
        case 'stage_change':
          return <ArrowRight className="w-4 h-4 text-purple-600 dark:text-purple-400" />;
        case 'owner_change':
          return <UserCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
        case 'name_change':
        case 'contact_change':
          return <Edit2 className="w-4 h-4 text-amber-600 dark:text-amber-400" />;
        case 'budget_change':
          return <IndianRupee className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
        case 'source_change':
          return <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400" />;
        case 'quote_final':
        case 'quotation_finalized':
          return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
        case 'quote_unfinal':
        case 'quotation_unfinalized':
          return <FileText className="w-4 h-4 text-rose-500 dark:text-rose-400" />;
        case 'quotation_created':
        case 'quotation_updated':
          return <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
        case 'comment':
          return <MessageSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />;
        case 'lead_created':
          return <Activity className="w-4 h-4 text-slate-500 dark:text-zinc-400" />;
        default:
          return <Activity className="w-4 h-4 text-slate-500 dark:text-zinc-400" />;
      }
    };

    const getActivityBadgeBg = (type: string) => {
      switch (type) {
        case 'stage_change':
          return 'bg-purple-50 dark:bg-purple-950/40 border-purple-200 dark:border-purple-800/50';
        case 'owner_change':
          return 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800/50';
        case 'budget_change':
          return 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/50';
        case 'source_change':
          return 'bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800/50';
        case 'name_change':
        case 'contact_change':
          return 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/50';
        case 'quote_final':
        case 'quotation_finalized':
        case 'quotation_created':
        case 'quotation_updated':
          return 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/50';
        case 'quote_unfinal':
        case 'quotation_unfinalized':
          return 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/50';
        case 'comment':
          return 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800/50';
        case 'lead_created':
          return 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/50';
        default:
          return 'bg-slate-50 dark:bg-zinc-800 border-slate-200 dark:border-zinc-700';
      }
    };

    return (
      <div className="space-y-4">
        {/* Search & Refresh Bar */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search audit trail..."
              value={activitySearch}
              onChange={(e) => setActivitySearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-white dark:bg-[#141312] border border-slate-200 dark:border-zinc-800 rounded-xl text-xs font-medium text-slate-800 dark:text-zinc-200 placeholder-slate-400 focus:outline-hidden focus:border-amber-500"
            />
            {activitySearch && (
              <button
                type="button"
                onClick={() => setActivitySearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={fetchActivities}
            disabled={loadingActivities}
            className="p-2 bg-white dark:bg-[#141312] border border-slate-200 dark:border-zinc-800 rounded-xl text-slate-600 dark:text-zinc-300 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer shrink-0"
            title="Refresh logs"
          >
            <RefreshCw className={`w-4 h-4 ${loadingActivities ? 'animate-spin text-amber-500' : ''}`} />
          </button>
        </div>

        {/* Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-[11px]">
          {[
            { id: 'all', label: `All (${activities.length})` },
            { id: 'stage', label: 'Stage' },
            { id: 'owner', label: 'Owner' },
            { id: 'edit', label: 'Edits' },
            { id: 'quote', label: 'Quotations' },
          ].map(chip => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setActivityFilter(chip.id as any)}
              className={`px-3 py-1 rounded-lg font-bold whitespace-nowrap transition cursor-pointer ${
                activityFilter === chip.id
                  ? 'bg-amber-600 text-white shadow-xs'
                  : 'bg-white dark:bg-[#141312] text-slate-600 dark:text-zinc-400 border border-slate-200 dark:border-zinc-800 hover:border-amber-400'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {/* Activity Timeline List */}
        {loadingActivities && activities.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center text-slate-400 dark:text-zinc-500 space-y-2">
            <RefreshCw className="w-5 h-5 animate-spin text-amber-500" />
            <span className="text-xs font-semibold">Loading audit trail...</span>
          </div>
        ) : filteredActivities.length === 0 ? (
          <div className="py-12 text-center text-slate-400 dark:text-zinc-500 space-y-2 bg-white dark:bg-[#141312] border border-slate-200/80 dark:border-zinc-800/80 rounded-2xl p-6">
            <Activity className="w-8 h-8 mx-auto text-slate-300 dark:text-zinc-600" />
            <p className="text-xs font-bold">No activity found</p>
            <p className="text-[11px]">Any changes to this lead will be logged here with timestamps and details.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredActivities.map((act) => (
              <div
                key={act.id}
                className="bg-white dark:bg-[#141312] border border-slate-200/80 dark:border-zinc-800/80 rounded-2xl p-3 shadow-xs flex items-start gap-3 hover:border-slate-300 dark:hover:border-zinc-700 transition"
              >
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border ${getActivityBadgeBg(act.type)}`}>
                  {getActivityIcon(act.type)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-black text-slate-900 dark:text-white truncate">
                      {act.actor || 'Team Member'}
                    </span>
                    <span className="text-[10px] text-slate-400 dark:text-zinc-500 font-mono shrink-0">
                      {formatDateTime(act.created_at)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-zinc-300 mt-0.5 leading-relaxed font-medium">
                    {act.message}
                  </p>
                  {(act.metadata?.old_value || act.metadata?.new_value) && (
                    <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-zinc-800/60 flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-zinc-400">
                      {act.metadata.old_value && (
                        <span className="line-through text-slate-400 dark:text-zinc-500 truncate max-w-[120px]">
                          {String(act.metadata.old_value)}
                        </span>
                      )}
                      {act.metadata.old_value && <span>→</span>}
                      {act.metadata.new_value && (
                        <span className="font-bold text-amber-600 dark:text-amber-400 truncate max-w-[150px]">
                          {String(act.metadata.new_value)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.5 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 z-[999998] bg-black/60 backdrop-blur-xs"
      />

      {/* Drawer Panel */}
      <motion.div
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 220 }}
        className={`fixed top-0 right-0 bottom-0 z-[999999] w-full ${commentsOnlyMode ? 'max-w-lg' : 'max-w-md'} bg-[#FAF8F5] dark:bg-[#0E0D0C] border-l border-slate-200 dark:border-zinc-850 shadow-2xl flex flex-col text-slate-800 dark:text-white`}
      >
        {/* Header matching Image 3 (Back Arrow, Centered "Details", More Options) */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/80 dark:border-zinc-850 shrink-0 bg-white dark:bg-[#141312]">
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300 transition-colors cursor-pointer"
            title="Back"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            {commentsOnlyMode ? 'Comments & Reminders' : 'Details'}
          </h3>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-200 dark:border-zinc-700"
              title="Close Details"
            >
              <X className="w-4 h-4" />
              <span>Cancel</span>
            </button>
          </div>
        </div>

        {/* Prominent Banner if Lead is Archived */}
        {lead.raw_payload?.is_archived && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/40 px-5 py-3 flex items-center justify-between gap-3 text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2 text-xs font-black">
              <Archive className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>This lead is Archived in the Vault.</span>
            </div>
            <button
              type="button"
              onClick={() => {
                const updated = { ...lead.raw_payload, is_archived: false };
                handleFieldChange({ raw_payload: updated });
              }}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Unarchive Lead</span>
            </button>
          </div>
        )}

        {/* Tab Selection */}
        {!commentsOnlyMode && (
          <div className="flex items-center border-b border-slate-200/80 dark:border-zinc-850 bg-white/70 dark:bg-[#141312]/70 px-3 py-2 gap-1.5 shrink-0 overflow-x-auto no-scrollbar">
            {[
              { id: 'overview', label: 'Details', icon: Briefcase },
              { id: 'comments_timeline', label: 'Comments', icon: MessageSquare },
              { id: 'quotes', label: 'Quotations', icon: FileText },
              { id: 'actions', label: 'Actions', icon: Zap },
              { id: 'activity_log', label: 'Audit Log', icon: Activity }
            ].map(t => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id as any)}
                  className={`shrink-0 whitespace-nowrap flex items-center justify-center gap-1.5 px-3 py-2 text-[11px] font-bold rounded-xl transition-all cursor-pointer ${
                    active 
                      ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-white shadow-xs' 
                      : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800/80 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          <AnimatePresence mode="wait">
            
            {/* If Comments Only Mode, render comments directly */}
            {commentsOnlyMode ? (
              <motion.div
                key="comments-only"
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 5 }}
                className="space-y-5 text-xs"
              >
                {renderCommentsTimeline()}
              </motion.div>
            ) : (
              <>
                {/* TAB 1: DETAILS OVERVIEW (Matching Image 3) */}
                {activeTab === 'overview' && (
                  <motion.div
                    key="overview"
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 5 }}
                    className="space-y-4 text-xs"
                  >
                    {/* 1. HERO PROFILE CARD (Image 3 Style) */}
                    <div className="bg-white dark:bg-[#141312] border border-slate-200/90 dark:border-zinc-800 rounded-3xl p-4 shadow-sm space-y-3">
                      <div className="flex items-center gap-4">
                        {/* Big Avatar Badge */}
                        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl bg-gradient-to-br from-indigo-500/15 to-blue-500/15 border border-indigo-500/25 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-black text-2xl shrink-0 shadow-xs tracking-wider">
                          {(lead.name || 'LD').split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase() || 'LD'}
                        </div>

                        {/* Name, Subtitle, Budget & Action Buttons */}
                        <div className="min-w-0 flex-1">
                          {isEditingName ? (
                            <div className="flex items-center gap-1.5 mb-1">
                              <input
                                type="text"
                                value={editedName}
                                onChange={(e) => setEditedName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveName();
                                  if (e.key === 'Escape') {
                                    setEditedName(lead.name || '');
                                    setIsEditingName(false);
                                  }
                                }}
                                autoFocus
                                className="flex-1 min-w-0 px-2 py-1 bg-slate-50 dark:bg-zinc-800 border border-amber-500 rounded-lg text-sm font-bold text-slate-900 dark:text-white focus:outline-hidden"
                                placeholder="Enter lead name"
                              />
                              <button
                                type="button"
                                onClick={handleSaveName}
                                className="p-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shrink-0"
                                title="Save Name"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditedName(lead.name || '');
                                  setIsEditingName(false);
                                }}
                                className="p-1 rounded-lg bg-slate-200 dark:bg-zinc-700 hover:bg-slate-300 text-slate-600 dark:text-zinc-300 cursor-pointer shrink-0"
                                title="Cancel"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 group/name">
                              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white leading-tight truncate">
                                {lead.name || 'Unspecified Lead'}
                              </h2>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditedName(lead.name || '');
                                  setIsEditingName(true);
                                }}
                                className="opacity-60 group-hover/name:opacity-100 p-1 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer shrink-0"
                                title="Edit Lead Name"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                          <p className="text-xs text-slate-400 dark:text-zinc-500 font-medium truncate mt-0.5">
                            {lead.raw_payload?.groom_name && lead.raw_payload?.bride_name 
                              ? `${lead.raw_payload.groom_name} & ${lead.raw_payload.bride_name}` 
                              : lead.raw_payload?.company || lead.source || 'Wedding Photography'}
                          </p>

                          <div className="flex items-center justify-between gap-2 mt-2">
                            {isEditingBudget ? (
                              <div className="flex items-center gap-1.5 flex-1 max-w-[240px]">
                                <input
                                  type="text"
                                  value={editedBudget}
                                  onChange={(e) => setEditedBudget(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') handleSaveBudget();
                                    if (e.key === 'Escape') {
                                      setEditedBudget(rawInitialBudget);
                                      setIsEditingBudget(false);
                                    }
                                  }}
                                  autoFocus
                                  className="flex-1 min-w-0 px-2 py-0.5 bg-slate-50 dark:bg-zinc-800 border border-amber-500 rounded-lg text-sm font-bold font-mono text-slate-900 dark:text-white focus:outline-hidden"
                                  placeholder="e.g. ₹2,50,000"
                                />
                                <button
                                  type="button"
                                  onClick={handleSaveBudget}
                                  className="p-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shrink-0"
                                  title="Save Max Budget"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditedBudget(rawInitialBudget);
                                    setIsEditingBudget(false);
                                  }}
                                  className="p-1 rounded-lg bg-slate-200 dark:bg-zinc-700 hover:bg-slate-300 text-slate-600 dark:text-zinc-300 cursor-pointer shrink-0"
                                  title="Cancel"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 group/budget">
                                <span className="text-base sm:text-lg font-black text-slate-900 dark:text-white font-mono">
                                  {formatDisplayBudget(rawInitialBudget)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditedBudget(rawInitialBudget || '');
                                    setIsEditingBudget(true);
                                  }}
                                  className="opacity-60 group-hover/budget:opacity-100 p-1 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer shrink-0"
                                  title="Edit Max Budget"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}

                            {/* Quick Action Floating Circles (Call & WhatsApp) */}
                            <div className="flex items-center gap-2">
                              {lead.phone && (
                                <a
                                  href={`tel:${lead.phone}`}
                                  className="w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white flex items-center justify-center shadow-md active:scale-95 transition-all cursor-pointer"
                                  title="Direct Call"
                                >
                                  <Phone className="w-4 h-4" />
                                </a>
                              )}

                              {lead.phone && (
                                <a
                                  href={`https://wa.me/${lead.phone.replace(/[^0-9]/g, '')}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="w-9 h-9 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white flex items-center justify-center shadow-md active:scale-95 transition-all cursor-pointer"
                                  title="WhatsApp Message"
                                >
                                  <MessageCircle className="w-4 h-4" />
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 2. CONTACT INFORMATION SECTION (Image 3 Style) */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between px-1">
                        <span className="text-xs font-bold text-slate-800 dark:text-zinc-200">Contact Information</span>
                        {/* Status Dropdown Pill */}
                        <CRMDropdown
                          value={lead.stage_id || lead.status}
                          placeholder="Select status"
                          compact={true}
                          options={stages.map(s => ({
                            value: s.id,
                            label: s.name,
                            color: s.color,
                            isCustom: s.is_custom,
                            created_at: s.created_at
                          }))}
                          onChange={(val) => {
                            const found = stages.find(s => s.id === val || s.name === val);
                            const targetStageName = found?.name || val;
                            const oldStageName = lead.status || lead.stage_id;
                            if (onLeadUpdate) {
                              onLeadUpdate(lead.id, {
                                stage_id: found?.id || val,
                                status: targetStageName as any
                              });
                            }
                            if (targetStageName !== oldStageName) {
                              fetch(`/api/leads/${lead.id}/activities`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                  message: `${authorProfile.name} moved stage from "${oldStageName || 'Unknown'}" to "${targetStageName}"`,
                                  action_type: 'stage_change',
                                  actor_name: authorProfile.name,
                                  old_value: oldStageName,
                                  new_value: targetStageName
                                })
                              }).then(() => fetchActivities()).catch(() => {});
                            }
                          }}
                        />
                      </div>

                      {/* Contact Info Rows */}
                      <div className="space-y-2">
                        {/* Email Row */}
                        <div className="bg-white dark:bg-[#141312] border border-slate-200/80 dark:border-zinc-800/80 rounded-2xl p-3 flex items-center justify-between gap-3 shadow-xs group/email">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 flex items-center justify-center shrink-0">
                              <Mail className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              {isEditingEmail ? (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="email"
                                    value={editedEmail}
                                    onChange={(e) => setEditedEmail(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleSaveEmail();
                                      if (e.key === 'Escape') {
                                        setEditedEmail(lead.email || '');
                                        setIsEditingEmail(false);
                                      }
                                    }}
                                    autoFocus
                                    className="w-full px-2 py-0.5 bg-slate-50 dark:bg-zinc-800 border border-amber-500 rounded-lg text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-hidden"
                                    placeholder="client@example.com"
                                  />
                                  <button
                                    type="button"
                                    onClick={handleSaveEmail}
                                    className="p-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shrink-0"
                                    title="Save Email"
                                  >
                                    <Check className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditedEmail(lead.email || '');
                                      setIsEditingEmail(false);
                                    }}
                                    className="p-1 rounded-lg bg-slate-200 dark:bg-zinc-700 hover:bg-slate-300 text-slate-600 dark:text-zinc-300 cursor-pointer shrink-0"
                                    title="Cancel"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="block text-xs font-bold text-slate-900 dark:text-white truncate font-mono">
                                    {lead.email || 'No email provided'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditedEmail(lead.email || '');
                                      setIsEditingEmail(true);
                                    }}
                                    className="opacity-50 group-hover/email:opacity-100 p-1 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer shrink-0"
                                    title="Edit Email"
                                  >
                                    <Edit2 className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                              <span className="block text-[10px] text-slate-400 dark:text-zinc-500 font-medium mt-0.5">Email</span>
                            </div>
                          </div>
                        </div>

                        {/* Phone Row */}
                        <div className="bg-white dark:bg-[#141312] border border-slate-200/80 dark:border-zinc-800/80 rounded-2xl p-3 flex items-center justify-between gap-3 shadow-xs group/phone">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 flex items-center justify-center shrink-0">
                              <Phone className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              {isEditingPhone ? (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="tel"
                                    value={editedPhone}
                                    onChange={(e) => setEditedPhone(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleSavePhone();
                                      if (e.key === 'Escape') {
                                        setEditedPhone(lead.phone || '');
                                        setIsEditingPhone(false);
                                      }
                                    }}
                                    autoFocus
                                    className="w-full px-2 py-0.5 bg-slate-50 dark:bg-zinc-800 border border-amber-500 rounded-lg text-xs font-mono font-bold text-slate-900 dark:text-white focus:outline-hidden"
                                    placeholder="+91 98765 43210"
                                  />
                                  <button
                                    type="button"
                                    onClick={handleSavePhone}
                                    className="p-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shrink-0"
                                    title="Save Phone"
                                  >
                                    <Check className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditedPhone(lead.phone || '');
                                      setIsEditingPhone(false);
                                    }}
                                    className="p-1 rounded-lg bg-slate-200 dark:bg-zinc-700 hover:bg-slate-300 text-slate-600 dark:text-zinc-300 cursor-pointer shrink-0"
                                    title="Cancel"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center justify-between gap-2">
                                  <span className="block text-xs font-bold text-slate-900 dark:text-white truncate font-mono">
                                    {lead.phone || 'No phone number'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditedPhone(lead.phone || '');
                                      setIsEditingPhone(true);
                                    }}
                                    className="opacity-50 group-hover/phone:opacity-100 p-1 hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-lg text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition cursor-pointer shrink-0"
                                    title="Edit Phone"
                                  >
                                    <Edit2 className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                              <span className="block text-[10px] text-slate-400 dark:text-zinc-500 font-medium mt-0.5">Phone</span>
                            </div>
                          </div>
                        </div>

                        {/* Lead Source Row */}
                        <div className="bg-white dark:bg-[#141312] border border-slate-200/80 dark:border-zinc-800/80 rounded-2xl p-3 flex items-center justify-between gap-3 shadow-xs">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0 border border-sky-200/60 dark:border-sky-800/60">
                              <Globe className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <span className="block text-[10px] text-slate-400 dark:text-zinc-500 font-medium uppercase tracking-wider">Lead Source</span>
                              <div className="mt-0.5">
                                <CRMDropdown
                                  value={lead.source || lead.raw_payload?.source}
                                  placeholder="Select source"
                                  options={sourceOptions}
                                  allowCustomAdd={true}
                                  customAddTitle="Add Custom Lead Source"
                                  onAddCustomOption={(name) => {
                                    if (name.trim()) handleSourceChange(name.trim());
                                  }}
                                  onChange={(val) => {
                                    handleSourceChange(val);
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Last Contact / Lead Owner Row */}
                        <div className="bg-white dark:bg-[#141312] border border-slate-200/80 dark:border-zinc-800/80 rounded-2xl p-3 flex items-center justify-between gap-3 shadow-xs">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0 border border-amber-200/60 dark:border-amber-800/60">
                              <User className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <span className="block text-[10px] text-slate-400 dark:text-zinc-500 font-medium uppercase tracking-wider">Lead Owner</span>
                              <div className="mt-0.5">
                                <LeadOwnerSelect
                                  value={lead.raw_payload?.lead_owner || 'Unassigned'}
                                  leadId={lead.id}
                                  teamMembers={teamMembersState}
                                  onChange={(val) => {
                                    const oldVal = lead.raw_payload?.lead_owner || 'Unassigned';
                                    if (onLeadUpdate) {
                                      onLeadUpdate(lead.id, {
                                        raw_payload: {
                                          ...(lead.raw_payload || {}),
                                          lead_owner: val,
                                        }
                                      });
                                    }
                                    if (val !== oldVal) {
                                      fetch(`/api/leads/${lead.id}/activities`, {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json' },
                                        body: JSON.stringify({
                                          message: `${authorProfile.name} assigned Lead Owner to "${val}"`,
                                          action_type: 'owner_change',
                                          actor_name: authorProfile.name,
                                          old_value: oldVal,
                                          new_value: val
                                        })
                                      }).then(() => fetchActivities()).catch(() => {});
                                    }
                                  }}
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 3. LATEST COMMENT CARD */}
                    <div 
                      onClick={() => setActiveTab('comments_timeline')}
                      className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 rounded-3xl p-4 space-y-2 cursor-pointer hover:border-amber-400 transition-all shadow-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-amber-900 dark:text-amber-200">Latest Comment</span>
                        <div className="w-6 h-6 rounded-lg bg-amber-600/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                          <MessageSquare className="w-3 h-3" />
                        </div>
                      </div>
                      <p className="text-xs text-amber-900/80 dark:text-amber-200/80 font-medium leading-relaxed">
                        {commentsList[0]?.text || 'No comments added yet. Click here to add a note or reminder.'}
                      </p>
                    </div>

                    {/* 4. RECENT ACTIVITY TIMELINE */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between px-1">
                        <span className="text-xs font-bold text-slate-800 dark:text-zinc-200">Recent Activity</span>
                        <button
                          type="button"
                          onClick={() => setActiveTab('activity_log')}
                          className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          <span>View Full History</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>

                      <div className="space-y-2">
                        {activities.length > 0 ? (
                          activities.slice(0, 3).map((act) => (
                            <div
                              key={act.id}
                              className="bg-white dark:bg-[#141312] border border-slate-200/80 dark:border-zinc-800/80 rounded-2xl p-3 flex items-center gap-3 shadow-xs"
                            >
                              <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                                {act.type === 'stage_change' ? (
                                  <ArrowRight className="w-4 h-4 text-purple-600" />
                                ) : act.type === 'owner_change' ? (
                                  <UserCheck className="w-4 h-4 text-blue-600" />
                                ) : act.type === 'comment' ? (
                                  <MessageSquare className="w-4 h-4 text-indigo-600" />
                                ) : act.type === 'budget_change' ? (
                                  <IndianRupee className="w-4 h-4 text-emerald-600" />
                                ) : act.type === 'source_change' ? (
                                  <Globe className="w-4 h-4 text-sky-600" />
                                ) : (act.type?.includes('quote') || act.type?.includes('quotation')) ? (
                                  <FileText className="w-4 h-4 text-emerald-600" />
                                ) : (
                                  <Activity className="w-4 h-4 text-slate-400" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <span className="block text-xs font-bold text-slate-800 dark:text-zinc-200 truncate">
                                  {act.message}
                                </span>
                                <div className="flex items-center gap-2 mt-0.5">
                                  <span className="text-[10px] text-slate-400 dark:text-zinc-500 font-mono">
                                    {formatDateTime(act.created_at)}
                                  </span>
                                  {act.actor && (
                                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold truncate">
                                      · {act.actor}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))
                        ) : (
                          <div className="bg-white dark:bg-[#141312] border border-slate-200/80 dark:border-zinc-800/80 rounded-2xl p-3 flex items-center gap-3 shadow-xs">
                            <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-zinc-800 text-slate-500 dark:text-zinc-400 flex items-center justify-center shrink-0">
                              <Activity className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <span className="block text-xs font-bold text-slate-800 dark:text-zinc-200 truncate">
                                Lead created from {lead.source || 'Direct Inquiry'}
                              </span>
                              <span className="block text-[10px] text-slate-400 dark:text-zinc-500 font-mono">
                                {formatDateTime(lead.created_at || new Date().toISOString())}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 5. EDITABLE SPECIFICATIONS ACCORDION */}
                    <div className="pt-3 border-t border-slate-200 dark:border-zinc-850">
                      <details className="group">
                        <summary className="flex items-center justify-between p-3 rounded-2xl bg-white dark:bg-[#141312] border border-slate-200 dark:border-zinc-800 cursor-pointer font-bold text-xs text-slate-800 dark:text-zinc-200 list-none select-none">
                          <span className="flex items-center gap-2">
                            <Gift className="w-4 h-4 text-orange-500" />
                            Edit Full Wedding & Event Details
                          </span>
                          <ChevronRight className="w-4 h-4 text-slate-400 transition-transform group-open:rotate-90" />
                        </summary>

                        <div className="pt-3 space-y-3">
                          <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Groom Name</label>
                              <input 
                                type="text" 
                                value={lead.raw_payload?.groom_name || ''} 
                                onChange={(e) => handleRawPayloadChange('groom_name', e.target.value)}
                                className="w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-2 rounded-xl text-xs font-semibold"
                                placeholder="Groom Name"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Bride Name</label>
                              <input 
                                type="text" 
                                value={lead.raw_payload?.bride_name || ''} 
                                onChange={(e) => handleRawPayloadChange('bride_name', e.target.value)}
                                className="w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-2 rounded-xl text-xs font-semibold"
                                placeholder="Bride Name"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Event Date</label>
                              <input 
                                type="date" 
                                value={lead.raw_payload?.event_date || ''} 
                                onChange={(e) => handleRawPayloadChange('event_date', e.target.value)}
                                className="w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-2 rounded-xl text-xs font-semibold"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Budget</label>
                              <input 
                                type="text" 
                                value={lead.raw_payload?.budget || getResolvedBudget(lead)} 
                                onChange={(e) => {
                                  handleRawPayloadChange('budget', e.target.value);
                                  handleRawPayloadChange('preferred_budget_range', e.target.value);
                                }}
                                className="w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-2 rounded-xl text-xs font-semibold"
                                placeholder="e.g. ₹2.5 Lakh"
                              />
                            </div>
                          </div>
                        </div>
                      </details>
                    </div>
                  </motion.div>
                )}

                {/* TAB 2: COMMENTS & REMINDERS TIMELINE */}
                {activeTab === 'comments_timeline' && (
                  <motion.div
                    key="comments_timeline"
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 5 }}
                    className="space-y-6"
                  >
                    {renderCommentsTimeline()}
                  </motion.div>
                )}

                {/* TAB 3: REAL QUOTATION VERSIONS */}
                {activeTab === 'quotes' && (
                  <motion.div
                    key="quotes"
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 5 }}
                    className="space-y-4"
                  >
                    <LeadDrawerQuotationsTab
                      lead={lead}
                      initialQuotations={initialQuotations}
                      onQuotationChange={onQuotationChange}
                      onLeadUpdate={(leadId, fields) => handleFieldChange(fields)}
                      onCloseDrawer={onClose}
                    />
                  </motion.div>
                )}

                {/* TAB 4: ACTIONS HUB */}
                {activeTab === 'actions' && (
                  <motion.div
                    key="actions"
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 5 }}
                    className="space-y-4"
                  >
                    {renderActionsTab()}
                  </motion.div>
                )}

                {/* TAB 4: AUDIT LOG & RECENT ACTIVITY HISTORY */}
                {activeTab === 'activity_log' && (
                  <motion.div
                    key="activity_log"
                    initial={{ opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 5 }}
                    className="space-y-4"
                  >
                    {renderActivityAuditLog()}
                  </motion.div>
                )}
              </>
            )}

          </AnimatePresence>
        </div>
      </motion.div>
    </>
  );
}
