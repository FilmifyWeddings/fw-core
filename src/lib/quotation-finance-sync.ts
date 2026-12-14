import type { ClientFinanceRecord, FinanceMilestoneItem } from '@/types';
import { supabaseAdmin } from '@/lib/supabase';
import { SUPER_ADMIN_ID } from '@/lib/auth/admin-guard';
import { parseQuotationDeliverables } from '@/lib/services/postProductionSyncService';
import { getDisambiguatedClientName } from '@/lib/name-disambiguation';
import { withLeadBookingLock } from '@/lib/lead-booking-lock';
import { getRoleShortCode, parseRoleAndNumber, formatRoleWithNumber, isRoleMatching } from '@/lib/workspace-settings';

export interface ExtractedQuotationFinancials {
  base_package_price: number;
  discount_amount: number;
  accommodation_charges: number;
  travel_charges: number;
  additional_charges: number;
  subtotal_amount: number;
  gst_rate: number;
  gst_amount: number;
  final_total_amount: number;
  received_amount: number;
  pending_amount: number;
  payment_status: 'paid' | 'partially_paid' | 'pending';
  milestones: FinanceMilestoneItem[];
  event_date?: string | null;
  event_type?: string | null;
}

/**
 * Normalizes any free-text date (e.g. "10 FEB 26", "10 Feb 2026", "10/02/2026", "2026-02-10", "Booking Date", "Event Day")
 * into standard HTML-compatible ISO format "YYYY-MM-DD".
 */
export function normalizeToIsoDate(rawDate?: any, fallbackDate?: string | null): string {
  const fallback = fallbackDate && fallbackDate.includes('-')
    ? fallbackDate.split('T')[0]
    : new Date().toISOString().split('T')[0];

  if (!rawDate) return fallback;

  const dateStr = String(rawDate).trim();
  if (!dateStr || dateStr.toLowerCase() === 'undefined' || dateStr.toLowerCase() === 'null' || dateStr.toLowerCase() === 'dd-mm-yyyy') {
    return fallback;
  }

  const lower = dateStr.toLowerCase();

  // Relative quotation payment step descriptors
  if (lower.includes('booking') || lower.includes('token') || lower.includes('advance') || lower.includes('signing')) {
    return fallbackDate ? fallbackDate.split('T')[0] : new Date().toISOString().split('T')[0];
  }
  if (lower.includes('wedding') || lower.includes('event') || lower.includes('stage') || lower.includes('shoot')) {
    return fallback;
  }
  if (lower.includes('delivery') || lower.includes('handover') || lower.includes('settlement') || lower.includes('final')) {
    try {
      const base = new Date(fallback);
      if (!isNaN(base.getTime())) {
        base.setDate(base.getDate() + 30);
        return base.toISOString().split('T')[0];
      }
    } catch (_) {}
    return fallback;
  }

  // Already YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return dateStr;
  }

  // Timestamp format like 2026-02-10T00:00:00.000Z
  if (dateStr.includes('T')) {
    return dateStr.split('T')[0];
  }

  const MONTHS: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
    jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
  };

  try {
    const parts = dateStr.split(/[\s\-\/\.]+/);
    if (parts.length === 3) {
      const p0 = parts[0];
      const p1 = parts[1].toLowerCase().slice(0, 3);
      const p2 = parts[2];

      // Case: "10 FEB 26" or "10-Feb-2026" or "10/Feb/2026"
      if (MONTHS[p1]) {
        const day = p0.padStart(2, '0');
        const month = MONTHS[p1];
        const year = p2.length === 2 ? `20${p2}` : p2;
        return `${year}-${month}-${day}`;
      }

      // Case: "FEB 10 2026"
      const p0m = p0.toLowerCase().slice(0, 3);
      if (MONTHS[p0m]) {
        const month = MONTHS[p0m];
        const day = p1.padStart(2, '0');
        const year = p2.length === 2 ? `20${p2}` : p2;
        return `${year}-${month}-${day}`;
      }

      // Case: DD/MM/YYYY or DD-MM-YYYY
      if (p2.length === 4 && !isNaN(Number(p0)) && !isNaN(Number(parts[1]))) {
        return `${p2}-${parts[1].padStart(2, '0')}-${p0.padStart(2, '0')}`;
      }

      // Case: DD/MM/YY
      if (p2.length === 2 && !isNaN(Number(p0)) && !isNaN(Number(parts[1]))) {
        return `20${p2}-${parts[1].padStart(2, '0')}-${p0.padStart(2, '0')}`;
      }
    }

    const parsed = new Date(dateStr);
    if (!isNaN(parsed.getTime())) {
      return parsed.toISOString().split('T')[0];
    }
  } catch (_) {}

  return fallback;
}

import { TEMPLATE_PLACEHOLDER_NAMES, isPlaceholderCoupleName } from '@/lib/quotation-defaults';
export { TEMPLATE_PLACEHOLDER_NAMES, isPlaceholderCoupleName };


/**
 * Normalizes sub-event titles by converting " & " or " and " to " + "
 * e.g. "Haldi & Engagement" -> "Haldi + Engagement", "Wedding & Reception" -> "Wedding + Reception"
 * Preserves all single events and existing "+" formats.
 */
export function normalizeSubEventTitle(title?: string | null): string {
  if (!title) return '';
  return String(title)
    .replace(/\s*&\s*/g, ' + ')
    .replace(/\s+and\s+/gi, ' + ')
    .trim();
}


/**
 * Extracts the primary couple name from any quotation content_json payload (cover page, meta, etc.),
 * prioritizing the couple name entered on the quotation over raw lead names,
 * while strictly ignoring template dummy placeholder names like 'YASH & TWINKLE' or 'Rahul & Neha'.
 */
export function extractCoupleNameFromQuotation(
  contentJson: any,
  fallbackName?: string | null
): string {
  const safeFallback = (fallbackName && !isPlaceholderCoupleName(fallbackName)) ? fallbackName.trim() : '';

  if (!contentJson || typeof contentJson !== 'object') {
    return safeFallback || 'Wedding Client';
  }

  const cover = contentJson.cover || {};
  const meta = contentJson.meta || {};

  // 1. Explicit couple name in cover (if not a placeholder)
  const coverCoupleName = typeof cover.coupleName === 'string' ? cover.coupleName.trim() : '';
  if (coverCoupleName && !isPlaceholderCoupleName(coverCoupleName)) {
    return coverCoupleName;
  }

  // 2. Groom & Bride combined from cover (if not a placeholder)
  const groom = typeof cover.groomName === 'string' ? cover.groomName.trim() : '';
  const bride = typeof cover.brideName === 'string' ? cover.brideName.trim() : '';
  if (groom && bride) {
    const combined = `${groom} & ${bride}`;
    if (!isPlaceholderCoupleName(combined)) {
      return combined;
    }
  }
  if (groom && !isPlaceholderCoupleName(groom)) return groom;
  if (bride && !isPlaceholderCoupleName(bride)) return bride;

  // 3. Fallback lead couple name if available
  if (safeFallback) {
    return safeFallback;
  }

  // 4. Client name in quotation root or meta
  const rootClient = typeof contentJson.client_name === 'string' ? contentJson.client_name.trim() : '';
  if (rootClient && !isPlaceholderCoupleName(rootClient)) {
    return rootClient;
  }

  const metaClient = typeof meta.client_name === 'string' ? meta.client_name.trim() : '';
  if (metaClient && !isPlaceholderCoupleName(metaClient)) {
    return metaClient;
  }

  const metaCouple = typeof meta.couple_name === 'string' ? meta.couple_name.trim() : '';
  if (metaCouple && !isPlaceholderCoupleName(metaCouple)) {
    return metaCouple;
  }

  // 5. Project name if it contains wedding couple
  const metaProj = typeof meta.project_name === 'string' ? meta.project_name.trim() : '';
  if (metaProj && (metaProj.includes('&') || metaProj.toLowerCase().includes('wedding'))) {
    const cleaned = metaProj.replace(/\bwedding\b/gi, '').replace(/\bphotography\b/gi, '').replace(/[-–—]/g, '').trim();
    if (cleaned && !isPlaceholderCoupleName(cleaned)) return cleaned;
  }

  return (coverCoupleName && !isPlaceholderCoupleName(coverCoupleName)) 
    ? coverCoupleName 
    : (safeFallback || fallbackName || 'Wedding Client').trim();
}

/**
 * Extracts and calculates exact financial numbers and payment milestones
 * from any quotation content_json payload (Airy proposal, classic, or custom).
 */
export function extractFinancialsFromQuotation(
  contentJson: any,
  fallbackEventDate?: string | null
): ExtractedQuotationFinancials {
  if (!contentJson || typeof contentJson !== 'object') {
    return {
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
      payment_status: 'pending',
      milestones: []
    };
  }

  // 1. Extract pricing page
  const pricing = contentJson.pricingPage || contentJson.pricing || {};
  const base = Math.max(0, Math.round(Number(pricing.basePrice ?? pricing.subTotalAmount ?? pricing.base ?? 0)));
  const discount = Math.max(0, Math.round(Number(pricing.discountAmount ?? pricing.discount ?? 0)));
  const accommodation = Math.max(0, Math.round(Number(pricing.accommodationCharges ?? pricing.accommodation ?? 0)));
  const travel = Math.max(0, Math.round(Number(pricing.travelCharges ?? pricing.travel ?? 0)));
  const customAddl = Array.isArray(pricing.additionalChargesList)
    ? pricing.additionalChargesList.reduce((sum: number, c: any) => sum + (Number(c?.amount) || 0), 0)
    : 0;
  const additional = Math.max(0, Math.round(Number(pricing.additionalCharges ?? pricing.additional ?? 0))) + customAddl;

  // Calculate gross / subtotal
  let subtotal = Math.max(0, base - discount + accommodation + travel + additional);
  if (subtotal === 0 && pricing.subTotalAmount) {
    subtotal = Math.max(0, Math.round(Number(pricing.subTotalAmount)));
  }

  const gstRate = Math.max(0, Number(pricing.gstPct ?? pricing.gstPercent ?? 0));
  const gstAmount = Math.round((subtotal * gstRate) / 100);
  const finalTotal = subtotal + gstAmount;

  // 2. Extract Event Date & Type from cover
  const cover = contentJson.cover || {};
  let rawEventDate = cover.eventDate || cover.weddingDate || cover.wedding_date || fallbackEventDate || null;
  const eventDate = rawEventDate ? normalizeToIsoDate(rawEventDate, fallbackEventDate) : null;
  const eventType = cover.eventType || contentJson.eventGroup || 'Wedding Photography';

  // 3. Extract payment schedule / milestones
  const schedule = contentJson.paymentTermsPage 
    || contentJson.paymentTerms 
    || contentJson.payment_terms 
    || contentJson.payment_schedule 
    || contentJson.paymentSchedule 
    || contentJson.pages?.paymentTermsPage
    || {};
  const rawSteps = Array.isArray(schedule) 
    ? schedule 
    : (Array.isArray(schedule.steps) ? schedule.steps : (Array.isArray(schedule.items) ? schedule.items : []));

  let milestones: FinanceMilestoneItem[] = [];
  let calculatedReceived = 0;

  if (rawSteps.length > 0) {
    milestones = rawSteps.map((step: any, idx: number) => {
      const stepName = String(step.stepName || step.name || step.title || step.step || step.label || `Milestone ${idx + 1}`).trim();
      let stepAmount = Number(step.amount ?? step.price ?? step.val ?? 0);

      // If amount is 0 but percentage string is provided (e.g. "30%"), calculate from final total
      if (stepAmount === 0 && (step.pct || step.percent)) {
        const pctNum = parseFloat(String(step.pct || step.percent).replace('%', ''));
        if (!isNaN(pctNum) && pctNum > 0) {
          stepAmount = Math.round((finalTotal * pctNum) / 100);
        }
      }

      stepAmount = Math.round(stepAmount);

      const statusLower = String(step.status || 'pending').toLowerCase();
      const isCompleted = statusLower === 'completed' || statusLower === 'paid' || statusLower === 'received';
      const status: 'completed' | 'pending' = isCompleted ? 'completed' : 'pending';

      const rawStepDate = step.date || step.due_date || step.dueDate || eventDate;
      const dueDate = normalizeToIsoDate(rawStepDate, eventDate);
      const paymentMode = step.payment_mode || step.paymentMode || 'UPI';
      const paidDate = isCompleted ? normalizeToIsoDate(step.paid_date || step.paidDate || rawStepDate, dueDate) : null;

      if (isCompleted) {
        calculatedReceived += Math.max(0, stepAmount);
      }

      return {
        id: step.id || `m_${idx + 1}_${Date.now()}`,
        step_name: stepName,
        title: stepName,
        due_date: dueDate,
        amount: stepAmount,
        status,
        payment_mode: paymentMode,
        paid_date: paidDate
      };
    });
  }

  const receivedAmount = Math.max(0, calculatedReceived);
  const pendingAmount = Math.max(0, finalTotal - receivedAmount);
  const paymentStatus: 'paid' | 'partially_paid' | 'pending' =
    pendingAmount === 0 && finalTotal > 0
      ? 'paid'
      : receivedAmount > 0
      ? 'partially_paid'
      : 'pending';

  return {
    base_package_price: base,
    discount_amount: discount,
    accommodation_charges: accommodation,
    travel_charges: travel,
    additional_charges: additional,
    subtotal_amount: subtotal,
    gst_rate: gstRate,
    gst_amount: gstAmount,
    final_total_amount: finalTotal,
    received_amount: receivedAmount,
    pending_amount: pendingAmount,
    payment_status: paymentStatus,
    milestones,
    event_date: eventDate,
    event_type: eventType
  };
}

/**
 * Strictly finds ONLY the marked Final Quotation for a given lead ID.
 * Returns null if no quotation is explicitly marked as final or chosen by user.
 */
export async function findFinalQuotationForLead(supabaseClient: any, leadId: string) {
  if (!leadId) return null;

  try {
    const leadShortId = leadId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
    
    // 1. Check leads table for final_quotation_id (both direct column and raw_payload)
    let targetFinalId: string | null = null;
    try {
      const { data: lead } = await supabaseClient
        .from('leads')
        .select('final_quotation_id, quotation_id, raw_payload')
        .eq('id', leadId)
        .maybeSingle();

      targetFinalId = lead?.final_quotation_id || (lead as any)?.raw_payload?.final_quotation_id || null;
    } catch (_) {}

    // 2. Fetch docs from quotation_documents for this lead
    const { data: docs, error: docErr } = await supabaseClient
      .from('quotation_documents')
      .select('id, template_id, lead_id, version, lead_version, content_json, created_at, updated_at')
      .or(`lead_id.eq.${leadId},template_id.ilike.%${leadShortId}%`)
      .order('created_at', { ascending: false });

    if (!docErr && docs && docs.length > 0) {
      // Priority A: Direct match with targetFinalId
      if (targetFinalId) {
        const match = docs.find((d: any) => 
          d.template_id === targetFinalId || 
          d.id === targetFinalId ||
          (d.template_id && (targetFinalId.includes(d.template_id) || d.template_id.includes(targetFinalId)))
        );
        if (match) return match;
      }

      // Priority B: Any document with is_final = true in content_json
      const finalDoc = docs.find((d: any) => d.content_json?.is_final === true || d.is_final === true);
      if (finalDoc) return finalDoc;
    }

    // 3. Fallback: Check quotations table for is_final or accepted status
    try {
      const { data: quotes } = await supabaseClient
        .from('quotations')
        .select('id, quotation_number, client_id, client_name, title, status, financials, content_json, is_final, updated_at')
        .or(`client_id.eq.${leadId},quotation_number.ilike.%${leadShortId}%`)
        .order('updated_at', { ascending: false });

      if (quotes && quotes.length > 0) {
        const finalQuote = quotes.find((q: any) => 
          q.is_final === true || 
          q.status === 'accepted' || 
          (targetFinalId && (q.id === targetFinalId || q.quotation_number === targetFinalId))
        );

        if (finalQuote) {
          return {
            id: finalQuote.id,
            template_id: finalQuote.quotation_number || finalQuote.id,
            lead_id: leadId,
            version: 1,
            content_json: finalQuote.content_json || {
              pricingPage: {
                basePrice: finalQuote.financials?.total_amount || 0,
                totalAmount: finalQuote.financials?.total_amount || 0
              }
            },
            created_at: finalQuote.updated_at,
            updated_at: finalQuote.updated_at
          };
        }
      }
    } catch (_) {}
  } catch (err) {
    console.warn('[QuotationSync] Error finding final quotation for lead:', err);
  }

  return null;
}

/**
 * Retrieves all quotation versions for a lead, formatted with extracted financials.
 */
export async function findAllQuotationsForLead(supabaseClient: any, leadId: string) {
  if (!leadId) return [];

  try {
    const leadShortId = leadId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
    const { data: docs, error: docErr } = await supabaseClient
      .from('quotation_documents')
      .select('id, template_id, lead_id, version, lead_version, content_json, created_at, updated_at')
      .or(`lead_id.eq.${leadId},template_id.ilike.%${leadShortId}%`)
      .order('created_at', { ascending: false });

    if (!docErr && docs && docs.length > 0) {
      return docs.map((d: any) => {
        const v = Number(d.lead_version || d.version || 1);
        const financials = d.content_json ? extractFinancialsFromQuotation(d.content_json) : null;
        const couple = extractCoupleNameFromQuotation(d.content_json, '');
        return {
          id: d.id,
          template_id: d.template_id,
          version: v,
          title: couple ? `${couple} (V${v})` : `Quotation Version ${v}`,
          is_final: d.content_json?.is_final === true || d.is_final === true,
          created_at: d.created_at,
          financials
        };
      });
    }
  } catch (err) {
    console.warn('[QuotationSync] Error finding all quotations for lead:', err);
  }

  return [];
}

/**
 * Finds the latest quotation document for a given lead ID.
 */
export async function findLatestQuotationForLead(supabaseClient: any, leadId: string) {
  if (!leadId) return null;

  try {
    const finalDoc = await findFinalQuotationForLead(supabaseClient, leadId);
    if (finalDoc) return finalDoc;

    const { data: docs, error: docErr } = await supabaseClient
      .from('quotation_documents')
      .select('id, template_id, lead_id, version, lead_version, content_json, created_at, updated_at')
      .or(`lead_id.eq.${leadId},template_id.eq.FW-L-${leadId},template_id.eq.FW-Q-${leadId}`)
      .order('created_at', { ascending: false });

    if (!docErr && docs && docs.length > 0) {
      // Find highest version or latest created
      const sorted = [...docs].sort((a: any, b: any) => {
        const verA = Number(a.lead_version || a.version || 0);
        const verB = Number(b.lead_version || b.version || 0);
        if (verA !== verB) return verB - verA;
        return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
      });
      return sorted[0];
    }

    // Fallback: check quotations table
    const { data: quotes } = await supabaseClient
      .from('quotations')
      .select('id, quotation_number, client_id, client_name, title, status, financials, content_json, updated_at')
      .or(`client_id.eq.${leadId},quotation_number.eq.FW-L-${leadId},quotation_number.eq.FW-Q-${leadId}`)
      .order('updated_at', { ascending: false });

    if (quotes && quotes.length > 0) {
      return {
        id: quotes[0].id,
        template_id: quotes[0].quotation_number,
        lead_id: leadId,
        version: 1,
        content_json: quotes[0].content_json || {
          pricingPage: {
            basePrice: quotes[0].financials?.total_amount || 0
          }
        },
        created_at: quotes[0].updated_at,
        updated_at: quotes[0].updated_at
      };
    }
  } catch (err) {
    console.warn('[QuotationSync] Error finding latest quotation for lead:', err);
  }

  return null;
}

/**
 * Synchronizes a lead's latest quotation to its linked client & finance records.
 */
export async function syncLeadQuotationToFinance(
  supabaseClient: any,
  leadId: string,
  clientId: string,
  workspaceId: string
) {
  if (!leadId || !clientId) return null;

  try {
    const latestQuote = await findLatestQuotationForLead(supabaseClient, leadId);
    if (!latestQuote || !latestQuote.content_json) return null;

    const financials = extractFinancialsFromQuotation(latestQuote.content_json);

    // 1. Update workspace_clients total & paid amount
    await supabaseClient
      .from('workspace_clients')
      .update({
        total_package_amount: financials.final_total_amount,
        paid_amount: financials.received_amount,
        event_type: financials.event_type || undefined,
        updated_at: new Date().toISOString()
      })
      .eq('id', clientId);

    // 2. Upsert client_finance_records
    const financePayload = {
      user_id: workspaceId,
      workspace_id: workspaceId,
      client_id: clientId,
      base_package_price: financials.base_package_price,
      discount_amount: financials.discount_amount,
      accommodation_charges: financials.accommodation_charges,
      travel_charges: financials.travel_charges,
      additional_charges: financials.additional_charges,
      subtotal_amount: financials.subtotal_amount,
      gst_rate: financials.gst_rate,
      gst_amount: financials.gst_amount,
      final_total_amount: financials.final_total_amount,
      received_amount: financials.received_amount,
      pending_amount: financials.pending_amount,
      payment_status: financials.payment_status,
      milestones: financials.milestones,
      updated_at: new Date().toISOString()
    };

    const { data: existing } = await supabaseClient
      .from('client_finance_records')
      .select('id')
      .eq('client_id', clientId)
      .maybeSingle();

    if (existing) {
      await supabaseClient
        .from('client_finance_records')
        .update(financePayload)
        .eq('client_id', clientId);
    } else {
      await supabaseClient
        .from('client_finance_records')
        .insert([{ ...financePayload, created_at: new Date().toISOString() }]);
    }

    return financials;
  } catch (err) {
    console.error('[QuotationSync] Exception syncing quotation to finance:', err);
    return null;
  }
}

export interface ExtractedSubEvent {
  event_title: string;
  event_date: string;
  is_date_tbd?: boolean;
  venue_name?: string | null;
  venue_map_link?: string | null;
  roll_call_time?: string | null;
  dismissal_estimate_time?: string | null;
  shift_hours_slot?: string | null;
  operational_notes?: string | null;
  roles: string[];
}

export function isNonCrewItem(str: string): boolean {
  const lower = String(str || '').toLowerCase().trim();
  return (
    lower.includes('changing room') ||
    lower.includes('portable changing') ||
    lower.includes('vanity') ||
    lower.includes('makeup room') ||
    lower.includes('dressing room') ||
    lower.includes('tent') ||
    lower.includes('props')
  );
}

/**
 * Normalizes a role string into a standard Crew Role title (e.g. "Cinematic" -> "Cinematographer").
 */
export function normalizeRoleName(rawRole: string): string {
  const trimmed = String(rawRole || '').trim();
  if (!trimmed || isNonCrewItem(trimmed)) return '';

  const lower = trimmed.toLowerCase();

  // Cinematography / Cinematic
  if (lower.includes('cinemat') || lower.includes('cinematic')) {
    return 'Cinematographer';
  }
  // Candid Photography
  if (lower.includes('candid')) {
    return 'Candid Photographer';
  }
  // Traditional Photography
  if (lower.includes('traditional') && (lower.includes('photo') || !lower.includes('video'))) {
    return 'Traditional Photographer';
  }
  // Traditional Video
  if (lower.includes('traditional') && (lower.includes('video') || lower.includes('movie'))) {
    return 'Traditional Videographer';
  }
  // Drone
  if (lower.includes('drone')) {
    return 'Drone Pilot';
  }
  // Assistant
  if (lower.includes('assistant') || lower.includes('helper') || lower.includes('light')) {
    return 'Assistant';
  }
  // Reels
  if (lower.includes('reel')) {
    return 'Reels Creator';
  }
  // Family
  if (lower.includes('family')) {
    return 'Family Photographer';
  }

  // Strip trailing plural 's' if not ending in 'ss'
  let clean = trimmed;
  if (clean.length > 3 && clean.endsWith('s') && !clean.endsWith('ss')) {
    clean = clean.slice(0, -1);
  }

  return clean;
}

function parseStringCrewRequirement(str: string): { role: string; count: number }[] {
  const trimmed = str.trim();
  if (!trimmed || isNonCrewItem(trimmed)) return [];

  // Split multiple lines or comma-separated roles if any
  if (trimmed.includes('\n') || (trimmed.includes(',') && !trimmed.includes('('))) {
    const parts = trimmed.split(/[\n,]+/).map(p => p.trim()).filter(Boolean);
    const result: { role: string; count: number }[] = [];
    for (const p of parts) {
      result.push(...parseStringCrewRequirement(p));
    }
    return result;
  }

  // 1. Prefix count: e.g. "2 Cinematographers", "2x Drone Pilot", "2 - Assistant", "2: Cinematic"
  const prefixMatch = trimmed.match(/^(\d+)\s*(?:x|\*|:|-)?\s+(.+)$/i);
  if (prefixMatch) {
    if (isNonCrewItem(prefixMatch[2])) return [];
    const count = Math.max(1, parseInt(prefixMatch[1], 10) || 1);
    const role = normalizeRoleName(prefixMatch[2]);
    return role ? [{ role, count }] : [];
  }

  // 2. Suffix count with separator: e.g. "Cinematographer x 2", "Cinematic (2)", "Assistant: 2", "Cinematic - 2"
  const suffixMatch = trimmed.match(/^(.+?)\s*(?:x|\*|:|-|\()\s*(\d+)\s*\)?$/i);
  if (suffixMatch) {
    if (isNonCrewItem(suffixMatch[1])) return [];
    const role = normalizeRoleName(suffixMatch[1]);
    const count = Math.max(1, parseInt(suffixMatch[2], 10) || 1);
    return role ? [{ role, count }] : [];
  }

  // 3. Trailing space + number: e.g. "Cinematographer 2", "Assistant 1"
  const trailingMatch = trimmed.match(/^(.+?)\s+(\d+)$/);
  if (trailingMatch) {
    if (isNonCrewItem(trailingMatch[1])) return [];
    const role = normalizeRoleName(trailingMatch[1]);
    const count = Math.max(1, parseInt(trailingMatch[2], 10) || 1);
    return role ? [{ role, count }] : [];
  }

  // Default: count 1
  const role = normalizeRoleName(trimmed);
  return role ? [{ role, count: 1 }] : [];
}

/**
 * Parses any requirement representation (object, string with prefix/suffix count, etc.)
 * and returns the normalized role name along with the exact count.
 */
export function parseCrewRequirement(req: any): { role: string; count: number }[] {
  if (!req) return [];

  // If object with name and qty / count
  if (typeof req === 'object' && req !== null) {
    const rawName = String(req.name || req.role || req.title || '').trim();
    if (isNonCrewItem(rawName)) return [];
    let count = Math.max(1, parseInt(String(req.qty ?? req.count ?? req.quantity ?? 1), 10) || 1);

    // If count is 1, check if the string inside name has an embedded count (e.g. name: "2 Cinematographers")
    if (count === 1 && rawName) {
      const parsedFromName = parseStringCrewRequirement(rawName);
      if (parsedFromName.length > 0) {
        return parsedFromName;
      }
    }

    const role = normalizeRoleName(rawName || 'Crew');
    return role ? [{ role, count }] : [];
  }

  // If string
  if (typeof req === 'string') {
    return parseStringCrewRequirement(req);
  }

  return [];
}

/**
 * Extracts structured sub-events, dates, timings, venues, slots, notes, and crew
 * from any quotation content_json payload (Airy proposal, classic, or custom).
 * Respects crew count multipliers (e.g. Cinematic: 2 -> 2 slots).
 */
export function extractSubEventsFromQuotation(
  contentJson: any,
  fallbackEventDate?: string | null,
  fallbackVenue?: string | null
): ExtractedSubEvent[] {
  if (!contentJson || typeof contentJson !== 'object') return [];

  const subEvents: ExtractedSubEvent[] = [];

  // 1. Functions Page (Modern Quotation Builder)
  const funcPage = contentJson.functionsPage || contentJson.functions || {};
  const funcItems = Array.isArray(funcPage.items) ? funcPage.items : (Array.isArray(funcPage) ? funcPage : []);

  if (funcItems.length > 0) {
    for (const item of funcItems) {
      const title = normalizeSubEventTitle(item.name || item.title || item.event_title || 'Wedding Event');
      const isDateTbd = Boolean(item.dateNotFixed || !item.date || String(item.date).toLowerCase().includes('tbd') || String(item.date).toLowerCase().includes('not fixed'));
      const date = item.date ? normalizeToIsoDate(item.date, fallbackEventDate) : (fallbackEventDate || new Date().toISOString().split('T')[0]);
      const venue = String(item.location || item.venue || fallbackVenue || '').trim();
      const startTime = String(item.startTime || item.start_time || item.time || '10:00 AM').trim();
      const endTime = String(item.endTime || item.end_time || '06:00 PM').trim();
      const slot = String(item.durationSlot || item.slot || item.shift || 'Full Day').trim();
      const notes = String(item.notes || item.description || '').trim();

      // Extract required crew roles with multiplier expansion
      const roles: string[] = [];
      const rawRequirements = Array.isArray(item.requirements)
        ? item.requirements
        : (Array.isArray(item.crew) ? item.crew : (Array.isArray(item.roles) ? item.roles : []));

      if (rawRequirements.length > 0) {
        for (const req of rawRequirements) {
          const parsedList = parseCrewRequirement(req);
          for (const p of parsedList) {
            for (let c = 0; c < p.count; c++) {
              roles.push(p.role);
            }
          }
        }
      }

      subEvents.push({
        event_title: title,
        event_date: date,
        is_date_tbd: isDateTbd,
        venue_name: venue || null,
        roll_call_time: startTime,
        dismissal_estimate_time: endTime,
        shift_hours_slot: slot,
        operational_notes: notes || null,
        roles: roles.length > 0 ? roles : ['Traditional Photographer', 'Cinematographer']
      });
    }
  }

  // 2. Shoot Details Page (Pre-Wedding Shoot) - if shootDetails exists and is enabled
  const hasShootInSequence = !Array.isArray(contentJson.pageSequence) || contentJson.pageSequence.length === 0 || contentJson.pageSequence.some((p: any) => p?.type === 'shootDetails' || p?.id === 'shootDetails');
  const isShootEnabled = hasShootInSequence && contentJson.shootDetails?.enabled !== false && contentJson.shootDetails?.visible !== false;

  if (isShootEnabled && contentJson.shootDetails && (contentJson.shootDetails.heading || contentJson.shootDetails.daysText || contentJson.shootDetails.date || contentJson.shootDetails.location || contentJson.shootDetails.crewText)) {
    const shoot = contentJson.shootDetails;
    const shootTitle = normalizeSubEventTitle(shoot.heading || 'Pre-Wedding Shoot');
    const alreadyExists = subEvents.some(s => s.event_title.toLowerCase() === shootTitle.toLowerCase());
    if (!alreadyExists) {
      const shootRoles: string[] = [];
      if (shoot.crewText) {
        const lines = String(shoot.crewText).split('\n').map(l => l.trim()).filter(Boolean);
        for (const line of lines) {
          const parsedList = parseCrewRequirement(line);
          for (const p of parsedList) {
            for (let c = 0; c < p.count; c++) {
              shootRoles.push(p.role);
            }
          }
        }
      }

      const rawShootDate = shoot.date || shoot.eventDate || shoot.shootDate || null;
      const isDateTbd = !rawShootDate || String(rawShootDate).toLowerCase().includes('tbd') || String(rawShootDate).toLowerCase().includes('not fixed');
      const shootDate = rawShootDate ? normalizeToIsoDate(rawShootDate, fallbackEventDate) : 'Date Not Fixed';

      subEvents.push({
        event_title: shootTitle,
        event_date: shootDate,
        is_date_tbd: isDateTbd,
        venue_name: shoot.location || shoot.venue || fallbackVenue || null,
        roll_call_time: '09:00 AM',
        dismissal_estimate_time: '06:00 PM',
        shift_hours_slot: shoot.daysText || '1 Day Shoot',
        // Operational notes for the event should be operational notes/description, NOT deliverables!
        operational_notes: shoot.notes || shoot.description || null,
        roles: shootRoles.length > 0 ? shootRoles : ['Candid Photographer', 'Cinematographer']
      });
    }
  }

  // 3. Fallback: Classic events / event_schedule / wedding_events
  if (subEvents.length === 0) {
    const rawList = contentJson.events || contentJson.event_schedule || contentJson.wedding_events || [];
    if (Array.isArray(rawList) && rawList.length > 0) {
      for (const ev of rawList) {
        const title = normalizeSubEventTitle(ev.title || ev.name || ev.event_name || 'Wedding Event');
        const date = ev.date || ev.event_date ? normalizeToIsoDate(ev.date || ev.event_date, fallbackEventDate) : (fallbackEventDate || new Date().toISOString().split('T')[0]);
        const venue = String(ev.venue || ev.location || fallbackVenue || '').trim();
        const startTime = String(ev.start_time || ev.time || '10:00 AM').trim();
        const endTime = String(ev.end_time || '06:00 PM').trim();
        const slot = String(ev.slot || ev.shift || 'Full Day').trim();
        const notes = String(ev.notes || ev.description || '').trim();

        const roles: string[] = [];
        const rawCrew = Array.isArray(ev.crew) ? ev.crew : (Array.isArray(ev.roles) ? ev.roles : []);
        if (rawCrew.length > 0) {
          for (const req of rawCrew) {
            const parsedList = parseCrewRequirement(req);
            for (const p of parsedList) {
              for (let c = 0; c < p.count; c++) {
                roles.push(p.role);
              }
            }
          }
        }

        subEvents.push({
          event_title: title,
          event_date: date,
          venue_name: venue || null,
          roll_call_time: startTime,
          dismissal_estimate_time: endTime,
          shift_hours_slot: slot,
          operational_notes: notes || null,
          roles: roles.length > 0 ? roles : ['Traditional Photographer', 'Cinematographer']
        });
      }
    }
  }

  return subEvents;
}

/**
 * Synchronizes quotation sub-events (dates, timings, venue, slots, notes, crew)
 * into Team Manager / Bookings & Events (fw_projects + fw_sub_events + fw_assignments).
 * Non-destructively preserves already assigned crew members slot-by-slot.
 */
export async function syncQuotationToTeamManagerEvents(
  supabaseClient: any,
  leadId: string,
  contentJson: any,
  clientName: string,
  workspaceId: string,
  fallbackEventDate?: string | null,
  fallbackVenue?: string | null,
  clientId?: string | null,
  allowCreateNewProject: boolean = true,
  replacePreviousSync: boolean = false
) {
  if (!clientName || !contentJson) return null;

  try {
    const extractedEvents = extractSubEventsFromQuotation(contentJson, fallbackEventDate, fallbackVenue);
    if (extractedEvents.length === 0) {
      extractedEvents.push({
        event_title: 'Main Wedding Shoot',
        event_date: fallbackEventDate || new Date().toISOString().split('T')[0],
        venue_name: (fallbackVenue && String(fallbackVenue).trim()) ? String(fallbackVenue).trim() : 'Studio Venue / TBD',
        venue_map_link: '',
        roll_call_time: '10:00 AM',
        dismissal_estimate_time: '06:00 PM',
        shift_hours_slot: 'Full Day',
        operational_notes: '',
        roles: []
      });
    }

    // Deduplicate extractedEvents strictly by normalized event_title and event_date
    const uniqueEvents: ExtractedSubEvent[] = [];
    const seenEventKeys = new Set<string>();
    for (const ev of extractedEvents) {
      const key = `${ev.event_title.trim().toLowerCase()}_${ev.event_date || ''}`;
      if (!seenEventKeys.has(key)) {
        seenEventKeys.add(key);
        uniqueEvents.push(ev);
      }
    }

    // 1. Find or create master project in fw_projects scoped strictly by workspaceId and clientId
    let targetProjectId: string | null = null;
    let existingProjects: any[] = [];

    if (clientId) {
      const { data } = await supabaseClient
        .from('fw_projects')
        .select('id, client_name, project_manager_name, project_manager_id, client_id')
        .eq('user_id', workspaceId)
        .eq('client_id', clientId);
      existingProjects = data || [];
    }

    const firstSubEventDate = uniqueEvents[0]?.event_date || fallbackEventDate || new Date().toISOString().split('T')[0];
    const firstSubEventVenue = (uniqueEvents[0]?.venue_name && String(uniqueEvents[0].venue_name).trim()) || (fallbackVenue && String(fallbackVenue).trim()) || 'Studio Venue / TBD';

    if (existingProjects && existingProjects.length > 0) {
      targetProjectId = existingProjects[0].id;
      const dupIds = existingProjects.length > 1 ? existingProjects.slice(1).map((p: any) => p.id) : [];

      await Promise.all([
        // Clean up duplicate fw_projects if any exist
        ...(dupIds.length > 0
          ? [
              (async () => {
                try {
                  await Promise.all([
                    supabaseClient.from('fw_assignments').delete().in('project_id', dupIds),
                    supabaseClient.from('fw_sub_events').delete().in('project_id', dupIds)
                  ]);
                  await supabaseClient.from('fw_projects').delete().in('id', dupIds);
                } catch (_) {}
              })()
            ]
          : []),
        // Update client_name to couple name, main date & venue, and link client_id
        supabaseClient
          .from('fw_projects')
          .update({
            client_name: clientName.trim(),
            client_id: clientId || existingProjects[0].client_id || null,
            main_date: firstSubEventDate,
            main_venue: firstSubEventVenue,
            updated_at: new Date().toISOString()
          })
          .eq('id', targetProjectId)
      ]);
    } else if (allowCreateNewProject) {
      let wcPmId: string | null = null;
      let wcPmName: string | null = null;
      if (clientId) {
        try {
          const { data: wcPm } = await supabaseClient
            .from('workspace_clients')
            .select('project_manager_id, project_manager_name')
            .eq('id', clientId)
            .maybeSingle();
          wcPmId = wcPm?.project_manager_id || null;
          wcPmName = wcPm?.project_manager_name || null;
        } catch (_) {}
      }
      const fpPayload: any = {
        client_name: clientName.trim(),
        client_id: clientId || null,
        main_date: firstSubEventDate,
        main_venue: firstSubEventVenue,
        user_id: workspaceId,
        status: 'active',
        ...(wcPmName ? { project_manager_name: wcPmName } : {}),
        ...(wcPmId ? { project_manager_id: wcPmId } : {}),
      };
      const { data: newProj, error: projErr } = await supabaseClient
        .from('fw_projects')
        .insert([fpPayload])
        .select()
        .single();

      if (projErr && projErr.code === '42804' && 'project_manager_id' in fpPayload) {
        delete fpPayload.project_manager_id;
        const { data: fbProj, error: fbErr } = await supabaseClient.from('fw_projects').insert([fpPayload]).select().single();
        if (fbErr) throw fbErr;
        if (fbProj) targetProjectId = fbProj.id;
      } else if (projErr) {
        throw projErr;
      } else if (newProj) {
        targetProjectId = newProj.id;
      }
    } else {
      return null;
    }

    if (!targetProjectId) return null;

    // 2. Fetch existing sub-events & assignments in parallel to update in-place NON-DESTRUCTIVELY
    const [{ data: existingSubEvents }, { data: existingAssignments }] = await Promise.all([
      supabaseClient
        .from('fw_sub_events')
        .select('*')
        .eq('project_id', targetProjectId),
      supabaseClient
        .from('fw_assignments')
        .select('*')
        .eq('project_id', targetProjectId)
    ]);

    const existingSubEventsList = existingSubEvents || [];
    const existingAssignmentsList = existingAssignments || [];
    const usedExistingSubEventIds = new Set<string>();

    // Helper to resolve canonical uppercase short code / base role key
    const getCanonicalRoleKey = (roleStr?: string | null): string => {
      if (!roleStr) return '';
      const { baseRole } = parseRoleAndNumber(roleStr);
      const clean = baseRole.trim();
      if (!clean) return '';
      const code = getRoleShortCode(clean);
      return (code || clean).toUpperCase().trim();
    };

    // 3. Process each unique event from quotation NON-DESTRUCTIVELY (compute plan synchronously, execute writes in parallel)
    const eventWriteTasks: Promise<any>[] = [];

    for (let i = 0; i < uniqueEvents.length; i++) {
      const ev = uniqueEvents[i];
      const isDateTbd = Boolean(ev.is_date_tbd || !ev.event_date || ev.event_date === 'Date Not Fixed' || ev.event_date.toLowerCase().includes('tbd'));
      const evDate = isDateTbd ? null : ev.event_date;
      const evTitleNorm = ev.event_title.trim().toLowerCase();

      // Find matching existing sub-event:
      // 1. Exact title match
      let matchedSe = existingSubEventsList.find((se: any) => !usedExistingSubEventIds.has(se.id) && se.event_title?.trim().toLowerCase() === evTitleNorm);
      // 2. Same date match
      if (!matchedSe && evDate) {
        matchedSe = existingSubEventsList.find((se: any) => !usedExistingSubEventIds.has(se.id) && se.event_date === evDate);
      }
      // 3. Fuzzy title match (e.g. Wedding vs Wedding & Reception)
      if (!matchedSe) {
        matchedSe = existingSubEventsList.find((se: any) => !usedExistingSubEventIds.has(se.id) && (
          (se.event_title || '').toLowerCase().includes(evTitleNorm) ||
          evTitleNorm.includes((se.event_title || '').toLowerCase())
        ));
      }

      if (matchedSe) {
        usedExistingSubEventIds.add(matchedSe.id);
        const subEventId = matchedSe.id;

        // Group existing roles by canonical key (e.g. 'Cinematic Videographer' -> 'CV')
        const existingRolesMap = new Map<string, { preferredName: string; maxSlot: number; rawCount: number; seenBaseRoles: Set<string> }>();
        (matchedSe.roles || []).forEach((r: string) => {
          const trimmed = String(r || '').trim();
          if (!trimmed) return;
          const { baseRole, number } = parseRoleAndNumber(trimmed);
          const cKey = getCanonicalRoleKey(baseRole);
          if (!cKey) return;
          const ex = existingRolesMap.get(cKey);
          const slot = number > 1 ? number : 1;
          if (!ex) {
            existingRolesMap.set(cKey, {
              preferredName: baseRole,
              maxSlot: slot,
              rawCount: 1,
              seenBaseRoles: new Set([baseRole.toLowerCase()])
            });
          } else {
            const baseLower = baseRole.toLowerCase();
            const isSynonymAlias = !ex.seenBaseRoles.has(baseLower) && slot === 1 && ex.maxSlot >= 1;
            ex.seenBaseRoles.add(baseLower);
            if (!isSynonymAlias) {
              ex.maxSlot = Math.max(ex.maxSlot, slot, ex.rawCount + 1);
              ex.rawCount += 1;
            } else {
              ex.maxSlot = Math.max(ex.maxSlot, slot);
            }
            if (baseRole.length > ex.preferredName.length) {
              ex.preferredName = baseRole;
            }
          }
        });

        // Also group roles requested in quotation ev.roles
        const evRolesCount = new Map<string, { preferredName: string; count: number }>();
        (ev.roles || []).forEach((r: string) => {
          const trimmed = String(r || '').trim();
          if (!trimmed) return;
          const { baseRole } = parseRoleAndNumber(trimmed);
          const cKey = getCanonicalRoleKey(baseRole);
          if (!cKey) return;
          const ex = evRolesCount.get(cKey);
          if (ex) {
            ex.count += 1;
          } else {
            evRolesCount.set(cKey, { preferredName: baseRole, count: 1 });
          }
        });

        // When replacing a previous Final Quotation, strictly use V2's roles & timings (removing deleted crew/slots);
        // otherwise preserve the union of existing & quotation roles non-destructively.
        const allCanonicalKeys = replacePreviousSync
          ? new Set([...evRolesCount.keys()])
          : new Set([...existingRolesMap.keys(), ...evRolesCount.keys()]);
        const mergedRoles: string[] = [];

        allCanonicalKeys.forEach(cKey => {
          const ex = existingRolesMap.get(cKey);
          const evItem = evRolesCount.get(cKey);
          const count = replacePreviousSync
            ? (evItem?.count || 0)
            : Math.max(ex?.maxSlot || 0, evItem?.count || 0);
          const preferredName = evItem?.preferredName || ex?.preferredName || cKey;
          for (let slotIdx = 1; slotIdx <= count; slotIdx++) {
            mergedRoles.push(formatRoleWithNumber(preferredName, slotIdx));
          }
        });

        // Check assignments for this sub-event:
        const currentSubAssignments = existingAssignmentsList.filter((a: any) => a.sub_event_id === matchedSe.id);

        // If replacing a previous Final Quotation, remove extra/deleted role slots & update timings/dates on kept slots
        const assignmentsToDelete: string[] = [];
        const assignmentsToUpdate: Array<{ id: string; required_role?: string }> = [];

        if (replacePreviousSync) {
          const byCanonical = new Map<string, any[]>();
          for (const a of currentSubAssignments) {
            const cKey = getCanonicalRoleKey(a.required_role || '');
            if (!cKey) {
              assignmentsToDelete.push(a.id);
              continue;
            }
            const arr = byCanonical.get(cKey) || [];
            arr.push(a);
            byCanonical.set(cKey, arr);
          }

          for (const [cKey, rows] of byCanonical.entries()) {
            const targetItem = evRolesCount.get(cKey);
            const targetCount = targetItem?.count || 0;
            // Prioritize keeping slots that already have an assigned team member
            const sorted = [...rows].sort((a, b) => {
              const aHas = a.assigned_member_id || a.assigned_member_name ? 1 : 0;
              const bHas = b.assigned_member_id || b.assigned_member_name ? 1 : 0;
              return bHas - aHas;
            });
            const kept = sorted.slice(0, targetCount);
            const removed = sorted.slice(targetCount);
            kept.forEach((row, idx) => {
              const baseName = targetItem?.preferredName || parseRoleAndNumber(row.required_role || '').baseRole || cKey;
              assignmentsToUpdate.push({
                id: row.id,
                required_role: formatRoleWithNumber(baseName, idx + 1),
              });
            });
            removed.forEach((row) => assignmentsToDelete.push(row.id));
          }
        }

        // Count kept assignments by canonical key
        const existingRolesCount: Record<string, number> = {};
        const existingRolesPreferredName: Record<string, string> = {};

        currentSubAssignments
          .filter((a: any) => !assignmentsToDelete.includes(a.id))
          .forEach((a: any) => {
            const cKey = getCanonicalRoleKey(a.required_role || '');
            if (cKey) {
              existingRolesCount[cKey] = (existingRolesCount[cKey] || 0) + 1;
              if (!existingRolesPreferredName[cKey] && (a.required_role || '').length > 3) {
                const { baseRole } = parseRoleAndNumber(a.required_role);
                existingRolesPreferredName[cKey] = baseRole;
              }
            }
          });

        // For each role in ev.roles, ensure a slot exists; ONLY insert missing new slots!
        const newSlotsToInsert: any[] = [];
        const neededRolesCount: Record<string, number> = {};
        for (const role of ev.roles) {
          const cKey = getCanonicalRoleKey(role);
          if (!cKey) continue;
          neededRolesCount[cKey] = (neededRolesCount[cKey] || 0) + 1;
          const currentCount = existingRolesCount[cKey] || 0;
          if (neededRolesCount[cKey] > currentCount) {
            const slotNum = neededRolesCount[cKey];
            const baseName = existingRolesPreferredName[cKey] || existingRolesMap.get(cKey)?.preferredName || parseRoleAndNumber(role).baseRole || role;
            const formattedRoleName = formatRoleWithNumber(baseName, slotNum);

            newSlotsToInsert.push({
              project_id: targetProjectId,
              sub_event_id: subEventId,
              sub_event_name: ev.event_title,
              sub_event_date: evDate || fallbackEventDate || new Date().toISOString().split('T')[0],
              start_time: ev.roll_call_time || '10:00 AM',
              end_time: ev.dismissal_estimate_time || '06:00 PM',
              required_role: formattedRoleName,
              assigned_member_id: null,
              assigned_member_name: null,
              assigned_member_phone: null,
              agreed_amount: null,
              notes: null,
              status: 'pending',
              user_id: workspaceId,
              workspace_id: workspaceId,
              client_name: clientName.trim()
            });
            existingRolesCount[cKey] = slotNum;
          }
        }

        // Update sub-event and sync assignments concurrently
        eventWriteTasks.push(
          supabaseClient
            .from('fw_sub_events')
            .update({
              event_title: ev.event_title,
              event_date: evDate,
              is_date_tbd: isDateTbd,
              venue_name: ev.venue_name ?? matchedSe.venue_name ?? null,
              venue_map_link: ev.venue_map_link ?? matchedSe.venue_map_link ?? null,
              roll_call_time: ev.roll_call_time || matchedSe.roll_call_time || '10:00 AM',
              dismissal_estimate_time: ev.dismissal_estimate_time || matchedSe.dismissal_estimate_time || '06:00 PM',
              shift_hours_slot: ev.shift_hours_slot || matchedSe.shift_hours_slot || 'Full Day',
              operational_notes: ev.operational_notes || matchedSe.operational_notes || null,
              roles: mergedRoles,
              updated_at: new Date().toISOString()
            })
            .eq('id', matchedSe.id)
        );
        if (assignmentsToDelete.length > 0) {
          eventWriteTasks.push(supabaseClient.from('fw_assignments').delete().in('id', assignmentsToDelete));
        }
        for (const upd of assignmentsToUpdate) {
          eventWriteTasks.push(
            supabaseClient
              .from('fw_assignments')
              .update({
                sub_event_name: ev.event_title,
                sub_event_date: evDate || fallbackEventDate || new Date().toISOString().split('T')[0],
                start_time: ev.roll_call_time || '10:00 AM',
                end_time: ev.dismissal_estimate_time || '06:00 PM',
                client_name: clientName.trim(),
                ...(upd.required_role ? { required_role: upd.required_role } : {}),
              })
              .eq('id', upd.id)
          );
        }
        if (newSlotsToInsert.length > 0) {
          eventWriteTasks.push(supabaseClient.from('fw_assignments').insert(newSlotsToInsert));
        }
      } else {
        // Brand new sub-event: format roles sequentially and insert concurrently across events
        const roleCounters: Record<string, number> = {};
        const formattedNewRoles = (ev.roles || []).map(r => {
          const { baseRole } = parseRoleAndNumber(r);
          const cKey = getCanonicalRoleKey(baseRole);
          roleCounters[cKey] = (roleCounters[cKey] || 0) + 1;
          return formatRoleWithNumber(baseRole, roleCounters[cKey]);
        });

        const subEventPayload = {
          project_id: targetProjectId,
          event_title: ev.event_title,
          event_date: evDate,
          is_date_tbd: isDateTbd,
          venue_name: ev.venue_name || null,
          venue_map_link: ev.venue_map_link || null,
          roll_call_time: ev.roll_call_time || '10:00 AM',
          dismissal_estimate_time: ev.dismissal_estimate_time || '06:00 PM',
          shift_hours_slot: ev.shift_hours_slot || 'Full Day',
          operational_notes: ev.operational_notes || null,
          roles: formattedNewRoles,
          user_id: workspaceId
        };

        eventWriteTasks.push((async () => {
          const { data: insertedSubEvent, error: seErr } = await supabaseClient
            .from('fw_sub_events')
            .insert([subEventPayload])
            .select()
            .single();

          if (!seErr && insertedSubEvent && formattedNewRoles.length > 0) {
            const subEventId = insertedSubEvent.id;
            const initialAssignments = formattedNewRoles.map(role => ({
              project_id: targetProjectId,
              sub_event_id: subEventId,
              sub_event_name: ev.event_title,
              sub_event_date: evDate || fallbackEventDate || new Date().toISOString().split('T')[0],
              start_time: ev.roll_call_time || '10:00 AM',
              end_time: ev.dismissal_estimate_time || '06:00 PM',
              required_role: role,
              assigned_member_id: null,
              assigned_member_name: null,
              assigned_member_phone: null,
              agreed_amount: null,
              notes: null,
              status: 'pending',
              user_id: workspaceId,
              workspace_id: workspaceId,
              client_name: clientName.trim()
            }));
            await supabaseClient.from('fw_assignments').insert(initialAssignments);
          }
        })());
      }
    }

    if (replacePreviousSync) {
      const orphanedSubIds = existingSubEventsList
        .filter((se: any) => !usedExistingSubEventIds.has(se.id))
        .map((se: any) => se.id);
      if (orphanedSubIds.length > 0) {
        eventWriteTasks.push(
          (async () => {
            await supabaseClient.from('fw_assignments').delete().in('sub_event_id', orphanedSubIds);
            await supabaseClient.from('fw_sub_events').delete().in('id', orphanedSubIds);
          })()
        );
      }
    }

    if (eventWriteTasks.length > 0) {
      await Promise.all(eventWriteTasks);
    }

    return targetProjectId;
  } catch (err) {
    console.error('[QuotationSync] Error syncing quotation to team manager:', err);
    return null;
  }
}

/**
 * Authoritative Central Sync:
 * Synchronizes a Booked Lead or Final Quotation across:
 * 1. Client Directory (`workspace_clients` & `clients`)
 * 2. Finance & Payments (`client_finance_records` & `finance_records`)
 * 3. Booking Events (`fw_projects`, `fw_sub_events`, `fw_assignments`)
 * 4. Post Production (`post_production_projects`, `post_production_project_config`, `post_production_deliverables`)
 * 5. CRM Lead (`leads` table with client_id, couple_name, couple_names, booked status)
 *
 * All entities are strictly named after the Couple Name (e.g. "Rohan & Sneha Wedding" / "Rohan & Sneha").
 */
// In-memory lock map to serialize concurrent syncs for the same leadId
const activeLeadSyncs = new Map<string, Promise<any>>();

export async function syncBookedLeadOrFinalQuotation({
  leadId,
  quotationId,
  workspaceId: explicitWorkspaceId,
  forceBookedStatus = false,
  allowCreateCards = false,
  replacePreviousSync = false,
  supabaseClient = supabaseAdmin
}: {
  leadId: string;
  quotationId?: string | null;
  workspaceId?: string | null;
  forceBookedStatus?: boolean;
  allowCreateCards?: boolean;
  replacePreviousSync?: boolean;
  supabaseClient?: any;
}): Promise<{
  success: boolean;
  coupleName: string;
  workspaceClientId: string | null;
  leadId: string;
} | null> {
  if (!leadId) return null;

  if (activeLeadSyncs.has(leadId)) {
    try {
      return await activeLeadSyncs.get(leadId);
    } catch (_) {}
  }

  const syncPromise = (async () => {
    try {
      const now = new Date().toISOString();
      const wsClientCols = 'id, name, notes, project_manager_id, project_manager_name, project_manager_email, project_manager_phone, handled_by, client_code, portal_token, portal_pin';
      const isUUIDStrict = (v?: string | null) => Boolean(v && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v));

      // 1. Parallel initial reads: Lead + workspace_clients (by lead_id) + Target quotation_document (when quotationId provided)
      const [leadRes, wsClientsByLeadRes, preDocRes] = await Promise.all([
        supabaseClient
          .from('leads')
          .select('*')
          .eq('id', leadId)
          .maybeSingle(),
        supabaseClient
          .from('workspace_clients')
          .select(wsClientCols)
          .or(`lead_id.eq.${leadId},id.eq.${leadId}`)
          .order('created_at', { ascending: true }),
        quotationId
          ? (isUUIDStrict(quotationId)
              ? supabaseClient
                  .from('quotation_documents')
                  .select('id, template_id, lead_id, version, lead_version, content_json')
                  .or(`template_id.eq.${quotationId},id.eq.${quotationId}`)
                  .maybeSingle()
              : supabaseClient
                  .from('quotation_documents')
                  .select('id, template_id, lead_id, version, lead_version, content_json')
                  .eq('template_id', quotationId)
                  .maybeSingle())
          : Promise.resolve({ data: null })
      ]);

      const { data: lead, error: leadErr } = leadRes;
      if (leadErr || !lead) {
        console.warn(`[syncBookedLeadOrFinalQuotation] Lead not found or error: ${leadId}`, leadErr);
        return null;
      }

      // Determine if lead is genuinely in Booked stage or being explicitly booked right now
      let isBookedStage = Boolean(
        forceBookedStatus === true ||
        String(lead.stage || '').toLowerCase() === 'booked' ||
        String(lead.status || '').toLowerCase() === 'booked' ||
        String(lead.raw_payload?.stage || '').toLowerCase().includes('book') ||
        String(lead.status || '').toLowerCase().includes('book')
      );

      let finalDoc: any = preDocRes?.data || null;
      const targetQId = quotationId || lead.final_quotation_id || lead.raw_payload?.final_quotation_id;
      const needStageLookup = !isBookedStage && Boolean(lead.stage_id);
      const needLeadDocLookup = !finalDoc && Boolean(targetQId) && targetQId !== quotationId;
      let existingWsClient: any = null;
      const wsClientsByLead = wsClientsByLeadRes?.data || [];
      const needClientById = Boolean(lead.client_id && !wsClientsByLead.some((c: any) => c.id === lead.client_id));

      // 2. Run any conditional secondary reads in parallel
      const [stageRes, docFromLeadRes, clientByIdRes] = await Promise.all([
        needStageLookup
          ? supabaseClient.from('crm_stages').select('name').eq('id', lead.stage_id).maybeSingle()
          : Promise.resolve({ data: null }),
        needLeadDocLookup
          ? (isUUIDStrict(targetQId)
              ? supabaseClient
                  .from('quotation_documents')
                  .select('id, template_id, lead_id, version, lead_version, content_json')
                  .or(`template_id.eq.${targetQId},id.eq.${targetQId}`)
                  .maybeSingle()
              : supabaseClient
                  .from('quotation_documents')
                  .select('id, template_id, lead_id, version, lead_version, content_json')
                  .eq('template_id', targetQId)
                  .maybeSingle())
          : Promise.resolve({ data: null }),
        needClientById
          ? supabaseClient.from('workspace_clients').select(wsClientCols).eq('id', lead.client_id).maybeSingle()
          : Promise.resolve({ data: null })
      ]);

      if (!isBookedStage && stageRes?.data && String(stageRes.data.name).toLowerCase().includes('book')) {
        isBookedStage = true;
      }
      if (!finalDoc && docFromLeadRes?.data) {
        finalDoc = docFromLeadRes.data;
      }

      if (!finalDoc && targetQId) {
        try {
          const isUUID = isUUIDStrict(targetQId);
          let qTableQuery = supabaseClient
            .from('quotations')
            .select('id, quotation_number, client_id, title, status, financials, content_json, is_final');
          if (isUUID) {
            qTableQuery = qTableQuery.or(`quotation_number.eq.${targetQId},id.eq.${targetQId}`);
          } else {
            qTableQuery = qTableQuery.eq('quotation_number', targetQId);
          }
          const { data: qRow } = await qTableQuery.maybeSingle();
          if (qRow) {
            finalDoc = {
              id: qRow.id,
              template_id: qRow.quotation_number || qRow.id,
              lead_id: leadId,
              version: 1,
              content_json: qRow.content_json || {
                pricingPage: {
                  basePrice: qRow.financials?.total_amount || 0,
                  totalAmount: qRow.financials?.total_amount || 0
                }
              }
            };
          }
        } catch (_) {}
      }

      if (!finalDoc) {
        finalDoc = await findFinalQuotationForLead(supabaseClient, leadId);
      }

      const canCreateCards = isBookedStage || Boolean(allowCreateCards);
      const workspaceId = lead.workspace_id || explicitWorkspaceId || lead.tenant_id || lead.created_by_user_id || SUPER_ADMIN_ID;

      // 3. Extract Couple Name strictly (Prioritizes quotation cover couple name over raw contact person)
      const rawPayload = lead.raw_payload || {};
      const leadContactName = rawPayload.couple_name
        || rawPayload.couple_names
        || (lead as any).couple_names
        || lead.client_name
        || lead.name
        || 'Valued Client';

      // Strictly check if finalDoc is truly marked as final
      const isFinalDoc = Boolean(
        finalDoc && (
          finalDoc.is_final === true ||
          finalDoc.status === 'final' ||
          finalDoc.status === 'accepted' ||
          finalDoc.content_json?.is_final === true
        )
      );

      const coupleName = (isFinalDoc && finalDoc?.content_json)
        ? extractCoupleNameFromQuotation(finalDoc.content_json, leadContactName)
        : leadContactName;

      const eventDate = lead.event_date || finalDoc?.content_json?.meta?.event_date || null;
      const mainVenue = lead.location || finalDoc?.content_json?.meta?.venue || finalDoc?.content_json?.cover?.locationName || finalDoc?.content_json?.cover?.venue || 'TBD Venue';
      const financials = extractFinancialsFromQuotation(finalDoc?.content_json, eventDate);
      const eventType = financials.event_type || lead.event_type || 'Wedding Photography';

      // 4. Resolve and Upsert Client Directory (workspace_clients) first to obtain authoritative workspaceClientId
      let workspaceClientId: string | null = lead.client_id || null;
      if (clientByIdRes?.data) {
        existingWsClient = clientByIdRes.data;
      } else if (workspaceClientId) {
        existingWsClient = wsClientsByLead.find((c: any) => c.id === workspaceClientId) || wsClientsByLead[0] || null;
      } else {
        existingWsClient = wsClientsByLead[0] || null;
      }

      // Extract sub-events from final quotation if present, or leave strictly empty
      const quoteSubEvents = finalDoc?.content_json
        ? extractSubEventsFromQuotation(finalDoc.content_json, eventDate, mainVenue)
        : [];

      let existingNotesJson: any = {};
      try {
        if (existingWsClient?.notes) {
          existingNotesJson = typeof existingWsClient.notes === 'string'
            ? JSON.parse(existingWsClient.notes)
            : existingWsClient.notes;
        }
      } catch (_) {}

      const existingEventsList = Array.isArray(existingNotesJson.events) ? existingNotesJson.events : [];

      const clientEventsList = quoteSubEvents.map((se, idx) => {
        const normTitle = (se.event_title || '').trim().toLowerCase();
        const matchedExistingEv = existingEventsList.find((ee: any) =>
          (ee.name && ee.name.trim().toLowerCase() === normTitle) ||
          (ee.date && ee.date === se.event_date)
        );

        let finalAssignedCrew = (se.roles && se.roles.length > 0) ? se.roles.join(', ') : '';
        const hasAssignedCrewMembers = Array.isArray(matchedExistingEv?.crew_members) && matchedExistingEv.crew_members.length > 0;
        if (!replacePreviousSync && matchedExistingEv?.assigned_crew && matchedExistingEv.assigned_crew.trim() !== '') {
          // Strictly preserve existing assigned team members / crew when not replacing Final version
          finalAssignedCrew = matchedExistingEv.assigned_crew;
        } else if (replacePreviousSync && hasAssignedCrewMembers && (!finalAssignedCrew || finalAssignedCrew.trim() === '')) {
          finalAssignedCrew = matchedExistingEv.assigned_crew || '';
        }

        return {
          id: matchedExistingEv?.id || `ev_${Date.now()}_${idx}`,
          name: se.event_title || eventType,
          date: se.event_date || eventDate || '',
          time_start: se.roll_call_time || matchedExistingEv?.time_start || '',
          time_end: se.dismissal_estimate_time || matchedExistingEv?.time_end || '',
          venue: se.venue_name || matchedExistingEv?.venue || ((mainVenue && mainVenue !== 'TBD Venue') ? mainVenue : ''),
          city: lead.city || matchedExistingEv?.city || '',
          assigned_crew: finalAssignedCrew,
          ...(matchedExistingEv?.crew_members ? { crew_members: matchedExistingEv.crew_members } : {})
        };
      });

      let existingNotesObj: any = {};
      if (existingWsClient?.notes && typeof existingWsClient.notes === 'string') {
        const fBrace = existingWsClient.notes.indexOf('{');
        const lBrace = existingWsClient.notes.lastIndexOf('}');
        if (fBrace !== -1 && lBrace > fBrace) {
          try {
            existingNotesObj = JSON.parse(existingWsClient.notes.substring(fBrace, lBrace + 1)) || {};
          } catch (_) {}
        }
      }

      const rawLeadWaId = typeof lead.whatsapp_group_id === 'string' ? lead.whatsapp_group_id.trim() : '';
      const validLeadWaJid = rawLeadWaId.endsWith('@g.us') ? rawLeadWaId : '';
      const rawLeadWaLink = typeof (lead as any).whatsapp_group_link === 'string' ? (lead as any).whatsapp_group_link.trim() : '';
      const validLeadWaLink = /^https?:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]{15,}/i.test(rawLeadWaLink) ? rawLeadWaLink : '';

      const existingPinDigits = String(existingNotesObj.portal_pin || '').replace(/\D/g, '');
      const phoneDigits = String(lead.phone || '').replace(/\D/g, '');
      const fallbackSixPin = phoneDigits.length >= 6
        ? phoneDigits.slice(-6)
        : String(Math.floor(100000 + Math.random() * 900000));
      const preservedPin = existingPinDigits.length === 6 && existingPinDigits !== '123456'
        ? existingPinDigits
        : fallbackSixPin;

      const extendedNotesPayload = JSON.stringify({
        ...existingNotesObj,
        client_code: existingNotesObj.client_code || `CL-${Math.floor(1000 + Math.random() * 9000)}`,
        whatsapp_group_link: existingNotesObj.whatsapp_group_link || validLeadWaLink || '',
        whatsapp_group_id: existingNotesObj.whatsapp_group_id || validLeadWaJid || '',
        portal_token: existingNotesObj.portal_token || `tok_${Date.now()}_${Math.random().toString(36).substring(5)}`,
        portal_pin: preservedPin,
        portal_enabled: typeof existingNotesObj.portal_enabled === 'boolean' ? existingNotesObj.portal_enabled : true,
        plain_notes: existingNotesObj.plain_notes || `Auto-synced from Booked CRM Lead (${coupleName})`,
        notes: existingNotesObj.notes || `Auto-synced from Booked CRM Lead (${coupleName})`,
        events: clientEventsList
      });

      const wsClientPayload = {
        user_id: workspaceId,
        workspace_id: workspaceId,
        lead_id: leadId,
        name: coupleName.trim(),
        phone: lead.phone || null,
        email: lead.email || null,
        event_type: eventType,
        event_date: eventDate,
        total_package_amount: financials.final_total_amount,
        paid_amount: financials.received_amount,
        status: 'active',
        is_deleted: false,
        deleted_at: null,
        notes: extendedNotesPayload,
        updated_at: now
      };

      // Serialize workspace_clients upsert per leadId + fresh race re-check (including soft-deleted rows for same leadId)
      // so moving the same lead into Booked multiple times NEVER creates duplicate "(2)" cards!
      await withLeadBookingLock(leadId, async () => {
        if (!existingWsClient?.id && leadId) {
          const { data: raceRecheck } = await supabaseClient
            .from('workspace_clients')
            .select('id, name')
            .eq('lead_id', leadId)
            .or(`workspace_id.eq.${workspaceId},user_id.eq.${workspaceId}`)
            .order('created_at', { ascending: true })
            .limit(1);
          if (raceRecheck && raceRecheck.length > 0) {
            existingWsClient = { ...(existingWsClient || {}), id: raceRecheck[0].id };
          }
        }

        if (existingWsClient?.id) {
          workspaceClientId = existingWsClient.id;
          await supabaseClient
            .from('workspace_clients')
            .update(wsClientPayload)
            .eq('id', workspaceClientId);
        } else if (canCreateCards) {
          // Disambiguate name so multiple genuinely different clients with the same name are segregated
          const disambiguatedClientName = await getDisambiguatedClientName(supabaseClient, workspaceId, coupleName.trim());
          const { data: newWsClient } = await supabaseClient
            .from('workspace_clients')
            .insert({
              ...wsClientPayload,
              name: disambiguatedClientName,
              created_at: now
            })
            .select('id')
            .single();
          workspaceClientId = newWsClient?.id || null;
        }
      });

      // 5–9. Execute ALL 5 Module Syncs CONCURRENTLY!
      const parsedDeliverables = (workspaceId && finalDoc?.content_json && (workspaceClientId || leadId))
        ? parseQuotationDeliverables(finalDoc)
        : null;

      let targetProjectId: string | null = null;
      let primaryPppId: string | null = null;

      await Promise.all([
        // Module A: Any extra workspace_clients rows linked to lead_id + legacy clients table
        (async () => {
          const extraClientsCount = wsClientsByLead.filter((c: any) => c.id !== workspaceClientId).length;
          await Promise.all([
            extraClientsCount > 0
              ? (async () => {
                  try {
                    await supabaseClient
                      .from('workspace_clients')
                      .update({
                        total_package_amount: financials.final_total_amount,
                        paid_amount: financials.received_amount,
                        updated_at: now
                      })
                      .eq('lead_id', leadId)
                      .neq('id', workspaceClientId || '');
                  } catch (_) {}
                })()
              : Promise.resolve(),
            (async () => {
              try {
                if (workspaceId) {
                  const { data: existingLegacy } = await supabaseClient
                    .from('clients')
                    .select('id')
                    .eq('workspace_id', workspaceId)
                    .ilike('name', coupleName.trim())
                    .maybeSingle();

                  if (existingLegacy?.id) {
                    await supabaseClient
                      .from('clients')
                      .update({
                        name: coupleName.trim(),
                        phone: lead.phone || null,
                        email: lead.email || null,
                        updated_at: now
                      })
                      .eq('id', existingLegacy.id);
                  } else {
                    await supabaseClient
                      .from('clients')
                      .insert({
                        workspace_id: workspaceId,
                        name: coupleName.trim(),
                        phone: lead.phone || null,
                        email: lead.email || null,
                        created_at: now,
                        updated_at: now
                      });
                  }
                }
              } catch (_) {}
            })()
          ]);
        })(),

        // Module B: Finance & Payments (client_finance_records + legacy finance_records)
        (async () => {
          try {
            const targetFinanceClientId = workspaceClientId || leadId;
            if (!targetFinanceClientId) return;

            const clientFinPayload = {
              user_id: workspaceId,
              workspace_id: workspaceId,
              client_id: targetFinanceClientId,
              base_package_price: financials.base_package_price || financials.subtotal_amount,
              discount_amount: financials.discount_amount || 0,
              accommodation_charges: financials.accommodation_charges || 0,
              travel_charges: financials.travel_charges || 0,
              additional_charges: financials.additional_charges || 0,
              subtotal_amount: financials.subtotal_amount,
              gst_rate: financials.gst_rate || 0,
              gst_amount: financials.gst_amount || 0,
              final_total_amount: financials.final_total_amount,
              received_amount: financials.received_amount,
              pending_amount: financials.pending_amount,
              payment_status: financials.payment_status,
              milestones: financials.milestones,
              notes: `Auto-generated from Quotation (${coupleName}).`,
              updated_at: now
            };

            const [finRowsRes, legacyFinRes] = await Promise.all([
              supabaseClient
                .from('client_finance_records')
                .select('id, client_id, received_amount')
                .or(`client_id.eq.${targetFinanceClientId},client_id.eq.${leadId}${workspaceClientId ? `,client_id.eq.${workspaceClientId}` : ''}`),
              workspaceId
                ? supabaseClient
                    .from('finance_records')
                    .select('id, received_amount')
                    .eq('workspace_id', workspaceId)
                    .or(`client_name.ilike.${coupleName.trim()},lead_id.eq.${leadId}`)
                    .maybeSingle()
                : Promise.resolve({ data: null })
            ]);

            const existingFinRows = finRowsRes.data;
            const existingLegacyFin = legacyFinRes.data;
            const existingReceived = Math.max(
              Number(existingFinRows?.[0]?.received_amount || 0),
              Number((existingLegacyFin as any)?.received_amount || 0),
              Number(financials.received_amount || 0)
            );
            const effectivePending = Math.max(0, Number(financials.final_total_amount || 0) - existingReceived);
            const effectivePayStatus =
              effectivePending <= 0 && financials.final_total_amount > 0
                ? 'paid'
                : existingReceived > 0
                  ? 'partially_paid'
                  : financials.payment_status;

            clientFinPayload.received_amount = existingReceived;
            clientFinPayload.pending_amount = effectivePending;
            clientFinPayload.payment_status = effectivePayStatus;

            const finWriteTasks: Promise<any>[] = [];

            if (existingFinRows && existingFinRows.length > 0) {
              const primaryFinId = existingFinRows[0].id;
              finWriteTasks.push(
                supabaseClient
                  .from('client_finance_records')
                  .update(clientFinPayload)
                  .eq('id', primaryFinId)
              );

              if (existingFinRows.length > 1) {
                const extraIds = existingFinRows.slice(1).map((f: any) => f.id);
                finWriteTasks.push(
                  supabaseClient
                    .from('client_finance_records')
                    .delete()
                    .in('id', extraIds)
                );
              }
            } else if (canCreateCards) {
              finWriteTasks.push(
                supabaseClient
                  .from('client_finance_records')
                  .insert({
                    ...clientFinPayload,
                    created_at: now
                  })
              );
            }

            if (workspaceId) {
              const legacyFinPayload = {
                workspace_id: workspaceId,
                client_id: workspaceClientId,
                lead_id: leadId,
                client_name: coupleName.trim(),
                event_name: eventType,
                event_date: eventDate,
                base_package_price: financials.base_package_price || financials.subtotal_amount,
                discount_amount: financials.discount_amount || 0,
                accommodation_charges: financials.accommodation_charges || 0,
                travel_charges: financials.travel_charges || 0,
                additional_charges: financials.additional_charges || 0,
                subtotal_amount: financials.subtotal_amount,
                gst_rate: financials.gst_rate || 0,
                gst_amount: financials.gst_amount || 0,
                final_total_amount: financials.final_total_amount,
                received_amount: existingReceived,
                pending_amount: effectivePending,
                payment_status: effectivePayStatus,
                payment_type: 'custom',
                notes: `Auto-generated from Quotation (${coupleName}).`,
                updated_at: now
              };

              if (existingLegacyFin?.id) {
                finWriteTasks.push(
                  supabaseClient
                    .from('finance_records')
                    .update(legacyFinPayload)
                    .eq('id', existingLegacyFin.id)
                );
              } else if (canCreateCards) {
                finWriteTasks.push(
                  supabaseClient
                    .from('finance_records')
                    .insert({ ...legacyFinPayload, created_at: now })
                );
              }
            }

            await Promise.all(finWriteTasks);
          } catch (finErr) {
            console.error('[syncBookedLeadOrFinalQuotation] Error syncing finance:', finErr);
          }
        })(),

        // Module C: Booking Events Sync (fw_projects + fw_sub_events + fw_assignments)
        (async () => {
          try {
            if (isFinalDoc && workspaceId && finalDoc?.content_json) {
              targetProjectId = await syncQuotationToTeamManagerEvents(
                supabaseClient,
                leadId,
                finalDoc.content_json,
                coupleName,
                workspaceId,
                eventDate,
                mainVenue,
                workspaceClientId,
                canCreateCards,
                replacePreviousSync
              );
            }

            if (!targetProjectId && workspaceId && canCreateCards) {
              let existingProjs: any[] = [];
              if (workspaceClientId) {
                const { data } = await supabaseClient
                  .from('fw_projects')
                  .select('id')
                  .eq('user_id', workspaceId)
                  .eq('client_id', workspaceClientId);
                existingProjs = data || [];
              }

              if (!existingProjs || existingProjs.length === 0) {
                let wcPmId: string | null = null;
                let wcPmName: string | null = null;
                if (workspaceClientId) {
                  try {
                    const { data: wcPm } = await supabaseClient
                      .from('workspace_clients')
                      .select('project_manager_id, project_manager_name')
                      .eq('id', workspaceClientId)
                      .maybeSingle();
                    wcPmId = wcPm?.project_manager_id || null;
                    wcPmName = wcPm?.project_manager_name || null;
                  } catch (_) {}
                }
                const fpIns: any = {
                  client_name: coupleName.trim(),
                  client_id: workspaceClientId || null,
                  main_date: eventDate || now.split('T')[0],
                  main_venue: (mainVenue && String(mainVenue).trim()) ? String(mainVenue).trim() : 'Studio Venue / TBD',
                  user_id: workspaceId,
                  status: 'active',
                  ...(wcPmName ? { project_manager_name: wcPmName } : {}),
                  ...(wcPmId ? { project_manager_id: wcPmId } : {}),
                };
                const { data: createdProj, error: createdErr } = await supabaseClient
                  .from('fw_projects')
                  .insert([fpIns])
                  .select('id')
                  .maybeSingle();
                if (createdErr && createdErr.code === '42804' && 'project_manager_id' in fpIns) {
                  delete fpIns.project_manager_id;
                  const { data: fbProj } = await supabaseClient.from('fw_projects').insert([fpIns]).select('id').maybeSingle();
                  targetProjectId = fbProj?.id || null;
                } else {
                  targetProjectId = createdProj?.id || null;
                }
              } else {
                targetProjectId = existingProjs[0].id;
                await supabaseClient
                  .from('fw_projects')
                  .update({
                    client_name: coupleName.trim(),
                    client_id: workspaceClientId || null,
                    main_date: eventDate || undefined,
                    main_venue: (mainVenue && String(mainVenue).trim()) ? String(mainVenue).trim() : 'Studio Venue / TBD',
                    updated_at: now
                  })
                  .eq('id', targetProjectId);
              }
            }
          } catch (tmErr) {
            console.error('[syncBookedLeadOrFinalQuotation] Error syncing team manager:', tmErr);
          }
        })(),

        // Module D (Phase 1): Post-Production project record
        (async () => {
          try {
            if (parsedDeliverables && workspaceId && (workspaceClientId || leadId)) {
              const targetCId = workspaceClientId || leadId;
              const ppNotes = `quotation_id:${finalDoc.template_id || quotationId || ''};quotation_title:${finalDoc.content_json?.meta?.project_name || `${coupleName} Wedding`};pp_config:${encodeURIComponent(JSON.stringify({ enabled_segments: parsedDeliverables.enabledSegments }))};`;

              const { data: existingPPPs } = await supabaseClient
                .from('post_production_projects')
                .select('id, client_id, deliverables')
                .or(`client_id.eq.${targetCId},client_id.eq.${leadId}`);

              // Preserve existing editor assignments, deadlines, statuses, commercials, comments & links on matching titles!
              const existingDelivList: any[] = Array.isArray(existingPPPs?.[0]?.deliverables)
                ? existingPPPs[0].deliverables
                : [];
              const existingByKey = new Map<string, any>();
              existingDelivList.forEach((ed: any) => {
                const k = `${(ed.segment || 'wedding').toLowerCase()}__${(ed.title || '').trim().toLowerCase()}`;
                existingByKey.set(k, ed);
                existingByKey.set((ed.title || '').trim().toLowerCase(), ed);
              });

              const preservedDeliverables = parsedDeliverables.deliverables.map((nd: any) => {
                const k = `${(nd.segment || 'wedding').toLowerCase()}__${(nd.title || '').trim().toLowerCase()}`;
                const prev = existingByKey.get(k) || existingByKey.get((nd.title || '').trim().toLowerCase());
                if (!prev) return nd;
                return {
                  ...nd,
                  id: prev.id || nd.id,
                  status: prev.status || nd.status,
                  assigned_member_id: prev.assigned_member_id ?? null,
                  assigned_to: prev.assigned_to ?? null,
                  due_date: prev.due_date ?? prev.deadline ?? null,
                  deadline: prev.deadline ?? prev.due_date ?? null,
                  agreed_amount: prev.agreed_amount ?? null,
                  paid_amount: prev.paid_amount ?? null,
                  balance_amount: prev.balance_amount ?? null,
                  payment_status: prev.payment_status ?? null,
                  printer_id: prev.printer_id ?? null,
                  printer_name: prev.printer_name ?? null,
                  printing_due_date: prev.printing_due_date ?? null,
                  printing_status: prev.printing_status ?? null,
                  printing_agreed_amount: prev.printing_agreed_amount ?? null,
                  printing_paid_amount: prev.printing_paid_amount ?? null,
                  printing_balance_amount: prev.printing_balance_amount ?? null,
                  drive_link: prev.drive_link ?? null,
                  drive_links: prev.drive_links ?? undefined,
                  comments: prev.comments ?? undefined,
                  comments_count: prev.comments_count ?? 0,
                  notes: prev.notes || nd.notes,
                };
              });
              // Also retain any manually added custom deliverables on this project!
              const incomingKeys = new Set(
                preservedDeliverables.map((d: any) => (d.title || '').trim().toLowerCase())
              );
              existingDelivList.forEach((ed: any) => {
                if (ed?.is_custom && ed?.title && !incomingKeys.has(ed.title.trim().toLowerCase())) {
                  preservedDeliverables.push(ed);
                }
              });
              parsedDeliverables.deliverables = preservedDeliverables;

              if (existingPPPs && existingPPPs.length > 0) {
                primaryPppId = existingPPPs[0].id;
                const dupIds = existingPPPs.length > 1 ? existingPPPs.slice(1).map((p: any) => p.id) : [];
                await Promise.all([
                  supabaseClient
                    .from('post_production_projects')
                    .update({
                      client_id: targetCId,
                      deliverables: parsedDeliverables.deliverables,
                      notes: ppNotes,
                      overall_status: 'active',
                      is_deleted: false,
                      updated_at: now
                    })
                    .eq('id', primaryPppId),
                  dupIds.length > 0
                    ? supabaseClient.from('post_production_projects').delete().in('id', dupIds)
                    : Promise.resolve()
                ]);
              } else if (canCreateCards) {
                const { data: createdPPP } = await supabaseClient
                  .from('post_production_projects')
                  .insert({
                    user_id: workspaceId,
                    workspace_id: workspaceId,
                    client_id: targetCId,
                    deliverables: parsedDeliverables.deliverables,
                    notes: ppNotes,
                    overall_status: 'active',
                    is_deleted: false,
                    created_at: now,
                    updated_at: now
                  })
                  .select('id')
                  .single();
                primaryPppId = createdPPP?.id || null;
              }
            }
          } catch (ppErr) {
            console.error('[syncBookedLeadOrFinalQuotation] Error syncing post production:', ppErr);
          }
        })(),

        // Module E: CRM Lead + Quotations Flag + Storage Hub (all concurrently)
        (async () => {
          try {
            const isValidUUID = (v?: string | null) => Boolean(v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v));
            const effectiveWs = isValidUUID(lead.workspace_id) ? lead.workspace_id : (isValidUUID(workspaceId) ? workspaceId : '00000000-0000-0000-0000-000000000000');

            await Promise.all([
              // Lead status & stage_id
              (async () => {
                let bookedStageId: string | null = null;
                if (forceBookedStatus) {
                  try {
                    const targetWs = lead.workspace_id || workspaceId;
                    const { data: wsStages } = await supabaseClient
                      .from('crm_stages')
                      .select('id, name')
                      .or(`workspace_id.eq.${targetWs},workspace_id.eq.${workspaceId}`);

                    const matchedStage = (wsStages || []).find((s: any) =>
                      s.id === 'booked' || String(s.name || '').toLowerCase().includes('book')
                    );
                    if (matchedStage?.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(matchedStage.id)) {
                      bookedStageId = matchedStage.id;
                    }
                  } catch (_) {}
                }

                const updatedPayload = {
                  ...(lead.raw_payload || {}),
                  couple_name: coupleName.trim(),
                  couple_names: coupleName.trim(),
                  client_id: workspaceClientId,
                  ...(quotationId ? { final_quotation_id: quotationId } : {}),
                  ...(forceBookedStatus ? { stage: 'booked', ...(bookedStageId ? { stage_id: bookedStageId } : {}) } : {})
                };

                const updatePayload: any = {
                  client_id: workspaceClientId,
                  ...(quotationId ? { final_quotation_id: quotationId } : {}),
                  raw_payload: updatedPayload,
                  updated_at: now
                };

                if (forceBookedStatus) {
                  updatePayload.status = 'closed';
                  if (bookedStageId) {
                    updatePayload.stage_id = bookedStageId;
                  }
                }

                await supabaseClient
                  .from('leads')
                  .update(updatePayload)
                  .eq('id', leadId);
              })(),

              // Quotations table flag
              quotationId
                ? (async () => {
                    try {
                      await supabaseClient
                        .from('quotations')
                        .update({
                          is_final: true,
                          status: 'accepted',
                          updated_at: now
                        })
                        .or(`quotation_number.eq.${quotationId},id.eq.${quotationId}`);
                    } catch (qErr) {
                      console.warn('[syncBookedLeadOrFinalQuotation] quotations sync notice:', qErr);
                    }
                  })()
                : Promise.resolve(),

              // Studio Storage Hub Sync
              (async () => {
                try {
                  const { data: existingAssets } = await supabaseClient
                    .from('storage_project_assets')
                    .select('id, sub_events, assigned_disks, google_drive_backup, overall_storage_status')
                    .eq('workspace_id', effectiveWs)
                    .or(`lead_id.eq.${leadId}${workspaceClientId ? `,client_id.eq.${workspaceClientId}` : ''}`)
                    .order('created_at', { ascending: true });
                  const existingAsset = existingAssets?.[0] || null;
                  const dupAssetIds = (existingAssets || []).slice(1).map((a: any) => a.id);
                  if (dupAssetIds.length > 0) {
                    await supabaseClient.from('storage_project_assets').delete().in('id', dupAssetIds);
                  }

                  const rawEvents = replacePreviousSync ? [] : ((rawPayload && (rawPayload.events || rawPayload.sub_events)) || []);
                  const normalizedSubEvents = rawEvents.length > 0 ? rawEvents.map((ev: any, idx: number) => ({
                    id: ev.id || `ev_${idx + 1}_${leadId}`,
                    name: ev.name || ev.title || `Event ${idx + 1}`,
                    date: ev.date || lead.event_date || now.split('T')[0],
                    venue: ev.venue || lead.location || '',
                    crew: (ev.crew || ev.team_members || []).map((cr: any, cIdx: number) => ({
                      id: cr.id || `cr_${idx + 1}_${cIdx + 1}`,
                      name: cr.name || cr.member_name || `Crew ${cIdx + 1}`,
                      role: cr.role || 'Cinematography / Photography',
                      assigned_card_ids: cr.assigned_card_ids || [],
                      assigned_card_names: cr.assigned_card_names || [],
                      is_copied: Boolean(cr.is_copied),
                      copied_at: cr.copied_at || null,
                      copied_by: cr.copied_by || null,
                    }))
                  })) : (quoteSubEvents.length > 0 ? quoteSubEvents.map((se, idx) => ({
                    id: `ev_${idx + 1}_${leadId}`,
                    name: se.event_title || eventType || `Event ${idx + 1}`,
                    date: se.event_date || eventDate || now.split('T')[0],
                    venue: se.venue_name || ((mainVenue && mainVenue !== 'TBD Venue') ? mainVenue : '') || lead.location || '',
                    crew: (se.roles && se.roles.length > 0 ? se.roles : ['Traditional Photographer', 'Cinematographer']).map((roleName: string, cIdx: number) => ({
                      id: `cr_${idx + 1}_${cIdx + 1}_${leadId}`,
                      name: roleName,
                      role: roleName,
                      assigned_card_ids: [],
                      assigned_card_names: [],
                      is_copied: false,
                      copied_at: null,
                      copied_by: null,
                    }))
                  })) : [
                    {
                      id: `ev_main_${leadId}`,
                      name: lead.event_type || 'Main Event Photography',
                      date: eventDate || lead.event_date || now.split('T')[0],
                      venue: ((mainVenue && mainVenue !== 'TBD Venue') ? mainVenue : '') || lead.location || '',
                      crew: [
                        {
                          id: `cr_1_${leadId}`,
                          name: 'Photographer 1',
                          role: 'Traditional Photography',
                          assigned_card_ids: [],
                          assigned_card_names: [],
                          is_copied: false,
                          copied_at: null,
                          copied_by: null,
                        },
                        {
                          id: `cr_2_${leadId}`,
                          name: 'Cinematographer 1',
                          role: 'Candid Cinematography',
                          assigned_card_ids: [],
                          assigned_card_names: [],
                          is_copied: false,
                          copied_at: null,
                          copied_by: null,
                        }
                      ]
                    }
                  ]);

                  const hasSavedStorageProgress = Boolean(
                    Array.isArray(existingAsset?.sub_events) &&
                    existingAsset.sub_events.some((ev: any) =>
                      Array.isArray(ev?.crew) &&
                      ev.crew.some((c: any) => c?.is_copied || (Array.isArray(c?.assigned_card_ids) && c.assigned_card_ids.length > 0))
                    )
                  );

                  const storagePayload: any = {
                    workspace_id: effectiveWs,
                    lead_id: leadId,
                    client_id: workspaceClientId,
                    client_name: coupleName.trim(),
                    event_date: eventDate || lead.event_date || now.split('T')[0],
                    package_amount: financials.final_total_amount || Number(lead.budget || lead.package_amount || 0),
                    booking_status: 'booked',
                    sub_events: hasSavedStorageProgress
                      ? existingAsset.sub_events
                      : (quoteSubEvents.length > 0 ? normalizedSubEvents : (existingAsset?.sub_events?.length > 0 ? existingAsset.sub_events : normalizedSubEvents)),
                    assigned_disks: existingAsset?.assigned_disks || [],
                    google_drive_backup: existingAsset?.google_drive_backup || {},
                    overall_storage_status: existingAsset?.overall_storage_status || 'INGESTING',
                    updated_at: now
                  };

                  if (existingAsset?.id) {
                    await supabaseClient
                      .from('storage_project_assets')
                      .update(storagePayload)
                      .eq('id', existingAsset.id);
                  } else if (canCreateCards) {
                    await supabaseClient
                      .from('storage_project_assets')
                      .insert({
                        ...storagePayload,
                        created_at: now
                      });
                  }
                } catch (stErr) {
                  console.warn('[syncBookedLeadOrFinalQuotation] storage_project_assets sync notice:', stErr);
                }
              })()
            ]);
          } catch (leadUpErr) {
            console.error('[syncBookedLeadOrFinalQuotation] Error updating lead payload:', leadUpErr);
          }
        })()
      ]);

      // Module D (Phase 2): Batch-sync post_production_project_config & post_production_deliverables across all targets concurrently
      if (primaryPppId && parsedDeliverables) {
        try {
          const targetCId = workspaceClientId || leadId;
          const configTargets = Array.from(new Set([targetCId, targetProjectId, primaryPppId])).filter(Boolean) as string[];
          if (configTargets.length > 0) {
            const configRows = configTargets.map(pId => ({
              project_id: pId,
              enabled_segments: parsedDeliverables.enabledSegments || ['Wedding'],
              updated_at: now
            }));

            const deliverableRows = parsedDeliverables.deliverables && parsedDeliverables.deliverables.length > 0
              ? configTargets.flatMap(pId =>
                  parsedDeliverables.deliverables.map((deliv: any) => ({
                    project_id: pId,
                    segment: deliv.segment || 'Wedding',
                    category: deliv.category || 'Photos',
                    title: deliv.title,
                    specs: deliv.specs || deliv.count || null,
                    status: deliv.status || 'Upcoming',
                    assigned_to: deliv.assigned_to || null,
                    due_date: deliv.due_date || deliv.deadline || null,
                    updated_at: now
                  }))
                )
              : [];

            await Promise.all([
              (async () => {
                try {
                  await supabaseClient
                    .from('post_production_project_config')
                    .upsert(configRows, { onConflict: 'project_id' });
                } catch (_) {}
              })(),
              (async () => {
                try {
                  await supabaseClient
                    .from('post_production_deliverables')
                    .delete()
                    .in('project_id', configTargets);

                  if (deliverableRows.length > 0) {
                    await supabaseClient.from('post_production_deliverables').insert(deliverableRows);
                  }
                } catch (_) {}
              })()
            ]);
          }
        } catch (ppConfigErr) {
          console.error('[syncBookedLeadOrFinalQuotation] Error syncing post production deliverables/config:', ppConfigErr);
        }
      }

      return {
        success: true,
        coupleName: coupleName.trim(),
        workspaceClientId,
        leadId
      };
    } catch (err: any) {
      console.error('[syncBookedLeadOrFinalQuotation] Exception:', err);
      return null;
    }
  })();

  activeLeadSyncs.set(leadId, syncPromise);
  try {
    return await syncPromise;
  } finally {
    activeLeadSyncs.delete(leadId);
  }
}

