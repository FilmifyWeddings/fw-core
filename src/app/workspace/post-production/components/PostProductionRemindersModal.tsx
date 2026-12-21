'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, X, CheckCircle2, Clock, Calendar, Check } from 'lucide-react';

export interface PostProductionReminderItem {
  projectId: string;
  clientName: string;
  deliverableId: string;
  deliverableTitle: string;
  commentId: string;
  text: string;
  reminderAt: string;
  reminderFor?: string;
  isDone: boolean;
}

interface PostProductionRemindersModalProps {
  isOpen: boolean;
  onClose: () => void;
  reminders: PostProductionReminderItem[];
  onMarkDone: (item: PostProductionReminderItem) => void;
  onSelectReminder?: (item: PostProductionReminderItem) => void;
}

export default function PostProductionRemindersModal({
  isOpen,
  onClose,
  reminders,
  onMarkDone,
  onSelectReminder,
}: PostProductionRemindersModalProps) {
  const [tab, setTab] = useState<'due' | 'upcoming'>('due');

  const nowTs = Date.now();
  const sortReminders = (list: PostProductionReminderItem[], newestFirst: boolean) =>
    [...list].sort((a, b) => {
      if (a.isDone !== b.isDone) return a.isDone ? 1 : -1;
      const diff = new Date(a.reminderAt).getTime() - new Date(b.reminderAt).getTime();
      return newestFirst ? -diff : diff;
    });

  const dueReminders = sortReminders(
    reminders.filter((r) => new Date(r.reminderAt).getTime() <= nowTs),
    true
  );
  const upcomingReminders = sortReminders(
    reminders.filter((r) => new Date(r.reminderAt).getTime() > nowTs),
    false
  );
  const duePendingCount = dueReminders.filter((r) => !r.isDone).length;
  const upcomingPendingCount = upcomingReminders.filter((r) => !r.isDone).length;

  const activeList = tab === 'due' ? dueReminders : upcomingReminders;

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.15 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-[#FFFDF9] dark:bg-[#1A1816] rounded-3xl border border-[#EAE5DA] dark:border-stone-800 shadow-2xl max-w-lg w-full overflow-hidden text-slate-900 dark:text-stone-100"
          >
            {/* Header */}
            <div className="px-5 py-4 bg-gradient-to-r from-amber-50 to-[#FFFDF9] dark:from-stone-900 dark:to-[#1A1816] border-b border-[#EAE5DA] dark:border-stone-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 flex items-center justify-center">
                  <Bell className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-black uppercase tracking-wide text-amber-950 dark:text-stone-100">
                    Reminders
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-stone-400 font-medium">
                    Due &amp; upcoming deliverable reminders
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tabs: Due / Past vs Upcoming Reminders */}
            <div className="px-5 pt-3.5">
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F4EFE6] dark:bg-stone-900 rounded-xl border border-[#E2D9CC] dark:border-stone-800">
                <button
                  type="button"
                  onClick={() => setTab('due')}
                  className={`py-1.5 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    tab === 'due'
                      ? 'bg-white dark:bg-stone-800 text-rose-700 dark:text-rose-300 shadow-xs'
                      : 'text-slate-600 dark:text-stone-400'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Reminders ({duePendingCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('upcoming')}
                  className={`py-1.5 px-3 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    tab === 'upcoming'
                      ? 'bg-white dark:bg-stone-800 text-amber-900 dark:text-amber-300 shadow-xs'
                      : 'text-slate-600 dark:text-stone-400'
                  }`}
                >
                  <Calendar className="w-3.5 h-3.5" />
                  <span>Upcoming ({upcomingPendingCount})</span>
                </button>
              </div>
            </div>

            {/* Reminder List */}
            <div className="p-5 max-h-[55vh] overflow-y-auto space-y-2.5">
              {activeList.length === 0 ? (
                <div className="py-10 text-center rounded-2xl border border-dashed border-amber-200 dark:border-stone-800 bg-white/60 dark:bg-stone-900/30 space-y-1.5">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                  <p className="text-xs font-bold text-slate-700 dark:text-stone-300">
                    {tab === 'due' ? 'No due reminders right now' : 'No upcoming reminders scheduled'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Schedule a reminder inside any deliverable&apos;s Notes &amp; Comments drawer.
                  </p>
                </div>
              ) : (
                activeList.map((item) => (
                  <div
                    key={`${item.projectId}_${item.deliverableId}_${item.commentId}`}
                    onClick={() => onSelectReminder?.(item)}
                    className={`p-3.5 rounded-2xl border flex items-start justify-between gap-3 transition cursor-pointer hover:shadow-sm ${
                      item.isDone
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-800/80 hover:border-emerald-400'
                        : tab === 'due'
                        ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-900/60 hover:border-rose-400'
                        : 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/60 hover:border-amber-400'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onMarkDone(item);
                        }}
                        title={item.isDone ? 'Completed — click to reopen' : 'Mark as done'}
                        className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition cursor-pointer ${
                          item.isDone
                            ? 'bg-emerald-500 border-emerald-600 text-white shadow-2xs'
                            : 'bg-white dark:bg-stone-800 border-slate-300 dark:border-stone-600 text-transparent hover:border-emerald-500 hover:text-emerald-500'
                        }`}
                      >
                        <Check className="w-3 h-3 stroke-[3]" />
                      </button>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-black text-slate-900 dark:text-stone-100">
                            {item.clientName}
                          </span>
                          <span className="text-[10px] font-bold text-slate-400">•</span>
                          <span className={`text-[11px] font-bold truncate ${
                            item.isDone ? 'text-emerald-800 dark:text-emerald-300' : 'text-amber-800 dark:text-amber-300'
                          }`}>
                            {item.deliverableTitle}
                          </span>
                          {item.isDone && (
                            <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 border border-emerald-300/70 dark:border-emerald-700 text-[9px] font-black uppercase tracking-wider shrink-0">
                              Done
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-700 dark:text-stone-300 leading-relaxed whitespace-pre-wrap">
                          {item.text}
                        </p>
                        <div className="flex items-center gap-2 flex-wrap text-[10px] font-bold text-slate-500 dark:text-stone-400 pt-0.5">
                          <span className="inline-flex items-center gap-1">
                            <Clock className={`w-3 h-3 ${item.isDone ? 'text-emerald-600' : 'text-amber-600'}`} />
                            {new Date(item.reminderAt).toLocaleString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                              hour12: true,
                            })}
                          </span>
                          {item.reminderFor && (
                            <span className="px-1.5 py-0.5 rounded bg-white dark:bg-stone-800 border border-amber-200 dark:border-stone-700 text-amber-900 dark:text-amber-300">
                              For: {item.reminderFor}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onMarkDone(item);
                      }}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs transition ${
                        item.isDone
                          ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700 hover:bg-emerald-200/70'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                      <span>{item.isDone ? 'Completed' : 'Done'}</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
