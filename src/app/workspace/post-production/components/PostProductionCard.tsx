'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  ChevronDown, Calendar, Layers, FileCheck, Plus, Sparkles, UserCheck, Search, X, Trash2, RotateCcw, History, Eye,
  Heart, Crown, Wine, Sun, Flower2, Music, Gem, Martini
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { PostProductionDeliverable } from './DeliverableCategorySection';
import SegmentContainer from './SegmentContainer';
import Searchable3DCreamSelect, { Searchable3DCreamSelectOption } from '@/components/ui/Searchable3DCreamSelect';
import UnifiedTeamAssignDropdown from '@/components/team/UnifiedTeamAssignDropdown';
import { DEFAULT_EVENT_TYPES } from '@/lib/workspace-settings';
import PostProductionConfirmModal from './PostProductionConfirmModal';
import { PostProductionTeamMember } from '../page';
import { ProjectManagerAssignModal } from '@/components/modals/ProjectManagerAssignModal';
import PostProductionHistoryDrawer from './PostProductionHistoryDrawer';

export interface PostProductionProjectData {
  id: string;
  project_id?: string;
  workspace_id?: string;
  client_id: string;
  lead_id?: string | null;
  client_name: string;
  couple_names?: string | null;
  event_date?: string | null;
  event_type?: string | null;
  project_manager_id?: string | null;
  project_manager_name?: string | null;
  salesperson_id?: string | null;
  salesperson_name?: string | null;
  overall_status: 'active' | 'delayed' | 'completed' | 'trash';
  deliverables: PostProductionDeliverable[];
  quotation_id?: string | null;
  quotation_title?: string | null;
  quotation_version?: string | number | null;
  quotation_view_url?: string | null;
  enabled_segments?: string[];
  disabled_categories?: Record<string, string[]>;
  is_trash?: boolean;
}

interface PostProductionCardProps {
  project: PostProductionProjectData;
  teamMembers: PostProductionTeamMember[];
  quotations: any[];
  eventTypes?: { id?: string; name: string; category?: string }[];
  isExpanded: boolean;
  isHighlighted?: boolean;
  highlightedDeliverableIds?: Set<string>;
  hasActiveDeliverableFilter?: boolean;
  canManage?: boolean;
  isAllView?: boolean;
  isAssignedView?: boolean;
  isReadOnly?: boolean;
  isOwner?: boolean;
  currentMemberId?: string | null;
  currentUser?: { id?: string; name?: string; role?: string };
  onToggleExpand: () => void;
  onUpdateProject: (projectId: string, updated: Partial<PostProductionProjectData>) => void;
  onOpenComments: (itemId: string, title: string) => void;
  onOpenDrive: (itemId: string, currentLink: string) => void;
  onResyncQuotation?: () => void;
  onDeleteProject?: (projectId: string) => void;
  onRestoreProject?: (projectId: string) => void;
  onPermanentDeleteProject?: (projectId: string) => void;
}

export default function PostProductionCard({
  project,
  teamMembers,
  quotations,
  eventTypes,
  isExpanded,
  isHighlighted = false,
  highlightedDeliverableIds,
  hasActiveDeliverableFilter = false,
  canManage: propCanManage,
  isAllView = false,
  isAssignedView = false,
  isReadOnly = false,
  isOwner = false,
  currentMemberId,
  currentUser,
  onToggleExpand,
  onUpdateProject,
  onOpenComments,
  onOpenDrive,
  onResyncQuotation,
  onDeleteProject,
  onRestoreProject,
  onPermanentDeleteProject,
}: PostProductionCardProps) {
  const [activeSegmentTab, setActiveSegmentTab] = useState<string>('All');
  const [collapsedSegments, setCollapsedSegments] = useState<Record<string, boolean>>({});
  const [isAddingSegment, setIsAddingSegment] = useState(false);
  const [segmentSearchQuery, setSegmentSearchQuery] = useState('');
  const [segmentToDelete, setSegmentToDelete] = useState<string | null>(null);
  const [showDeleteProjectModal, setShowDeleteProjectModal] = useState(false);
  const [showPMAssignModal, setShowPMAssignModal] = useState(false);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const canManage = propCanManage !== undefined ? propCanManage : !isReadOnly;
  // History button: STRICTLY hidden for ASSIGNED_VIEW and ASSIGNED_EDIT.
  // ONLY visible for Studio Owner, ALL_VIEW (All Projects View Only), and ALL_MANAGE (Full Manage Access).
  const canViewHistory = isOwner || (!isAssignedView && (canManage || isAllView));
  const [localPM, setLocalPM] = useState<string | null>(project.project_manager_name || null);
  const [localSalesperson, setLocalSalesperson] = useState<string | null>(project.salesperson_name || null);

  useEffect(() => {
    setLocalPM(project.project_manager_name || null);
  }, [project.project_manager_name]);

  useEffect(() => {
    setLocalSalesperson(project.salesperson_name || null);
  }, [project.salesperson_name]);

  const deliverables = useMemo(() => project.deliverables || [], [project.deliverables]);

  // Compute enabled segments:
  // If explicitly specified in project, use it.
  // Otherwise, automatically derive from deliverables or default to ['Wedding']
  const enabledSegments = useMemo(() => {
    const discovered = new Set<string>();

    if (Array.isArray(project.enabled_segments) && project.enabled_segments.length > 0) {
      project.enabled_segments.forEach(s => {
        if (s && typeof s === 'string') discovered.add(s.trim());
      });
    }

    // Default Wedding if empty
    if (discovered.size === 0) {
      discovered.add('Wedding');
    }

    // ALWAYS include any segments that have actual deliverables!
    // (This guarantees Pre-Wedding is NEVER omitted if Pre-Wedding deliverables exist)
    deliverables.forEach(d => {
      if (d.segment && typeof d.segment === 'string') {
        discovered.add(d.segment.trim());
      }
    });

    return Array.from(discovered);
  }, [project.enabled_segments, deliverables]);

  // Overall Completion Progress
  const totalCount = deliverables.length;
  const completedCount = deliverables.filter(d => {
    const s = (d.status || '').toLowerCase();
    return s.includes('done') || s.includes('complete');
  }).length;
  const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  // Overall status styling
  const statusBadgeStyle = (() => {
    switch (project.overall_status) {
      case 'completed':
        return 'bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
      case 'delayed':
        return 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
      default:
        return 'bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
    }
  })();

  // PM Options with wide display and role tags
  // PM Options: Strictly In-House team members with Unassign PM toggle
  const pmOptions: Searchable3DCreamSelectOption[] = useMemo(() => {
    const isCurrentlyAssigned = Boolean(localPM && localPM !== 'unassigned');
    const inHouseMembers = (teamMembers || []).filter((m: any) => {
      if (!m) return false;
      if (m.isInHouse !== undefined) return m.isInHouse;
      const typeStr = (m.primary_type || m.type || '').toUpperCase();
      const typesArr = (m.member_types || []).map((t: string) => String(t).toUpperCase());
      return typeStr === 'IN_HOUSE' || typesArr.includes('IN_HOUSE') || m.is_inhouse === true;
    });

    const uniqueMap = new Map<string, { id: string; name: string }>();
    inHouseMembers.forEach(m => {
      const memberName = String(m?.name || '').trim();
      if (!memberName) return;
      const normKey = memberName.toLowerCase();
      if (!uniqueMap.has(normKey)) {
        uniqueMap.set(normKey, { id: m.id, name: memberName });
      }
    });

    const sortedMembers = Array.from(uniqueMap.values()).sort((a, b) => (a.name || '').localeCompare(b.name || ''));

    const list: Searchable3DCreamSelectOption[] = [
      {
        value: 'unassigned',
        label: isCurrentlyAssigned ? 'Unassign PM' : 'Assign PM',
        badge: isCurrentlyAssigned ? 'Clear' : undefined,
        badgeClassName: 'bg-rose-100 text-rose-700 border border-rose-200',
      },
      ...sortedMembers.map(m => {
        const initials = (m.name || 'PM')
          .split(' ')
          .filter(Boolean)
          .map(w => w[0])
          .join('')
          .slice(0, 2)
          .toUpperCase() || 'PM';

        return {
          value: m.name,
          label: m.name,
          initials,
        };
      }),
    ];

    const currentName = localPM || project.project_manager_name;
    if (currentName && currentName !== 'unassigned' && !list.some(o => o.value === currentName)) {
      const cStr = String(currentName);
      list.push({
        value: cStr,
        label: cStr,
        initials: cStr.split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'PM',
      });
    }

    return list;
  }, [teamMembers, localPM, project.project_manager_name]);

  // Background audit logger for post-production card actions
  const logAudit = async (params: {
    actionType: string;
    title: string;
    deliverableId?: string;
    deliverableTitle?: string;
    category?: string;
    segment?: string;
    oldValue?: string;
    newValue?: string;
    details?: string;
  }) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      fetch('/api/workspace/post-production/history', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          project_id: project.id,
          workspace_id: project.workspace_id,
          client_id: project.client_id,
          actor_id: session?.user?.id,
          actor_name: currentUser?.name || session?.user?.user_metadata?.full_name || session?.user?.email?.split('@')[0] || 'Team Member',
          actor_role: currentUser?.role || 'Editor / Manager',
          action_type: params.actionType,
          deliverable_id: params.deliverableId,
          deliverable_title: params.deliverableTitle,
          category: params.category,
          segment: params.segment,
          title: params.title,
          old_value: params.oldValue,
          new_value: params.newValue,
          details: params.details,
          // camelCase redundancy for backward/forward compatibility
          projectId: project.id,
          workspaceId: project.workspace_id,
          clientId: project.client_id,
          actorName: currentUser?.name || session?.user?.user_metadata?.full_name || session?.user?.email?.split('@')[0] || 'Team Member',
          actorRole: currentUser?.role || 'Editor / Manager',
          actionType: params.actionType,
          deliverableId: params.deliverableId,
          deliverableTitle: params.deliverableTitle,
          oldValue: params.oldValue,
          newValue: params.newValue
        })
      }).catch(() => {});
    } catch (_) {}
  };

  // Handle Deliverable Item Update
  const handleUpdateItem = (itemId: string, field: keyof PostProductionDeliverable, value: any) => {
    const targetItem = deliverables.find(item => item.id === itemId);
    const updated = deliverables.map(item => {
      if (item.id === itemId) {
        const nextItem = { ...item, [field]: value };
        if (field === 'specs') {
          nextItem.count = value;
        } else if (field === 'count') {
          nextItem.specs = value;
        }
        return nextItem;
      }
      return item;
    });

    const allDone = updated.length > 0 && updated.every(d => (d.status || '').toLowerCase().includes('done'));
    const newStatus = allDone ? 'completed' : 'active';

    if (targetItem && targetItem[field] !== value) {
      logAudit({
        actionType: field === 'status' ? 'status_changed' : field === 'due_date' ? 'due_date_changed' : 'item_updated',
        title: `Updated ${targetItem.title} ${String(field)}`,
        deliverableId: itemId,
        deliverableTitle: targetItem.title,
        category: targetItem.category,
        segment: targetItem.segment,
        oldValue: targetItem[field] !== undefined && targetItem[field] !== null ? String(targetItem[field]) : 'None',
        newValue: value !== undefined && value !== null ? String(value) : 'None',
        details: `${String(field)} changed from "${targetItem[field] || 'None'}" to "${value || 'None'}"`
      });
    }

    onUpdateProject(project.id, {
      deliverables: updated,
      overall_status: newStatus as any,
    });
  };

  // Atomic Multi-Field Deliverable Item Update (Fixes race condition on Assign Editor)
  const handleUpdateItemFields = (itemId: string, fields: Partial<PostProductionDeliverable>) => {
    const targetItem = deliverables.find(item => item.id === itemId);
    const updated = deliverables.map(item => {
      if (item.id === itemId) {
        const nextItem = { ...item, ...fields };
        if (fields.specs !== undefined) {
          nextItem.count = fields.specs;
        } else if (fields.count !== undefined) {
          nextItem.specs = fields.count;
        }
        return nextItem;
      }
      return item;
    });

    const allDone = updated.length > 0 && updated.every(d => (d.status || '').toLowerCase().includes('done'));
    const newStatus = allDone ? 'completed' : 'active';

    if (targetItem && fields.status !== undefined && fields.status !== targetItem.status) {
      logAudit({
        actionType: 'status_changed',
        title: `Updated ${targetItem.title} status`,
        deliverableId: itemId,
        deliverableTitle: targetItem.title,
        category: targetItem.category,
        segment: targetItem.segment,
        oldValue: targetItem.status || 'None',
        newValue: fields.status || 'None',
        details: `Status changed from "${targetItem.status || 'None'}" to "${fields.status || 'None'}"`
      });
    }

    if (targetItem && (fields.due_date !== undefined || fields.deadline !== undefined)) {
      const nextDate = fields.due_date || fields.deadline;
      const prevDate = targetItem.due_date || targetItem.deadline;
      if (nextDate !== prevDate) {
        logAudit({
          actionType: 'due_date_changed',
          title: `Updated ${targetItem.title} due date`,
          deliverableId: itemId,
          deliverableTitle: targetItem.title,
          category: targetItem.category,
          segment: targetItem.segment,
          oldValue: prevDate || 'None',
          newValue: nextDate || 'None',
          details: `Due date changed from "${prevDate || 'None'}" to "${nextDate || 'None'}"`
        });
      }
    }

    if (targetItem && fields.assigned_to !== undefined && fields.assigned_to !== targetItem.assigned_to) {
      logAudit({
        actionType: 'assignee_changed',
        title: `Assigned Editor for ${targetItem.title}`,
        deliverableId: itemId,
        deliverableTitle: targetItem.title,
        category: targetItem.category,
        segment: targetItem.segment,
        oldValue: targetItem.assigned_to || 'Unassigned',
        newValue: fields.assigned_to || 'Unassigned',
        details: `Assigned editor to ${fields.assigned_to || 'Unassigned'}`
      });
    }

    if (targetItem && fields.title !== undefined && fields.title !== targetItem.title) {
      logAudit({
        actionType: 'item_updated',
        title: `Renamed deliverable "${targetItem.title}"`,
        deliverableId: itemId,
        deliverableTitle: fields.title,
        category: targetItem.category,
        segment: targetItem.segment,
        oldValue: targetItem.title,
        newValue: fields.title,
        details: `Deliverable title changed from "${targetItem.title}" to "${fields.title}"`
      });
    }

    if (targetItem && fields.specs !== undefined && (fields.specs || '') !== (targetItem.specs || targetItem.count || '')) {
      logAudit({
        actionType: 'item_updated',
        title: `Updated specs for ${targetItem.title}`,
        deliverableId: itemId,
        deliverableTitle: targetItem.title,
        category: targetItem.category,
        segment: targetItem.segment,
        oldValue: String(targetItem.specs || targetItem.count || 'None'),
        newValue: String(fields.specs || 'None'),
        details: `Specs updated from "${targetItem.specs || targetItem.count || 'None'}" to "${fields.specs || 'None'}"`
      });
    }

    if (
      targetItem &&
      ((fields.agreed_amount !== undefined && Number(fields.agreed_amount) !== Number(targetItem.agreed_amount || 0)) ||
        (fields.paid_amount !== undefined && Number(fields.paid_amount) !== Number(targetItem.paid_amount || 0)))
    ) {
      logAudit({
        actionType: 'commercials_updated',
        title: `Updated commercials for ${targetItem.title}`,
        deliverableId: itemId,
        deliverableTitle: targetItem.title,
        category: targetItem.category,
        segment: targetItem.segment,
        oldValue: `Agreed ₹${Number(targetItem.agreed_amount || 0)} · Paid ₹${Number(targetItem.paid_amount || 0)}`,
        newValue: `Agreed ₹${Number(fields.agreed_amount ?? targetItem.agreed_amount ?? 0)} · Paid ₹${Number(fields.paid_amount ?? targetItem.paid_amount ?? 0)}`,
        details: `Commercial ledger updated for ${fields.assigned_to || targetItem.assigned_to || 'Specialist'}`
      });
    }

    if (targetItem && fields.printer_name !== undefined && fields.printer_name !== targetItem.printer_name) {
      logAudit({
        actionType: 'assignee_changed',
        title: `Assigned Printing Lab for ${targetItem.title}`,
        deliverableId: itemId,
        deliverableTitle: targetItem.title,
        category: targetItem.category,
        segment: targetItem.segment,
        oldValue: targetItem.printer_name || 'Unassigned',
        newValue: fields.printer_name || 'Unassigned',
        details: `Printing Lab set to ${fields.printer_name || 'Unassigned'}`
      });
    }

    if (targetItem && fields.printing_status !== undefined && fields.printing_status !== targetItem.printing_status) {
      logAudit({
        actionType: 'status_changed',
        title: `Updated printing status for ${targetItem.title}`,
        deliverableId: itemId,
        deliverableTitle: targetItem.title,
        category: targetItem.category,
        segment: targetItem.segment,
        oldValue: targetItem.printing_status || 'Pending',
        newValue: fields.printing_status || 'Pending',
        details: `Printing status changed to "${fields.printing_status || 'Pending'}"`
      });
    }

    if (targetItem && fields.printing_due_date !== undefined && (fields.printing_due_date || '') !== (targetItem.printing_due_date || '')) {
      logAudit({
        actionType: 'due_date_changed',
        title: `Updated printing due date for ${targetItem.title}`,
        deliverableId: itemId,
        deliverableTitle: targetItem.title,
        category: targetItem.category,
        segment: targetItem.segment,
        oldValue: targetItem.printing_due_date || 'Not Selected',
        newValue: fields.printing_due_date || 'Not Selected',
        details: `Printing due date changed to "${fields.printing_due_date || 'Not Selected'}"`
      });
    }

    if (targetItem && fields.drive_links !== undefined) {
      const prevCount = targetItem.drive_links?.length || 0;
      const nextCount = fields.drive_links?.length || 0;
      const latestUrl = fields.drive_links?.[nextCount - 1]?.url || fields.drive_link || '';
      logAudit({
        actionType: 'link_added',
        title: `Updated attached links on ${targetItem.title}`,
        deliverableId: itemId,
        deliverableTitle: targetItem.title,
        category: targetItem.category,
        segment: targetItem.segment,
        oldValue: `${prevCount} link(s)`,
        newValue: `${nextCount} link(s)`,
        details: latestUrl ? `Attached link: ${latestUrl}` : `Updated attached links (${nextCount})`
      });
    }

    onUpdateProject(project.id, {
      deliverables: updated,
      overall_status: newStatus as any,
    });
  };

  // Handle Deliverable Item Delete
  const handleDeleteItem = (itemId: string) => {
    const targetItem = deliverables.find(item => item.id === itemId);
    if (targetItem) {
      logAudit({
        actionType: 'deliverable_deleted',
        title: `Deleted deliverable "${targetItem.title}"`,
        deliverableId: itemId,
        deliverableTitle: targetItem.title,
        category: targetItem.category,
        segment: targetItem.segment,
        oldValue: targetItem.title,
        details: `Deleted deliverable from ${targetItem.segment} > ${targetItem.category}`
      });
    }
    const updated = deliverables.filter(item => item.id !== itemId);
    const currentDisabled = project.disabled_categories || {};
    const prevDeletedTitles = currentDisabled.__deleted_titles__ || [];
    const nextDisabled = targetItem?.title
      ? {
          ...currentDisabled,
          __deleted_titles__: Array.from(new Set([...prevDeletedTitles, targetItem.title])),
        }
      : currentDisabled;
    onUpdateProject(project.id, { deliverables: updated, disabled_categories: nextDisabled });
  };

  // Handle Add Item to Category with Specs (strict duplicate guard)
  const handleAddItem = (segment: string, category: string, title: string, specs?: string) => {
    const cleanTitle = (title || '').trim();
    if (!cleanTitle) return;
    const normTitle = cleanTitle.toLowerCase();
    const normSeg = (segment || '').trim().toLowerCase();
    const normCat = (category || '').trim().toLowerCase();
    const exists = deliverables.some(
      (d) =>
        (d.segment || '').trim().toLowerCase() === normSeg &&
        (d.category || '').trim().toLowerCase() === normCat &&
        (d.title || '').trim().toLowerCase() === normTitle
    );
    if (exists) return;

    const cleanSpecs = specs ? specs.trim() : null;
    const newItem: PostProductionDeliverable = {
      id: 'deliv_' + Date.now() + '_' + Math.random().toString(36).substring(7),
      project_id: project.project_id || undefined,
      segment,
      category,
      title: cleanTitle,
      specs: cleanSpecs,
      count: cleanSpecs,
      status: 'Upcoming',
      assigned_member_id: null,
      assigned_to: null,
      due_date: null,
      is_custom: true,
    };

    logAudit({
      actionType: 'deliverable_added',
      title: `Added deliverable "${cleanTitle}"`,
      deliverableTitle: cleanTitle,
      category,
      segment,
      newValue: cleanTitle,
      details: `Added new deliverable to ${segment} > ${category}`
    });

    const updated = [...deliverables, newItem];
    onUpdateProject(project.id, { deliverables: updated });
  };

  // Handle Atomic Batch Add (prevents stale-closure overwrites & strictly skips duplicates)
  const handleAddMultipleItems = (itemsToAdd: Partial<PostProductionDeliverable>[]) => {
    if (!Array.isArray(itemsToAdd) || itemsToAdd.length === 0) return;

    const existingKeys = new Set(
      deliverables.map(
        (d) =>
          `${(d.segment || '').trim().toLowerCase()}::${(d.category || '').trim().toLowerCase()}::${(d.title || '').trim().toLowerCase()}`
      )
    );

    const created: PostProductionDeliverable[] = [];
    const nowTs = Date.now();
    itemsToAdd.forEach((raw, idx) => {
      const cleanTitle = (raw.title || '').trim();
      const seg = (raw.segment || '').trim();
      const cat = (raw.category || '').trim();
      if (!cleanTitle || !seg || !cat) return;

      const key = `${seg.toLowerCase()}::${cat.toLowerCase()}::${cleanTitle.toLowerCase()}`;
      if (existingKeys.has(key)) return;
      existingKeys.add(key);

      const cleanSpecs = raw.specs ? String(raw.specs).trim() : null;
      created.push({
        id: `deliv_${nowTs}_${idx}_${Math.random().toString(36).substring(7)}`,
        project_id: project.project_id || undefined,
        segment: seg,
        category: cat,
        title: cleanTitle,
        specs: cleanSpecs,
        count: cleanSpecs,
        status: 'Upcoming',
        assigned_member_id: null,
        assigned_to: null,
        due_date: null,
        is_custom: true,
      });
    });

    if (created.length === 0) return;

    const sample = created[0];
    logAudit({
      actionType: 'deliverable_added',
      title:
        created.length === 1
          ? `Added deliverable "${sample.title}"`
          : `Added ${created.length} deliverables to ${sample.segment} > ${sample.category}`,
      deliverableTitle: created.map((c) => c.title).join(', '),
      category: sample.category,
      segment: sample.segment,
      newValue: created.map((c) => c.title).join(', '),
      details: `Added ${created.length} deliverable(s): ${created.map((c) => c.title).join(', ')}`,
    });

    onUpdateProject(project.id, { deliverables: [...deliverables, ...created] });
  };

  // Handle Remove / Hide Category in a Segment
  const handleRemoveCategory = (segment: string, category: string) => {
    logAudit({
      actionType: 'category_removed',
      title: `Removed category "${category}" from ${segment}`,
      category,
      segment,
      oldValue: category,
      newValue: 'Removed',
      details: `Removed "${category}" category from ${segment} segment`
    });
    const currentDisabled = project.disabled_categories || {};
    const segDisabled = currentDisabled[segment] || [];
    const nextDisabled = {
      ...currentDisabled,
      [segment]: Array.from(new Set([...segDisabled, category])),
    };

    onUpdateProject(project.id, { disabled_categories: nextDisabled });
  };

  // Handle Add / Restore Category in a Segment
  const handleAddCategory = (segment: string, category: string) => {
    logAudit({
      actionType: 'category_added',
      title: `Added category "${category}" in ${segment}`,
      category,
      segment,
      newValue: category,
      details: `Added "${category}" category to ${segment} segment`
    });
    const currentDisabled = project.disabled_categories || {};
    const segDisabled = (currentDisabled[segment] || []).filter(c => c !== category);
    const nextDisabled = {
      ...currentDisabled,
      [segment]: segDisabled,
    };

    onUpdateProject(project.id, { disabled_categories: nextDisabled });
  };

  // Studio settings event types sync
  const studioEventTypes = useMemo(() => {
    const list = eventTypes && eventTypes.length > 0 ? eventTypes : DEFAULT_EVENT_TYPES;
    return list.map(e => ({
      name: String(e?.name || '').trim(),
      category: String(e?.category || 'Event'),
    }));
  }, [eventTypes]);

  // Available event types that are not yet enabled
  const availableEventTypes = useMemo(() => {
    const enabledLower = new Set(enabledSegments.map(s => String(s || '').toLowerCase()));
    const q = segmentSearchQuery.toLowerCase().trim();

    return studioEventTypes.filter(ev => {
      if (enabledLower.has(ev.name.toLowerCase())) return false;
      if (!q) return true;
      return ev.name.toLowerCase().includes(q) || (ev.category || '').toLowerCase().includes(q);
    });
  }, [studioEventTypes, enabledSegments, segmentSearchQuery]);

  const isQueryCustom = useMemo(() => {
    const q = segmentSearchQuery.trim();
    if (!q) return false;
    const enabledLower = new Set(enabledSegments.map(s => s.toLowerCase()));
    return !enabledLower.has(q.toLowerCase());
  }, [segmentSearchQuery, enabledSegments]);

  // Handle Add Segment (from studio settings or custom name)
  const handleAddSegment = (segName: string) => {
    const trimmed = segName.trim();
    if (!trimmed) return;
    if (enabledSegments.some(s => s.toLowerCase() === trimmed.toLowerCase())) {
      setActiveSegmentTab(trimmed);
      setIsAddingSegment(false);
      setSegmentSearchQuery('');
      return;
    }
    const next = [...enabledSegments, trimmed];
    logAudit({
      actionType: 'segment_added',
      title: `Added segment "${trimmed}"`,
      segment: trimmed,
      newValue: trimmed,
      details: `Added new event segment "${trimmed}" to project`
    });
    onUpdateProject(project.id, { enabled_segments: next });
    setActiveSegmentTab(trimmed);
    setIsAddingSegment(false);
    setSegmentSearchQuery('');
  };

  // Handle Remove Entire Segment
  const handleRemoveSegment = (segName: string) => {
    const removedCount = deliverables.filter(d => d.segment === segName).length;
    logAudit({
      actionType: 'segment_deleted',
      title: `Deleted segment "${segName}"`,
      segment: segName,
      oldValue: segName,
      newValue: 'Deleted',
      details: `Removed "${segName}" segment (${removedCount} deliverable${removedCount === 1 ? '' : 's'})`
    });
    const nextSegments = enabledSegments.filter(s => s !== segName);
    // Hide or filter deliverables of this segment
    const updatedDeliverables = deliverables.filter(d => d.segment !== segName);

    onUpdateProject(project.id, {
      enabled_segments: nextSegments,
      deliverables: updatedDeliverables,
    });

    if (activeSegmentTab === segName) {
      setActiveSegmentTab('All');
    }
  };

  // Check if current user is the Project Manager of this project card
  const isCardPM = useMemo(() => {
    const uid = currentUser?.id;
    const mid = currentMemberId;
    const uname = currentUser?.name?.toLowerCase().trim();
    const pmId = project.project_manager_id;
    const pmName = (localPM || project.project_manager_name || '').toLowerCase().trim();

    return Boolean(
      (pmId && (pmId === uid || pmId === mid)) ||
      (pmName && uname && pmName === uname)
    );
  }, [currentUser, currentMemberId, project.project_manager_id, project.project_manager_name, localPM]);

  // Check if a deliverable is assigned to current member
  const isDeliverableAssignedToMe = (d: PostProductionDeliverable) => {
    const uid = currentUser?.id;
    const mid = currentMemberId;
    const uname = currentUser?.name?.toLowerCase().trim();

    const idMatch = uid && (d.assigned_member_id === uid || (d as any).assigned_to_id === uid);
    const midMatch = mid && (d.assigned_member_id === mid || (d as any).assigned_to_id === mid);
    const nameMatch = uname && d.assigned_to && d.assigned_to.toLowerCase().trim() === uname;
    return Boolean(idMatch || midMatch || nameMatch);
  };

  // For ASSIGNED_VIEW: Strictly filter deliverables to ONLY those assigned to this member.
  // Exception: If this user is the designated Project Manager (PM) for this card, they see all deliverables!
  const effectiveDeliverables = useMemo(() => {
    if (isAssignedView && !isCardPM) {
      return deliverables.filter(isDeliverableAssignedToMe);
    }
    return deliverables;
  }, [deliverables, isAssignedView, isCardPM, currentUser, currentMemberId]);

  // For ASSIGNED_VIEW: Strictly hide segments that have NO deliverables assigned to this member.
  // Exception: If PM, all configured segments are visible.
  const effectiveSegments = useMemo(() => {
    if (isAssignedView && !isCardPM) {
      const segsWithAssigned = new Set<string>();
      effectiveDeliverables.forEach(d => {
        segsWithAssigned.add((d.segment || 'Wedding').trim());
      });
      return Array.from(segsWithAssigned);
    }
    return enabledSegments;
  }, [isAssignedView, isCardPM, effectiveDeliverables, enabledSegments]);

  // Segments to render in the body
  const segmentsToRender = useMemo(() => {
    const base = effectiveSegments;
    if (activeSegmentTab === 'All') {
      return base;
    }
    return base.filter(s => s === activeSegmentTab);
  }, [activeSegmentTab, effectiveSegments]);

  const renderSegIcon = (s: string, active = false) => {
    const low = s.toLowerCase();
    const cls = `w-3.5 h-3.5 shrink-0 ${active ? 'text-white' : 'text-amber-600 dark:text-amber-400'}`;
    if (low.includes('pre-wedding') || low.includes('prewedding')) return <Heart className={cls} />;
    if (low.includes('wedding')) return <Crown className={cls} />;
    if (low.includes('reception')) return <Wine className={cls} />;
    if (low.includes('haldi')) return <Sun className={cls} />;
    if (low.includes('mehendi') || low.includes('mehndi')) return <Flower2 className={cls} />;
    if (low.includes('sangeet')) return <Music className={cls} />;
    if (low.includes('engagement') || low.includes('roka')) return <Gem className={cls} />;
    if (low.includes('cocktail')) return <Martini className={cls} />;
    return <Sparkles className={cls} />;
  };

  const toggleSegmentCollapsed = (segName: string) => {
    setCollapsedSegments(prev => ({ ...prev, [segName]: !prev[segName] }));
  };

  const ringRadius = 19;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference - (progressPercent / 100) * ringCircumference;
  const ringGradientId = `atelier-ring-${project.id}`;

  const renderProgressRing = (size: number) => (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg className="-rotate-90" width={size} height={size} viewBox="0 0 46 46">
        <circle
          cx="23"
          cy="23"
          r={ringRadius}
          fill="none"
          className="stroke-[#EFE8DA] dark:stroke-stone-800"
          strokeWidth="4"
        />
        <circle
          cx="23"
          cy="23"
          r={ringRadius}
          fill="none"
          stroke={`url(#${ringGradientId})`}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={ringCircumference}
          strokeDashoffset={ringDashOffset}
          className="transition-all duration-500 ease-out"
        />
        <defs>
          <linearGradient id={ringGradientId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={progressPercent === 100 ? '#10B981' : '#EAB308'} />
            <stop offset="100%" stopColor={progressPercent === 100 ? '#059669' : '#10B981'} />
          </linearGradient>
        </defs>
      </svg>
      <span className="absolute text-[11px] font-extrabold text-stone-900 dark:text-stone-100 tabular-nums">
        {progressPercent}%
      </span>
    </div>
  );

  return (
    <div
      id={`project-card-${project.id}`}
      className={`bg-gradient-to-b from-white to-[#FFFDF9] dark:from-[#1A1816] dark:to-[#161412] rounded-3xl border shadow-[0_12px_36px_-16px_rgba(120,88,28,0.12),0_2px_6px_rgba(24,21,18,0.03)] ${
        isExpanded ? 'overflow-visible' : 'overflow-hidden'
      } transition-all duration-300 ${
        isHighlighted
          ? 'border-amber-500 ring-4 ring-amber-400/40 shadow-xl shadow-amber-500/10 scale-[1.003]'
          : 'border-[#EAE2D3] dark:border-stone-800 hover:border-amber-300/90'
      }`}
    >
      {/* ── COLLAPSED VIEW: COMPACT LUXURY ATELIER STRIP ── */}
      {!isExpanded && (
        <div
          onClick={onToggleExpand}
          className="px-4 sm:px-6 py-4 bg-gradient-to-r from-[#FFFDF9] via-[#FDF8EC]/70 to-[#FFFDF9] dark:from-stone-900 dark:via-[#181614] dark:to-stone-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 cursor-pointer select-none transition-colors hover:bg-amber-50/30 rounded-3xl"
        >
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            {renderProgressRing(46)}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100 tracking-tight truncate">
                  {project.client_name}
                </h2>
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusBadgeStyle}`}>
                  {project.overall_status === 'completed' ? 'Completed' : project.overall_status === 'delayed' ? 'Delayed' : 'Active'}
                </span>
              </div>
              <div className="flex items-center gap-x-2 gap-y-1 flex-wrap mt-1 text-xs text-stone-500 dark:text-stone-400">
                {project.event_type && <span className="font-medium text-stone-600 dark:text-stone-300">{project.event_type}</span>}
                {project.event_date && (
                  <span className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-amber-300 bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-2 py-0.2 rounded-md tabular-nums whitespace-nowrap shrink-0">
                    <Calendar className="w-3 h-3 text-amber-600 shrink-0" />
                    <span>{project.event_date}</span>
                  </span>
                )}
                <span className="font-semibold text-stone-700 dark:text-stone-200 tabular-nums whitespace-nowrap">
                  · {completedCount}/{totalCount} Done
                </span>
                <span className="hidden md:inline text-stone-400">·</span>
                <span className="hidden md:inline text-[11px] text-amber-800/80 dark:text-amber-300/80 font-medium whitespace-nowrap">
                  {effectiveSegments.length} {effectiveSegments.length === 1 ? 'Segment' : 'Segments'}
                </span>
              </div>
            </div>
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between sm:justify-end gap-2 shrink-0 flex-wrap"
          >
            <div className="w-44 sm:w-48">
              <UnifiedTeamAssignDropdown
                selectedId={project.project_manager_id}
                selectedName={localPM}
                disabled={isReadOnly}
                teamMembers={teamMembers}
                hideRoleInTrigger={true}
                triggerClassName="h-9 py-1.5 rounded-xl"
                placeholder={localPM && localPM !== 'unassigned' ? localPM : 'Assign PM'}
                searchPlaceholder="Search team member..."
                variant="select-input"
                onSelect={(mem) => {
                  if (isReadOnly) return;
                  const nextName = mem.name || null;
                  const nextId = mem.id || null;
                  if (localPM !== nextName) {
                    logAudit({
                      actionType: 'pm_assigned',
                      title: 'Changed Project Manager',
                      oldValue: localPM || 'Unassigned',
                      newValue: nextName || 'Unassigned',
                      details: `Project Manager set to ${nextName || 'Unassigned'}`
                    });
                  }
                  setLocalPM(nextName);
                  onUpdateProject(project.id, {
                    project_manager_id: nextId,
                    project_manager_name: nextName,
                  });
                }}
              />
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[#FAF7F2] dark:bg-stone-900 border border-[#EAE2D3] dark:border-stone-800">
              {canViewHistory && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowHistoryDrawer(true);
                  }}
                  className="h-8 w-8 rounded-xl bg-white dark:bg-stone-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition cursor-pointer flex items-center justify-center"
                  title="View Card History & Audit Log"
                >
                  <History className="w-3.5 h-3.5" />
                </button>
              )}

              {project.overall_status === 'trash' || project.is_trash ? (
                <>
                  {!isReadOnly && onRestoreProject && (
                    <button
                      type="button"
                      onClick={() => onRestoreProject(project.id)}
                      className="h-8 px-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold hover:bg-emerald-100 flex items-center gap-1 transition cursor-pointer"
                      title="Restore Project"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Restore</span>
                    </button>
                  )}
                  {!isReadOnly && onPermanentDeleteProject && (
                    <button
                      type="button"
                      onClick={() => onPermanentDeleteProject(project.id)}
                      className="h-8 px-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-bold hover:bg-rose-100 flex items-center gap-1 transition cursor-pointer"
                      title="Permanently Delete Project"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Delete</span>
                    </button>
                  )}
                </>
              ) : (
                canManage && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowDeleteProjectModal(true);
                    }}
                    className="h-8 w-8 rounded-xl text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer flex items-center justify-center"
                    title="Move Project to Trash"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleExpand();
                }}
                className="h-8 w-8 rounded-xl bg-white dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:text-amber-700 hover:bg-amber-50 transition cursor-pointer flex items-center justify-center"
                title="Expand Deliverables"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── EXPANDED VIEW: A3 · ATELIER SPLIT DOSSIER (STICKY LEFT + SCROLLING RIGHT) ── */}
      <AnimatePresence initial={false}>
        {isExpanded && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="grid grid-cols-1 lg:grid-cols-[296px_minmax(0,1fr)] lg:items-start bg-gradient-to-b from-[#FDF9F0] via-[#FBF5E9] to-[#F7F0E2] dark:from-[#1E1B18] dark:to-[#181614] rounded-3xl"
          >
            {/* ── LEFT PANEL: STICKY WARM CHAMPAGNE PROJECT DOSSIER ── */}
            <aside className="lg:sticky lg:top-[104px] lg:self-start border-b lg:border-b-0 lg:border-r border-[#EAE2D3] dark:border-stone-800 p-4 sm:p-5 flex flex-col justify-between gap-5 rounded-t-3xl lg:rounded-tr-none lg:rounded-l-3xl">
              <div className="space-y-4">
                {/* Top Status & Quick Action Bar: [History] [Delete] [Collapse] */}
                <div className="flex items-center justify-between gap-2">
                  <span
                    onClick={onToggleExpand}
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border cursor-pointer ${statusBadgeStyle}`}
                    title="Click to minimize card"
                  >
                    {project.overall_status === 'completed' ? 'Completed' : project.overall_status === 'delayed' ? 'Delayed' : 'Active Project'}
                  </span>

                  <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    {canViewHistory && (
                      <button
                        type="button"
                        onClick={() => setShowHistoryDrawer(true)}
                        className="h-7 w-7 rounded-lg bg-white/90 dark:bg-stone-800 border border-[#EAE2D3] dark:border-stone-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 hover:border-amber-300 transition cursor-pointer flex items-center justify-center"
                        title="View Card History & Audit Log"
                      >
                        <History className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {project.overall_status === 'trash' || project.is_trash ? (
                      <>
                        {!isReadOnly && onRestoreProject && (
                          <button
                            type="button"
                            onClick={() => onRestoreProject(project.id)}
                            className="h-7 w-7 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 flex items-center justify-center transition cursor-pointer"
                            title="Restore Project"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {!isReadOnly && onPermanentDeleteProject && (
                          <button
                            type="button"
                            onClick={() => onPermanentDeleteProject(project.id)}
                            className="h-7 w-7 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 flex items-center justify-center transition cursor-pointer"
                            title="Permanently Delete Project"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </>
                    ) : (
                      canManage && (
                        <button
                          type="button"
                          onClick={() => setShowDeleteProjectModal(true)}
                          className="h-7 w-7 rounded-lg bg-white/90 dark:bg-stone-800 border border-[#EAE2D3] dark:border-stone-700 text-stone-400 hover:text-rose-600 hover:border-rose-300 hover:bg-rose-50 transition cursor-pointer flex items-center justify-center"
                          title="Move Project to Trash"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      onClick={onToggleExpand}
                      className="h-7 w-7 rounded-lg bg-white/90 dark:bg-stone-800 border border-[#EAE2D3] dark:border-stone-700 text-stone-500 hover:text-amber-700 hover:border-amber-300 transition cursor-pointer flex items-center justify-center"
                      title="Collapse Deliverables"
                    >
                      <ChevronDown className="w-3.5 h-3.5 rotate-180" />
                    </button>
                  </div>
                </div>

                {/* Couple Hero + Live Circular Progress Ring (Click to minimize card) */}
                <div
                  onClick={onToggleExpand}
                  className="flex items-center gap-3.5 cursor-pointer group/hero rounded-xl p-1 -m-1 hover:bg-white/50 dark:hover:bg-stone-800/40 transition"
                  title="Click to minimize card"
                >
                  {renderProgressRing(58)}
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-extrabold text-stone-900 dark:text-stone-100 group-hover/hero:text-amber-800 dark:group-hover/hero:text-amber-300 tracking-tight leading-snug break-words transition-colors">
                      {project.client_name}
                    </h2>
                    {(project.event_type || project.event_date) && (
                      <div className="flex items-center gap-1.5 flex-wrap mt-1 text-xs text-stone-500 dark:text-stone-400">
                        {project.event_type && (
                          <span className="font-medium text-stone-600 dark:text-stone-300 break-words">
                            {project.event_type}
                          </span>
                        )}
                        {project.event_date && (
                          <span className="inline-flex items-center gap-1 font-bold text-amber-800 dark:text-amber-300 bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 px-2 py-0.5 rounded-md tabular-nums whitespace-nowrap shrink-0">
                            <Calendar className="w-3 h-3 text-amber-600 shrink-0" />
                            <span>{project.event_date}</span>
                          </span>
                        )}
                      </div>
                    )}
                    <p className="text-xs font-bold text-amber-900 dark:text-amber-300 mt-1 tabular-nums">
                      {completedCount} of {totalCount} Delivered
                    </p>
                  </div>
                </div>

                {/* PM, Salesperson & Clickable Final Quotation Info Card */}
                <div className="p-3 rounded-2xl bg-white/95 dark:bg-stone-900/90 border border-[#EAE2D3] dark:border-stone-800 space-y-2.5 shadow-2xs">
                  {/* 1. Project Manager */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                        Project Manager
                      </span>
                      {canManage && !isReadOnly && (
                        <button
                          type="button"
                          onClick={() => setShowPMAssignModal(true)}
                          className="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:text-amber-900 hover:underline cursor-pointer"
                        >
                          Modules ↗
                        </button>
                      )}
                    </div>
                    <UnifiedTeamAssignDropdown
                      selectedId={project.project_manager_id}
                      selectedName={localPM}
                      disabled={isReadOnly}
                      teamMembers={teamMembers}
                      hideRoleInTrigger={true}
                      triggerClassName="h-9 py-1.5 rounded-xl w-full"
                      placeholder={localPM && localPM !== 'unassigned' ? localPM : 'Assign PM'}
                      searchPlaceholder="Search team member..."
                      variant="select-input"
                      onSelect={(mem) => {
                        if (isReadOnly) return;
                        const nextName = mem.name || null;
                        const nextId = mem.id || null;
                        if (localPM !== nextName) {
                          logAudit({
                            actionType: 'pm_assigned',
                            title: 'Changed Project Manager',
                            oldValue: localPM || 'Unassigned',
                            newValue: nextName || 'Unassigned',
                            details: `Project Manager set to ${nextName || 'Unassigned'}`
                          });
                        }
                        setLocalPM(nextName);
                        onUpdateProject(project.id, {
                          project_manager_id: nextId,
                          project_manager_name: nextName,
                        });
                      }}
                    />
                  </div>

                  {/* 2. Salesperson (Profile Picture + Name, Synced with Finance Handled By / CRM) */}
                  <div className="pt-2 border-t border-[#F4EFE5] dark:border-stone-800 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                        Salesperson
                      </span>
                    </div>
                    <UnifiedTeamAssignDropdown
                      selectedId={project.salesperson_id}
                      selectedName={localSalesperson}
                      disabled={isReadOnly}
                      teamMembers={teamMembers}
                      hideRoleInTrigger={true}
                      triggerClassName="h-9 py-1.5 rounded-xl w-full"
                      placeholder={localSalesperson && localSalesperson !== 'unassigned' ? localSalesperson : 'Assign Salesperson'}
                      searchPlaceholder="Search salesperson..."
                      variant="select-input"
                      onSelect={(mem) => {
                        if (isReadOnly) return;
                        const nextName = mem.name || null;
                        const nextId = mem.id || null;
                        if (localSalesperson !== nextName) {
                          logAudit({
                            actionType: 'salesperson_assigned',
                            title: 'Changed Salesperson',
                            oldValue: localSalesperson || 'Unassigned',
                            newValue: nextName || 'Unassigned',
                            details: `Salesperson set to ${nextName || 'Unassigned'}`
                          });
                        }
                        setLocalSalesperson(nextName);
                        onUpdateProject(project.id, {
                          salesperson_id: nextId,
                          salesperson_name: nextName,
                        });
                      }}
                    />
                  </div>

                  {/* 3. Selected Final Quotation (Version Badge + Clickable View Action) */}
                  {(project.quotation_title || project.quotation_id) && (() => {
                    const resolvedViewUrl =
                      project.quotation_view_url ||
                      (project.quotation_id
                        ? `/workspace/quotations/builder/templet/${encodeURIComponent(project.quotation_id)}?preview=public&token=${encodeURIComponent(project.quotation_id)}&internal=true`
                        : null);
                    const verLabel = project.quotation_version
                      ? String(project.quotation_version).toUpperCase().startsWith('V')
                        ? String(project.quotation_version).toUpperCase()
                        : `V${project.quotation_version}`
                      : 'FINAL';

                    return (
                      <div className="pt-2 border-t border-[#F4EFE5] dark:border-stone-800">
                        <div className="flex items-center justify-between mb-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                            Final Quotation
                          </span>
                          <span className="px-1.5 py-0.2 rounded-md text-[9px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300">
                            {verLabel}
                          </span>
                        </div>

                        <div
                          onClick={() => {
                            if (resolvedViewUrl) {
                              window.open(resolvedViewUrl, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          className={`group/quote p-2 rounded-xl border border-emerald-200/90 bg-emerald-50/50 hover:bg-emerald-50 hover:border-emerald-400 transition flex items-center justify-between gap-2 ${
                            resolvedViewUrl ? 'cursor-pointer' : ''
                          }`}
                          title={resolvedViewUrl ? 'Click to view Final Quotation' : project.quotation_title || ''}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <FileCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span className="text-xs font-bold text-emerald-900 dark:text-emerald-300 truncate group-hover/quote:underline">
                              {project.quotation_title || project.quotation_id}
                            </span>
                          </div>

                          {resolvedViewUrl && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                window.open(resolvedViewUrl, '_blank', 'noopener,noreferrer');
                              }}
                              title="View Final Quotation"
                              className="h-6 w-6 rounded-lg bg-white hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200 transition flex items-center justify-center shrink-0 shadow-2xs cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Vertical Segment Switcher (Crisp Lucide Icons, Click Active to Minimize/Expand) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-stone-400 dark:text-stone-500 flex items-center gap-1.5">
                      <Layers className="w-3 h-3 text-amber-600" />
                      Segments
                    </span>
                    <span className="text-[10px] font-semibold text-stone-400 tabular-nums">
                      {effectiveSegments.length} active
                    </span>
                  </div>

                  <div className="flex flex-row lg:flex-col gap-1.5 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
                    {/* All Segments Pill */}
                    <button
                      type="button"
                      onClick={() => {
                        if (activeSegmentTab === 'All') {
                          const allCurrentlyCollapsed = effectiveSegments.every(s => collapsedSegments[s]);
                          const next: Record<string, boolean> = {};
                          effectiveSegments.forEach(s => { next[s] = !allCurrentlyCollapsed; });
                          setCollapsedSegments(next);
                        } else {
                          setActiveSegmentTab('All');
                        }
                      }}
                      className={`shrink-0 lg:w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-xs transition-all cursor-pointer ${
                        activeSegmentTab === 'All'
                          ? 'bg-gradient-to-r from-[#EAB308] to-[#D97706] text-white font-bold shadow-[0_4px_12px_-2px_rgba(217,119,6,0.35)]'
                          : 'bg-white/80 dark:bg-stone-800/70 text-stone-700 dark:text-stone-300 border border-[#EAE2D3]/80 dark:border-stone-700/70 hover:bg-white hover:border-amber-300 font-semibold'
                      }`}
                      title="Click to view all segments (click again to minimize/expand all)"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Layers className={`w-3.5 h-3.5 shrink-0 ${activeSegmentTab === 'All' ? 'text-white' : 'text-amber-600 dark:text-amber-400'}`} />
                        <span className="truncate">All Segments</span>
                      </span>
                      <span className={`text-[11px] tabular-nums px-1.5 py-0.5 rounded-md ${
                        activeSegmentTab === 'All'
                          ? 'bg-white/20 text-white'
                          : 'bg-[#FAF7F2] dark:bg-stone-900 text-stone-500 dark:text-stone-400'
                      }`}>
                        {completedCount}/{totalCount}
                      </span>
                    </button>

                    {/* Individual Segment Pills */}
                    {effectiveSegments.map(seg => {
                      const isSelected = activeSegmentTab === seg;
                      const isSegCollapsed = Boolean(collapsedSegments[seg]);
                      const segItems = effectiveDeliverables.filter(d => {
                        const dSeg = (d.segment || 'Wedding').trim().toLowerCase();
                        const targetSeg = seg.trim().toLowerCase();
                        return targetSeg === 'wedding' ? (dSeg === 'wedding' || !d.segment) : dSeg === targetSeg;
                      });
                      const segDone = segItems.filter(d => {
                        const s = (d.status || '').toLowerCase();
                        return s.includes('done') || s.includes('complete');
                      }).length;

                      return (
                        <div
                          key={seg}
                          onClick={() => {
                            if (activeSegmentTab === seg || activeSegmentTab === 'All') {
                              if (activeSegmentTab === 'All') {
                                setActiveSegmentTab(seg);
                                setCollapsedSegments(prev => ({ ...prev, [seg]: false }));
                              } else {
                                toggleSegmentCollapsed(seg);
                              }
                            } else {
                              setActiveSegmentTab(seg);
                              setCollapsedSegments(prev => ({ ...prev, [seg]: false }));
                            }
                          }}
                          className={`group/tab shrink-0 lg:w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition-all cursor-pointer ${
                            isSelected
                              ? 'bg-gradient-to-r from-[#EAB308] to-[#D97706] text-white font-bold shadow-[0_4px_12px_-2px_rgba(217,119,6,0.35)]'
                              : 'bg-white/80 dark:bg-stone-800/70 text-stone-700 dark:text-stone-300 border border-[#EAE2D3]/80 dark:border-stone-700/70 hover:bg-white hover:border-amber-300 font-semibold'
                          }`}
                          title={isSelected ? (isSegCollapsed ? `Click to expand ${seg}` : `Click to minimize ${seg}`) : `Click to view ${seg}`}
                        >
                          <span className="flex items-center gap-2 truncate select-none">
                            {renderSegIcon(seg, isSelected)}
                            <span className="truncate">{seg}</span>
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className={`text-[11px] tabular-nums px-1.5 py-0.5 rounded-md ${
                              isSelected
                                ? 'bg-white/20 text-white'
                                : 'bg-[#FAF7F2] dark:bg-stone-900 text-stone-500 dark:text-stone-400'
                            }`}>
                              {segDone}/{segItems.length}
                            </span>
                            {canManage && enabledSegments.length > 1 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSegmentToDelete(seg);
                                }}
                                className={`p-0.5 rounded transition cursor-pointer ${
                                  isSelected
                                    ? 'text-white/80 hover:text-white hover:bg-white/20'
                                    : 'text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                                }`}
                                title={`Delete ${seg} segment`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* + Add Custom Segment Trigger & Popover */}
                  {canManage && (
                    <div className="relative pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddingSegment(prev => !prev);
                          setSegmentSearchQuery('');
                        }}
                        className="w-full py-2 px-3 rounded-xl border border-dashed border-amber-400/80 dark:border-amber-700/70 bg-amber-50/60 dark:bg-amber-950/30 hover:bg-amber-100/70 text-amber-900 dark:text-amber-200 text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Custom Segment</span>
                      </button>

                      {isAddingSegment && (
                        <div
                          className="absolute left-0 top-full mt-2 w-72 sm:w-80 bg-[#FFFDF9] dark:bg-[#1C1A17] border border-amber-300/80 dark:border-amber-700/80 rounded-2xl shadow-2xl z-[100] p-3 space-y-2.5 font-sans"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-between border-b border-[#EAE5DA] dark:border-stone-800 pb-2">
                            <span className="text-xs font-black uppercase tracking-wider text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                              Add Event Segment
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setIsAddingSegment(false);
                                setSegmentSearchQuery('');
                              }}
                              className="text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 p-1 cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="relative flex items-center">
                            <Search className="w-3.5 h-3.5 text-slate-400 dark:text-stone-500 absolute left-2.5 pointer-events-none" />
                            <input
                              type="text"
                              autoFocus
                              value={segmentSearchQuery}
                              onChange={(e) => setSegmentSearchQuery(e.target.value)}
                              placeholder="Search or type event (e.g. Haldi)..."
                              className="w-full h-8 pl-8 pr-2.5 text-xs font-bold bg-white dark:bg-stone-900 border border-[#EAE5DA] dark:border-stone-700 rounded-xl text-slate-800 dark:text-stone-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-amber-500 shadow-2xs"
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  if (segmentSearchQuery.trim()) {
                                    handleAddSegment(segmentSearchQuery.trim());
                                  }
                                } else if (e.key === 'Escape') {
                                  setIsAddingSegment(false);
                                }
                              }}
                            />
                          </div>

                          {isQueryCustom && (
                            <button
                              type="button"
                              onClick={() => handleAddSegment(segmentSearchQuery.trim())}
                              className="w-full py-1.5 px-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs font-black transition cursor-pointer flex items-center justify-between shadow-2xs"
                            >
                              <span className="truncate">Add &quot;{segmentSearchQuery.trim()}&quot;</span>
                              <span className="text-[10px] uppercase bg-white/20 px-1.5 py-0.5 rounded font-bold">Custom</span>
                            </button>
                          )}

                          <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                            <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-stone-500 px-1 pt-1">
                              Studio Event Categories
                            </div>
                            {availableEventTypes.length > 0 ? (
                              availableEventTypes.map((ev) => (
                                <button
                                  key={ev.name}
                                  type="button"
                                  onClick={() => handleAddSegment(ev.name)}
                                  className="w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-bold text-slate-700 dark:text-stone-200 hover:bg-amber-50 dark:hover:bg-stone-800 hover:text-amber-900 dark:hover:text-amber-300 transition flex items-center justify-between cursor-pointer group"
                                >
                                  <span className="group-hover:translate-x-0.5 transition-transform">✨ {ev.name}</span>
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-500 dark:text-stone-400 border border-stone-200 dark:border-stone-700">
                                    {ev.category}
                                  </span>
                                </button>
                              ))
                            ) : (
                              <div className="text-[11px] text-slate-400 italic px-1 py-2 text-center">
                                {segmentSearchQuery ? 'No matching studio event types' : 'All standard event types added'}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </aside>

            {/* ── RIGHT PANEL: CLEAN DELIVERABLES STREAM ── */}
            <div className="p-4 sm:p-6 bg-white dark:bg-[#161412] min-w-0 rounded-b-3xl lg:rounded-bl-none lg:rounded-r-3xl">
              {segmentsToRender.length === 0 ? (
                <div className="p-8 text-center rounded-2xl border border-dashed border-[#EAE2D3] dark:border-stone-800 space-y-2.5 bg-[#FAF8F5]/50 dark:bg-stone-900/30">
                  <p className="text-xs text-stone-500 dark:text-stone-400 font-medium">
                    No active segments configured for this client project.
                  </p>
                  <button
                    type="button"
                    onClick={() => onUpdateProject(project.id, { enabled_segments: ['Wedding'] })}
                    className="px-3.5 py-1.5 text-xs font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-xl cursor-pointer transition"
                  >
                    Enable Wedding Segment
                  </button>
                </div>
              ) : (
                <div className="space-y-6">
                  {segmentsToRender.map(segName => {
                    const segDeliverables = effectiveDeliverables.filter(d => {
                      const dSeg = (d.segment || 'Wedding').trim().toLowerCase();
                      const targetSeg = segName.trim().toLowerCase();
                      if (targetSeg === 'wedding') {
                        return dSeg === 'wedding' || !d.segment;
                      }
                      return dSeg === targetSeg;
                    });

                    const disabledCats = project.disabled_categories?.[segName] || [];

                    const hasHighlightedInSeg = Boolean(
                      highlightedDeliverableIds &&
                        segDeliverables.some((d) => highlightedDeliverableIds.has(d.id))
                    );

                    return (
                      <SegmentContainer
                        key={segName}
                        segmentName={segName}
                        deliverables={segDeliverables}
                        teamMembers={teamMembers}
                        clientName={project.client_name}
                        workspaceId={project.workspace_id}
                        disabledCategories={disabledCats}
                        isCollapsed={hasHighlightedInSeg ? false : Boolean(collapsedSegments[segName])}
                        onToggleCollapse={() => toggleSegmentCollapsed(segName)}
                        canManage={canManage}
                        isAllView={isAllView}
                        isAssignedView={isAssignedView}
                        isReadOnly={isReadOnly}
                        currentUser={currentUser}
                        highlightedDeliverableIds={highlightedDeliverableIds}
                        hasActiveDeliverableFilter={hasActiveDeliverableFilter}
                        onUpdateItem={handleUpdateItem}
                        onUpdateItemFields={handleUpdateItemFields}
                        onDeleteItem={handleDeleteItem}
                        onAddItem={handleAddItem}
                        onAddMultipleItems={handleAddMultipleItems}
                        onRemoveCategory={handleRemoveCategory}
                        onAddCategory={handleAddCategory}
                        onRemoveSegment={canManage ? handleRemoveSegment : undefined}
                        onOpenComments={onOpenComments}
                        onOpenDrive={onOpenDrive}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Segment Removal 3D Confirmation Modal */}
      <PostProductionConfirmModal
        isOpen={Boolean(segmentToDelete)}
        onClose={() => setSegmentToDelete(null)}
        onConfirm={() => {
          if (segmentToDelete) {
            handleRemoveSegment(segmentToDelete);
            setSegmentToDelete(null);
          }
        }}
        title={`Remove "${segmentToDelete}" Segment?`}
        message={`Are you sure you want to remove the "${segmentToDelete}" segment and its deliverable(s) for this client? You can re-enable this segment anytime from "+ Add Custom Segment".`}
        confirmText="Remove Segment"
      />

      {/* Project Deletion to Trash 3D Confirmation Modal */}
      <PostProductionConfirmModal
        isOpen={showDeleteProjectModal}
        onClose={() => setShowDeleteProjectModal(false)}
        onConfirm={() => {
          setShowDeleteProjectModal(false);
          if (onDeleteProject) {
            onDeleteProject(project.id);
          } else {
            onUpdateProject(project.id, { overall_status: 'trash' as any });
          }
        }}
        title={`Move "${project.client_name}" to Trash?`}
        message={`Are you sure you want to move this project to trash? It will be removed from the active post-production pipeline.`}
        confirmText="Yes, Move to Trash"
        cancelText="Cancel"
      />

      {/* 3D Cream Project Manager Granular Assignment Modal */}
      <ProjectManagerAssignModal
        isOpen={showPMAssignModal}
        onClose={() => setShowPMAssignModal(false)}
        client={{
          id: project.client_id || project.id,
          name: project.client_name,
          project_manager_id: project.project_manager_id,
          project_manager_name: project.project_manager_name
        }}
        teamMembers={teamMembers}
        onAssigned={({ memberId, memberName }) => {
          if (localPM !== memberName) {
            logAudit({
              actionType: 'pm_assigned',
              title: 'Changed Project Manager',
              oldValue: localPM || 'Unassigned',
              newValue: memberName || 'Unassigned',
              details: `Project Manager set to ${memberName || 'Unassigned'}`
            });
          }
          setLocalPM(memberName);
          onUpdateProject(project.id, {
            project_manager_id: memberId,
            project_manager_name: memberName
          });
          setShowPMAssignModal(false);
        }}
      />

      {/* Post Production Card History & Change Log Drawer */}
      <PostProductionHistoryDrawer
        isOpen={showHistoryDrawer}
        onClose={() => setShowHistoryDrawer(false)}
        projectId={project.id}
        clientId={project.client_id}
        clientName={project.client_name}
        workspaceId={project.workspace_id}
      />
    </div>
  );
}
