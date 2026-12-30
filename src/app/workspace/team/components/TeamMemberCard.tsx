'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  Eye,
  Pencil,
  Trash2,
  Receipt,
  MoreVertical,
  EyeOff,
  UserCheck,
  Users,
  Users2,
  FileText,
  Film,
  IndianRupee,
  ShieldCheck,
  Briefcase,
  Phone,
  Mail,
} from 'lucide-react';

export interface TeamMemberCardProps {
  member: any;
  agreed?: number;
  paid?: number;
  balance?: number;
  overduePastCount?: number;
  overduePastDue?: number;
  handleOpenDetails: (member: any) => void;
  handleEditMember: (member: any) => void;
  handleDeleteMember: (memberId: string) => void;
  handleOpenVendorDeliverables?: (member: any) => void;
  isHidden?: boolean;
  handleToggleHideMember?: (member: any) => void;
}

export default function TeamMemberCard({
  member,
  agreed,
  paid,
  overduePastCount = 0,
  overduePastDue = 0,
  handleOpenDetails,
  handleEditMember,
  handleDeleteMember,
  handleOpenVendorDeliverables,
  isHidden = false,
  handleToggleHideMember,
}: TeamMemberCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [menuOpen]);

  const isFreelancer =
    member.type === 'freelancer' ||
    member.primary_type === 'FREELANCER' ||
    member.member_types?.includes('FREELANCER');
  const isPartner =
    member.type === 'partner' ||
    member.primary_type === 'PARTNER' ||
    member.member_types?.includes('PARTNER');
  const typeLabel = isPartner ? 'Partner' : isFreelancer ? 'Freelancer' : 'In-House';

  const memberAssignments = (member.assignments && member.assignments.length > 0)
    ? member.assignments
    : (member.payouts && member.payouts.length > 0)
    ? member.payouts
    : (Array.isArray(member.events) && member.events.length > 0)
    ? member.events
    : [];

  const isInHouse =
    member.primary_type === 'IN_HOUSE' ||
    member.member_types?.includes('IN_HOUSE') ||
    member.type === 'in-house' ||
    member.payout_frequency === 'monthly';

  const perShootAgreedTotal = (memberAssignments || []).reduce((sum: number, item: any) => {
    const rawAmt = Number(item.agreed_amount) || 0;
    const isSalaryRate =
      isInHouse &&
      (rawAmt === Number(member.default_daily_rate) || rawAmt === Number(member.monthly_salary)) &&
      (Number(item.paid_amount ?? item.advance_amount) || 0) === 0;
    return sum + (isSalaryRate ? 0 : rawAmt);
  }, 0);

  const perShootPaidTotal = (memberAssignments || []).reduce((sum: number, item: any) => {
    return sum + (Number(item.paid_amount ?? item.advance_amount) || 0);
  }, 0);

  const displayAmount =
    agreed !== undefined && agreed !== null
      ? Number(agreed)
      : member.commercial_agreed !== undefined
      ? Number(member.commercial_agreed) || 0
      : perShootAgreedTotal;

  const displayPaid =
    paid !== undefined && paid !== null
      ? Number(paid)
      : member.commercial_paid !== undefined
      ? Number(member.commercial_paid) || 0
      : perShootPaidTotal;

  const displayDue = Math.max(0, displayAmount - displayPaid);
  const paidPct = displayAmount > 0 ? Math.min(100, Math.round((displayPaid / displayAmount) * 100)) : displayPaid > 0 ? 100 : 0;

  const rolesList: string[] =
    member.roles && member.roles.length > 0 ? member.roles : member.primary_role ? [member.primary_role] : [];

  const crmAccess = member.crm_access || member.permissions?.leads_access || member.permissions?.crm_access;
  const teamAccess = member.team_access || member.permissions?.team_manager_access || member.permissions?.team_access;
  const quotationsAccess = member.quotations_access || member.permissions?.quotations_access;
  const postProductionAccess = member.post_production_access || member.permissions?.post_production_access;
  const clientsAccess = member.clients_access || member.permissions?.clients_access;
  const financeAccess = member.finance_access || member.permissions?.finance_access;
  const isAdmin =
    member.is_admin === true ||
    member.role === 'admin' ||
    member.role === 'owner' ||
    member.primary_type === 'ADMIN' ||
    member.permissions?.is_admin === true;

  const isGranted = (val: any) => {
    if (!val) return false;
    const s = String(val).trim().toLowerCase();
    return !['none', 'hidden', 'false', '0', 'undefined', 'null', '', 'assigned_only_view', 'assigned_only'].includes(s);
  };

  const accessBadges = [
    isAdmin && { key: 'admin', label: 'Admin / Full Access', icon: ShieldCheck, cls: 'bg-indigo-50 text-indigo-600 border-indigo-200/70' },
    isGranted(crmAccess) && { key: 'crm', label: `Leads & CRM (${crmAccess})`, icon: UserCheck, cls: 'bg-sky-50 text-sky-600 border-sky-200/70' },
    isGranted(teamAccess) && { key: 'team', label: `Team & Events (${teamAccess})`, icon: Users, cls: 'bg-violet-50 text-violet-600 border-violet-200/70' },
    isGranted(quotationsAccess) && { key: 'quotes', label: `Quotations (${quotationsAccess})`, icon: FileText, cls: 'bg-amber-50 text-amber-700 border-amber-200/70' },
    isGranted(postProductionAccess) && { key: 'post', label: `Post-Production (${postProductionAccess})`, icon: Film, cls: 'bg-rose-50 text-rose-600 border-rose-200/70' },
    isGranted(clientsAccess) && { key: 'clients', label: `Clients Directory (${clientsAccess})`, icon: Users2, cls: 'bg-teal-50 text-teal-700 border-teal-200/70' },
    isGranted(financeAccess) && { key: 'finance', label: `Finance (${financeAccess})`, icon: IndianRupee, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200/70' },
  ].filter(Boolean) as Array<{ key: string; label: string; icon: any; cls: string }>;

  return (
    <div
      onClick={() => handleOpenDetails(member)}
      className="relative bg-white border border-slate-200/80 rounded-2xl p-3.5 hover:border-amber-300/80 transition-all cursor-pointer shadow-2xs space-y-3"
    >
      {/* Top Row: Avatar + Name/Role + Icon Actions */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-11 h-11 rounded-2xl shrink-0 overflow-hidden bg-amber-50 text-amber-700 font-bold flex items-center justify-center text-xs border border-amber-200/70">
            {member.avatar_url ? (
              <img src={member.avatar_url} alt={member.name} className="w-full h-full object-cover" />
            ) : (
              <span>{member.name?.slice(0, 2).toUpperCase()}</span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h4 className="font-bold text-sm text-slate-900 truncate leading-tight">
                {member.name}
              </h4>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[9px] font-bold border ${
                  isPartner
                    ? 'bg-violet-50 text-violet-700 border-violet-200/70'
                    : isFreelancer
                    ? 'bg-amber-50 text-amber-700 border-amber-200/70'
                    : 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
                }`}
              >
                {typeLabel}
              </span>
              {overduePastCount > 0 && (
                <span
                  title={`${overduePastCount} past shoot${overduePastCount > 1 ? 's' : ''} unpaid • ₹${overduePastDue.toLocaleString('en-IN')} due`}
                  className="px-1.5 py-0.5 rounded-md text-[9px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200/80 whitespace-nowrap"
                >
                  Pending
                </span>
              )}
            </div>
            <p className="text-[11px] font-medium text-slate-500 truncate mt-0.5">
              {rolesList.join(' • ') || 'Crew Member'}
            </p>
            <div className="flex items-center gap-2.5 text-[10px] text-slate-400 mt-0.5 truncate">
              {(member.phone || member.phone_number) && (
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-2.5 h-2.5 shrink-0" />
                  <span>{member.phone || member.phone_number}</span>
                </span>
              )}
              {member.email && (
                <span className="inline-flex items-center gap-1 truncate">
                  <Mail className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">{member.email}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Top-Right Minimal Icon Actions */}
        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            title="Invoices & Payout Slips"
            onClick={() => handleOpenDetails(member)}
            className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 border border-transparent hover:border-emerald-200 transition-colors cursor-pointer"
          >
            <Receipt className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="View Ledger & Details"
            onClick={() => handleOpenDetails(member)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Edit Member"
            onClick={() => handleEditMember(member)}
            className="p-1.5 rounded-lg text-slate-400 hover:text-amber-700 hover:bg-amber-50 transition-colors cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              title="More Options"
              onClick={() => setMenuOpen((o) => !o)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>
            {menuOpen && (
              <div className="absolute right-0 mt-1 w-40 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    handleOpenDetails(member);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 flex items-center gap-2 cursor-pointer"
                >
                  <Receipt className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Invoices &amp; Slips</span>
                </button>
                {handleToggleHideMember && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      handleToggleHideMember(member);
                    }}
                    className="w-full px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-amber-50 hover:text-amber-800 flex items-center gap-2 cursor-pointer"
                  >
                    {isHidden ? <Eye className="w-3.5 h-3.5 text-emerald-600" /> : <EyeOff className="w-3.5 h-3.5 text-amber-600" />}
                    <span>{isHidden ? 'Unhide' : 'Hide'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    handleDeleteMember(member.id);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Reference-Style 3-Column Metric Box (Amount / Paid / Due) + Progress Bar */}
      <div className="bg-slate-50/80 rounded-xl p-2.5 border border-slate-100 space-y-2">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div>
            <span className="text-[10px] font-medium text-slate-400 block">Amount</span>
            <span className="text-xs font-bold text-slate-900 font-mono">₹{displayAmount.toLocaleString('en-IN')}</span>
          </div>
          <div>
            <span className="text-[10px] font-medium text-slate-400 block">Paid</span>
            <span className="text-xs font-bold text-emerald-600 font-mono">₹{displayPaid.toLocaleString('en-IN')}</span>
          </div>
          <div>
            <span className="text-[10px] font-medium text-slate-400 block">Due</span>
            <span className={`text-xs font-bold font-mono ${displayDue > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
              ₹{displayDue.toLocaleString('en-IN')}
            </span>
          </div>
        </div>
        <div className="h-1 w-full rounded-full bg-slate-200/70 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${displayDue === 0 && displayAmount > 0 ? 'bg-emerald-500' : 'bg-amber-500'}`}
            style={{ width: `${paidPct}%` }}
          />
        </div>
      </div>

      {/* Bottom Icon-Only Portal Access Strip */}
      {accessBadges.length > 0 && (
        <div className="flex items-center justify-between pt-0.5">
          <span className="text-[10px] font-medium text-slate-400">Portal Access</span>
          <div className="flex items-center gap-1 flex-wrap">
            {accessBadges.map((b) => {
              const IconComp = b.icon;
              return (
                <span
                  key={b.key}
                  title={b.label}
                  className={`w-6 h-6 rounded-md border flex items-center justify-center ${b.cls}`}
                >
                  <IconComp className="w-3 h-3" />
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
