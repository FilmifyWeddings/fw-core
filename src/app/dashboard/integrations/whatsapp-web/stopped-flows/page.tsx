'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Ban, Search, RefreshCw, Play, ShieldCheck, CheckCircle2,
  Filter, Phone, Layers, Clock, AlertTriangle, Loader2
} from 'lucide-react';
import { useBhamstra } from '@/lib/context/BhamstraContext';

interface StoppedFlowItem {
  leadId: string;
  name: string;
  phone: string;
  workflowId: string;
  workflowName: string;
  stoppedAt: string | null;
  source: 'lead_flag' | 'workflow_log';
}

interface WorkflowOption {
  id: string;
  workflow_name: string;
  status: string;
}

export default function StoppedFlowsPage() {
  const { workspaceId, userId } = useBhamstra();
  const activeWs = workspaceId || userId || '';

  const [items, setItems] = useState<StoppedFlowItem[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowOption[]>([]);
  const [summary, setSummary] = useState({
    totalStoppedEntries: 0,
    uniqueStoppedContacts: 0,
    workflowsAffected: 0,
  });
  const [loading, setLoading] = useState(true);
  const [selectedWorkflow, setSelectedWorkflow] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [resumingKey, setResumingKey] = useState<string | null>(null);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    key: string;
    blocked: boolean;
    reason: string;
    otherWorkflows: Array<{ workflowId: string; workflowName: string; blocked: boolean }>;
  } | null>(null);

  const fetchStoppedFlows = useCallback(async () => {
    if (!activeWs) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        workspace_id: activeWs,
        ...(selectedWorkflow !== 'all' ? { workflow_id: selectedWorkflow } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const res = await fetch(`/api/workflows/stopped?${qs.toString()}`);
      const json = await res.json();
      if (json.success) {
        setItems(json.items || []);
        setWorkflows(json.workflows || []);
        setSummary(json.summary || { totalStoppedEntries: 0, uniqueStoppedContacts: 0, workflowsAffected: 0 });
      }
    } catch (err) {
      console.error('[StoppedFlowsPage] fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, [activeWs, selectedWorkflow, search]);

  useEffect(() => {
    const t = setTimeout(() => {
      fetchStoppedFlows();
    }, 150);
    return () => clearTimeout(t);
  }, [fetchStoppedFlows]);

  const handleResume = async (item: StoppedFlowItem) => {
    if (item.workflowId === 'ALL') {
      alert('This contact was globally stopped across all workflows. Open their timeline from Leads to resume individual flows.');
      return;
    }
    if (!window.confirm(`Resume "${item.workflowName}" for ${item.name}?`)) return;
    const key = `${item.leadId}::${item.workflowId}`;
    setResumingKey(key);
    try {
      const res = await fetch('/api/workflows/resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: item.leadId,
          workflowId: item.workflowId,
          workspaceId: activeWs,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error || 'Failed to resume workflow');
      alert(`✅ ${json.message || 'Workflow resumed.'}`);
      fetchStoppedFlows();
    } catch (err: any) {
      alert(`Error: ${err.message}`);
    } finally {
      setResumingKey(null);
    }
  };

  const handleDryRunTest = async (item: StoppedFlowItem) => {
    const key = `${item.leadId}::${item.workflowId}`;
    setTestingKey(key);
    try {
      const res = await fetch('/api/workflows/test-stop-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: item.leadId,
          workflowId: item.workflowId,
          workspaceId: activeWs,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setTestResult({
          key,
          blocked: json.blocked,
          reason: json.reason,
          otherWorkflows: json.otherWorkflows || [],
        });
      }
    } catch (err) {
      console.error('[Test Stop Guard error]:', err);
    } finally {
      setTestingKey(null);
    }
  };

  const formatIST = (iso?: string | null) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      });
    } catch {
      return '—';
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-zinc-900 dark:text-white flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <Ban className="w-4 h-4" />
            </span>
            <span>Stopped Flows & Per-Workflow Opt-Outs</span>
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
            Contacts stopped for a specific workflow will NEVER receive messages from that workflow, while their other active workflows keep running normally.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchStoppedFlows}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-xs font-bold text-zinc-700 dark:text-zinc-200 cursor-pointer shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Stopped Contacts</div>
            <div className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-0.5">{summary.uniqueStoppedContacts}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-500 flex items-center justify-center">
            <Ban className="w-5 h-5" />
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Stopped Flow Rules</div>
            <div className="text-2xl font-black text-zinc-900 dark:text-white mt-0.5">{summary.totalStoppedEntries}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-500 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">Workflows Filtered</div>
            <div className="text-2xl font-black text-zinc-900 dark:text-white mt-0.5">{summary.workflowsAffected}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
            <Layers className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-col sm:flex-row gap-3 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-3.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by contact name, phone number, or workflow name..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-900 dark:text-white focus:outline-none focus:border-rose-500"
          />
        </div>
        <div className="flex items-center gap-2 sm:w-72">
          <Filter className="w-4 h-4 text-zinc-400 shrink-0" />
          <select
            value={selectedWorkflow}
            onChange={(e) => setSelectedWorkflow(e.target.value)}
            className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-bold text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-rose-500 cursor-pointer"
          >
            <option value="all">All Workflows ({workflows.length})</option>
            {workflows.map((wf) => (
              <option key={wf.id} value={wf.id}>
                {wf.workflow_name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Dry-run Verification Result Banner */}
      {testResult && (
        <div className={`rounded-2xl border p-4 space-y-2 ${
          testResult.blocked
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
            : 'bg-rose-500/10 border-rose-500/30 text-rose-900 dark:text-rose-200'
        }`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-black">
              {testResult.blocked ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>
                {testResult.blocked
                  ? `VERIFIED BLOCKED: ${testResult.reason}`
                  : `WARNING — NOT BLOCKED: ${testResult.reason}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setTestResult(null)}
              className="text-[11px] font-bold underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          {testResult.otherWorkflows.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              <span className="text-[11px] font-bold opacity-80">Other workflows for this contact:</span>
              {testResult.otherWorkflows.map((ow) => (
                <span
                  key={ow.workflowId}
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    ow.blocked
                      ? 'bg-rose-500/15 border-rose-500/30 text-rose-700 dark:text-rose-300'
                      : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {ow.workflowName}: {ow.blocked ? '⛔ Stopped' : '✅ Active (Will Send)'}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Stopped Contacts Table */}
      <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-zinc-500">
            <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
            <span className="text-xs font-bold">Loading stopped workflows...</span>
          </div>
        ) : items.length === 0 ? (
          <div className="py-16 text-center space-y-2 px-4">
            <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-zinc-400 flex items-center justify-center mx-auto">
              <Ban className="w-6 h-6" />
            </div>
            <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">No Stopped Workflows Found</p>
            <p className="text-xs text-zinc-500 max-w-md mx-auto">
              When you stop a follow-up or workflow for any lead/contact, they will appear here with the exact workflow name and a 1-click Resume or Test Guard button.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-zinc-50 dark:bg-zinc-950/60 border-b border-zinc-200 dark:border-zinc-800 text-[10px] font-black uppercase tracking-wider text-zinc-500">
                  <th className="py-3 px-4">Contact / Lead</th>
                  <th className="py-3 px-4">Stopped For Workflow</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Stopped At</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80 text-xs">
                {items.map((item) => {
                  const rowKey = `${item.leadId}::${item.workflowId}`;
                  return (
                    <tr key={rowKey} className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-bold text-zinc-900 dark:text-white">{item.name}</div>
                        <div className="text-[11px] text-zinc-500 flex items-center gap-1 mt-0.5 font-mono">
                          <Phone className="w-3 h-3" />
                          <span>{item.phone || '—'}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 font-bold text-zinc-800 dark:text-zinc-200 text-[11px]">
                          <Layers className="w-3 h-3 text-amber-500" />
                          <span>{item.workflowName}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-[10px] font-black uppercase tracking-wide">
                          <Ban className="w-3 h-3" />
                          <span>Stopped Flow</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[11px] text-zinc-500 font-medium whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>{formatIST(item.stoppedAt)}</span>
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            onClick={() => handleDryRunTest(item)}
                            disabled={testingKey === rowKey}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-700 dark:text-blue-300 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                            title="Dry-run test: verify this workflow is 100% blocked without sending any message"
                          >
                            {testingKey === rowKey ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <ShieldCheck className="w-3 h-3" />
                            )}
                            <span>Test Guard</span>
                          </button>
                          {item.workflowId !== 'ALL' && (
                            <button
                              type="button"
                              onClick={() => handleResume(item)}
                              disabled={resumingKey === rowKey}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              {resumingKey === rowKey ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Play className="w-3 h-3" />
                              )}
                              <span>Resume</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
