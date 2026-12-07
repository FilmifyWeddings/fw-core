import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { resolveRequestUser } from '@/lib/auth/admin-guard';
import { extractCoupleNameFromQuotation, syncBookedLeadOrFinalQuotation } from '@/lib/quotation-finance-sync';
import { clearLeadSummaryCache } from '@/lib/quotation-summary-cache';

export const runtime = 'nodejs';

/**
 * POST /api/quotations/set-final
 * Marks or Unmarks a specific quotation version as the "Final Quotation" for a lead.
 * Synchronizes budget, breakdowns, and payment terms into Finance & Payments!
 */
export async function POST(req: NextRequest) {
  try {
    const [{ userId }, body] = await Promise.all([
      resolveRequestUser(req),
      req.json().catch(() => ({}))
    ]);
    const { quotationId, leadId, unmark = false, isFinal, replacePreviousFinal = false } = body;

    const shouldUnmark = unmark === true || isFinal === false;

    if (!quotationId || !leadId) {
      return NextResponse.json({ error: 'quotationId and leadId are required' }, { status: 400 });
    }

    const now = new Date().toISOString();
    const isValidUUID = (val: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
    const isQuotationUUID = isValidUUID(quotationId);
    const leadShortId = leadId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);

    // 1. Fetch quotation documents + lead details in parallel
    let docsQuery = supabaseAdmin
      .from('quotation_documents')
      .select('id, template_id, lead_id, version, lead_version, content_json');

    if (isQuotationUUID) {
      docsQuery = docsQuery.or(`lead_id.eq.${leadId},template_id.ilike.%${leadShortId}%,template_id.eq.${quotationId},id.eq.${quotationId}`);
    } else {
      docsQuery = docsQuery.or(`lead_id.eq.${leadId},template_id.ilike.%${leadShortId}%,template_id.eq.${quotationId}`);
    }

    const [docsRes, leadRes] = await Promise.all([
      docsQuery,
      supabaseAdmin
        .from('leads')
        .select('id, name, full_name, raw_payload, status, stage_id, workspace_id')
        .eq('id', leadId)
        .maybeSingle()
    ]);

    let allDocs = docsRes.data;
    const currentLead = leadRes.data;

    if (!allDocs || allDocs.length === 0) {
      let directQuery = supabaseAdmin
        .from('quotation_documents')
        .select('id, template_id, lead_id, version, lead_version, content_json');

      if (isQuotationUUID) {
        directQuery = directQuery.or(`template_id.eq.${quotationId},id.eq.${quotationId}`);
      } else {
        directQuery = directQuery.eq('template_id', quotationId);
      }
      const { data: directDoc } = await directQuery.maybeSingle();
      if (directDoc) {
        allDocs = [directDoc];
      }
    }

    // Prepare updated quotation_documents payloads synchronously so finalDoc & clientName are known immediately
    let finalDoc: any = null;
    const docUpdateTasks: Promise<any>[] = [];

    if (allDocs && allDocs.length > 0) {
      for (const doc of allDocs) {
        const isTarget = doc.template_id === quotationId ||
          (isQuotationUUID && doc.id === quotationId) ||
          (doc.template_id && quotationId && (doc.template_id.includes(quotationId) || quotationId.includes(doc.template_id)));
        const updatedContent = { ...(doc.content_json || {}) };

        if (shouldUnmark) {
          updatedContent.is_final = false;
        } else {
          updatedContent.is_final = isTarget;
          if (isTarget) {
            updatedContent.lead_id = leadId;
            finalDoc = { ...doc, lead_id: leadId, content_json: updatedContent };
          }
        }

        const updatePayload: any = {
          content_json: updatedContent,
          lead_id: leadId,
          // Preserve original updated_at on untouched versions so V1's date/time never mutates when V2 is finalized
          ...(isTarget || shouldUnmark ? { updated_at: now } : {})
        };

        docUpdateTasks.push(
          supabaseAdmin
            .from('quotation_documents')
            .update(updatePayload)
            .eq('id', doc.id)
            .then(({ error: docUpdateErr }) => {
              if (docUpdateErr) {
                console.warn('[Set-Final] Warning updating quotation_document:', docUpdateErr.message);
              }
            })
        );
      }
    }

    const rawLeadCouple =
      currentLead?.raw_payload?.couple_name ||
      currentLead?.raw_payload?.couple_names ||
      (currentLead as any)?.couple_names ||
      ((currentLead as any)?.full_name && !['client', 'valued client', 'lead'].includes((currentLead as any).full_name.toLowerCase().trim()) ? (currentLead as any).full_name : '') ||
      (currentLead?.name && !['client', 'valued client', 'lead'].includes(currentLead.name.toLowerCase().trim()) ? currentLead.name : '');

    const clientName = finalDoc?.content_json
      ? extractCoupleNameFromQuotation(finalDoc.content_json, rawLeadCouple)
      : (rawLeadCouple || 'Client');

    // 2 & 3. Execute quotation_documents updates, crm_stages lookup, quotations update, leads update, and audit log concurrently!
    let bookedStageId: string | null = null;

    await Promise.all([
      ...docUpdateTasks,
      (async () => {
        try {
          const targetWs = currentLead?.workspace_id || userId;
          const { data: wsStages } = await supabaseAdmin
            .from('crm_stages')
            .select('id, name')
            .or(`workspace_id.eq.${targetWs},workspace_id.eq.${userId}`);

          const matchedStage = (wsStages || []).find((s: any) =>
            s.id === 'booked' || String(s.name || '').toLowerCase().includes('book')
          );
          if (matchedStage?.id && isValidUUID(matchedStage.id)) {
            bookedStageId = matchedStage.id;
          }
        } catch (_) {}
      })(),
      (async () => {
        try {
          if (shouldUnmark) {
            await supabaseAdmin
              .from('quotations')
              .update({ status: 'draft', is_final: false })
              .or(`client_id.eq.${leadId},quotation_number.ilike.%${leadShortId}%`);
          } else {
            const matchFilter = isQuotationUUID
              ? `id.eq.${quotationId},quotation_number.eq.${quotationId}`
              : `quotation_number.eq.${quotationId}`;

            // Run draft reset (by client_id OR leadShortId prefix) and existing row lookup concurrently
            const [, existingRowsRes] = await Promise.all([
              supabaseAdmin
                .from('quotations')
                .update({ status: 'draft', is_final: false })
                .or(`client_id.eq.${leadId},quotation_number.ilike.%${leadShortId}%`),
              supabaseAdmin
                .from('quotations')
                .select('id, quotation_number')
                .or(matchFilter)
            ]);

            const quoteTitle = clientName ? `${clientName} - Final Quotation` : 'Final Quotation';
            const existingRows = existingRowsRes.data;

            if (existingRows && existingRows.length > 0) {
              const primaryId = existingRows[0].id;
              await Promise.all([
                supabaseAdmin
                  .from('quotations')
                  .update({
                    client_id: leadId,
                    title: quoteTitle,
                    client_name: clientName || undefined,
                    couple_names: clientName || undefined,
                    status: 'accepted',
                    is_final: true,
                    updated_at: now
                  })
                  .or(matchFilter),
                existingRows.length > 1
                  ? supabaseAdmin
                      .from('quotations')
                      .delete()
                      .eq('quotation_number', quotationId)
                      .neq('id', primaryId)
                  : Promise.resolve()
              ]);
            } else {
              await supabaseAdmin
                .from('quotations')
                .insert({
                  quotation_number: quotationId,
                  user_id: userId,
                  client_id: leadId,
                  title: quoteTitle,
                  client_name: clientName || undefined,
                  couple_names: clientName || undefined,
                  status: 'accepted',
                  is_final: true,
                  created_at: now,
                  updated_at: now
                });
            }
          }
        } catch (qErr) {
          console.error('[Set-Final] Error syncing quotations table:', qErr);
        }
      })(),
      (async () => {
        try {
          const currentPayload = currentLead?.raw_payload || {};
          const prevVersions: any[] = Array.isArray(currentPayload.quotation_versions)
            ? currentPayload.quotation_versions
            : [];
          const cleanedVersions = prevVersions.map((rv: any) => {
            const rvTid = String(rv?.template_id || rv?.id || '');
            const matchesTarget =
              !shouldUnmark &&
              (rvTid === quotationId || (isQuotationUUID && String(rv?.id || '') === quotationId));
            const baseTitle = String(rv?.title || '').replace(/\s*-\s*Final Quotation/gi, ' - Wedding Quotation');
            return {
              ...rv,
              is_final: matchesTarget,
              title: matchesTarget
                ? `${clientName || rv?.couple_name || 'Client'} - Final Quotation`
                : baseTitle,
            };
          });

          const updatedPayload = {
            ...currentPayload,
            final_quotation_id: shouldUnmark ? null : quotationId,
            quotation_id: shouldUnmark ? null : quotationId,
            quotation_versions: cleanedVersions,
            ...(clientName ? { couple_name: clientName } : {})
          };

          const updateLeadPayload: any = {
            final_quotation_id: shouldUnmark ? null : quotationId,
            quotation_id: shouldUnmark ? null : quotationId,
            raw_payload: updatedPayload,
            updated_at: now
          };

          const { error: leadErr } = await supabaseAdmin
            .from('leads')
            .update(updateLeadPayload)
            .eq('id', leadId);

          if (leadErr) {
            console.error('[Set-Final] Error updating lead table:', leadErr);
          }
        } catch (lErr) {
          console.error('[Set-Final] Error updating lead raw_payload and final_quotation_id:', lErr);
        }
      })(),
      (async () => {
        try {
          const actor = body.actor_name || 'Studio Admin';
          const versionNum = finalDoc?.lead_version || finalDoc?.version || body.version || 1;
          const rawTitle = finalDoc?.title || finalDoc?.content_json?.designName || finalDoc?.content_json?.title || clientName || 'Quotation';
          const cleanTitle = (rawTitle && !rawTitle.startsWith('FW-') && rawTitle !== 'Wedding - Design 1')
            ? rawTitle
            : `${clientName || 'Quotation'} - Quotation V${versionNum}`;

          let logWsId = currentLead?.workspace_id || (isValidUUID(userId) ? userId : null);
          if (!isValidUUID(logWsId)) {
            const { data: prof } = await supabaseAdmin.from('profiles').select('id').limit(1).maybeSingle();
            logWsId = prof?.id;
          }
          if (isValidUUID(logWsId)) {
            await supabaseAdmin.from('live_logs').insert({
              workspace_id: logWsId,
              lead_id: leadId,
              event_type: 'lead_activity',
              message: shouldUnmark
                ? `${actor} unfinalized Quotation V${versionNum} ("${cleanTitle}")`
                : `${actor} marked Quotation V${versionNum} ("${cleanTitle}") as Final Quotation`,
              metadata: {
                action_type: shouldUnmark ? 'quote_unfinal' : 'quote_final',
                actor_name: actor,
                quotation_id: quotationId,
                version: versionNum,
                title: cleanTitle,
                logged_at: now
              }
            });
          }
        } catch (_) {}
      })()
    ]);

    clearLeadSummaryCache();

    if (shouldUnmark) {
      return NextResponse.json({
        success: true,
        unmarked: true,
        message: 'Quotation unlocked successfully. Linked booking cards kept in draft mode.'
      });
    }

    // 4. Synchronize workspace cards if the lead is ALREADY in the booked stage OR if reSyncCards is explicitly requested
    const isAlreadyBooked = Boolean(
      (currentLead as any)?.stage === 'booked' ||
      currentLead?.status === 'booked' ||
      (currentLead?.status && String(currentLead.status).toLowerCase().includes('book')) ||
      (bookedStageId && currentLead?.stage_id === bookedStageId)
    );

    const shouldReSyncCards = body.reSyncCards !== false || isAlreadyBooked;
    let syncResult: any = null;

    if (shouldReSyncCards) {
      try {
        syncResult = await syncBookedLeadOrFinalQuotation({
          leadId,
          quotationId,
          workspaceId: currentLead?.workspace_id || userId,
          forceBookedStatus: false,
          allowCreateCards: true,
          replacePreviousSync: Boolean(replacePreviousFinal || currentLead?.raw_payload?.final_quotation_id),
          supabaseClient: supabaseAdmin
        });
        clearLeadSummaryCache();
      } catch (syncErr) {
        console.error('[Set-Final] Sync exception:', syncErr);
      }
    }

    return NextResponse.json({
      success: true,
      syncedModules: Boolean(syncResult?.success),
      workspaceClientId: syncResult?.workspaceClientId || null,
      message: shouldReSyncCards
        ? 'Final Quotation confirmed and synced across Clients, Finance, Bookings, Post-Production & Storage!'
        : 'Final Quotation locked!',
      quotationId,
      coupleName: clientName,
      stage_id: isAlreadyBooked ? bookedStageId : undefined
    });
  } catch (error: any) {
    console.error('[Set-Final] Error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to set final quotation' },
      { status: 500 }
    );
  }
}
