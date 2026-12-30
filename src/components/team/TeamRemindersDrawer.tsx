'use client';

import React, { useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bell,
  X,
  Calendar,
  MapPin,
  CheckCircle2,
  CreditCard,
  Search,
  User,
} from 'lucide-react';

export interface TeamOverdueReminderItem {
  id: string;
  member_id?: string;
  member_name?: string;
  title?: string;
  client_name?: string;
  event_name?: string;
  role?: string;
  venue?: string;
  date?: string;
  agreed_amount?: number;
  paid_amount?: number;
  balance_amount?: number;
  source?: string;
}

interface TeamRemindersDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  onCountChange?: (count: number) => void;
  onNavigateToMember?: (recipientIdOrName: string, item?: TeamOverdueReminderItem) => void;
  records?: TeamOverdueReminderItem[];
  members?: Array<{ id: string; name: string; primary_role?: string }>;
}

const SHORT_MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

function getTodayLocalIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseShootDateBox(dateStr?: string): { day: string; mon: string; full: string } {
  if (!dateStr) return { day: '--', mon: 'DATE', full: 'Date TBD' };
  const clean = String(dateStr).split('T')[0];
  const parts = clean.split('-');
  if (parts.length === 3) {
    const y = parts[0];
    const mIdx = parseInt(parts[1], 10) - 1;
    const d = parts[2].padStart(2, '0');
    if (mIdx >= 0 && mIdx < 12) {
      return {
        day: d,
        mon: SHORT_MONTHS[mIdx],
        full: `${d}-${parts[1].padStart(2, '0')}-${y}`,
      };
    }
  }
  return { day: '--', mon: 'DATE', full: clean };
}

export default function TeamRemindersDrawer({
  isOpen,
  onClose,
  onCountChange,
  onNavigateToMember,
  records = [],
  members = [],
}: TeamRemindersDrawerProps) {
  const [search, setSearch] = React.useState('');

  // Strictly ONLY completed Team & Partners shoots/assignments where payment is STILL DUE (date <= today && due > 0)
  const overdueItems = useMemo(() => {
    const todayIso = getTodayLocalIso();
    const memberMap = new Map(members.map((m) => [m.id, m]));

    return (records || [])
      .filter((r) => {
        const agreed = Number(r.agreed_amount) || 0;
        const paid = Number(r.paid_amount) || 0;
        const due = Math.max(0, Number(r.balance_amount ?? agreed - paid));
        if (due <= 0) return false;
        const dStr = String(r.date || '').split('T')[0];
        if (!dStr || !/^\d{4}-\d{2}-\d{2}$/.test(dStr)) return false;
        // Shoot done (today or past), payment pending!
        return dStr <= todayIso;
      })
      .map((r) => {
        const mem = r.member_id ? memberMap.get(r.member_id) : undefined;
        const agreed = Number(r.agreed_amount) || 0;
        const paid = Number(r.paid_amount) || 0;
        const due = Math.max(0, Number(r.balance_amount ?? agreed - paid));
        const rawTitle = String(r.title || r.event_name || 'Shoot Assignment');
        const parts = rawTitle.split('•').map((s) => s.trim());
        const eventPart = r.event_name || parts[0] || 'Shoot';
        const clientPart = r.client_name || parts[1] || '';

        return {
          ...r,
          memberName: r.member_name || mem?.name || 'Crew Member',
          roleText: r.role || mem?.primary_role || '',
          eventPart,
          clientPart,
          agreed,
          paid,
          due,
        };
      })
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  }, [records, members]);

  useEffect(() => {
    onCountChange?.(overdueItems.length);
  }, [overdueItems.length, onCountChange]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return overdueItems;
    return overdueItems.filter(
      (it) =>
        it.memberName.toLowerCase().includes(q) ||
        it.eventPart.toLowerCase().includes(q) ||
        it.clientPart.toLowerCase().includes(q) ||
        (it.venue || '').toLowerCase().includes(q) ||
        (it.date || '').toLowerCase().includes(q)
    );
  }, [overdueItems, search]);

  const totalPendingDue = useMemo(
    () => overdueItems.reduce((sum, it) => sum + it.due, 0),
    [overdueItems]
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[100040] flex items-center justify-center p-3 sm:p-6 bg-black/60 backdrop-blur-xs"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88vh] bg-[#FAF9F6] rounded-3xl border border-stone-200 shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="p-4 sm:p-5 bg-white border-b border-stone-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-700 border border-amber-200 flex items-center justify-center shrink-0">
                  <Bell className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-stone-900">
                    Payment Due Reminders
                  </h3>
                  <p className="text-[11px] text-stone-500 font-medium">
                    Completed shoots with pending payment • {overdueItems.length} pending (₹
                    {totalPendingDue.toLocaleString('en-IN')})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl text-stone-400 hover:text-stone-800 hover:bg-stone-100 cursor-pointer transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search */}
            {overdueItems.length > 0 && (
              <div className="px-4 sm:px-5 pt-3.5 pb-2 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search crew member, couple, event, venue, or date..."
                    className="w-full h-9 pl-9 pr-3 rounded-xl border border-stone-200 bg-white text-xs font-medium text-stone-800 focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>
            )}

            {/* Cards List */}
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3">
              {filteredItems.length === 0 ? (
                <div className="py-12 text-center bg-white rounded-2xl border border-stone-200/80 space-y-2">
                  <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center mx-auto border border-emerald-200">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-black text-stone-800">All Completed Shoots Paid!</p>
                  <p className="text-xs text-stone-500">
                    No pending payment reminders for past Team &amp; Partners shoots.
                  </p>
                </div>
              ) : (
                filteredItems.map((item) => {
                  const db = parseShootDateBox(item.date);
                  return (
                    <div
                      key={item.id}
                      className="p-3.5 sm:p-4 rounded-2xl bg-white border border-stone-200/90 hover:border-amber-300 shadow-2xs transition space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          {/* Date / Month Box */}
                          <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col items-center justify-center shrink-0">
                            <span className="text-sm font-black text-amber-900 leading-none">
                              {db.day}
                            </span>
                            <span className="text-[9px] font-bold text-amber-700 uppercase tracking-wider mt-0.5">
                              {db.mon}
                            </span>
                          </div>

                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-black text-stone-900 truncate">
                                {item.clientPart || item.eventPart}
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-orange-50 text-orange-700 border border-orange-200">
                                Due
                              </span>
                            </div>

                            <p className="text-xs font-semibold text-amber-700 truncate">
                              {item.eventPart}
                              {item.roleText ? ` • ${item.roleText}` : ''}
                            </p>

                            <div className="flex items-center gap-3 text-[11px] text-stone-500 flex-wrap pt-0.5">
                              <span className="inline-flex items-center gap-1 font-bold text-stone-700">
                                <User className="w-3 h-3 text-amber-600" />
                                {item.memberName}
                              </span>
                              <span className="inline-flex items-center gap-1 font-mono">
                                <Calendar className="w-3 h-3 text-stone-400" />
                                {db.full}
                              </span>
                              {item.venue && (
                                <span className="inline-flex items-center gap-1 truncate max-w-[180px]">
                                  <MapPin className="w-3 h-3 text-stone-400 shrink-0" />
                                  {item.venue}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Amounts Strip */}
                      <div className="grid grid-cols-3 gap-2 p-2.5 rounded-xl bg-stone-50 border border-stone-200/70 text-center">
                        <div>
                          <span className="text-[9px] font-bold uppercase text-stone-400 block">
                            Agreed
                          </span>
                          <span className="text-xs font-black font-mono text-stone-900">
                            ₹{item.agreed.toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div>
                          <span className="text-[9px] font-bold uppercase text-stone-400 block">
                            Paid
                          </span>
                          <span className="text-xs font-black font-mono text-emerald-700">
                            ₹{item.paid.toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div>
                          <span className="text-[9px] font-bold uppercase text-stone-400 block">
                            Due
                          </span>
                          <span className="text-xs font-black font-mono text-orange-700">
                            ₹{item.due.toLocaleString('en-IN')}
                          </span>
                        </div>
                      </div>

                      {/* Action Button */}
                      <button
                        type="button"
                        onClick={() => onNavigateToMember?.(item.member_id || item.memberName, item)}
                        className="w-full py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black inline-flex items-center justify-center gap-1.5 cursor-pointer transition shadow-2xs"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>Pay Now / Mark Paid</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
