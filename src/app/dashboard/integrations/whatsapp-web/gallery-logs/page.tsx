'use client';

import React from 'react';
import { useBhamstra } from '@/lib/context/BhamstraContext';
import GalleryWhatsAppLogsPanel from '@/components/gallery/GalleryWhatsAppLogsPanel';

export default function WhatsAppGalleryLogsPage() {
  const { workspaceId, userId } = useBhamstra();
  const effectiveWsId = workspaceId || userId || '';

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <GalleryWhatsAppLogsPanel
        workspaceId={effectiveWsId}
        title="Client Gallery WhatsApp Logs (Card-Wise)"
        subtitle="Track every guest link dispatched from your Client Galleries with Anti-Ban protection, delivery timestamps, and exact failure diagnostics."
      />
    </div>
  );
}
