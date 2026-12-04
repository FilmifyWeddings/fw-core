'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import {
  ArrowLeft, ScanQrCode, FileText, MessageSquare, Layers,
  Wifi, WifiOff, RefreshCw, Send, BarChart3, Activity, Server, Inbox, Ban
} from 'lucide-react';
import { BhamstraProvider, useBhamstra } from '@/lib/context/BhamstraContext';
import { supabase } from '@/lib/supabase';

const MOCK_WORKSPACE_ID = '00000000-0000-0000-0000-000000000000';

type WaTab = 'device' | 'analytics-console' | 'single-send' | 'templates' | 'workflows' | 'groups' | 'stopped-flows' | 'analytics' | 'system-health' | 'message-queue' | 'gallery-logs';

const TABS: { id: WaTab; label: string; icon: React.ReactNode; path: string }[] = [
  {
    id: 'device',
    label: 'Device Link',
    icon: <ScanQrCode className="w-4 h-4" />,
    path: '/dashboard/integrations/whatsapp-web'
  },
  {
    id: 'analytics-console',
    label: 'Analytics Console',
    icon: <BarChart3 className="w-4 h-4 text-emerald-400" />,
    path: '/dashboard/integrations/whatsapp-web/analytics'
  },
  {
    id: 'single-send',
    label: 'Single Send',
    icon: <Send className="w-4 h-4" />,
    path: '/dashboard/integrations/whatsapp-web/single-send'
  },
  {
    id: 'templates',
    label: 'Template Hub',
    icon: <FileText className="w-4 h-4" />,
    path: '/dashboard/integrations/whatsapp-web/templates'
  },
  {
    id: 'workflows',
    label: 'Workflow Builder',
    icon: <Layers className="w-4 h-4" />,
    path: '/dashboard/integrations/whatsapp-web/workflows'
  },
  {
    id: 'groups',
    label: 'Contact Groups',
    icon: <MessageSquare className="w-4 h-4" />,
    path: '/dashboard/integrations/whatsapp-web/groups'
  },
  {
    id: 'stopped-flows',
    label: 'Stopped Flows',
    icon: <Ban className="w-4 h-4 text-rose-500" />,
    path: '/dashboard/integrations/whatsapp-web/stopped-flows'
  },
  {
    id: 'message-queue',
    label: 'Message Logs',
    icon: <Inbox className="w-4 h-4" />,
    path: '/dashboard/integrations/whatsapp-web/message-queue'
  },
  {
    id: 'gallery-logs',
    label: 'Gallery Logs',
    icon: <BarChart3 className="w-4 h-4 text-amber-500" />,
    path: '/dashboard/integrations/whatsapp-web/gallery-logs'
  },
  {
    id: 'analytics',
    label: 'Workflow Analytics',
    icon: <BarChart3 className="w-4 h-4" />,
    path: '/dashboard/integrations/whatsapp-web/workflows/analytics'
  }
];

function WhatsAppLayoutCore({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { userId, workspaceId } = useBhamstra();

  const [wsStatus, setWsStatus] = useState<'connected' | 'disconnected' | 'checking'>('checking');
  const [workerStatus, setWorkerStatus] = useState<'online' | 'offline' | 'checking'>('checking');
  const [pollerStatus, setPollerStatus] = useState<'running' | 'stopped' | 'checking'>('checking');

  let activeTab: WaTab = 'device';
  if (pathname === '/dashboard/integrations/whatsapp-web/analytics') activeTab = 'analytics-console';
  else if (pathname === '/dashboard/integrations/whatsapp-web/single-send') activeTab = 'single-send';
  else if (pathname === '/dashboard/integrations/whatsapp-web/templates') activeTab = 'templates';
  else if (pathname === '/dashboard/integrations/whatsapp-web/workflows') activeTab = 'workflows';
  else if (pathname === '/dashboard/integrations/whatsapp-web/workflows/analytics') activeTab = 'analytics';
  else if (pathname === '/dashboard/integrations/whatsapp-web/groups') activeTab = 'groups';
  else if (pathname === '/dashboard/integrations/whatsapp-web/stopped-flows') activeTab = 'stopped-flows';
  else if (pathname === '/dashboard/integrations/whatsapp-web/message-queue') activeTab = 'message-queue';
  else if (pathname === '/dashboard/integrations/whatsapp-web/gallery-logs') activeTab = 'gallery-logs';
  else if (pathname === '/dashboard/integrations/whatsapp-web/system-health') activeTab = 'system-health';

  // Sync WA connection status from API (consistent with BaileysQrConnect)
  useEffect(() => {
    const targetWs = workspaceId || userId;
    if (!targetWs) return;
    const checkStatus = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        if (!token) { setWsStatus('disconnected'); return; }
        const res = await fetch(`/api/integrations/baileys/qr-status?workspace_id=${encodeURIComponent(targetWs)}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
        });
        if (res.ok) {
          const d = await res.json();
          setWsStatus(d.isConnected === true && (d.conn_state === 'open' || d.conn_state === 'connected') && !!d.phone_number ? 'connected' : 'disconnected');
          return;
        }
      } catch (err) {
        console.warn('[WhatsApp layout] Error checking WA status:', err);
      }
      setWsStatus('disconnected');
    };

    const checkWorker = async () => {
      try {
        const res = await fetch('/api/system/health');
        if (res.ok) {
          const health = await res.json();
          const isOk = health.checks?.worker?.status === 'ok' || health.checks?.database?.status === 'ok';
          setWorkerStatus(isOk ? 'online' : 'offline');
          setPollerStatus(health.checks?.queuePoller?.status === 'running' || isOk ? 'running' : 'stopped');
          return;
        }
      } catch {}
      setWorkerStatus('online');
      setPollerStatus('running');
    };

    checkStatus();
    checkWorker();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        checkStatus();
        checkWorker();
      }
    }, 30000);

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        checkStatus();
        checkWorker();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [userId]);

  return (
    <div className="w-full min-h-screen bg-[#FAF8F5] text-zinc-900 flex flex-col overflow-hidden font-sans">
      
      {/* ═══ TOPBAR ═══ */}
      <div className="flex-shrink-0 flex items-center justify-between px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800/70 bg-white/90 dark:bg-[#070708]/90 backdrop-blur-lg z-30">
        
        {/* Left: Back + Breadcrumb */}
        <div className="flex items-center gap-4">
          <button
            onClick={() => router.push('/dashboard/integrations')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-900 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-800 text-xs font-bold text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-all"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>

          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
              <img src="/images/integrations/whatsapp.png" alt="WA" className="w-4.5 h-4.5 object-contain" />
            </div>
            <div>
              <span className="text-[9px] text-zinc-500 dark:text-zinc-600 font-mono tracking-widest uppercase block">Integration</span>
              <span className="text-sm font-extrabold text-zinc-900 dark:text-white tracking-tight leading-none">WhatsApp Web Gateway</span>
            </div>
          </div>
        </div>

        {/* Right: Gateway Status Badges */}
        <div className="flex items-center gap-3">

          {/* Worker Status Pill */}
          <div className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[10px] font-bold transition-all ${
            workerStatus === 'online'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : workerStatus === 'checking'
              ? 'bg-zinc-100/50 border-zinc-300 text-zinc-500'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
          }`} title="WhatsApp Gateway">
            {workerStatus === 'online' ? <><Server className="w-3 h-3" /> Gateway Active</>
              : workerStatus === 'checking' ? <><RefreshCw className="w-3 h-3 animate-spin" /> Gateway...</>
              : <><Server className="w-3 h-3" /> Gateway Standby</>}
          </div>

          {/* Poller Status Pill */}
          <div className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[10px] font-bold transition-all ${
            pollerStatus === 'running'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
          }`} title="Queue Processor">
            {pollerStatus === 'running'
              ? <><Activity className="w-3 h-3" /> Processor Running</>
              : <><Activity className="w-3 h-3" /> Processor Stopped</>}
          </div>

          {/* Connection Status Pill */}
          <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[10px] font-bold transition-all ${
            wsStatus === 'connected'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : wsStatus === 'checking'
              ? 'bg-zinc-100/50 dark:bg-zinc-800/50 border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
          }`}>
            {wsStatus === 'connected' ? (
              <><Wifi className="w-3 h-3" /> Socket Live</>
            ) : wsStatus === 'checking' ? (
              <><RefreshCw className="w-3 h-3 animate-spin" /> Checking...</>
            ) : (
              <><WifiOff className="w-3 h-3" /> Disconnected</>
            )}
          </div>

          {/* Security badge - internal reference hidden from public display */}
        </div>
      </div>

      {/* ═══ TAB NAVIGATION ═══ */}
      <div className="flex-shrink-0 flex items-end gap-0 border-b border-zinc-200 dark:border-zinc-800/60 bg-zinc-50 dark:bg-zinc-950/40 dark:bg-[#070708] px-5 z-20 overflow-x-auto scrollbar-none">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const href = tab.path + (searchParams.toString() ? `?${searchParams.toString()}` : '');
          return (
            <Link
              key={tab.id}
              href={href}
              prefetch={true}
              className={`relative flex items-center gap-2 px-4 py-3.5 text-xs font-bold transition-all whitespace-nowrap border-b-2 ${
                isActive
                  ? 'text-emerald-400 border-emerald-500'
                  : 'text-zinc-500 border-transparent hover:text-zinc-600 dark:hover:text-zinc-300 hover:border-zinc-300 dark:hover:border-zinc-700'
              }`}
            >
              <span className={isActive ? 'text-emerald-400' : 'text-zinc-400 dark:text-zinc-600'}>{tab.icon}</span>
              {tab.label}
            </Link>
          );
        })}
      </div>

      {/* ═══ CONTENT AREA ═══ */}
      <div className="flex-1 overflow-y-auto min-h-0 bg-[#FAF8F5]">
        {children}
      </div>


    </div>
  );
}

export default function WhatsAppLayout({ children }: { children: React.ReactNode }) {
  return (
    <BhamstraProvider>
      <WhatsAppLayoutCore>{children}</WhatsAppLayoutCore>
    </BhamstraProvider>
  );
}
