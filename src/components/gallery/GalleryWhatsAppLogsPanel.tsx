'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  MessageCircle,
  CheckCircle2,
  Clock,
  AlertCircle,
  RefreshCw,
  ShieldCheck,
  Search,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Camera,
  Calendar,
  Phone,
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

function formatIstDateTime(iso?: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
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
  const [expandedCardId, setExpandedCardId] = useState<string | null>(galleryId || null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DELIVERED' | 'QUEUED' | 'FAILED'>('ALL');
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

  const filterLogRows = useCallback(
    (rows: GalleryWaLogRow[]) => {
      return rows.filter((l) => {
        if (statusFilter !== 'ALL') {
          if (statusFilter === 'QUEUED') {
            if (l.status !== 'QUEUED' && l.status !== 'PENDING') return false;
          } else if (l.status !== statusFilter) {
            return false;
          }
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
    },
    [statusFilter, search]
  );

  const logsByGallery = useMemo(() => {
    const map = new Map<string, GalleryWaLogRow[]>();
    for (const row of logs) {
      const key = row.gallery_id || 'unknown';
      const arr = map.get(key) || [];
      arr.push(row);
      map.set(key, arr);
    }
    return map;
  }, [logs]);

  const visibleCards = useMemo(() => {
    if (!search.trim() && statusFilter === 'ALL') return cards;
    return cards.filter((c) => {
      const cardMatchesTitle = search.trim()
        ? (c.gallery_title || '').toLowerCase().includes(search.toLowerCase())
        : false;
      const matchingLogs = filterLogRows(logsByGallery.get(c.gallery_id) || []);
      return cardMatchesTitle || matchingLogs.length > 0;
    });
  }, [cards, logsByGallery, filterLogRows, search, statusFilter]);

  const renderGuestLogRows = (rows: GalleryWaLogRow[]) => {
    const filtered = filterLogRows(rows);
    if (filtered.length === 0) {
      return (
        <div className="py-6 text-center rounded-2xl bg-[#FAF9F5] border border-[#E7E2D8] text-xs text-zinc-500">
          No guest records match this filter.
        </div>
      );
    }

    return (
      <div className="divide-y divide-zinc-100 rounded-2xl border border-[#E7E2D8] bg-white overflow-hidden">
        {filtered.map((l) => {
          const isDelivered = l.status === 'DELIVERED';
          const isFailed = l.status === 'FAILED';

          return (
            <div
              key={l.id}
              className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#FAF9F5]/70 transition"
            >
              {/* Guest Name, Phone, Photos */}
              <div className="min-w-0 space-y-1 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-zinc-900">{l.guest_name}</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                    <Camera className="w-3 h-3" />
                    {l.matched_count} {l.matched_count === 1 ? 'photo' : 'photos'}
                  </span>
                  {l.anti_ban_batch ? (
                    <span className="px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600 text-[10px] font-semibold">
                      Batch #{l.anti_ban_batch}
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
                  <span className="inline-flex items-center gap-1 font-mono text-zinc-700">
                    <Phone className="w-3 h-3 text-zinc-400" />
                    {l.recipient}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Clock className="w-3 h-3 text-zinc-400" />
                    {formatIstDateTime(l.delivered_at || l.created_at)}
                  </span>
                  {!isDelivered && !isFailed && l.scheduled_for && (
                    <span className="text-amber-700 font-medium">
                      Est: {new Date(l.scheduled_for).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                  )}
                </div>

                {isFailed && (
                  <div className="mt-1 px-2.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-700 break-words">
                    Error: {l.error_message || 'Delivery failed'}
                  </div>
                )}
              </div>

              {/* Status Badge */}
              <div className="shrink-0 flex items-center gap-2 self-start sm:self-center">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black border ${
                    isDelivered
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : isFailed
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  {isDelivered ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : isFailed ? (
                    <AlertCircle className="w-3.5 h-3.5" />
                  ) : (
                    <Clock className="w-3.5 h-3.5" />
                  )}
                  {isDelivered ? 'Delivered' : isFailed ? 'Failed' : 'Queued'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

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
                {title || 'Gallery WhatsApp Dispatch Logs'}
              </h3>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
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
              {subtitle || 'Click any event card below to inspect guest-wise WhatsApp delivery status, timestamps, and error details.'}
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
          <span>Refresh</span>
        </button>
      </div>

      {/* Anti-Ban Guard Banner */}
      <div className="p-3 rounded-2xl bg-emerald-50/60 border border-emerald-200/80 flex items-center gap-2.5">
        <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
        <p className="text-[11px] text-emerald-900 leading-relaxed">
          <strong className="font-black">Anti-Ban Protection Active:</strong> Messages dispatch with <strong>12–26s random stagger delays</strong>, <strong>10-message batch cooldowns</strong>, and rotating personalized brand messages.
        </p>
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

      {/* Search & Status Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search event, guest name, phone, or error..."
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#FAF9F5] border border-[#E7E2D8] text-xs font-semibold text-zinc-800 placeholder-zinc-400 focus:outline-hidden focus:border-amber-500"
          />
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-bold flex-wrap">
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

      {/* Content */}
      {loading ? (
        <div className="py-10 text-center text-xs text-zinc-400 font-semibold">
          Loading WhatsApp delivery logs...
        </div>
      ) : galleryId ? (
        renderGuestLogRows(logs)
      ) : visibleCards.length === 0 ? (
        <div className="py-10 text-center rounded-2xl bg-[#FAF9F5] border border-[#E7E2D8] text-xs text-zinc-500 font-medium">
          No gallery WhatsApp dispatch records found yet.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleCards.map((card) => {
            const isExpanded = expandedCardId === card.gallery_id;
            const cardLogs = logsByGallery.get(card.gallery_id) || [];

            return (
              <div
                key={card.gallery_id}
                className={`rounded-2xl border transition overflow-hidden ${
                  isExpanded
                    ? 'border-amber-300 bg-amber-50/20 shadow-xs'
                    : 'border-[#E7E2D8] bg-[#FAF9F5]/60 hover:bg-[#FAF9F5]'
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setExpandedCardId(isExpanded ? null : card.gallery_id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setExpandedCardId(isExpanded ? null : card.gallery_id);
                    }
                  }}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-black text-zinc-900 truncate">
                        {card.gallery_title}
                      </h4>
                      <Link
                        href={`/workspace/gallery/${card.gallery_id}?tab=analytics`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-[#E7E2D8] text-[10px] font-bold text-zinc-600 hover:text-amber-700 hover:border-amber-300 transition"
                        title="Open Event Analytics"
                      >
                        <span>Analytics</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </Link>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                      <Calendar className="w-3 h-3 text-zinc-400" />
                      <span>Last dispatched: {formatIstDateTime(card.last_dispatched_at)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap justify-between sm:justify-end">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold flex-wrap">
                      <span className="px-2.5 py-1 rounded-full bg-white border border-[#E7E2D8] text-zinc-700">
                        {card.total} Guests
                      </span>
                      <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700">
                        {card.delivered} Sent
                      </span>
                      {card.queued > 0 && (
                        <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800">
                          {card.queued} Queued
                        </span>
                      )}
                      {card.failed > 0 && (
                        <span className="px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700">
                          {card.failed} Failed
                        </span>
                      )}
                    </div>

                    <div className="w-8 h-8 rounded-full bg-white border border-[#E7E2D8] flex items-center justify-center text-zinc-500 shrink-0">
                      {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </div>
                  </div>
                </div>

                {isExpanded && (
                  <div className="px-4 pb-4 pt-1 space-y-2 border-t border-[#E7E2D8]/70 bg-white/70">
                    {renderGuestLogRows(cardLogs)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
