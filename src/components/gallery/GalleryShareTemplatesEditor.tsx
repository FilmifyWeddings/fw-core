'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Save, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  GalleryShareTemplates,
  GalleryShareTemplateType,
  DEFAULT_GALLERY_SHARE_TEMPLATES,
  SHARE_TEMPLATE_VARIABLES,
  loadGalleryShareTemplates,
  saveGalleryShareTemplates,
} from '@/lib/gallery/shareMessageTemplates';

export const GALLERY_SHARE_TEMPLATES_EVENT = 'sc_gallery_share_templates_updated';

interface GalleryShareTemplatesEditorProps {
  workspaceId?: string | null;
  onTemplatesChange?: (templates: GalleryShareTemplates) => void;
  compact?: boolean;
}

export default function GalleryShareTemplatesEditor({
  workspaceId,
  onTemplatesChange,
  compact = false,
}: GalleryShareTemplatesEditorProps) {
  const [templates, setTemplates] = useState<GalleryShareTemplates>(() =>
    loadGalleryShareTemplates(workspaceId)
  );
  const [activeTab, setActiveTab] = useState<GalleryShareTemplateType>('guest');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-resize textarea height to fit message content cleanly
  const autoResize = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(120, el.scrollHeight)}px`;
  };

  useEffect(() => {
    autoResize();
  }, [templates, activeTab]);

  // Load from Supabase backend (falls back gracefully to localStorage cache)
  useEffect(() => {
    let active = true;
    setTemplates(loadGalleryShareTemplates(workspaceId));

    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        const qs = workspaceId ? `?workspace_id=${encodeURIComponent(workspaceId)}` : '';
        const res = await fetch(`/api/gallery/share-templates${qs}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok) return;
        const json = await res.json();
        if (active && json?.success && json?.templates) {
          setTemplates(json.templates);
          saveGalleryShareTemplates(workspaceId, json.templates);
          onTemplatesChange?.(json.templates);
        }
      } catch {}
    })();

    // Listen for live 2-way sync edits made in Gallery Settings or Share Modal
    const handleExternalSync = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.templates) {
        setTemplates(detail.templates);
        onTemplatesChange?.(detail.templates);
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener(GALLERY_SHARE_TEMPLATES_EVENT, handleExternalSync);
    }
    return () => {
      active = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener(GALLERY_SHARE_TEMPLATES_EVENT, handleExternalSync);
      }
    };
  }, [workspaceId]);

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg('');
    // Always persist locally immediately so both views sync in 0ms
    saveGalleryShareTemplates(workspaceId, templates);
    onTemplatesChange?.(templates);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(GALLERY_SHARE_TEMPLATES_EVENT, { detail: { workspaceId, templates } })
      );
    }

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      const res = await fetch('/api/gallery/share-templates', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ workspace_id: workspaceId, templates }),
      });
      const json = await res.json().catch(() => ({}));
      if (json?.missingTable) {
        setErrorMsg('Saved locally. Supabase SQL run karne ke baad cloud pe sync hoga.');
      } else if (!res.ok || !json?.success) {
        setErrorMsg(json?.error || 'Could not sync to cloud, saved locally.');
      }
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2200);
    } catch {
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2200);
    } finally {
      setSaving(false);
    }
  };

  const insertVariable = (token: string) => {
    setTemplates((prev) => {
      const cur = prev[activeTab] || '';
      const sep = !cur || cur.endsWith(' ') || cur.endsWith('\n') ? '' : ' ';
      return { ...prev, [activeTab]: `${cur}${sep}${token}` };
    });
  };

  const resetActive = () => {
    setTemplates((prev) => ({
      ...prev,
      [activeTab]: DEFAULT_GALLERY_SHARE_TEMPLATES[activeTab],
    }));
  };

  return (
    <div className={`bg-white rounded-2xl border border-[#E7E2D8] ${compact ? 'p-4' : 'p-5 sm:p-6'} space-y-3.5 shadow-xs`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-xl bg-[#FAF9F5] border border-[#E7E2D8]">
          {([
            { id: 'guest', label: 'Guest Access' },
            { id: 'full', label: 'Full Access' },
            { id: 'selection', label: 'Photo Selection' },
          ] as { id: GalleryShareTemplateType; label: string }[]).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                activeTab === t.id
                  ? 'bg-amber-500 text-white shadow-2xs'
                  : 'text-zinc-600 hover:bg-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={resetActive}
            className="px-2.5 py-1.5 rounded-xl border border-[#E7E2D8] bg-[#FAF9F5] hover:bg-[#F2EEE6] text-[11px] font-bold text-zinc-600 cursor-pointer"
          >
            Reset Default
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-3.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : savedNotice ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>{savedNotice ? 'Saved & Synced!' : 'Save Template'}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] font-bold text-zinc-400 uppercase mr-1">Insert Variable:</span>
        {SHARE_TEMPLATE_VARIABLES.filter((v) => activeTab === 'selection' || v.token !== '{{max_limit}}').map((v) => (
          <button
            key={v.token}
            type="button"
            onClick={() => insertVariable(v.token)}
            className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-[10px] font-bold cursor-pointer transition"
          >
            {v.label} ({v.token})
          </button>
        ))}
      </div>

      <textarea
        ref={textareaRef}
        value={templates[activeTab]}
        onChange={(e) => {
          const val = e.target.value;
          setTemplates((prev) => ({ ...prev, [activeTab]: val }));
        }}
        rows={5}
        style={{ overflow: 'hidden' }}
        className="w-full p-3.5 rounded-xl bg-[#FAF9F5] border border-[#E7E2D8] text-xs font-medium text-zinc-800 leading-relaxed focus:outline-hidden focus:border-amber-500 resize-none transition-[height]"
        placeholder="Write your custom WhatsApp share message..."
      />

      {errorMsg && (
        <p className="text-[11px] font-semibold text-amber-700">{errorMsg}</p>
      )}
    </div>
  );
}
