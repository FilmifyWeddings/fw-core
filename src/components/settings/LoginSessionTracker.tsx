'use client';

import { useEffect } from 'react';
import { supabase } from '@/lib/supabase';

const DEVICE_STORAGE_KEY = 'sc_login_device_id';
const HEARTBEAT_INTERVAL_MS = 60_000;

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    let existing = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (!existing) {
      existing =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(DEVICE_STORAGE_KEY, existing);
    }
    return existing;
  } catch {
    return '';
  }
}

export function resetDeviceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    localStorage.removeItem(DEVICE_STORAGE_KEY);
  } catch {}
  return getOrCreateDeviceId();
}

export function LoginSessionTracker() {
  useEffect(() => {
    let cancelled = false;

    const sendHeartbeat = async (isNewLogin = false) => {
      if (cancelled) return;
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.access_token || !session?.user?.id) return;

        // Fresh login always gets a new device_id so a previously logged-out browser can log back in cleanly
        const deviceId = isNewLogin ? resetDeviceId() : getOrCreateDeviceId();
        if (!deviceId) return;

        const workspaceId =
          typeof window !== 'undefined'
            ? localStorage.getItem('active_workspace_id') ||
              localStorage.getItem('sc_active_workspace_id') ||
              null
            : null;

        const res = await fetch('/api/workspace/login-sessions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            device_id: deviceId,
            workspace_id: workspaceId,
            is_new_login: isNewLogin,
          }),
        });

        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        if (json?.revoked === true && !isNewLogin) {
          // Remotely logged out from Studio Settings -> Login Activity
          try {
            localStorage.removeItem(DEVICE_STORAGE_KEY);
          } catch {}
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
          if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
            window.location.href = '/login?reason=session_revoked';
          }
        }
      } catch {
        // Silent background heartbeat
      }
    };

    sendHeartbeat(false);
    const timer = window.setInterval(() => sendHeartbeat(false), HEARTBEAT_INTERVAL_MS);
    const onFocus = () => sendHeartbeat(false);
    window.addEventListener('focus', onFocus);

    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN') {
        sendHeartbeat(true);
      }
    });

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  return null;
}
