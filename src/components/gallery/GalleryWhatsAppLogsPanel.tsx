'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  MessageCircle, CheckCircle2, Clock, AlertCircle, RefreshCw,
  ShieldCheck, Search, ExternalLink, Sparkles, Phone, Filter
} from 'lucide-react';

interface GalleryWaLogRow {
  id: string;
  gallery_id: string;
  gallery_title: string;
  gallery_slug: string;
  guest_id: string;
  guest_name: string;
  recipient: string;
  status: string;
  matched_count: number;
  error_message: string | null;
  scheduled_for: string | null;
  delivered_at: string | null;
  anti_ban_batch: number | null;
  anti_ban_delay_sec: number | null;
  link: string;
  created_at: string;
}

interface CardSummary {
  gallery_id: string;
  gallery_title: string;
  gallery_slug: string;
  total: number;
  delivered: number;
  queued: number;
  failed: number;
  last_dispatched_at: string;
}

interface GalleryWhatsAppLogsPanelProps {
  workspaceId?: string;
  galleryId?: string;
  title?: string;
  subtitle?: string;
}

export default function GalleryWhatsAppLogsPanel({
  workspaceId,
  galleryId,
  title,
  subtitle,
}: GalleryWhatsAppLogsPanelProps) {
  const [logs, setLogs] = useState<GalleryWaLogRow[]>([]);
  const [cards, setCards] = useState<CardSummary[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    delivered: 0,
    queued: 0,
    failed: 0,
    whatsappConnected: false,
    connectedPhone: null as string | null,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DELIVERED' | 'QUEUED' | 'FAILED'>('ALL');
  const [selectedCardId, setSelectedCardId] = useState<string>('ALL');
  const [search, setSearch] = useState('');

  const fetchLogs = useCallback(async (silent = false) => {
    if (!workspaceId && !galleryId) {
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    else setRefreshing(true);

    try {
      const qs = new URLSearchParams();
      if (galleryId) qs.set('gallery_id', galleryId);
      if (workspaceId) qs.set('workspace_id', workspaceId);
      const res = await fetch(`/api/gallery/whatsapp-logs?${qs.toString()}`);
      const json = await res.json();
      if (json.success) {
        setLogs(json.logs || []);
        setCards(json.cards || []);
        if (json.summary) setSummary(json.summary);
      }
    } catch (_) {
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [workspaceId, galleryId]);

  useEffect(() => {
    fetchLogs(false);
  }, [fetchLogs]);

  const filteredLogs = useMemo(() => {
    return logs.filter((l) => {
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'QUEUED') {
          if (l.status !== 'QUEUED' && l.status !== 'PENDING') return false;
        } else if (l.status !== statusFilter) {
          return false;
        }
      }
      if (!galleryId && selectedCardId !== 'ALL' && l.gallery_id !== selectedCardId) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          (l.guest_name || '').toLowerCase().includes(q) ||
          (l.recipient || '').toLowerCase().includes(q) ||
          (l.gallery_title || '').toLowerCase().includes(q) ||
          (l.error_message || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [logs, statusFilter, selectedCardId, galleryId, search]);

  return (
    <div className="bg-white rounded-3xl border border-[#E7E2D8] shadow-2xs p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <MessageCircle className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-black text-zinc-900">
                {title || (galleryId ? 'WhatsApp Guest Dispatch Logs' : 'Gallery WhatsApp Dispatch & Anti-Ban Logs')}
              </h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                  summary.whatsappConnected
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {summary.whatsappConnected
                  ? `Connected (+${summary.connectedPhone})`
                  : 'WhatsApp Disconnected'}
              </span>
            </div>
            <p className="text-xs text-zinc-500 mt-0.5">
              {subtitle || 'Real-time Anti-Ban queue audit: sent, pending/queued, and exact failure reasons.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => fetchLogs(true)}
          disabled={refreshing}
          className="px-3.5 py-2 rounded-xl bg-[#FAF9F5] hover:bg-zinc-100 border border-[#E7E2D8] text-xs font-bold text-zinc-700 flex items-center gap-1.5 self-start cursor-pointer transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh Logs</span>
        </button>
      </div>

      {/* Anti-Ban Guard Banner */}
      <div className="p-3.5 rounded-2xl bg-emerald-50/60 border border-emerald-200/80 flex items-start gap-3">
        <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
        <div className="text-[11px] text-emerald-900 leading-relaxed">
          <strong className="font-black">Anti-Ban Protection Active:</strong> Bulk guest messages are spaced automatically with randomized{' '}
          <strong>12–26s jitter delays</strong>, <strong>10-message micro-batch cooldowns (+45–75s)</strong>, unique personalized templates, and WhatsApp number existence checks.
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="p-3 rounded-2xl bg-[#FAF9F5] border border-[#E7E2D8]">
          <span className="text-[10px] font-black uppercase text-zinc-400">Total Dispatches</span>
          <div className="text-xl font-black text-zinc-900 mt-0.5">{summary.total}</div>
        </div>
        <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200">
          <span className="text-[10px] font-black uppercase text-emerald-700">Delivered</span>
          <div className="text-xl font-black text-emerald-800 mt-0.5">{summary.delivered}</div>
        </div>
        <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200">
          <span className="text-[10px] font-black uppercase text-amber-700">Anti-Ban Queued</span>
          <div className="text-xl font-black text-amber-800 mt-0.5">{summary.queued}</div>
        </div>
        <div className="p-3 rounded-2xl bg-rose-50/70 border border-rose-200">
          <span className="text-[10px] font-black uppercase text-rose-700">Failed</span>
          <div className="text-xl font-black text-rose-800 mt-0.5">{summary.failed}</div>
        </div>
      </div>

      {/* Card-Wise Breakdown (only when viewing globally across galleries) */}
      {!galleryId && cards.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-black uppercase tracking-wider text-zinc-400">
            Card-Wise Breakdown (Click a card to filter)
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCardId('ALL')}
              className={`px-3 py-2 rounded-xl text-xs font-bold border shrink-0 cursor-pointer transition ${
                selectedCardId === 'ALL'
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-[#FAF9F5] text-zinc-700 border-[#E7E2D8] hover:bg-zinc-100'
              }`}
            >
              All Events ({cards.length})
            </button>
            {cards.map((c) => (
              <button
                key={c.gallery_id}
                type="button"
                onClick={() => setSelectedCardId(c.gallery_id)}
                className={`px-3 py-2 rounded-xl text-xs font-bold border shrink-0 cursor-pointer transition text-left ${
                  selectedCardId === c.gallery_id
                    ? 'bg-amber-100 text-amber-950 border-amber-300'
                    : 'bg-[#FAF9F5] text-zinc-700 border-[#E7E2D8] hover:bg-amber-50/60'
                }`}
              >
                <div className="font-black truncate max-w-[160px]">{c.gallery_title}</div>
                <div className="text-[10px] font-semibold mt-0.5 flex items-center gap-2">
                  <span className="text-emerald-700">{c.delivered} sent</span>
                  {c.queued > 0 && <span className="text-amber-700">{c.queued} queued</span>}
                  {c.failed > 0 && <span className="text-rose-700">{c.failed} failed</span>}
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Search & Status Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search guest name, phone, event, or failure reason..."
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#FAF9F5] border border-[#E7E2D8] text-xs font-semibold text-zinc-800 placeholder-zinc-400 focus:outline-hidden focus:border-amber-500"
          />
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-bold">
          {(['ALL', 'DELIVERED', 'QUEUED', 'FAILED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-xl border cursor-pointer transition ${
                statusFilter === st
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-[#FAF9F5] text-zinc-600 border-[#E7E2D8] hover:bg-zinc-100'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Logs Table / Cards */}
      {loading ? (
        <div className="py-10 text-center text-xs text-zinc-400 font-semibold">
          Loading WhatsApp delivery logs...
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="py-10 text-center rounded-2xl bg-[#FAF9F5] border border-[#E7E2D8] text-xs text-zinc-500 font-medium">
          No WhatsApp dispatch records found for this filter yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-zinc-100 text-[10px] font-black uppercase tracking-wider text-zinc-400">
                {!galleryId && <th className="py-2.5 px-3">Event Card</th>}
                <th className="py-2.5 px-3">Guest &amp; Phone</th>
                <th className="py-2.5 px-3">Status &amp; Anti-Ban</th>
                <th className="py-2.5 px-3">Timestamp</th>
                <th className="py-2.5 px-3">Failure Reason / Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {filteredLogs.map((l) => {
                const isDelivered = l.status === 'DELIVERED';
                const isFailed = l.status === 'FAILED';
                return (
                  <tr key={l.id} className="hover:bg-[#FAF9F5]/80 transition">
                    {!galleryId && (
                      <td className="py-2.5 px-3 font-bold text-zinc-900">
                        <Link href={`/workspace/gallery/${l.gallery_id}?tab=settings`} className="hover:text-amber-700 hover:underline">
                          {l.gallery_title}
                        </Link>
                      </td>
                    )}
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-zinc-900">{l.guest_name}</div>
                      <div className="text-[11px] font-mono text-zinc-500">{l.recipient}</div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border ${
                          isDelivered
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : isFailed
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {isDelivered ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : isFailed ? (
                          <AlertCircle className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        {l.status}
                      </span>
                      {l.anti_ban_batch ? (
                        <div className="text-[10px] text-zinc-400 mt-0.5">
                          Batch #{l.anti_ban_batch} ({l.matched_count} photos)
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 text-[11px] text-zinc-600 font-mono whitespace-nowrap">
                      {new Date(l.delivered_at || l.created_at).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {!isDelivered && !isFailed && l.scheduled_for ? (
                        <div className="text-[10px] text-amber-700">
                          Est: {new Date(l.scheduled_for).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-3 max-w-[260px]">
                      {isFailed ? (
                        <span className="text-[11px] font-semibold text-rose-700 break-words">
                          {l.error_message || 'Delivery failed'}
                        </span>
                      ) : isDelivered ? (
                        <span className="text-[11px] text-emerald-700 font-medium">
                          Sent via studio WhatsApp
                        </span>
                      ) : (
                        <span className="text-[11px] text-amber-700 font-medium">
                          Waiting in Anti-Ban stagger queue
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
