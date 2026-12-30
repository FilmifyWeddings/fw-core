'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  ShieldCheck,
  UserCheck,
  Users,
  Users2,
  FileText,
  Film,
  IndianRupee,
  Eye,
  Pencil,
  Trash2,
  Receipt,
  MoreVertical,
  EyeOff,
  Briefcase,
  Phone,
  Mail,
} from 'lucide-react';

interface TeamTableRowProps {
  member: any;
  handleOpenDetails: (member: any) => void;
  handleEditMember: (member: any) => void;
  handleDeleteMember: (memberId: string) => void;
  handleOpenVendorDeliverables?: (member: any) => void;
  fin?: any;
  isHidden?: boolean;
  handleToggleHideMember?: (member: any) => void;
}

function IconTooltip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="relative group/tip inline-flex items-center">
      {children}
      <span className="pointer-events-none opacity-0 group-hover/tip:opacity-100 transition-opacity duration-150 absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-1 rounded-md bg-white text-slate-800 text-[10px] font-bold border border-slate-200 shadow-md z-50">
        {label}
      </span>
    </div>
  );
}

export default function TeamTableRow({
  member,
  handleOpenDetails,
  handleEditMember,
  handleDeleteMember,
  handleOpenVendorDeliverables,
  fin,
  isHidden = false,
  handleToggleHideMember,
}: TeamTableRowProps) {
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

  // Single Source of Truth: strictly match inside drawer summary
  const outerAmount =
    fin?.total_agreed !== undefined && fin?.total_agreed !== null
      ? Number(fin.total_agreed)
      : member.commercial_agreed !== undefined
      ? Number(member.commercial_agreed) || 0
      : perShootAgreedTotal;

  const outerPaid =
    fin?.total_paid !== undefined && fin?.total_paid !== null
      ? Number(fin.total_paid)
      : member.commercial_paid !== undefined
      ? Number(member.commercial_paid) || 0
      : perShootPaidTotal;

  const outerDue = Math.max(0, outerAmount - outerPaid);
  const paidPct = outerAmount > 0 ? Math.min(100, Math.round((outerPaid / outerAmount) * 100)) : outerPaid > 0 ? 100 : 0;

  // Minimal red tag for unpaid shoots before today's date
  const overduePastCount = Number(fin?.overdue_past_count ?? member.overdue_past_count ?? 0);
  const overduePastDue = Number(fin?.overdue_past_due ?? member.overdue_past_due ?? 0);

  const isFreelancer =
    member.primary_type === 'FREELANCER' ||
    member.member_types?.includes('FREELANCER') ||
    member.type === 'freelancer';
  const isPartner =
    member.primary_type === 'PARTNER' ||
    member.member_types?.includes('PARTNER') ||
    member.type === 'partner';
  const memberTypeLabel = isPartner ? 'Partner' : isFreelancer ? 'Freelancer' : 'In-House';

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

  const rolesList: string[] = (member.roles && member.roles.length > 0 ? member.roles : [member.primary_role]).filter(Boolean);

  return (
    <div
      onClick={() => handleOpenDetails(member)}
      className="px-4 py-3.5 sm:px-5 bg-white hover:bg-amber-50/30 transition-colors grid grid-cols-12 gap-3 items-center cursor-pointer"
    >
      {/* 1. Member Profile */}
      <div className="col-span-3 flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 rounded-2xl shrink-0 overflow-hidden bg-amber-50 text-amber-700 font-bold flex items-center justify-center text-xs border border-amber-200/70">
          {member.avatar_url ? (
            <img src={member.avatar_url} alt={member.name} className="w-full h-full object-cover" />
          ) : (
            <span>{member.name?.slice(0, 2).toUpperCase()}</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="font-bold text-xs sm:text-sm text-slate-900 hover:text-amber-700 truncate block transition-colors">
              {member.name}
            </span>
            {overduePastCount > 0 && (
              <span
                title={`${overduePastCount} past shoot${overduePastCount > 1 ? 's' : ''} unpaid • ₹${overduePastDue.toLocaleString('en-IN')} due`}
                className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200/80 whitespace-nowrap shrink-0"
              >
                Pending
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400 truncate mt-0.5">
            {member.phone && (
              <span className="inline-flex items-center gap-1 truncate" title={member.phone}>
                <Phone className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                <span>{member.phone}</span>
              </span>
            )}
            {member.email && (
              <span className="hidden xl:inline-flex items-center gap-1 truncate" title={member.email}>
                <Mail className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                <span className="truncate">{member.email}</span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 2. Type & Roles */}
      <div className="col-span-2 flex flex-wrap items-center gap-1 min-w-0">
        <span
          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
            isPartner
              ? 'bg-violet-50 text-violet-700 border-violet-200/70'
              : isFreelancer
              ? 'bg-amber-50 text-amber-700 border-amber-200/70'
              : 'bg-emerald-50 text-emerald-700 border-emerald-200/70'
          }`}
        >
          {memberTypeLabel}
        </span>
        {rolesList.slice(0, 2).map((r: string, idx: number) => (
          <span key={idx} className="px-1.5 py-0.5 rounded-md text-[10px] bg-slate-50 text-slate-600 border border-slate-200/70 font-medium truncate max-w-[130px]" title={r}>
            {r}
          </span>
        ))}
        {rolesList.length > 2 && (
          <span className="px-1.5 py-0.5 rounded-md text-[10px] bg-slate-50 text-slate-500 border border-slate-200/70 font-semibold" title={rolesList.slice(2).join(', ')}>
            +{rolesList.length - 2}
          </span>
        )}
      </div>

      {/* 3. Commercials: Amount / Paid / Due + Progress Bar */}
      <div className="col-span-3 w-full pr-2">
        <div className="grid grid-cols-3 gap-2 text-xs">
          <div>
            <span className="text-[9px] uppercase font-bold text-slate-400 block">Amount</span>
            <span className="font-bold text-slate-800 font-mono">₹{outerAmount.toLocaleString('en-IN')}</span>
          </div>
          <div>
            <span className="text-[9px] uppercase font-bold text-slate-400 block">Paid</span>
            <span className="font-bold text-emerald-600 font-mono">₹{outerPaid.toLocaleString('en-IN')}</span>
          </div>
          <div>
            <span className="text-[9px] uppercase font-bold text-slate-400 block">Due</span>
            <span className={`font-bold font-mono ${outerDue > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
              ₹{outerDue.toLocaleString('en-IN')}
            </span>
          </div>
        </div>
        <div className="mt-1.5 h-1 w-full rounded-full bg-slate-100 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${outerDue === 0 && outerAmount > 0 ? 'bg-emerald-500' : 'bg-amber-500'}`}
            style={{ width: `${paidPct}%` }}
          />
        </div>
      </div>

      {/* 4. Portal Access (Minimal Icon-Only Badges with Hover Tooltips) */}
      <div className="col-span-2 flex flex-wrap gap-1 items-center">
        {accessBadges.length > 0 ? (
          accessBadges.map((b) => {
            const IconComp = b.icon;
            return (
              <IconTooltip key={b.key} label={b.label}>
                <span className={`w-7 h-7 rounded-lg border flex items-center justify-center ${b.cls}`}>
                  <IconComp className="w-3.5 h-3.5" />
                </span>
              </IconTooltip>
            );
          })
        ) : (
          <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-50 text-slate-400 font-medium border border-slate-200/60">
            No Portal
          </span>
        )}
      </div>

      {/* 5. Minimal Icon-Only Actions with Hover Tooltips */}
      <div className="col-span-2 flex items-center justify-end gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
        <IconTooltip label="Invoices & Payout Slips">
          <button
            type="button"
            aria-label="Invoices & Payout Slips"
            onClick={() => handleOpenDetails(member)}
            className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-emerald-50 text-slate-500 hover:text-emerald-700 hover:border-emerald-200 transition-colors cursor-pointer"
          >
            <Receipt className="w-3.5 h-3.5" />
          </button>
        </IconTooltip>

        <IconTooltip label="View Ledger & Details">
          <button
            type="button"
            aria-label="View Ledger & Details"
            onClick={() => handleOpenDetails(member)}
            className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-amber-50 text-slate-500 hover:text-amber-700 hover:border-amber-200 transition-colors cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
          </button>
        </IconTooltip>

        <IconTooltip label="Edit Member">
          <button
            type="button"
            aria-label="Edit Member"
            onClick={() => handleEditMember(member)}
            className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-amber-50 text-slate-500 hover:text-amber-700 hover:border-amber-200 transition-colors cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
        </IconTooltip>

        <div className="relative" ref={menuRef}>
          <IconTooltip label="More Options">
            <button
              type="button"
              aria-label="More Options"
              onClick={() => setMenuOpen((o) => !o)}
              className="h-8 w-8 flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
            >
              <MoreVertical className="w-3.5 h-3.5" />
            </button>
          </IconTooltip>
          {menuOpen && (
            <div className="absolute right-0 mt-1.5 w-44 bg-white border border-slate-200 rounded-xl shadow-lg py-1 z-50">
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
                  <span>{isHidden ? 'Unhide Member' : 'Hide Member'}</span>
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
                <span>Delete Member</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
