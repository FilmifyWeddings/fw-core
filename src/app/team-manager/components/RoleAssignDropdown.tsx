'use client';

import React, { useState, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { FWAssignment, FWTeamMember } from '@/types';
import { Search, Plus, Check, AlertCircle, X } from 'lucide-react';
import { getRoleShortCode, getRoleAbbr } from '@/lib/workspace-settings';
import { useWorkspaceData } from '@/context/WorkspaceDataContext';
import { checkRoleSlotMatch, isCardFilterActive } from '../hooks/useTeamManagerFilter';
import { UnifiedFilterState } from './ShootFilterModal';
import { getMemberDisplayRole, getGroupedTeamMembers, isOwnerMember, getMemberInitials } from '@/lib/team-helpers';

interface RoleAssignDropdownProps {
  assignment: FWAssignment;
  subEventId: string;
  projectId: string;
  teamMembers: FWTeamMember[];
  onAssignMember: (assignmentId: string, memberId: string | null) => void;
  onAddNewMember: (info: { assignmentId: string; role: string; subEventId: string; projectId: string }) => void;
  variant?: 'chip' | 'avatar';
  readOnly?: boolean;
  isMasked?: boolean;
  isAdmin?: boolean;
  selectedFilterMemberId?: string | null;
  unifiedFilters?: UnifiedFilterState | null;
  existingAssignments?: FWAssignment[];
}

export default function RoleAssignDropdown({
  assignment,
  subEventId,
  projectId,
  teamMembers,
  onAssignMember,
  onAddNewMember,
  variant = 'avatar',
  readOnly = false,
  isMasked = false,
  isAdmin = false,
  selectedFilterMemberId = null,
  unifiedFilters = null,
  existingAssignments = [],
}: RoleAssignDropdownProps) {
  const { crewRoles } = useWorkspaceData();
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmModalData, setConfirmModalData] = useState<{
    memberId: string;
    memberName: string;
    existingRole: string;
    newRole: string;
  } | null>(null);
  const [popoverPos, setPopoverPos] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    openAbove: boolean;
    maxHeight?: number;
  } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);

  const calculatePopoverPosition = (rect: DOMRect) => {
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openAbove = (spaceBelow < 350 && spaceAbove > spaceBelow) || (spaceBelow < 300 && spaceAbove > 180);
    const left = Math.max(10, Math.min(rect.left - 40, window.innerWidth - 270));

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

  React.useEffect(() => {
    if (!isOpen) return;

    const updatePosition = () => {
      if (!triggerRef.current) {
        setIsOpen(false);
        setPopoverPos(null);
        return;
      }
      const rect = triggerRef.current.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        setIsOpen(false);
        setPopoverPos(null);
        return;
      }
      setPopoverPos(calculatePopoverPosition(rect));
    };

    window.addEventListener('scroll', updatePosition, true);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [isOpen]);

  const memberObj = assignment.fw_team_members || (assignment.assigned_member_id ? teamMembers.find(m => m.id === assignment.assigned_member_id || (Boolean((assignment as any).assigned_member_name) && m.name.toLowerCase() === String((assignment as any).assigned_member_name).toLowerCase())) : null);
  const rawName = memberObj?.name || (assignment as any).assigned_member_name || (assignment as any).member_name || '';
  const cleanName = rawName.replace(/\.\.\./g, '').trim();
  const isPlaceholderName = !memberObj && (cleanName.toLowerCase() === 'not fixed' || cleanName.toLowerCase().startsWith('not fixed') || cleanName.toLowerCase() === 'tbd' || cleanName.toLowerCase() === 'unassigned' || cleanName.toLowerCase() === 'pending' || cleanName.toLowerCase() === 'date not fixed');
  const isAssigned = Boolean((memberObj || assignment.assigned_member_id) && !isPlaceholderName);
  const role = assignment.required_role;

  if (isMasked) {
    return null;
  }

  const handleOpenPopover = (e: React.MouseEvent<HTMLDivElement>) => {
    if (readOnly) return;
    e.stopPropagation();
    if (isOpen) {
      handleClose();
      return;
    }
    const rect = triggerRef.current ? triggerRef.current.getBoundingClientRect() : e.currentTarget.getBoundingClientRect();
    setPopoverPos(calculatePopoverPosition(rect));
    setSearchQuery('');
    setIsOpen(true);
  };

  const handleClose = () => {
    setIsOpen(false);
    setPopoverPos(null);
  };

  const sortedMembers = React.useMemo(() => {
    const list = teamMembers.filter((m) => {
      const cleanMName = m.name ? m.name.replace(/\.\.\./g, '').trim() : '';
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        cleanMName.toLowerCase().includes(q) ||
        getMemberDisplayRole(m).toLowerCase().includes(q) ||
        (m.primary_role && m.primary_role.toLowerCase().includes(q))
      );
    });

    return list.sort((a, b) => {
      // 1. Pinned Assigned Member ALWAYS at Position #1 (Top) - Robust ID, Object & Name match
      const isAAssigned = Boolean(
        (assignment.assigned_member_id && a.id === assignment.assigned_member_id) ||
        (memberObj?.id && a.id === memberObj.id) ||
        (cleanName && a.name && cleanName.toLowerCase() === a.name.toLowerCase().trim())
      );
      const isBAssigned = Boolean(
        (assignment.assigned_member_id && b.id === assignment.assigned_member_id) ||
        (memberObj?.id && b.id === memberObj.id) ||
        (cleanName && b.name && cleanName.toLowerCase() === b.name.toLowerCase().trim())
      );
      if (isAAssigned && !isBAssigned) return -1;
      if (!isAAssigned && isBAssigned) return 1;

      // 2. Prioritize Role Matches next
      const isARole = (a.primary_role || '').toLowerCase() === (role || '').toLowerCase();
      const isBRole = (b.primary_role || '').toLowerCase() === (role || '').toLowerCase();
      if (isARole && !isBRole) return -1;
      if (!isARole && isBRole) return 1;

      // 3. Alphabetical fallback
      return (a.name || '').localeCompare(b.name || '');
    });
  }, [teamMembers, searchQuery, assignment.assigned_member_id, memberObj?.id, cleanName, role]);

  const { inHouse: groupedInHouse, freelancers: groupedFreelancers, vendors: groupedVendors } = useMemo(() => {
    return getGroupedTeamMembers(teamMembers);
  }, [teamMembers]);

  const otherSlotAssignedMemberMap = useMemo(() => {
    const map = new Map<string, string>(); // memberId -> roleName
    if (existingAssignments && existingAssignments.length > 0) {
      existingAssignments.forEach(a => {
        if (a.id !== assignment.id && a.assigned_member_id) {
          map.set(a.assigned_member_id, a.required_role || 'Crew');
        }
      });
    }
    return map;
  }, [existingAssignments, assignment.id]);

  const slotMatch = checkRoleSlotMatch(assignment, unifiedFilters);
  const isSelectedSpotlight = slotMatch.isTargetedSlot;

  const isFilterActive = isCardFilterActive(unifiedFilters);
  const isDimmed = isFilterActive && !isSelectedSpotlight;

  return (
    <div className={`relative inline-block transition-opacity duration-200 ${isDimmed ? 'opacity-35 grayscale contrast-75' : ''}`} ref={triggerRef}>
      {/* TRIGGER UI */}
      {variant === 'chip' ? (
        <div
          onClick={handleOpenPopover}
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold transition select-none shadow-2xs ${
            readOnly ? 'cursor-default' : 'cursor-pointer hover:shadow-xs active:scale-95'
          } ${
            isSelectedSpotlight
              ? 'ring-2 ring-amber-400/80 bg-amber-50/90 text-amber-950 border-amber-400 animate-pulse shadow-sm shadow-amber-300/40'
              : isAssigned
                ? 'bg-emerald-50 hover:bg-emerald-100/90 text-emerald-950 border-emerald-300'
                : readOnly
                  ? 'bg-neutral-100 text-neutral-400 border-neutral-200'
                  : 'bg-rose-50 hover:bg-rose-100/90 text-rose-800 border-rose-300'
          }`}
          title={isAssigned ? `${cleanName} (${role})` : `Unassigned: ${role}`}
        >
          <div
            className={`w-5 h-5 rounded-lg flex items-center justify-center text-[10px] font-black text-white shrink-0 ${
              isSelectedSpotlight ? 'bg-amber-600' : isAssigned ? 'bg-emerald-600' : readOnly ? 'bg-neutral-400' : 'bg-rose-500'
            }`}
          >
            {getRoleAbbr(role, crewRoles)}
          </div>
          <span className="font-extrabold">{role}:</span>
          <span className={isAssigned ? (isSelectedSpotlight ? 'font-black text-amber-950' : 'font-black text-emerald-900') : readOnly ? 'text-neutral-400 font-medium' : 'font-extrabold italic text-rose-600'}>
            {cleanName || (readOnly ? 'Unassigned' : 'Unassigned (+ Assign)')}
          </span>
        </div>
      ) : (
        /* STRICT SHORT-FORM ROLE AVATAR (NO OVERFLOW) */
        (
          <div
            className={`relative flex flex-col items-center transition-all duration-300 ${
              isSelectedSpotlight
                ? 'rounded-lg ring-2 ring-amber-400/80 bg-amber-50/70 dark:bg-amber-950/30 p-1 shadow-sm shadow-amber-300/40 animate-pulse'
                : ''
            }`}
          >
            <div
              onClick={handleOpenPopover}
              className={`flex flex-col items-center min-w-[50px] max-w-[76px] text-center select-none ${
                readOnly ? 'cursor-default' : 'group cursor-pointer'
              }`}
              title={isAssigned ? `${cleanName} (${role})` : `Unassigned: ${role}`}
            >
              {/* Avatar */}
              {isAssigned ? (
                <div className="relative mb-1 flex items-center justify-center">
                  <div className={`relative w-10 h-10 rounded-full border-2 p-0.5 flex items-center justify-center shrink-0 transition-all ${
                    isSelectedSpotlight
                      ? 'border-amber-400 bg-amber-100/80 shadow-xs'
                      : 'border-emerald-500 bg-emerald-50 shadow-xs'
                  }`}>
                    {memberObj?.avatar_url ? (
                      // eslint-disable-next-next/no-img-element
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
                        isSelectedSpotlight
                          ? 'bg-gradient-to-br from-amber-500 to-amber-600'
                          : 'bg-gradient-to-br from-emerald-500 to-teal-600'
                      }`}>
                        {cleanName ? cleanName.slice(0, 2).toUpperCase() : getRoleAbbr(role, crewRoles)}
                      </div>
                    )}
                  </div>
                </div>
              ) : readOnly ? (
                <div className={`w-10 h-10 rounded-full border font-bold mb-1 flex items-center justify-center shadow-2xs shrink-0 ${
                  isSelectedSpotlight
                    ? 'border-amber-400 bg-amber-100/80 text-amber-900'
                    : 'border-neutral-200 bg-neutral-100 text-neutral-400'
                }`}>
                  <span className="text-[10px] font-black">{getRoleAbbr(role, crewRoles)}</span>
                </div>
              ) : (
                <div className={`w-10 h-10 rounded-full border border-dashed font-black mb-1 flex items-center justify-center shadow-2xs transition-colors cursor-pointer shrink-0 ${
                  isSelectedSpotlight
                    ? 'border-amber-500 bg-amber-100/90 text-amber-700 group-hover:bg-amber-200/90'
                    : 'border-red-500 bg-red-50/90 text-red-600 group-hover:bg-red-100'
                }`}>
                  <Plus className={`w-4 h-4 stroke-[3] ${isSelectedSpotlight ? 'text-amber-700' : 'text-red-600'}`} />
                </div>
              )}

              {/* Role Label */}
              <span className={`text-[10px] font-black uppercase tracking-wider leading-tight block text-center ${
                isSelectedSpotlight ? 'text-amber-800 dark:text-amber-400 font-extrabold' : 'text-slate-500'
              }`}>
                {getRoleAbbr(role, crewRoles)}
              </span>

                {/* Member Full Clean Name */}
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
                    {readOnly ? 'Unassigned' : 'Assign'}
                  </span>
                )}
            </div>
          </div>
        )
      )}

      {/* PORTAL DROPDOWN POPOVER */}
      {isOpen && popoverPos && typeof window !== 'undefined' && createPortal(
        <>
          {/* BACKDROP OVERLAY TO CLOSE */}
          <div
            className="fixed inset-0 z-[99998]"
            onClick={handleClose}
          />
          <AnimatePresence>
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: popoverPos.openAbove ? 4 : -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: popoverPos.openAbove ? 4 : -4 }}
              transition={{ type: 'spring', damping: 20, stiffness: 350 }}
              style={{
                position: 'fixed',
                ...(popoverPos.openAbove
                  ? { bottom: `${popoverPos.bottom}px` }
                  : { top: `${popoverPos.top}px` }),
                left: `${popoverPos.left}px`,
                maxHeight: popoverPos.maxHeight ? `${popoverPos.maxHeight}px` : undefined,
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
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 pl-8 pr-3 py-1.5 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-[#6C5CE7]/30 text-slate-900 placeholder:text-slate-400"
                />
              </div>

              {/* TOP PINNED ADD NEW MEMBER ACTION BUTTON */}
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onAddNewMember({
                    assignmentId: assignment.id,
                    role: assignment.required_role,
                    subEventId,
                    projectId,
                  });
                }}
                className="w-full flex items-center justify-center gap-2 bg-[#F0EDFF] hover:bg-[#E5E0FF] text-[#6C5CE7] text-xs font-bold py-2 rounded-xl transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add New Team Member</span>
              </button>

              <div className="h-px bg-zinc-100 my-1" />

              {/* MEMBER SELECTION LIST */}
              <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1 flex-1 min-h-0">
                {/* 1. UNASSIGN OPTION */}
                <button
                  type="button"
                  onClick={() => {
                    handleClose();
                    onAssignMember(assignment.id, null);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer border ${
                    !isAssigned
                      ? 'bg-rose-100 text-rose-700 border-rose-300 font-black'
                      : 'text-rose-600 bg-rose-50/70 hover:bg-rose-100 hover:text-rose-700 border-rose-200/60'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <X className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span>Unassign / Clear</span>
                  </span>
                  {!isAssigned && <Check className="w-3.5 h-3.5 text-rose-600" />}
                </button>

                {/* 2. CURRENTLY ASSIGNED BLOCK */}
                {isAssigned && (
                  <div className="space-y-1 pt-0.5">
                    <div className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-emerald-900 bg-emerald-100/90 rounded-md flex items-center justify-between border border-emerald-200/90">
                      <span className="flex items-center gap-1">
                        <Check className="w-2.5 h-2.5 text-emerald-700 stroke-[3]" />
                        <span>Currently Assigned</span>
                      </span>
                      <span className="text-[8px] bg-emerald-200 text-emerald-950 px-1 rounded-full font-black">
                        Active
                      </span>
                    </div>

                    <div className="w-full flex items-center justify-between gap-2.5 p-2 rounded-xl text-left bg-emerald-50 text-emerald-950 font-bold border border-emerald-300 shadow-2xs">
                      <div className="flex items-center gap-2 min-w-0">
                        {memberObj?.avatar_url ? (
                          <img
                            src={memberObj.avatar_url}
                            alt={cleanName}
                            className="w-6 h-6 rounded-full object-cover shrink-0 border border-emerald-400/40 shadow-xs"
                          />
                        ) : (
                          <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-emerald-500 to-teal-600 text-white font-black text-[9px] flex items-center justify-center shrink-0 shadow-xs">
                            {getMemberInitials(cleanName)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-black truncate">{cleanName}</p>
                          <p className="text-[10px] text-emerald-700 font-semibold truncate">
                            {memberObj ? getMemberDisplayRole(memberObj) : (assignment.required_role || 'Crew')}
                          </p>
                        </div>
                      </div>
                      <Check className="w-4 h-4 text-emerald-600 shrink-0 stroke-[2.5]" />
                    </div>
                  </div>
                )}

                {/* 3. GROUPED MEMBERS (IN-HOUSE & FREELANCERS) */}
                {(() => {
                  const q = searchQuery.trim().toLowerCase();
                  const filterMem = (m: any) => {
                    const cleanMName = m.name ? m.name.replace(/\.\.\./g, '').trim() : '';
                    if (!q) return true;
                    return (
                      cleanMName.toLowerCase().includes(q) ||
                      getMemberDisplayRole(m).toLowerCase().includes(q) ||
                      (m.primary_role && m.primary_role.toLowerCase().includes(q))
                    );
                  };

                  const inHouseFiltered = groupedInHouse.filter(filterMem);
                  const freelancersFiltered = groupedFreelancers.filter(filterMem);
                  const partnersFiltered = groupedVendors.filter(filterMem);

                  if (inHouseFiltered.length === 0 && freelancersFiltered.length === 0 && partnersFiltered.length === 0) {
                    return (
                      <div className="p-3 text-center text-xs text-slate-400 font-medium">
                        No matching team members found.
                      </div>
                    );
                  }

                  const renderMemberRow = (m: any) => {
                    const isSelected = Boolean(
                      (assignment.assigned_member_id && m.id === assignment.assigned_member_id) ||
                      (memberObj?.id && m.id === memberObj.id) ||
                      (cleanName && m.name && cleanName.toLowerCase() === m.name.toLowerCase().trim())
                    );
                    const cleanMName = m.name ? m.name.replace(/\.\.\./g, '').trim() : '';
                    const isRoleMatch = (m.primary_role || '').toLowerCase() === (role || '').toLowerCase();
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
                            setConfirmModalData({
                              memberId: m.id,
                              memberName: cleanMName,
                              existingRole: alreadyAssignedRole || 'Crew',
                              newRole: role || 'Crew',
                            });
                            return;
                          }
                          handleClose();
                          onAssignMember(assignment.id, m.id);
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
                            <img
                              src={m.avatar_url}
                              alt={cleanMName}
                              className={`w-6 h-6 rounded-full object-cover shrink-0 border border-white ${
                                isSelected ? 'ring-2 ring-emerald-500' : 'ring-1 ring-slate-200'
                              }`}
                            />
                          ) : (
                            <div className={`w-6 h-6 rounded-full text-white font-black text-[9px] flex items-center justify-center shrink-0 border border-white ${
                              isSelected ? 'bg-emerald-600 ring-2 ring-emerald-500' : 'bg-gradient-to-br from-indigo-500 to-purple-600'
                            }`}>
                              {getMemberInitials(cleanMName)}
                            </div>
                          )}
                          <div className="text-left leading-tight min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`block font-black text-xs truncate ${
                                  isSelected ? 'text-emerald-900' : 'text-slate-900'
                                }`}
                              >
                                {cleanMName}
                              </span>
                              {isOwner && (
                                <span className="text-[8.5px] font-black bg-amber-100 text-amber-900 border border-amber-300 px-1 py-0.2 rounded shrink-0">
                                  👑 Owner
                                </span>
                              )}
                              {isAlreadyAssignedElsewhere && (
                                <span className="px-1.5 py-0.5 rounded text-[8.5px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300">
                                  ⚠️ Assigned ({getRoleAbbr(alreadyAssignedRole, crewRoles)})
                                </span>
                              )}
                            </div>
                            <span
                              className={`text-[9.5px] font-semibold ${
                                isSelected
                                  ? 'text-emerald-700'
                                  : isOwner
                                  ? 'text-amber-800 font-bold'
                                  : isRoleMatch
                                  ? 'text-indigo-600 font-bold'
                                  : 'text-slate-400'
                              }`}
                            >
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
                      {/* 1. IN-HOUSE TEAM MEMBERS SECTION */}
                      {inHouseFiltered.length > 0 && (
                        <div className="space-y-1">
                          <div className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-amber-900 bg-amber-100/80 rounded-md flex items-center justify-between border border-amber-200/80">
                            <span>In-house Team Members</span>
                            <span className="text-[8px] bg-amber-200 text-amber-950 px-1 rounded-full font-black">
                              {inHouseFiltered.length}
                            </span>
                          </div>
                          {inHouseFiltered.map(renderMemberRow)}
                        </div>
                      )}

                      {/* 2. FREELANCERS SECTION */}
                      {freelancersFiltered.length > 0 && (
                        <div className="space-y-1 pt-1">
                          <div className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-stone-700 bg-stone-100/90 rounded-md flex items-center justify-between border border-stone-200">
                            <span>Freelancers</span>
                            <span className="text-[8px] bg-stone-200 text-stone-900 px-1 rounded-full font-black">
                              {freelancersFiltered.length}
                            </span>
                          </div>
                          {freelancersFiltered.map(renderMemberRow)}
                        </div>
                      )}

                      {/* 3. PARTNERS SECTION */}
                      {partnersFiltered.length > 0 && (
                        <div className="space-y-1 pt-1">
                          <div className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-indigo-900 bg-indigo-50/90 rounded-md flex items-center justify-between border border-indigo-200/80">
                            <span>Partners</span>
                            <span className="text-[8px] bg-indigo-100 text-indigo-900 px-1 rounded-full font-black">
                              {partnersFiltered.length}
                            </span>
                          </div>
                          {partnersFiltered.map(renderMemberRow)}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </motion.div>
          </AnimatePresence>

          {/* DUPLICATE / MULTI-SLOT ASSIGNMENT CONFIRMATION MODAL */}
          {confirmModalData && (
            <div className="fixed inset-0 z-[100000] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150" onClick={(e) => e.stopPropagation()}>
              <div className="bg-white rounded-2xl p-5 max-w-sm w-full shadow-2xl border border-slate-200 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                    <AlertCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900">Multi-Slot Assignment</h3>
                    <p className="text-xs text-slate-600 mt-1">
                      <span className="font-bold text-slate-900">{confirmModalData.memberName}</span> is already assigned as <span className="font-bold text-amber-800">&quot;{confirmModalData.existingRole}&quot;</span> in this event.
                    </p>
                    <p className="text-xs text-slate-600 mt-1">
                      Assign them to <span className="font-bold text-indigo-700">&quot;{confirmModalData.newRole}&quot;</span> as well? (Both slots will remain assigned).
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setConfirmModalData(null)}
                    className="px-3.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const mId = confirmModalData.memberId;
                      setConfirmModalData(null);
                      handleClose();
                      onAssignMember(assignment.id, mId);
                    }}
                    className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-600/20 transition cursor-pointer"
                  >
                    Assign to this slot too
                  </button>
                </div>
              </div>
            </div>
          )}
        </>,
        document.body
      )}
    </div>
  );
}
