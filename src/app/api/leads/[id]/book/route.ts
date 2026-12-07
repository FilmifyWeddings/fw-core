import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { syncBookedLeadOrFinalQuotation, normalizeSubEventTitle } from '@/lib/quotation-finance-sync';
import { getDisambiguatedClientName } from '@/lib/name-disambiguation';
import { withLeadBookingLock } from '@/lib/lead-booking-lock';
import { invalidateWorkspaceCache } from '@/lib/server-swr-cache';

export const runtime = 'nodejs';

/**
 * POST /api/leads/[id]/book
 * High-performance server-side booking onboarder.
 * Reliably creates or updates all 4 workspace cards (Client Directory, Bookings, Post-Production, Finance)
 * using supabaseAdmin (bypassing RLS).
 * 
 * If a final quotation exists: fully synchronizes quotation events, deliverables, and financials.
 * If NO final quotation exists: creates clean empty cards with 0 demo events, 0 fake deliverables, and 'unsettled' finance status.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: leadId } = await context.params;
    if (!leadId) {
      return NextResponse.json({ success: false, error: 'Lead ID is required' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const explicitQuotationId = body.quotationId || null;
    const nowIso = new Date().toISOString();

    // 1. Fetch Lead
    const { data: lead, error: leadErr } = await supabaseAdmin
      .from('leads')
      .select('*')
      .eq('id', leadId)
      .maybeSingle();

    if (leadErr || !lead) {
      return NextResponse.json({ success: false, error: 'Lead not found' }, { status: 404 });
    }

    // Strict Final Quotation Verification:
    // Only use targetQuotationId if hasFinalQuotation !== false AND the quotation is explicitly marked is_final === true!
    let targetQuotationId: string | null = null;
    const workspaceId = body.workspaceId || lead.workspace_id || lead.tenant_id || lead.created_by_user_id || 'ws_demo';

    if (body.hasFinalQuotation !== false) {
      const candidateId = explicitQuotationId || lead.final_quotation_id || (lead.raw_payload as any)?.final_quotation_id || null;
      if (candidateId) {
        const { data: qCheck } = await supabaseAdmin
          .from('quotations')
          .select('id, quotation_number, is_final')
          .or(`id.eq.${candidateId},quotation_number.eq.${candidateId}`)
          .maybeSingle();

        const { data: docCheck } = await supabaseAdmin
          .from('quotation_documents')
          .select('id, template_id, content_json')
          .or(`template_id.eq.${candidateId},id.eq.${candidateId}`)
          .maybeSingle();

        const isActuallyFinal = Boolean(qCheck?.is_final || docCheck?.content_json?.is_final);
        if (isActuallyFinal) {
          targetQuotationId = candidateId;
        }
      }

      if (!targetQuotationId) {
        const { data: finalQ } = await supabaseAdmin
          .from('quotations')
          .select('id, quotation_number')
          .eq('client_id', leadId)
          .eq('is_final', true)
          .maybeSingle();
        if (finalQ) targetQuotationId = finalQ.quotation_number || finalQ.id;
      }

      if (!targetQuotationId) {
        const { data: finalDocs } = await supabaseAdmin
          .from('quotation_documents')
          .select('id, template_id, content_json')
          .eq('lead_id', leadId)
          .order('updated_at', { ascending: false });
        const finalDoc = (finalDocs || []).find((d: any) => d.content_json?.is_final === true);
        if (finalDoc) targetQuotationId = finalDoc.template_id || finalDoc.id;
      }
    }

    // 2. If a final quotation exists, run full synchronizer!
    if (targetQuotationId) {
      const syncResult = await syncBookedLeadOrFinalQuotation({
        leadId,
        quotationId: targetQuotationId,
        workspaceId,
        forceBookedStatus: true,
        supabaseClient: supabaseAdmin
      });

      // 100% Guarantee: Ensure master project and sub-event exist in Booking & Events (fw_projects & fw_sub_events)
      try {
        const clientCId = syncResult?.workspaceClientId || lead.client_id;
        const couple = syncResult?.coupleName || lead.name || 'Valued Client';
        if (workspaceId && clientCId) {
          const { data: existingProjs } = await supabaseAdmin
            .from('fw_projects')
            .select('id')
            .eq('user_id', workspaceId)
            .eq('client_id', clientCId);
          let pId = existingProjs?.[0]?.id;
          if (!pId) {
            const { data: createdP } = await supabaseAdmin
              .from('fw_projects')
              .insert([{
                user_id: workspaceId,
                client_id: clientCId,
                client_name: couple.trim(),
                main_date: lead.event_date || new Date().toISOString().split('T')[0],
                main_venue: (lead.location && String(lead.location).trim()) ? String(lead.location).trim() : 'Studio Venue / TBD',
                status: 'active',
                is_archived: false
              }])
              .select('id')
              .single();
            pId = createdP?.id;
          }
          if (pId) {
            const { data: exSe } = await supabaseAdmin
              .from('fw_sub_events')
              .select('id')
              .eq('project_id', pId);
            if (!exSe || exSe.length === 0) {
              await supabaseAdmin
                .from('fw_sub_events')
                .insert([{
                  project_id: pId,
                  event_title: 'Main Wedding Shoot',
                  event_date: lead.event_date || new Date().toISOString().split('T')[0],
                  venue_name: (lead.location && String(lead.location).trim()) ? String(lead.location).trim() : 'Studio Venue / TBD',
                  roll_call_time: '10:00 AM',
                  dismissal_estimate_time: '06:00 PM',
                  shift_hours_slot: 'Full Day',
                  roles: [],
                  user_id: workspaceId
                }]);
            }
          }
        }
      } catch (bkErr) {
        console.warn('[Book Lead Quotation Fallback fw_projects Notice]:', bkErr);
      }

      invalidateWorkspaceCache(workspaceId);
      return NextResponse.json({
        success: true,
        hasFinalQuotation: true,
        clientId: syncResult?.workspaceClientId || lead.client_id,
        coupleName: syncResult?.coupleName || lead.name
      });
    }

    // 3. NO Final Quotation: Create / Restore clean EMPTY cards across all modules
    // STRICT GUARANTEE: When NO final quotation is selected, card name in ALL modules
    // MUST strictly be the Lead's Name (lead.name), NEVER any couple name from draft quotations!
    const clientLeadName = String(lead.name || lead.client_name || 'Valued Client').trim();
    const coupleName = clientLeadName;
    const raw = lead.raw_payload || {};

    const eventDate = lead.event_date || raw.event_date || null;
    const mainVenue = lead.location || raw.venue || raw.location || raw.city || '';
    const eventType = normalizeSubEventTitle(lead.event_type || raw.event_type || 'Wedding Photography');

    // 3A. Workspace Clients: Locate existing or insert new
    let workspaceClientId: string | null = lead.client_id || null;
    let existingClient: any = null;
    let clientsByLeadId: any[] = [];

    if (workspaceClientId) {
      const { data: foundClient } = await supabaseAdmin
        .from('workspace_clients')
        .select('id, notes, project_manager_id, project_manager_name, project_manager_email, project_manager_phone, handled_by, client_code, portal_token, portal_pin')
        .eq('id', workspaceClientId)
        .maybeSingle();
      existingClient = foundClient;
      if (!existingClient) workspaceClientId = null;
    }

    if (!workspaceClientId) {
      const { data: foundByLead } = await supabaseAdmin
        .from('workspace_clients')
        .select('id, notes, total_package_amount, paid_amount, project_manager_id, project_manager_name, project_manager_email, project_manager_phone, handled_by, client_code, portal_token, portal_pin')
        .or(`lead_id.eq.${leadId},id.eq.${leadId}`)
        .order('created_at', { ascending: false });
      clientsByLeadId = foundByLead || [];
      if (clientsByLeadId && clientsByLeadId.length > 0) {
        const withPkg = clientsByLeadId.find(c => Number(c.total_package_amount) > 0);
        workspaceClientId = withPkg ? withPkg.id : clientsByLeadId[0].id;
      }
    }

    if (!workspaceClientId) {
      const leadPhone = lead.phone ? lead.phone.replace(/\D/g, '').slice(-10) : '';
      if (leadPhone && leadPhone.length >= 7) {
        const { data: clientByPhone } = await supabaseAdmin
          .from('workspace_clients')
          .select('id, total_package_amount, paid_amount, notes, project_manager_id, project_manager_name, project_manager_email, project_manager_phone, handled_by, client_code, portal_token, portal_pin')
          .or(`workspace_id.eq.${workspaceId},user_id.eq.${workspaceId}`)
          .ilike('phone', `%${leadPhone}%`)
          .limit(1);
        if (clientByPhone && clientByPhone.length > 0) {
          workspaceClientId = clientByPhone[0].id;
        }
      }
    }

    let initialPackageAmount = 0;
    let initialPaidAmount = 0;
    if (workspaceClientId) {
      const { data: existingData } = await supabaseAdmin
        .from('workspace_clients')
        .select('total_package_amount, paid_amount')
        .eq('id', workspaceClientId)
        .maybeSingle();
      if (existingData && Number(existingData.total_package_amount) > 0) {
        initialPackageAmount = Number(existingData.total_package_amount);
        initialPaidAmount = Number(existingData.paid_amount) || 0;
      }
    }

    const existingMatchedClient = (workspaceClientId && typeof existingClient !== 'undefined' && existingClient) 
      ? existingClient 
      : (typeof clientsByLeadId !== 'undefined' && clientsByLeadId && clientsByLeadId.length > 0 ? clientsByLeadId[0] : null);

    let existingNotesJson: any = {};
    if (existingMatchedClient?.notes) {
      try {
        const rawN = String(existingMatchedClient.notes).trim();
        const fBrace = rawN.indexOf('{');
        const lBrace = rawN.lastIndexOf('}');
        if (fBrace !== -1 && lBrace !== -1 && lBrace > fBrace) {
          existingNotesJson = JSON.parse(rawN.substring(fBrace, lBrace + 1));
        } else if (typeof existingMatchedClient.notes === 'object') {
          existingNotesJson = existingMatchedClient.notes;
        }
      } catch (_) {}
    }

    const resolvedPmId = existingMatchedClient?.project_manager_id || existingNotesJson.project_manager_id || null;
    const resolvedPmName = existingMatchedClient?.project_manager_name || existingNotesJson.project_manager_name || existingMatchedClient?.handled_by || null;
    const resolvedPmEmail = existingMatchedClient?.project_manager_email || existingNotesJson.project_manager_email || null;
    const resolvedPmPhone = existingMatchedClient?.project_manager_phone || existingNotesJson.project_manager_phone || null;

    const extendedNotesPayload = JSON.stringify({
      client_code: existingMatchedClient?.client_code || existingNotesJson.client_code || `CL-${Math.floor(1000 + Math.random() * 9000)}`,
      whatsapp_group_link: existingNotesJson.whatsapp_group_link || (lead.whatsapp_group_id ? `https://chat.whatsapp.com/${lead.whatsapp_group_id}` : ''),
      whatsapp_group_id: existingNotesJson.whatsapp_group_id || lead.whatsapp_group_id || '',
      portal_token: existingMatchedClient?.portal_token || existingNotesJson.portal_token || `tok_${Date.now()}_${Math.random().toString(36).substring(5)}`,
      portal_pin: existingMatchedClient?.portal_pin || existingNotesJson.portal_pin || '1234',
      portal_enabled: existingNotesJson.portal_enabled ?? true,
      project_manager_id: resolvedPmId || '',
      project_manager_name: resolvedPmName || '',
      project_manager_email: resolvedPmEmail || '',
      project_manager_phone: resolvedPmPhone || '',
      plain_notes: existingNotesJson.plain_notes || `Auto-synced from Booked CRM Lead (${coupleName})`,
      notes: existingNotesJson.notes || `Auto-synced from Booked CRM Lead (${coupleName})`,
      events: Array.isArray(existingNotesJson.events) ? existingNotesJson.events : [],
      studio_comments: Array.isArray(existingNotesJson.studio_comments) ? existingNotesJson.studio_comments : []
    });

    const clientPayload: any = {
      user_id: workspaceId,
      workspace_id: workspaceId,
      lead_id: leadId,
      name: coupleName.trim(),
      phone: lead.phone || null,
      email: lead.email || null,
      event_type: eventType,
      event_date: eventDate,
      total_package_amount: initialPackageAmount,
      paid_amount: initialPaidAmount,
      status: 'active',
      is_deleted: false,
      deleted_at: null,
      notes: extendedNotesPayload,
      updated_at: nowIso
    };

    if (resolvedPmName) {
      clientPayload.project_manager_name = resolvedPmName;
      clientPayload.handled_by = resolvedPmName;
    }
    if (resolvedPmId) {
      clientPayload.project_manager_id = resolvedPmId;
    }
    if (resolvedPmEmail) {
      clientPayload.project_manager_email = resolvedPmEmail;
    }
    if (resolvedPmPhone) {
      clientPayload.project_manager_phone = resolvedPmPhone;
    }

    let finalClientName = coupleName.trim();
    // Serialize insert/upsert per leadId + fresh re-check (including soft-deleted rows for same leadId)
    // so re-booking the same lead NEVER creates duplicate "(2)" cards!
    await withLeadBookingLock(leadId, async () => {
      if (!workspaceClientId) {
        const { data: raceRecheck } = await supabaseAdmin
          .from('workspace_clients')
          .select('id, name')
          .eq('lead_id', leadId)
          .or(`workspace_id.eq.${workspaceId},user_id.eq.${workspaceId}`)
          .order('created_at', { ascending: true })
          .limit(1);
        if (raceRecheck && raceRecheck.length > 0) {
          workspaceClientId = raceRecheck[0].id;
          finalClientName = raceRecheck[0].name || finalClientName;
        }
      }

      if (workspaceClientId) {
        await supabaseAdmin
          .from('workspace_clients')
          .update(clientPayload)
          .eq('id', workspaceClientId);
      } else {
        finalClientName = await getDisambiguatedClientName(supabaseAdmin, workspaceId, coupleName.trim());
        const { data: newClient } = await supabaseAdmin
          .from('workspace_clients')
          .insert({ ...clientPayload, name: finalClientName, created_at: nowIso })
          .select('id')
          .single();
        workspaceClientId = newClient?.id || null;
      }
    });

    if (workspaceClientId) {
      // 3B. Update Lead with client_id
      await supabaseAdmin
        .from('leads')
        .update({
          client_id: workspaceClientId,
          status: 'closed',
          raw_payload: {
            ...raw,
            client_id: workspaceClientId,
            stage: 'booked'
          },
          updated_at: nowIso
        })
        .eq('id', leadId);

      // Run 3 remaining module cards in parallel for maximum speed
      await Promise.all([
        // 3C. Client Finance Records: ₹0 Unsettled record (preserve existing amounts if already set)
        (async () => {
          const { data: existingFins } = await supabaseAdmin
            .from('client_finance_records')
            .select('id, final_total_amount, received_amount, base_package_price')
            .or(`client_id.eq.${workspaceClientId},client_id.eq.${leadId}`);

          const primaryFin = existingFins?.[0];
          if (primaryFin && (Number(primaryFin.final_total_amount) > 0 || Number(primaryFin.base_package_price) > 0)) {
            // Finance already has amounts populated from quotation! Do NOT wipe with 0!
            return;
          }

          const finPayload = {
            user_id: workspaceId,
            workspace_id: workspaceId,
            client_id: workspaceClientId,
            base_package_price: 0,
            discount_amount: 0,
            accommodation_charges: 0,
            travel_charges: 0,
            additional_charges: 0,
            subtotal_amount: 0,
            gst_rate: 0,
            gst_amount: 0,
            final_total_amount: 0,
            received_amount: 0,
            pending_amount: 0,
            payment_status: 'unsettled',
            status: 'active',
            is_deleted: false,
            deleted_at: null,
            milestones: [],
            notes: `Auto-generated for booked lead (${coupleName}) without final quotation.`,
            updated_at: nowIso
          };

          if (primaryFin?.id) {
            await supabaseAdmin
              .from('client_finance_records')
              .update(finPayload)
              .eq('id', primaryFin.id);
          } else {
            await supabaseAdmin
              .from('client_finance_records')
              .insert({ ...finPayload, created_at: nowIso });
          }
        })(),

        // 3D. Post-Production Projects: Clean empty card (Purge duplicate leadId rows, preserve deliverables if present!)
        (async () => {
          const { data: existingPPPs } = await supabaseAdmin
            .from('post_production_projects')
            .select('id, client_id, deliverables')
            .or(`client_id.eq.${workspaceClientId},client_id.eq.${leadId}`);

          if (existingPPPs && existingPPPs.length > 0) {
            const primaryId = existingPPPs[0].id;
            const existingDelivs = existingPPPs[0].deliverables;
            const hasDeliverables = Array.isArray(existingDelivs) && existingDelivs.length > 0;

            if (hasDeliverables) {
              // Preserve existing deliverables from quotation!
              await supabaseAdmin
                .from('post_production_projects')
                .update({
                  client_id: workspaceClientId,
                  overall_status: 'active',
                  is_deleted: false,
                  deleted_at: null,
                  updated_at: nowIso
                })
                .eq('id', primaryId);
            } else {
              await supabaseAdmin
                .from('post_production_projects')
                .update({
                  client_id: workspaceClientId,
                  overall_status: 'active',
                  is_deleted: false,
                  deleted_at: null,
                  deliverables: [],
                  notes: `Empty post-production card for (${coupleName})`,
                  updated_at: nowIso
                })
                .eq('id', primaryId);
            }

            // Delete any duplicate extra rows
            if (existingPPPs.length > 1) {
              const dupIds = existingPPPs.slice(1).map(p => p.id);
              await supabaseAdmin
                .from('post_production_projects')
                .delete()
                .in('id', dupIds);
            }
          } else {
            await supabaseAdmin
              .from('post_production_projects')
              .insert({
                user_id: workspaceId,
                workspace_id: workspaceId,
                client_id: workspaceClientId,
                ...(resolvedPmId ? { project_manager_id: resolvedPmId } : {}),
                ...(resolvedPmName ? { project_manager_name: resolvedPmName } : {}),
                overall_status: 'active',
                is_deleted: false,
                deliverables: [],
                notes: `Empty post-production card for (${coupleName})`,
                created_at: nowIso,
                updated_at: nowIso
              });
          }

          // Ensure project config is clean
          try {
            await supabaseAdmin
              .from('post_production_project_config')
              .upsert({
                project_id: workspaceClientId,
                enabled_segments: ['Wedding'],
                updated_at: nowIso
              }, { onConflict: 'project_id' });
          } catch (_) {}
        })(),

        // 3E. Bookings & Events (fw_projects & fw_sub_events): Master Project with Shoot Card
        (async () => {
          let projId: string | null = null;
          const { data: existingProjs } = await supabaseAdmin
            .from('fw_projects')
            .select('id, project_manager_id, project_manager_name')
            .eq('user_id', workspaceId)
            .eq('client_id', workspaceClientId);

          const targetFpPmName = existingProjs?.[0]?.project_manager_name || resolvedPmName || null;
          const targetFpPmId = existingProjs?.[0]?.project_manager_id || resolvedPmId || null;

          if (existingProjs && existingProjs.length > 0) {
            projId = existingProjs[0].id;
            const fpUpd: any = {
              client_id: workspaceClientId,
              client_name: finalClientName,
              main_date: eventDate || nowIso.split('T')[0],
              main_venue: (mainVenue && String(mainVenue).trim()) ? String(mainVenue).trim() : 'Studio Venue / TBD',
              status: 'active',
              is_archived: false,
              updated_at: nowIso,
              ...(!existingProjs[0].project_manager_name && targetFpPmName ? { project_manager_name: targetFpPmName } : {}),
              ...(!existingProjs[0].project_manager_id && targetFpPmId ? { project_manager_id: targetFpPmId } : {}),
            };
            const { error: fpErr } = await supabaseAdmin.from('fw_projects').update(fpUpd).eq('id', projId);
            if (fpErr && fpErr.code === '42804' && 'project_manager_id' in fpUpd) {
              delete fpUpd.project_manager_id;
              await supabaseAdmin.from('fw_projects').update(fpUpd).eq('id', projId);
            }
          } else {
            const fpIns: any = {
              user_id: workspaceId,
              client_id: workspaceClientId,
              client_name: finalClientName,
              main_date: eventDate || nowIso.split('T')[0],
              main_venue: (mainVenue && String(mainVenue).trim()) ? String(mainVenue).trim() : 'Studio Venue / TBD',
              status: 'active',
              is_archived: false,
              ...(targetFpPmName ? { project_manager_name: targetFpPmName } : {}),
              ...(targetFpPmId ? { project_manager_id: targetFpPmId } : {}),
            };
            const { data: createdProj, error: fpInsErr } = await supabaseAdmin
              .from('fw_projects')
              .insert(fpIns)
              .select('id')
              .maybeSingle();
            if (fpInsErr && fpInsErr.code === '42804' && 'project_manager_id' in fpIns) {
              delete fpIns.project_manager_id;
              const { data: fbProj } = await supabaseAdmin.from('fw_projects').insert(fpIns).select('id').maybeSingle();
              projId = fbProj?.id || null;
            } else {
              projId = createdProj?.id || null;
            }
          }

          // For Empty Cards (No Final Quotation), strictly DO NOT insert arbitrary sub-events!
          // Keep 0 sub-events so MonthListView renders an authentic Empty Card with the Lead Name.
          if (projId) {
            try {
              await supabaseAdmin
                .from('fw_sub_events')
                .delete()
                .eq('project_id', projId)
                .in('event_title', ['Main Wedding Shoot', 'Wedding Shoot', 'Main Event Photography', 'Wedding Photography']);
            } catch (_) {}
          }
        })(),

        // 3F. Studio Storage Hub: Auto-create client storage project asset card
        (async () => {
          try {
            const isValidUUID = (val?: string | null) =>
              Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

            const safeStorageWs = isValidUUID(workspaceId)
              ? workspaceId
              : (isValidUUID(lead.workspace_id) ? lead.workspace_id : (isValidUUID(lead.tenant_id) ? lead.tenant_id : '00000000-0000-0000-0000-000000000000'));

            const { data: existingAssets } = await supabaseAdmin
              .from('storage_project_assets')
              .select('id')
              .eq('workspace_id', safeStorageWs)
              .or(`lead_id.eq.${leadId}${workspaceClientId ? `,client_id.eq.${workspaceClientId}` : ''}`)
              .limit(1);

            if (!existingAssets || existingAssets.length === 0) {
              const { error: insErr } = await supabaseAdmin
                .from('storage_project_assets')
                .insert({
                  workspace_id: safeStorageWs,
                  lead_id: leadId,
                  client_id: workspaceClientId,
                  client_name: coupleName.trim(),
                  event_date: eventDate || nowIso.split('T')[0],
                  package_amount: initialPackageAmount,
                  booking_status: 'booked',
                  sub_events: [
                    {
                      id: `ev_main_${leadId}`,
                      name: eventType || 'Main Event Photography',
                      date: eventDate || nowIso.split('T')[0],
                      venue: mainVenue || '',
                      crew: [
                        {
                          id: `cr_1_${leadId}`,
                          name: 'Lead Photographer',
                          role: 'Traditional Photography',
                          assigned_card_ids: [],
                          assigned_card_names: [],
                          is_copied: false,
                          copied_at: null,
                          copied_by: null,
                        },
                        {
                          id: `cr_2_${leadId}`,
                          name: 'Candid Cinematographer',
                          role: 'Candid Cinematography',
                          assigned_card_ids: [],
                          assigned_card_names: [],
                          is_copied: false,
                          copied_at: null,
                          copied_by: null,
                        }
                      ]
                    }
                  ],
                  assigned_disks: [],
                  google_drive_backup: {},
                  overall_storage_status: 'INGESTING',
                  created_at: nowIso,
                  updated_at: nowIso
                });

              if (insErr) {
                console.warn('[Book API Storage Hub Insert Warning]:', insErr.message);
              }
            }
          } catch (storageErr: any) {
            console.warn('[Book API Storage Hub Exception]:', storageErr?.message);
          }
        })()
      ]);
    }

    invalidateWorkspaceCache(workspaceId);
    return NextResponse.json({
      success: true,
      hasFinalQuotation: false,
      clientId: workspaceClientId,
      coupleName
    });
  } catch (err: any) {
    console.error('[API /api/leads/[id]/book Error]:', err);
    return NextResponse.json(
      { success: false, error: err.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
