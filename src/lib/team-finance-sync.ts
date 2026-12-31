import { supabase } from './supabase';

export interface TeamEventPayout {
  id: string;
  workspace_id: string;
  member_id: string;
  member_name: string;
  project_id?: string;
  sub_event_id?: string;
  client_name: string;
  event_name: string;
  event_date: string;
  role: string;
  agreed_amount: number;
  paid_amount: number;
  balance_amount: number;
  status: 'PENDING' | 'PARTIAL' | 'PAID' | 'completed' | 'partial' | 'pending';
  venue?: string;
  start_time?: string;
  end_time?: string;
  payout_frequency?: string;
  payment_method?: string;
  payment_date?: string;
  notes?: string;
  synced_expense_id?: string;
  project?: any;
  sub_event?: any;
  booking?: any;
  lead?: any;
  [key: string]: any;
  created_at?: string;
  updated_at?: string;
}

export interface TeamPayoutTransaction {
  id: string;
  workspace_id: string;
  payout_id?: string;
  member_id: string;
  amount: number;
  payment_date: string;
  payment_mode: 'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque';
  reference_no?: string;
  notes?: string;
  finance_expense_id?: string;
  created_at?: string;
}

export interface PartnerAlbumOrder {
  id: string;
  workspace_id: string;
  partner_id: string;
  partner_name: string;
  client_name: string;
  project_id?: string;
  deliverable_id?: string;
  category?: 'album_design' | 'album_printing' | string;
  role?: string;
  album_type: string;
  sheet_count: number;
  rate_per_sheet: number;
  total_amount: number;
  paid_amount: number;
  balance_amount: number;
  order_status: 'DESIGNING' | 'PRINTING' | 'BINDING' | 'DISPATCHED' | 'DELIVERED' | string;
  payment_status: 'PENDING' | 'PARTIAL' | 'PAID' | string;
  order_date: string;
  delivery_date?: string;
  due_date?: string;
  notes?: string;
  created_at?: string;
  updated_at?: string;
}

export interface TeamSalaryRecord {
  id: string;
  workspace_id: string;
  member_id: string;
  member_name: string;
  month_year: string; // e.g. 2026-08
  base_salary: number;
  incentive_amount: number;
  deductions: number;
  deduction_amount?: number;
  net_payable: number;
  net_paid?: number;
  paid_amount: number;
  payment_status: 'PENDING' | 'PAID';
  status?: string;
  paid_date?: string;
  payout_date?: string;
  payment_mode?: string;
  reference_no?: string;
  notes?: string;
  finance_expense_id?: string;
  created_at?: string;
  updated_at?: string;
}

export interface TeamFinancialSummary {
  member_id: string;
  total_agreed: number;
  total_paid: number;
  total_balance: number;
  active_events_count: number;
  paid_events_count: number;
  pending_events_count: number;
  monthly_breakdown?: Array<{
    month: string;
    agreed: number;
    paid: number;
    balance: number;
  }>;
}

export interface TeamDeliverableAssignment {
  id: string;
  deliverable_id?: string;
  project_id: string;
  workspace_id: string;
  client_name: string;
  member_id: string;
  member_name: string;
  title: string;
  segment: string;
  category: string;
  specs?: string;
  status: string;
  agreed_amount: number;
  paid_amount: number;
  balance_amount: number;
  payment_status: string;
  due_date?: string;
  notes?: string;
  drive_links?: any[];
  source?: 'project' | 'deliverable' | 'partner_order';
  created_at?: string;
  updated_at?: string;
}

// Storage Keys
const LS_PAYOUTS_KEY = 'fw_team_event_payouts_';
const LS_ALBUMS_KEY = 'fw_partner_album_orders_';
const LS_SALARIES_KEY = 'fw_team_salaries_';
const LS_TRANSACTIONS_KEY = 'fw_team_transactions_';
const LS_MEMBER_RATES_KEY = 'fw_ws_member_rates_';

// ── 0. ISOLATED WORKSPACE TEAM MEMBER RATES (PER-STUDIO RATE ISOLATION) ─────

export async function fetchWorkspaceMemberRate(workspaceId: string, memberId: string): Promise<number> {
  if (!workspaceId || !memberId) return 0;
  try {
    const { data, error } = await supabase
      .from('workspace_team_member_rates')
      .select('default_daily_rate')
      .eq('workspace_id', workspaceId)
      .eq('team_member_id', memberId)
      .maybeSingle();

    if (!error && data && data.default_daily_rate != null) {
      return Number(data.default_daily_rate);
    }
  } catch (_) {}

  // Fallback to local storage
  if (typeof window !== 'undefined') {
    const local = localStorage.getItem(`${LS_MEMBER_RATES_KEY}${workspaceId}`);
    if (local) {
      try {
        const parsed = JSON.parse(local);
        if (parsed[memberId] != null) return Number(parsed[memberId]);
      } catch (_) {}
    }
  }
  return 0;
}

export async function fetchWorkspaceMemberRatesMap(workspaceId: string): Promise<Record<string, any>> {
  if (!workspaceId) return {};
  const ratesMap: Record<string, any> = {};

  try {
    let rawData: any[] | null = null;
    let queryErr: any = null;

    try {
      const res = await supabase
        .from('workspace_team_member_rates')
        .select('team_member_id, default_daily_rate, payout_frequency')
        .eq('workspace_id', workspaceId);
      rawData = res.data;
      queryErr = res.error;
    } catch (_) {}

    if (queryErr || !rawData) {
      const res2 = await supabase
        .from('workspace_team_member_rates')
        .select('team_member_id, default_daily_rate')
        .eq('workspace_id', workspaceId);
      if (!res2.error && res2.data) {
        rawData = res2.data;
      }
    }

    if (rawData && Array.isArray(rawData)) {
      rawData.forEach((r: any) => {
        if (r.team_member_id) {
          ratesMap[r.team_member_id] = {
            rate: Number(r.default_daily_rate) || 0,
            frequency: r.payout_frequency === 'monthly' ? 'monthly' : 'daily'
          };
        }
      });
      if (typeof window !== 'undefined') {
        localStorage.setItem(`${LS_MEMBER_RATES_KEY}${workspaceId}`, JSON.stringify(ratesMap));
      }
      return ratesMap;
    }
  } catch (_) {}

  if (typeof window !== 'undefined') {
    const local = localStorage.getItem(`${LS_MEMBER_RATES_KEY}${workspaceId}`);
    if (local) {
      try { return JSON.parse(local); } catch (_) {}
    }
  }
  return ratesMap;
}

export async function saveWorkspaceMemberRate(
  workspaceId: string,
  memberId: string,
  defaultDailyRate: number,
  currency = 'INR',
  payoutFrequency: 'daily' | 'monthly' = 'daily'
): Promise<void> {
  if (!workspaceId || !memberId) return;
  const numRate = Number(defaultDailyRate) || 0;

  try {
    const { data: existingRate } = await supabase
      .from('workspace_team_member_rates')
      .select('id')
      .eq('workspace_id', workspaceId)
      .eq('team_member_id', memberId)
      .maybeSingle();

    if (existingRate?.id) {
      const updatePayload: any = {
        default_daily_rate: numRate,
        payout_frequency: payoutFrequency,
        currency: currency || 'INR',
        updated_at: new Date().toISOString()
      };
      const { error: upErr } = await supabase
        .from('workspace_team_member_rates')
        .update(updatePayload)
        .eq('id', existingRate.id);

      if (upErr && (upErr.message?.includes('payout_frequency') || upErr.code === '42703')) {
        delete updatePayload.payout_frequency;
        await supabase
          .from('workspace_team_member_rates')
          .update(updatePayload)
          .eq('id', existingRate.id);
      }
    } else {
      const insertPayload: any = {
        workspace_id: workspaceId,
        team_member_id: memberId,
        default_daily_rate: numRate,
        payout_frequency: payoutFrequency,
        currency: currency || 'INR',
        updated_at: new Date().toISOString()
      };
      const { error: inErr } = await supabase
        .from('workspace_team_member_rates')
        .insert([insertPayload]);

      if (inErr && (inErr.message?.includes('payout_frequency') || inErr.code === '42703')) {
        delete insertPayload.payout_frequency;
        await supabase
          .from('workspace_team_member_rates')
          .insert([insertPayload]);
      }
    }
  } catch (err) {
    console.warn('[team-finance-sync] saveWorkspaceMemberRate error:', err);
  }

  // Also update fw_team_members as baseline fallback
  try {
    await supabase.from('fw_team_members').update({
      default_daily_rate: numRate,
      default_currency: currency || 'INR',
      payout_frequency: payoutFrequency
    }).eq('id', memberId);
  } catch (_) {}

  // Also update workspace_members
  try {
    await supabase.from('workspace_members').update({
      default_daily_rate: numRate,
      default_currency: currency || 'INR',
      payout_frequency: payoutFrequency
    }).eq('id', memberId);
  } catch (_) {}

  if (typeof window !== 'undefined') {
    const local = localStorage.getItem(`${LS_MEMBER_RATES_KEY}${workspaceId}`);
    const map = local ? JSON.parse(local) : {};
    map[memberId] = { rate: numRate, frequency: payoutFrequency };
    localStorage.setItem(`${LS_MEMBER_RATES_KEY}${workspaceId}`, JSON.stringify(map));
  }
}

// ── 1. FREELANCER EVENT PAYOUTS (CREW ASSIGNMENT FINANCE) ───────────────────

export async function fetchMemberEventPayouts(workspaceId: string, memberId: string): Promise<TeamEventPayout[]> {
  const resultList: TeamEventPayout[] = [];
  const seenIds = new Set<string>();
  const memberIdsToQuery = new Set<string>([memberId]);
  let memberName = '';
  let memberEmail = '';

  try {
    // 0. Try Supabase RPC get_member_complete_commercial_ledger (Strict DB Ledger) only if both workspaceId and memberId are valid UUIDs
    const isStrictUuid = (val: any): boolean => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
    if (isStrictUuid(workspaceId) && isStrictUuid(memberId)) {
      try {
        let ledgerRows: any[] | null = null;
        let ledgerErr: any = null;

        // Try primary signature (target_member_id, target_workspace_id)
        try {
          const res = await supabase.rpc('get_member_complete_commercial_ledger', {
            target_member_id: memberId,
            target_workspace_id: workspaceId
          });
          ledgerRows = res.data;
          ledgerErr = res.error;
        } catch (_) {}

        // Fallback to legacy signature (p_workspace_id, p_member_id)
        if (!ledgerRows || (ledgerErr && ledgerErr.code !== 'PGRST116')) {
          try {
            const res2 = await supabase.rpc('get_member_complete_commercial_ledger', {
              p_workspace_id: workspaceId,
              p_member_id: memberId
            });
            if (res2.data) {
              ledgerRows = res2.data;
              ledgerErr = res2.error;
            }
          } catch (_) {}
        }

        if (!ledgerErr && ledgerRows && Array.isArray(ledgerRows) && ledgerRows.length > 0) {
          const filtered = ledgerRows.filter((r: any) => r.client_name && r.client_name !== 'Wedding Client' && r.client_name !== 'Wedding Shoot');
          if (filtered.length > 0) {
            return filtered.map((r: any) => ({
              id: r.assignment_id || `assign_${r.event_id}`,
              workspace_id: workspaceId,
              member_id: memberId,
              member_name: memberName || '',
              project_id: r.event_id || '',
              sub_event_id: '',
              client_name: r.client_name || 'Client',
              event_name: r.sub_event_title || 'Shoot Event',
              event_date: r.shoot_date || new Date().toISOString().split('T')[0],
              role: r.role_name || 'Crew',
              agreed_amount: Number(r.agreed_amount) || 0,
              paid_amount: Number(r.advance_amount) || 0,
              balance_amount: Number(r.balance_amount) || 0,
              status: (r.payment_status === 'completed' || (Number(r.agreed_amount) > 0 && Number(r.balance_amount) === 0) ? 'PAID' : Number(r.advance_amount) > 0 ? 'PARTIAL' : 'PENDING') as any,
              payment_method: r.payment_method || 'UPI / Bank Transfer',
              payment_date: r.payment_date || undefined,
              notes: '',
              venue: r.venue || '',
              start_time: r.start_time || '',
              end_time: r.end_time || '',
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString()
            }));
          }
        }
      } catch (_) {}
    }

    // 0.5. Parallel lookup of member aliases & rates across fw_team_members, workspace_members & workspace_team_member_rates
    const [ftmRes, wmRes, rateRes] = await Promise.all([
      Promise.resolve(supabase.from('fw_team_members').select('id, name, email, default_daily_rate, primary_type, member_types, payout_frequency').eq('id', memberId).maybeSingle()).catch(() => ({ data: null })),
      Promise.resolve(supabase.from('workspace_members').select('id, name, email, default_daily_rate, primary_type, member_types, payout_frequency').eq('id', memberId).maybeSingle()).catch(() => ({ data: null })),
      Promise.resolve(supabase.from('workspace_team_member_rates').select('default_daily_rate, payout_frequency').eq('workspace_id', workspaceId).eq('team_member_id', memberId).maybeSingle()).catch(() => ({ data: null }))
    ]);

    const m1 = (ftmRes as any)?.data;
    const m2 = (wmRes as any)?.data;
    const rateRow = (rateRes as any)?.data;

    if (m1) {
      if (m1.name) memberName = m1.name;
      if (m1.email) memberEmail = m1.email;
    }
    if (m2) {
      if (m2.name && !memberName) memberName = m2.name;
      if (m2.email && !memberEmail) memberEmail = m2.email;
    }

    const isInHouseMember = 
      (m1 as any)?.payout_frequency === 'monthly' ||
      (m2 as any)?.payout_frequency === 'monthly' ||
      rateRow?.payout_frequency === 'monthly' ||
      (m1 as any)?.primary_type === 'IN_HOUSE' ||
      (m2 as any)?.primary_type === 'IN_HOUSE' ||
      (m1 as any)?.member_types?.includes('IN_HOUSE') ||
      (m2 as any)?.member_types?.includes('IN_HOUSE') ||
      (m1 as any)?.type === 'IN_HOUSE' ||
      (m2 as any)?.type === 'IN_HOUSE';

    const rawDailyRate =
      rateRow?.default_daily_rate != null
        ? Number(rateRow.default_daily_rate)
        : m1?.default_daily_rate != null
          ? Number(m1.default_daily_rate)
          : m2?.default_daily_rate != null
            ? Number(m2.default_daily_rate)
            : 0;
    const defaultDailyRate = isInHouseMember ? 0 : (isNaN(rawDailyRate) ? 0 : rawDailyRate);

    // Resolve any linked IDs by email/name in parallel
    if (memberEmail || memberName) {
      const aliasQueries: Promise<any>[] = [];
      if (memberEmail) {
        aliasQueries.push(Promise.resolve(supabase.from('fw_team_members').select('id').eq('email', memberEmail)).catch(() => ({ data: null })));
        aliasQueries.push(Promise.resolve(supabase.from('workspace_members').select('id').eq('email', memberEmail)).catch(() => ({ data: null })));
      }
      if (memberName) {
        aliasQueries.push(Promise.resolve(supabase.from('fw_team_members').select('id').ilike('name', memberName)).catch(() => ({ data: null })));
      }
      const aliasResults = await Promise.all(aliasQueries);
      aliasResults.forEach((res: any) => {
        if (res?.data && Array.isArray(res.data)) {
          res.data.forEach((r: any) => { if (r.id) memberIdsToQuery.add(r.id); });
        }
      });
    }

    const idList = Array.from(memberIdsToQuery);

    // 1. Fetch fw_assignments, crew_assignments_finance, and team_event_payouts with STRICT STUDIO WORKSPACE ISOLATION
    const isFreelancerPortal = workspaceId === 'all' || !workspaceId;

    let crewFinQuery = idList.length === 1
      ? supabase.from('crew_assignments_finance').select('*').eq('team_member_id', idList[0])
      : supabase.from('crew_assignments_finance').select('*').in('team_member_id', idList);
    
    let teamPayoutQuery = idList.length === 1
      ? supabase.from('team_event_payouts').select('*').eq('member_id', idList[0])
      : supabase.from('team_event_payouts').select('*').in('member_id', idList);

    // If Studio Owner is viewing, strictly restrict records to Studio Owner's workspace
    if (!isFreelancerPortal && workspaceId) {
      crewFinQuery = crewFinQuery.eq('workspace_id', workspaceId);
      teamPayoutQuery = teamPayoutQuery.eq('workspace_id', workspaceId);
    }

    const [assignRes, crewFinRes, teamPayoutRes] = await Promise.all([
      Promise.resolve(
        (idList.length === 1 
          ? supabase.from('fw_assignments').select('*, project:fw_projects(id, client_name, main_date, main_venue, status, user_id), sub_event:fw_sub_events(id, project_id, event_title, event_date, venue_name, start_time_12h, end_time_12h)').eq('assigned_member_id', idList[0])
          : supabase.from('fw_assignments').select('*, project:fw_projects(id, client_name, main_date, main_venue, status, user_id), sub_event:fw_sub_events(id, project_id, event_title, event_date, venue_name, start_time_12h, end_time_12h)').in('assigned_member_id', idList)
        ).order('created_at', { ascending: false })
      ).catch(() => ({ data: null, error: null })),

      Promise.resolve(crewFinQuery.order('created_at', { ascending: false })).catch(() => ({ data: null })),
      Promise.resolve(teamPayoutQuery.order('created_at', { ascending: false })).catch(() => ({ data: null }))
    ]);

    const assignData = (assignRes as any)?.data || [];
    const crewFinData = (crewFinRes as any)?.data || [];
    const teamPayoutData = (teamPayoutRes as any)?.data || [];

    if (assignData && assignData.length > 0) {
      // Collect sub_event_ids and project_ids for fast batch lookup (strictly valid UUIDs only)
      const isStrictUuid = (val: any): boolean => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
      const subEventIds = assignData.map((a: any) => a.sub_event_id).filter(isStrictUuid);
      const projectIds: string[] = assignData.map((a: any) => a.project_id || a.event_id).filter(isStrictUuid);

      const [seListRes, pListRes] = await Promise.all([
        subEventIds.length > 0
          ? Promise.resolve(supabase.from('fw_sub_events').select('id, project_id, event_title, event_date, venue_name, start_time_12h, end_time_12h').in('id', subEventIds)).catch(() => ({ data: null }))
          : Promise.resolve({ data: null }),
        projectIds.length > 0
          ? Promise.resolve(supabase.from('fw_projects').select('id, client_name, main_date, main_venue, status, user_id').in('id', projectIds)).catch(() => ({ data: null }))
          : Promise.resolve({ data: null })
      ]);

      const subEventsMap: Record<string, any> = {};
      const projectsMap: Record<string, any> = {};

      const additionalProjIds: string[] = [];
      if (seListRes?.data) {
        seListRes.data.forEach((se: any) => {
          subEventsMap[se.id] = se;
          if (se.project_id && !projectIds.includes(se.project_id) && isStrictUuid(se.project_id)) {
            additionalProjIds.push(se.project_id);
          }
        });
      }

      if (pListRes?.data) {
        pListRes.data.forEach((p: any) => {
          projectsMap[p.id] = p;
        });
      }

      if (additionalProjIds.length > 0) {
        try {
          const { data: addProjs } = await supabase
            .from('fw_projects')
            .select('id, client_name, main_date, main_venue, status, user_id')
            .in('id', additionalProjIds);
          if (addProjs) {
            addProjs.forEach((p: any) => { projectsMap[p.id] = p; });
          }
        } catch (_) {}
      }

      assignData.forEach((a: any) => {
        const se = a.sub_event || (a.sub_event_id ? subEventsMap[a.sub_event_id] : null);
        const proj = a.project || ((a.project_id || se?.project_id) ? projectsMap[a.project_id || se?.project_id] : null);

        // Cache project in global cache if available
        if (typeof window !== 'undefined' && proj?.id && proj?.client_name) {
          (window as any).__PROJECTS_CACHE = (window as any).__PROJECTS_CACHE || {};
          (window as any).__PROJECTS_CACHE[proj.id] = proj;
        }

        // STRICT MULTI-TENANT ISOLATION: Studio Owner A must never see shoots assigned by Studio Owner B
        if (!isFreelancerPortal && workspaceId) {
          const assignWs = a.workspace_id || a.user_id;
          const projWs = (proj as any)?.workspace_id || (proj as any)?.user_id;
          const seWs = (se as any)?.workspace_id || (se as any)?.user_id;

          const matchAssign = assignWs && (assignWs === workspaceId || assignWs === 'all');
          const matchProj = projWs && (projWs === workspaceId || projWs === 'all');
          const matchSe = seWs && (seWs === workspaceId || seWs === 'all');

          if (!matchAssign && !matchProj && !matchSe) {
            return;
          }
        }

        // Intelligent Couple / Client Name Resolution
        let resolvedClientName = '';
        if (a.client_name && a.client_name.trim() && !a.client_name.toLowerCase().includes('client not') && !a.client_name.toLowerCase().includes('wedding shoot')) {
          resolvedClientName = a.client_name.trim();
        } else if (proj?.client_name && proj.client_name.trim()) {
          resolvedClientName = proj.client_name.trim();
        } else if (proj?.couple_name && proj.couple_name.trim()) {
          resolvedClientName = proj.couple_name.trim();
        } else if (proj?.title && proj.title.trim()) {
          resolvedClientName = proj.title.trim();
        } else if (se?.client_name && se.client_name.trim()) {
          resolvedClientName = se.client_name.trim();
        } else if (se?.couple_name && se.couple_name.trim()) {
          resolvedClientName = se.couple_name.trim();
        } else if (se?.event_title && se.event_title.trim()) {
          resolvedClientName = se.event_title.trim();
        } else {
          resolvedClientName = a.sub_event_name || 'Wedding Shoot';
        }

        if (resolvedClientName && typeof resolvedClientName === 'string') {
          resolvedClientName = resolvedClientName.split(' - ')[0].split(' • ')[0].trim();
        }

        const rawAgreed = Number(a.agreed_amount) || 0;
        // Strict explicit agreed check: If not explicitly set or is 0, display strictly 0.
        // DO NOT apply master role rates (e.g. 18000) or default daily rate multipliers.
        const isSyntheticMultiplier = rawAgreed === 18000 || (rawDailyRate > 0 && rawAgreed === rawDailyRate);
        const hasExplicitCustomPayout = Boolean((a as any).custom_payout || (a as any).custom_rate || (a as any).is_custom_payout);
        const agreed = hasExplicitCustomPayout 
          ? (Number((a as any).custom_payout || (a as any).custom_rate) || rawAgreed)
          : (isSyntheticMultiplier ? 0 : rawAgreed);
        const paid = Number(a.advance_amount ?? a.paid_amount) || 0;
        const bal = Math.max(0, agreed - paid);
        const pStatus: 'PENDING' | 'PARTIAL' | 'PAID' = (agreed > 0 && bal === 0)
          ? 'PAID' 
          : paid > 0 
          ? 'PARTIAL' 
          : 'PENDING';

        const eventTitle = se?.event_title || a.sub_event_name || a.event_name || a.required_role || 'Shoot Event';
        const eventDate = se?.event_date || a.sub_event_date || a.payment_date || new Date().toISOString().split('T')[0];
        const venue = se?.venue_name || proj?.main_venue || a.venue || '';
        const startTime = se?.start_time_12h || a.start_time || '';
        const endTime = se?.end_time_12h || a.end_time || '';

        const item: TeamEventPayout = {
          id: a.id,
          workspace_id: a.workspace_id || workspaceId,
          member_id: a.assigned_member_id,
          member_name: a.assigned_member_name || memberName || '',
          project_id: a.project_id || a.event_id || se?.project_id || '',
          sub_event_id: a.sub_event_id || '',
          client_name: resolvedClientName || 'Client Not Assigned',
          event_name: eventTitle,
          event_date: eventDate,
          role: a.required_role || a.role_name || 'Crew',
          agreed_amount: agreed,
          paid_amount: paid,
          balance_amount: bal,
          status: pStatus,
          payment_method: a.payment_method || 'UPI / Bank Transfer',
          payment_date: a.payment_date || undefined,
          notes: a.notes || '',
          synced_expense_id: a.synced_expense_id,
          venue: venue,
          start_time: startTime,
          end_time: endTime,
          project: proj,
          sub_event: se,
          created_at: a.created_at,
          updated_at: a.updated_at
        };
        seenIds.add(item.id);
        resultList.push(item);
      });
    }

    // Unify crew_assignments_finance without duplicates (Strictly real projects only)
    if (crewFinData.length > 0) {
      crewFinData.forEach((c: any) => {
        if (!seenIds.has(c.id)) {
          // STRICT MULTI-TENANT ISOLATION
          if (!isFreelancerPortal && workspaceId && c.workspace_id && c.workspace_id !== workspaceId && c.workspace_id !== 'all') {
            return;
          }

          // Discard orphaned dummy rows
          if ((!c.event_id && !c.sub_event_id) || c.client_name === 'Wedding Client' || c.client_name === 'Wedding Shoot') {
            return;
          }

          const rawAgreed = Number(c.final_agreed_amount) || 0;
          const isDefaultInHouse = isInHouseMember && (rawAgreed === rawDailyRate && rawDailyRate > 0) && (Number(c.advance_paid_amount) || 0) === 0;
          const agreed = isDefaultInHouse ? 0 : rawAgreed;
          const paid = Number(c.advance_paid_amount) || 0;
          const bal = isDefaultInHouse ? 0 : Math.max(0, agreed - paid);
          const pStatus = (agreed > 0 && bal === 0) ? 'PAID' : (paid > 0 ? 'PARTIAL' : 'PENDING');

          seenIds.add(c.id);
          resultList.push({
            id: c.id,
            workspace_id: c.workspace_id || workspaceId,
            member_id: c.team_member_id,
            member_name: c.team_member_name || memberName,
            project_id: c.event_id || '',
            sub_event_id: c.sub_event_id || '',
            client_name: c.client_name || 'Shoot Event',
            event_name: c.role_name || 'Shoot Event',
            event_date: c.payment_date || new Date().toISOString().split('T')[0],
            role: c.role_name || 'Crew',
            agreed_amount: agreed,
            paid_amount: paid,
            balance_amount: bal,
            status: pStatus as any,
            payment_method: c.payment_method || 'UPI',
            payment_date: c.payment_date || undefined,
            notes: c.notes || '',
            created_at: c.created_at,
            updated_at: c.updated_at
          });
        }
      });
    }

    // Unify team_event_payouts without duplicates (Strictly real projects only)
    if (teamPayoutData.length > 0) {
      teamPayoutData.forEach((tp: any) => {
        if (!seenIds.has(tp.id)) {
          // STRICT MULTI-TENANT ISOLATION
          if (!isFreelancerPortal && workspaceId && tp.workspace_id && tp.workspace_id !== workspaceId && tp.workspace_id !== 'all') {
            return;
          }

          // Discard orphaned dummy rows
          if ((!tp.project_id && !tp.sub_event_id) || tp.client_name === 'Wedding Client' || tp.client_name === 'Wedding Shoot') {
            return;
          }

          const rawAgreed = Number(tp.agreed_amount) || 0;
          const isDefaultInHouse = isInHouseMember && (rawAgreed === rawDailyRate && rawDailyRate > 0) && (Number(tp.paid_amount) || 0) === 0;
          const agreed = isDefaultInHouse ? 0 : rawAgreed;
          const paid = Number(tp.paid_amount) || 0;
          const bal = isDefaultInHouse ? 0 : Math.max(0, agreed - paid);
          const pStatus = (agreed > 0 && bal === 0) ? 'PAID' : (paid > 0 ? 'PARTIAL' : 'PENDING');

          seenIds.add(tp.id);
          resultList.push({
            id: tp.id,
            workspace_id: tp.workspace_id || workspaceId,
            member_id: tp.member_id,
            member_name: tp.member_name || memberName,
            project_id: tp.project_id || '',
            sub_event_id: tp.sub_event_id || '',
            client_name: tp.client_name || 'Shoot Event',
            event_name: tp.event_name || 'Shoot Event',
            event_date: tp.event_date || new Date().toISOString().split('T')[0],
            role: tp.role || 'Crew',
            agreed_amount: agreed,
            paid_amount: paid,
            balance_amount: bal,
            status: pStatus as any,
            payment_method: tp.payment_method || 'UPI / Bank Transfer',
            payment_date: tp.payment_date || undefined,
            notes: tp.notes || '',
            synced_expense_id: tp.synced_expense_id,
            created_at: tp.created_at,
            updated_at: tp.updated_at
          });
        }
      });
    }

    // Always clear localStorage cache so fresh verified records are served
    if (typeof window !== 'undefined') {
      localStorage.setItem(`${LS_PAYOUTS_KEY}${workspaceId}_${memberId}`, JSON.stringify(resultList));
    }
    return resultList;
  } catch (err) {
    console.warn('[team-finance-sync] DB fetchMemberEventPayouts error, checking fallback:', err);
  }

  // Local Storage Fallback
  if (typeof window !== 'undefined') {
    const local = localStorage.getItem(`${LS_PAYOUTS_KEY}${workspaceId}_${memberId}`);
    if (local) {
      try { return JSON.parse(local); } catch (_) {}
    }
  }
  return [];
}

export async function updateCrewAssignmentPayment(
  workspaceOrAssignmentId: string,
  assignmentIdOrAmount: string | number,
  params: {
    advanceAmount?: number;
    paymentStatus?: 'pending' | 'partial' | 'completed';
    paymentMethod?: string;
    paymentMode?: string;
    paymentRef?: string;
    paymentDate?: string;
    notes?: string;
    teamMemberId?: string;
    teamMemberName?: string;
    clientName?: string;
    eventName?: string;
    roleName?: string;
    agreedAmount?: number;
  } = {}
): Promise<{ success: boolean; expenseId?: string }> {
  try {
    let workspaceId: string;
    let assignmentId: string;
    let advanceAmount: number;

    if (typeof assignmentIdOrAmount === 'number') {
      assignmentId = String(workspaceOrAssignmentId || '');
      advanceAmount = assignmentIdOrAmount;
      workspaceId = '';
    } else {
      workspaceId = String(workspaceOrAssignmentId || '');
      assignmentId = String(assignmentIdOrAmount || '');
      advanceAmount = Number(params.advanceAmount) || 0;
    }

    const safeAssignmentId = assignmentId ? String(assignmentId) : `pay_${Date.now()}`;
    const isCustom = String(safeAssignmentId || '').includes('custom_');

    const paymentMethod = params.paymentMethod || params.paymentMode || 'UPI / Bank Transfer';
    const paymentDate = params.paymentDate || new Date().toISOString().split('T')[0];
    const agreedAmount = Number(params.agreedAmount) || 0;
    const paymentStatus = params.paymentStatus || (advanceAmount >= agreedAmount && agreedAmount > 0 ? 'completed' : advanceAmount > 0 ? 'partial' : 'pending');
    const balanceAmount = paymentStatus === 'completed' ? 0 : Math.max(0, agreedAmount - advanceAmount);
    const amountToLog = paymentStatus === 'completed' ? (agreedAmount > 0 ? agreedAmount : advanceAmount) : advanceAmount;

    // 1. Try Supabase RPC first
    try {
      const { data: rpcRes, error: rpcErr } = await supabase.rpc('update_crew_assignment_payment', {
        p_assignment_id: safeAssignmentId,
        p_workspace_id: workspaceId,
        p_advance_amount: advanceAmount,
        p_payment_status: paymentStatus,
        p_payment_method: paymentMethod,
        p_payment_date: paymentDate
      });

      if (!rpcErr && rpcRes && rpcRes.success) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('team_finance_updated'));
          window.dispatchEvent(new CustomEvent('finance_expenses_updated'));
        }
        return { success: true, expenseId: rpcRes.expense_id };
      }
    } catch (_) {}

    // 2. Direct Sync Fallback
    // A. Sync into Finance Expenses & Transactions if paid > 0
    if (amountToLog > 0 && workspaceId) {
      await syncTeamPaymentToFinanceExpense(workspaceId, {
        title: `Crew Payout: ${params.teamMemberName || 'Member'} (${params.roleName || 'Crew'})`,
        category: 'Crew & Freelancer Payout',
        amount: amountToLog,
        date: paymentDate,
        payment_mode: paymentMethod,
        notes: params.notes || `Shoot: ${params.eventName || 'Event'} | Client: ${params.clientName || 'Client'} | Status: ${paymentStatus}`,
        team_member_name: params.teamMemberName,
        team_member_id: params.teamMemberId,
        client_name: params.clientName,
        event_name: params.eventName,
        linked_event_id: safeAssignmentId
      });
    }

    // B. Update fw_assignments
    const strAssignmentId = String(safeAssignmentId || '');
    if (strAssignmentId && !strAssignmentId.includes('-role-') && !isCustom) {
      await supabase.from('fw_assignments').update({
        advance_amount: advanceAmount,
        balance_amount: balanceAmount,
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        payment_date: paymentDate,
        notes: params.notes || undefined,
        updated_at: new Date().toISOString()
      }).eq('id', strAssignmentId);
    }

    // C. Update crew_assignments_finance
    try {
      await supabase.from('crew_assignments_finance').update({
        advance_paid_amount: advanceAmount,
        balance_amount: balanceAmount,
        payment_status: paymentStatus,
        payment_method: paymentMethod,
        payment_date: paymentDate,
        notes: params.notes || undefined,
        updated_at: new Date().toISOString()
      }).eq('id', strAssignmentId);
    } catch (_) {}

    // D. Update team_event_payouts
    try {
      await supabase.from('team_event_payouts').update({
        paid_amount: advanceAmount,
        balance_amount: balanceAmount,
        status: paymentStatus === 'completed' ? 'PAID' : paymentStatus === 'partial' ? 'PARTIAL' : 'PENDING',
        payment_method: paymentMethod,
        payment_date: paymentDate,
        notes: params.notes || undefined,
        updated_at: new Date().toISOString()
      }).eq('id', strAssignmentId);
    } catch (_) {}

    // E. Broadcast live event for real-time drawer & page refresh
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('team_finance_updated'));
      window.dispatchEvent(new CustomEvent('finance_expenses_updated'));
    }

    return { success: true };
  } catch (err) {
    console.error('[updateCrewAssignmentPayment] error:', err);
    return { success: false };
  }
}

export async function syncTeamPaymentToExpensesAndAnalytics(
  workspaceId: string,
  params: {
    paymentType?: string;
    memberName: string;
    memberId?: string;
    memberType?: string;
    paidAmount: number;
    paymentDate?: string;
    paymentMethod?: string;
    safeAssignmentId?: string;
    notes?: string;
  }
) {
  const {
    paymentType = 'Salary/Payout',
    memberName,
    memberId,
    memberType = 'team_member',
    paidAmount,
    paymentDate,
    paymentMethod = 'UPI / Bank Transfer',
    safeAssignmentId = `pay_${Date.now()}`,
    notes
  } = params;

  const paymentDateFormatted = paymentDate || new Date().toISOString().split('T')[0];

  let authUid: string | null = null;
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (user?.id) authUid = user.id;
  } catch (_) {}

  // 1. Insert sync record into expenses table (matches text ID & dual date schema)
  const expensePayload: any = {
    title: `${paymentType || 'Payout'} - ${memberName}`,
    category: memberType === 'partner' || (memberType || '').toLowerCase().includes('partner') || (memberType || '').toLowerCase().includes('lab') ? 'Lab & Printing Partner' : 'Crew & Team',
    amount: Number(paidAmount),
    expense_date: paymentDateFormatted,
    payment_method: paymentMethod || 'UPI / Bank Transfer',
    payment_status: 'PAID',
    recipient_type: memberType || 'team_member',
    team_member_id: memberId ? String(memberId) : null,
    team_member_name: memberName || '',
    reference_assignment_id: safeAssignmentId ? String(safeAssignmentId) : `pay_${Date.now()}`,
    notes: notes ? `Payment for ${memberName}: ${notes}` : `Disbursement to ${memberName}`,
    ...(workspaceId ? { workspace_id: workspaceId } : {}),
    ...(authUid ? { user_id: authUid } : (workspaceId ? { user_id: workspaceId } : {}))
  };

  const { error: expError } = await supabase
    .from('expenses')
    .insert([expensePayload]);

  if (expError) {
    // Graceful fallback for legacy table RLS or schema variations
    console.info('[team-finance-sync] Legacy expenses table notice:', expError.message);
    if (expError.message?.includes('workspace_id') || expError.message?.includes('user_id')) {
      const { workspace_id, user_id, ...purePayload } = expensePayload;
      await supabase.from('expenses').insert([purePayload]);
    }
  }

  // 2. Deep sync into finance_expenses and finance_transactions
  await syncTeamPaymentToFinanceExpense(workspaceId, {
    title: expensePayload.title,
    category: expensePayload.category === 'Lab & Printing Partner' ? 'Album Printing & Binding' : 'Crew & Freelancer Payout',
    amount: Number(paidAmount),
    date: paymentDateFormatted,
    payment_mode: paymentMethod,
    notes: expensePayload.notes,
    team_member_name: memberName,
    team_member_id: memberId ? String(memberId) : undefined,
    linked_event_id: String(safeAssignmentId)
  });

  // 3. Broadcast real-time events & trigger mutate
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('team_finance_updated', {
      detail: { memberId, amount: Number(paidAmount), safeAssignmentId }
    }));
    window.dispatchEvent(new CustomEvent('finance_expenses_updated', {
      detail: { memberId, amount: Number(paidAmount), safeAssignmentId }
    }));
    try {
      if (typeof (window as any).mutate === 'function') {
        (window as any).mutate((key: any) => typeof key === 'string' && (key.includes('expenses') || key.includes('analytics') || key.includes('team') || key.includes('finance')), undefined, { revalidate: true });
      }
    } catch (_) {}
  }
}

export async function saveOrUpdateEventPayout(
  workspaceId: string,
  payoutData: Partial<TeamEventPayout> & { 
    member_id: string; 
    member_name: string; 
    client_name: string; 
    event_name: string; 
    event_date: string; 
    role: string; 
    agreed_amount: number;
    advance_paid_amount?: number;
    payment_method?: string;
    payment_date?: string;
  }
): Promise<TeamEventPayout> {
  const agreed = Number(payoutData.agreed_amount) || 0;
  const paid = Number(payoutData.advance_paid_amount ?? payoutData.paid_amount) || 0;
  const balance = Math.max(0, agreed - paid);
  const status: 'PENDING' | 'PARTIAL' | 'PAID' = balance === 0 && agreed > 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'PENDING';
  const paymentStatusDb = status === 'PAID' ? 'completed' : status === 'PARTIAL' ? 'partial' : 'pending';

  const isUuid = (val: any) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
  const payoutId = isUuid(payoutData.id) ? payoutData.id! : (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : '00000000-0000-4000-8000-' + Date.now().toString(16).padStart(12, '0'));
  const paymentDate = payoutData.payment_date || payoutData.event_date || new Date().toISOString().split('T')[0];
  const paymentMethod = payoutData.payment_method || 'UPI/Bank Transfer';

  const payload: TeamEventPayout = {
    id: payoutId,
    workspace_id: workspaceId,
    member_id: payoutData.member_id,
    member_name: payoutData.member_name,
    project_id: payoutData.project_id || '',
    sub_event_id: payoutData.sub_event_id || '',
    client_name: payoutData.client_name,
    event_name: payoutData.event_name,
    event_date: payoutData.event_date,
    role: payoutData.role,
    agreed_amount: agreed,
    paid_amount: paid,
    balance_amount: balance,
    status,
    payment_method: paymentMethod,
    payment_date: paymentDate,
    notes: payoutData.notes || '',
    updated_at: new Date().toISOString()
  };

  // 1. Persist to crew_assignments_finance table
  try {
    await supabase.from('crew_assignments_finance').upsert({
      id: payoutId,
      workspace_id: workspaceId,
      event_id: payoutData.project_id || null,
      sub_event_id: payoutData.sub_event_id || null,
      team_member_id: payoutData.member_id,
      team_member_name: payoutData.member_name,
      client_name: payoutData.client_name,
      event_name: payoutData.event_name,
      role_name: payoutData.role || 'Crew',
      final_agreed_amount: agreed,
      advance_paid_amount: paid,
      payment_status: paymentStatusDb,
      payment_method: paymentMethod,
      payment_date: paymentDate,
      notes: payoutData.notes || null,
      updated_at: new Date().toISOString()
    });
  } catch (crewErr) {
    console.warn('[team-finance-sync] crew_assignments_finance upsert error:', crewErr);
  }

  // 2. Also upsert to team_event_payouts table
  try {
    await supabase.from('team_event_payouts').upsert(payload);
  } catch (err) {
    console.warn('[team-finance-sync] DB saveOrUpdateEventPayout error:', err);
  }

  // 3. If advance or full payment made, automatically sync to Finance Expenses with full detail!
  if (paid > 0) {
    const noteParts = [
      `Member: ${payload.member_name}`,
      payload.client_name ? `Client: ${payload.client_name}` : '',
      payload.event_name ? `Event: ${payload.event_name}` : '',
      payload.role ? `Role: ${payload.role}` : '',
      `Agreed: ₹${Number(payload.agreed_amount || 0).toLocaleString('en-IN')}`,
      `Paid: ₹${paid.toLocaleString('en-IN')}`,
      `Status: ${status}`,
      payload.notes ? `Remarks: ${payload.notes}` : '',
    ].filter(Boolean);
    const titleSuffix = [payload.event_name, payload.client_name].filter(Boolean).join(' • ');
    await syncTeamPaymentToFinanceExpense(workspaceId, {
      title: `Crew Pay: ${payload.member_name} (${payload.role})${titleSuffix ? ` — ${titleSuffix}` : ''}`,
      category: 'Crew & Freelancer Payout',
      amount: paid,
      date: paymentDate,
      payment_mode: paymentMethod,
      notes: noteParts.join(' | '),
      team_member_name: payload.member_name,
      team_member_id: payload.member_id,
      client_name: payload.client_name,
      event_name: payload.event_name,
      project_id: payload.project_id,
      assignment_id: payload.id,
      linked_event_id: payload.project_id,
    });
  }

  // 4. Update Local Cache & Dispatch Real-Time Event
  if (typeof window !== 'undefined') {
    const key = `${LS_PAYOUTS_KEY}${workspaceId}_${payload.member_id}`;
    const raw = localStorage.getItem(key);
    let list: TeamEventPayout[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex(p => p.id === payload.id || (p.sub_event_id && p.sub_event_id === payload.sub_event_id && (p.role === payload.role || p.id === payload.id)));
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...payload };
    } else {
      list.unshift(payload);
    }
    localStorage.setItem(key, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('team_finance_updated', { detail: { memberId: payload.member_id, payout: payload } }));
  }

  return payload;
}

// ── 1.5 ATOMIC ASSIGNMENT & COMMERCIALS SYNC (FIXES UNASSIGNED REFRESH BUG) ──

export async function assignCrewMemberWithCommercials(params: {
  workspaceId: string;
  eventId: string;
  subEventId?: string;
  assignmentId?: string;
  teamMemberId: string;
  teamMemberName: string;
  teamMemberPhone?: string;
  roleName: string;
  roleShortCode?: string;
  finalAgreedAmount: number;
  advancePaidAmount: number;
  paymentStatus: 'pending' | 'partial' | 'completed';
  paymentDate?: string;
  paymentMethod?: string;
  notes?: string;
  clientName?: string;
  eventName?: string;
}): Promise<{ success: boolean }> {
  const agreed = Number(params.finalAgreedAmount) >= 0 ? Number(params.finalAgreedAmount) : 0;
  const advance = Number(params.advancePaidAmount) || 0;

  // 1. Try Supabase RPC assign_or_replace_crew_slot
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('assign_or_replace_crew_slot', {
      p_workspace_id: params.workspaceId,
      p_event_id: params.eventId,
      p_sub_event_id: String(params.subEventId || ''),
      p_role_short_code: params.roleShortCode || params.roleName?.slice(0, 4) || 'CREW',
      p_role_name: params.roleName,
      p_member_id: params.teamMemberId,
      p_member_name: params.teamMemberName,
      p_member_phone: params.teamMemberPhone || '',
      p_custom_agreed_amount: agreed,
      p_advance_amount: advance,
      p_payment_status: params.paymentStatus || 'pending'
    });

    if (!rpcErr && rpcData?.success) {
      await persistAssignmentSlot(params);
      return { success: true };
    }
  } catch (err) {
    console.warn('[team-finance-sync] assign_or_replace_crew_slot RPC fallback:', err);
  }

  // 1.5 Try fallback RPC assign_crew_member_with_commercials
  try {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('assign_crew_member_with_commercials', {
      p_workspace_id: params.workspaceId,
      p_event_id: params.eventId,
      p_sub_event_id: params.subEventId || null,
      p_team_member_id: params.teamMemberId,
      p_team_member_name: params.teamMemberName,
      p_team_member_phone: params.teamMemberPhone || '',
      p_role_name: params.roleName,
      p_role_short_code: params.roleShortCode || '',
      p_final_agreed_amount: agreed,
      p_advance_paid_amount: advance,
      p_payment_status: params.paymentStatus || 'pending',
      p_payment_date: params.paymentDate || new Date().toISOString().split('T')[0]
    });

    if (!rpcErr && rpcData?.success) {
      await persistAssignmentSlot(params);
      return { success: true };
    }
  } catch (_) {}

  // 2. Direct persistence fallback
  await saveOrUpdateEventPayout(params.workspaceId, {
    member_id: params.teamMemberId,
    member_name: params.teamMemberName,
    project_id: params.eventId,
    sub_event_id: params.subEventId,
    client_name: params.clientName || 'Wedding Client',
    event_name: params.eventName || params.roleName || 'Shoot Event',
    event_date: params.paymentDate || new Date().toISOString().split('T')[0],
    role: params.roleName,
    agreed_amount: agreed,
    advance_paid_amount: advance,
    payment_method: params.paymentMethod || 'UPI / Bank Transfer',
    payment_date: params.paymentDate,
    notes: params.notes
  });

  await persistAssignmentSlot(params);
  return { success: true };
}

export async function unassignCrewSlot(params: {
  workspaceId: string;
  eventId?: string;
  subEventId?: string;
  assignmentId?: string;
  roleShortCode?: string;
  roleName?: string;
  teamMemberId?: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const { authFetchJson } = await import('@/lib/client-auth-fetch');
    const effectiveWsId =
      params.workspaceId ||
      (typeof window !== 'undefined' ? localStorage.getItem('sc_active_workspace_id') || '' : '');

    await authFetchJson('/api/assignments/commercials', {
      method: 'POST',
      body: JSON.stringify({
        action: 'unassign',
        ...params,
        workspaceId: effectiveWsId,
      }),
    });

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('team_finance_updated', {
        detail: { memberId: params.teamMemberId, unassigned: true }
      }));
      window.dispatchEvent(new CustomEvent('finance_expenses_updated'));
    }

    return { success: true };
  } catch (err: any) {
    console.error('[team-finance-sync] unassignCrewSlot error:', err);
    return { success: false, error: err?.message || 'Failed to unassign crew slot' };
  }
}

async function persistAssignmentSlot(params: {
  workspaceId: string;
  eventId: string;
  subEventId?: string;
  assignmentId?: string;
  teamMemberId: string;
  teamMemberName?: string;
  teamMemberPhone?: string;
  roleName: string;
  finalAgreedAmount?: number;
  advancePaidAmount?: number;
  paymentStatus?: string;
  paymentDate?: string;
  paymentMethod?: string;
  notes?: string;
  clientName?: string;
  eventName?: string;
}) {
  try {
    const agreed = Number(params.finalAgreedAmount) || 0;
    const advance = Number(params.advancePaidAmount) || 0;
    const balance = Math.max(0, agreed - advance);
    const pStatus = params.paymentStatus || (agreed > 0 && balance === 0 ? 'completed' : advance > 0 ? 'partial' : 'pending');
    const pDate = params.paymentDate || new Date().toISOString().split('T')[0];
    const pMethod = params.paymentMethod || 'UPI / Bank Transfer';

    // 1. CRITICAL: Ensure member exists in fw_team_members so foreign key constraint NEVER fails
    if (params.teamMemberId) {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const currentUid = session?.user?.id;
        await supabase.from('fw_team_members').upsert({
          id: params.teamMemberId,
          name: params.teamMemberName || 'Team Member',
          phone_number: params.teamMemberPhone || null,
          primary_role: params.roleName || 'Crew',
          user_id: currentUid || undefined,
          is_active: true,
          default_daily_rate: agreed > 0 ? agreed : undefined
        }, { onConflict: 'id' });
      } catch (_) {}
    }

    const assignmentPayload: any = {
      assigned_member_id: params.teamMemberId,
      assigned_member_name: params.teamMemberName || null,
      agreed_amount: agreed,
      advance_amount: advance,
      paid_amount: advance,
      balance_amount: balance,
      payment_status: pStatus,
      payment_method: pMethod,
      payment_date: pDate,
      notes: params.notes || null,
      workspace_id: params.workspaceId || null,
      user_id: params.workspaceId || null,
      sub_event_name: params.eventName || null,
      client_name: params.clientName || null
    };

    // 2. Perform fw_assignments update or insert
    const cleanAssignId = String(params.assignmentId || '');
    if (cleanAssignId && !cleanAssignId.includes('-role-')) {
      await supabase
        .from('fw_assignments')
        .update(assignmentPayload)
        .eq('id', cleanAssignId);
    } else if (params.subEventId) {
      const { data: existing } = await supabase
        .from('fw_assignments')
        .select('id')
        .eq('sub_event_id', params.subEventId)
        .eq('required_role', params.roleName)
        .maybeSingle();

      if (existing?.id) {
        await supabase
          .from('fw_assignments')
          .update(assignmentPayload)
          .eq('id', existing.id);
      } else {
        await supabase
          .from('fw_assignments')
          .insert([{
            project_id: params.eventId,
            sub_event_id: params.subEventId,
            required_role: params.roleName,
            status: 'pending',
            ...assignmentPayload
          }]);
      }
    }
  } catch (err) {
    console.warn('[team-finance-sync] persistAssignmentSlot error:', err);
  }
}

export async function recordPayoutTransaction(
  workspaceId: string,
  payoutId: string,
  memberId: string,
  payment: {
    amount: number;
    payment_date: string;
    payment_mode: 'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque';
    reference_no?: string;
    notes?: string;
    autoCreateExpense?: boolean;
    clientName?: string;
    eventName?: string;
    memberName?: string;
    role?: string;
  }
): Promise<{ success: boolean; updatedPayout?: TeamEventPayout }> {
  try {
    const txnPayload: TeamPayoutTransaction = {
      id: `txn_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
      workspace_id: workspaceId,
      payout_id: payoutId,
      member_id: memberId,
      amount: Number(payment.amount) || 0,
      payment_date: payment.payment_date,
      payment_mode: payment.payment_mode,
      reference_no: payment.reference_no || '',
      notes: payment.notes || '',
      created_at: new Date().toISOString()
    };

    // 1. Insert Transaction into DB
    try {
      await supabase.from('team_payout_transactions').insert(txnPayload);
    } catch (_) {}

    // 2. Fetch & Update Payout
    let existingPayout: TeamEventPayout | null = null;
    try {
      const { data } = await supabase.from('crew_assignments_finance').select('*').eq('id', payoutId).single();
      if (data) {
        existingPayout = {
          id: data.id,
          workspace_id: data.workspace_id || workspaceId,
          member_id: data.team_member_id,
          member_name: payment.memberName || data.team_member_name || '',
          project_id: data.event_id,
          sub_event_id: data.sub_event_id,
          client_name: payment.clientName || data.client_name || 'Wedding Client',
          event_name: payment.eventName || data.event_name || 'Shoot Event',
          event_date: data.payment_date || payment.payment_date,
          role: data.role_name || payment.role || 'Crew',
          agreed_amount: Number(data.final_agreed_amount) || 0,
          paid_amount: Number(data.advance_paid_amount) || 0,
          balance_amount: Number(data.balance_amount) || 0,
          status: data.payment_status === 'completed' ? 'PAID' : data.payment_status === 'partial' ? 'PARTIAL' : 'PENDING'
        };
      }
    } catch (_) {}

    if (!existingPayout) {
      try {
        const { data } = await supabase.from('team_event_payouts').select('*').eq('id', payoutId).single();
        if (data) existingPayout = data as TeamEventPayout;
      } catch (_) {}
    }

    // Local fallback for payout
    if (!existingPayout && typeof window !== 'undefined') {
      const key = `${LS_PAYOUTS_KEY}${workspaceId}_${memberId}`;
      const raw = localStorage.getItem(key);
      if (raw) {
        const list: TeamEventPayout[] = JSON.parse(raw);
        existingPayout = list.find(p => p.id === payoutId) || null;
      }
    }

    if (existingPayout) {
      const newPaid = Number(existingPayout.paid_amount || 0) + Number(payment.amount || 0);
      const newBalance = Math.max(0, Number(existingPayout.agreed_amount || 0) - newPaid);
      const newStatus = newBalance === 0 ? 'PAID' : 'PARTIAL';
      const dbStatus = newBalance === 0 ? 'completed' : 'partial';

      const updatedPayout: TeamEventPayout = {
        ...existingPayout,
        paid_amount: newPaid,
        balance_amount: newBalance,
        status: newStatus,
        payment_method: payment.payment_mode,
        payment_date: payment.payment_date,
        updated_at: new Date().toISOString()
      };

      // Update crew_assignments_finance
      try {
        await supabase.from('crew_assignments_finance').update({
          advance_paid_amount: newPaid,
          payment_status: dbStatus,
          payment_method: payment.payment_mode,
          payment_date: payment.payment_date,
          updated_at: updatedPayout.updated_at
        }).eq('id', payoutId);
      } catch (_) {}

      // Update team_event_payouts
      try {
        await supabase.from('team_event_payouts').update({
          paid_amount: newPaid,
          balance_amount: newBalance,
          status: newStatus,
          updated_at: updatedPayout.updated_at
        }).eq('id', payoutId);
      } catch (_) {}

      // Auto-sync into Finance Expenses
      if (payment.autoCreateExpense !== false) {
        await syncTeamPaymentToFinanceExpense(workspaceId, {
          title: `Crew Pay: ${payment.memberName || existingPayout.member_name} (${existingPayout.role})`,
          category: 'Crew & Freelancer Payout',
          amount: Number(payment.amount),
          date: payment.payment_date,
          payment_mode: payment.payment_mode,
          notes: `Event: ${existingPayout.event_name} | Client: ${existingPayout.client_name} | Ref: ${payment.reference_no || 'N/A'}`,
          team_member_name: payment.memberName || existingPayout.member_name,
          team_member_id: memberId,
          client_name: existingPayout.client_name,
          event_name: existingPayout.event_name,
          linked_event_id: existingPayout.project_id
        });
      }

      // Update Local cache
      if (typeof window !== 'undefined') {
        const key = `${LS_PAYOUTS_KEY}${workspaceId}_${memberId}`;
        const raw = localStorage.getItem(key);
        if (raw) {
          const list: TeamEventPayout[] = JSON.parse(raw);
          const idx = list.findIndex(p => p.id === payoutId);
          if (idx >= 0) {
            list[idx] = updatedPayout;
            localStorage.setItem(key, JSON.stringify(list));
          }
        }
        window.dispatchEvent(new CustomEvent('team_finance_updated', { detail: { memberId } }));
      }

      return { success: true, updatedPayout };
    }

    return { success: true };
  } catch (err) {
    console.error('[team-finance-sync] recordPayoutTransaction error:', err);
    return { success: false };
  }
}

// ── 2. PARTNER ALBUM ORDERS ──────────────────────────────────────────────────

export async function fetchPartnerAlbumOrders(
  workspaceId: string, 
  partnerId: string,
  partnerName?: string,
  partnerEmail?: string
): Promise<PartnerAlbumOrder[]> {
  const resultOrders: PartnerAlbumOrder[] = [];
  const seenIds = new Set<string>();

  try {
    let query = supabase
      .from('partner_album_orders')
      .select('*');

    if (partnerId) {
      const emailFilter = partnerEmail ? `,partner_email.ilike.%${partnerEmail}%` : '';
      query = query.or(`partner_id.eq.${partnerId}${emailFilter}`);
    }

    if (workspaceId && workspaceId !== 'all') {
      query = query.eq('workspace_id', workspaceId);
    }

    const { data, error } = await query.order('order_date', { ascending: false });

    if (!error && Array.isArray(data)) {
      const byDelivCat = new Map<string, any>();
      data.forEach((o: any) => {
        // Strictly exclude shoot assignment sync rows and non-album post-production editing rows
        const rawCat = String(o.category || '').toLowerCase().trim();
        const rawId = String(o.id || '');
        if (rawCat === 'shoot' || rawId.startsWith('shoot_')) return;
        if (rawCat === 'photo_editing' || rawCat === 'video_editing') return;
        if (!rawCat && o.album_type && !/album|book|print|sheet|cover|frame|magazine/i.test(String(o.album_type))) return;

        const isMatch = (
          (o.partner_id && o.partner_id === partnerId) ||
          (partnerName && o.partner_name && o.partner_name.toLowerCase().trim() === partnerName.toLowerCase().trim()) ||
          (partnerEmail && o.partner_email && o.partner_email.toLowerCase().trim() === partnerEmail.toLowerCase().trim())
        );
        if (!isMatch) return;

        const cat = rawCat === 'album_printing' || (!rawCat && o.service_type?.includes('Print'))
          ? 'album_printing'
          : 'album_design';
        const dedupeKey = o.deliverable_id ? `${o.deliverable_id}::${cat}` : rawId;
        const prev = byDelivCat.get(dedupeKey);
        if (!prev || (Number(o.total_amount) || 0) > (Number(prev.total_amount) || 0) || (Number(o.paid_amount) || 0) > (Number(prev.paid_amount) || 0)) {
          byDelivCat.set(dedupeKey, {
            ...o,
            category: cat,
            role: o.role || (cat === 'album_design' ? 'Album Designer' : 'Printing Lab & Partner'),
          });
        }
      });

      byDelivCat.forEach((orderObj) => {
        if (!seenIds.has(orderObj.id)) {
          seenIds.add(orderObj.id);
          resultOrders.push(orderObj);
        }
      });
    }
  } catch (err) {
    console.warn('[team-finance-sync] DB fetchPartnerAlbumOrders error:', err);
  }

  // Live Auto-Sync: Query post_production_deliverables for albums assigned to this person
  try {
    let delivQuery = supabase
      .from('post_production_deliverables')
      .select('*');

    if (partnerId) {
      const nameFilter = partnerName ? `,assigned_to.ilike.%${partnerName}%,printer_name.ilike.%${partnerName}%` : '';
      delivQuery = delivQuery.or(`assigned_member_id.eq.${partnerId},printer_id.eq.${partnerId}${nameFilter}`);
    }

    if (workspaceId && workspaceId !== 'all') {
      delivQuery = delivQuery.or(`workspace_id.eq.${workspaceId},user_id.eq.${workspaceId}`);
    }

    const { data: deliverables, error: delivErr } = await delivQuery;

    if (!delivErr && Array.isArray(deliverables) && deliverables.length > 0) {
      const projectIds = [...new Set(deliverables.map((d: any) => d.project_id).filter(Boolean))];
      const projectClientMap = new Map<string, string>();

      if (projectIds.length > 0) {
        try {
          const { data: projects } = await supabase
            .from('post_production_projects')
            .select('id, client_id, deliverables')
            .in('id', projectIds);

          const clientIds = [...new Set((projects || []).map((p: any) => p.client_id).filter(Boolean))];
          if (clientIds.length > 0) {
            const { data: clients } = await supabase
              .from('workspace_clients')
              .select('id, name')
              .in('id', clientIds);

            const cMap = new Map<string, string>();
            (clients || []).forEach((c: any) => cMap.set(c.id, c.name));

            (projects || []).forEach((p: any) => {
              if (cMap.has(p.client_id)) {
                projectClientMap.set(p.id, cMap.get(p.client_id)!);
              }
            });
          }
        } catch (_) {}
      }

      for (const d of deliverables) {
        const isAlbum = /album|book|print|sheet/i.test(`${d.category || ''} ${d.title || ''}`);
        if (!isAlbum) continue;

        const clientName = projectClientMap.get(d.project_id) || (d as any).client_name || 'Client Project';
        const rawSpecs = String(d.specs || d.count || '').trim();
        const sheetCount = parseInt(rawSpecs.replace(/\D/g, '')) || 30;

        // A. Member is Designer
        const isDesigner = (
          (d.assigned_member_id && d.assigned_member_id === partnerId) ||
          (partnerName && d.assigned_to && d.assigned_to.toLowerCase().trim() === partnerName.toLowerCase().trim())
        );
        if (isDesigner) {
          const designOrderId = `order_design_${d.id}`;
          const existingIdx = resultOrders.findIndex(o => o.deliverable_id === d.id && o.category === 'album_design');
          const total = Number(d.agreed_amount) || 0;
          const paid = Number(d.paid_amount) || 0;
          const bal = Math.max(0, total - paid);
          const pStatus: 'PENDING' | 'PARTIAL' | 'PAID' = bal === 0 && total > 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'PENDING';

          const designOrder: PartnerAlbumOrder = {
            id: designOrderId,
            workspace_id: d.workspace_id || workspaceId,
            partner_id: partnerId,
            partner_name: d.assigned_to || partnerName || '',
            client_name: clientName,
            project_id: d.project_id || '',
            deliverable_id: d.id,
            category: 'album_design',
            role: 'Album Designer',
            album_type: d.title || 'Wedding Album',
            sheet_count: sheetCount,
            rate_per_sheet: sheetCount > 0 && total > 0 ? Math.round(total / sheetCount) : 0,
            total_amount: total,
            paid_amount: paid,
            balance_amount: bal,
            order_status: d.status || 'Pending',
            payment_status: pStatus,
            order_date: d.created_at ? d.created_at.split('T')[0] : new Date().toISOString().split('T')[0],
            due_date: d.due_date || d.deadline || '',
            delivery_date: d.due_date || d.deadline || '',
            notes: d.notes || '',
            updated_at: d.updated_at || new Date().toISOString(),
          };

          if (existingIdx >= 0) {
            resultOrders[existingIdx] = {
              ...resultOrders[existingIdx],
              ...designOrder,
              total_amount: designOrder.total_amount || resultOrders[existingIdx].total_amount,
              paid_amount: Math.max(designOrder.paid_amount, resultOrders[existingIdx].paid_amount),
              balance_amount: Math.max(0, (designOrder.total_amount || resultOrders[existingIdx].total_amount) - Math.max(designOrder.paid_amount, resultOrders[existingIdx].paid_amount)),
            };
          } else if (!seenIds.has(designOrderId)) {
            seenIds.add(designOrderId);
            resultOrders.push(designOrder);
          }
        }

        // B. Member is Printer / Lab
        const isPrinter = (
          (d.printer_id && d.printer_id === partnerId) ||
          (partnerName && d.printer_name && d.printer_name.toLowerCase().trim() === partnerName.toLowerCase().trim())
        );
        if (isPrinter) {
          const printOrderId = `order_print_${d.id}`;
          const existingIdx = resultOrders.findIndex(o => o.deliverable_id === d.id && o.category === 'album_printing');
          const total = Number(d.printing_agreed_amount) || 0;
          const paid = Number(d.printing_paid_amount) || 0;
          const bal = Math.max(0, total - paid);
          const pStatus: 'PENDING' | 'PARTIAL' | 'PAID' = bal === 0 && total > 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'PENDING';

          const printOrder: PartnerAlbumOrder = {
            id: printOrderId,
            workspace_id: d.workspace_id || workspaceId,
            partner_id: partnerId,
            partner_name: d.printer_name || partnerName || '',
            client_name: clientName,
            project_id: d.project_id || '',
            deliverable_id: d.id,
            category: 'album_printing',
            role: 'Printing Lab & Partner',
            album_type: d.title || 'Wedding Album',
            sheet_count: sheetCount,
            rate_per_sheet: sheetCount > 0 && total > 0 ? Math.round(total / sheetCount) : 0,
            total_amount: total,
            paid_amount: paid,
            balance_amount: bal,
            order_status: d.printing_status || 'Pending',
            payment_status: pStatus,
            order_date: d.created_at ? d.created_at.split('T')[0] : new Date().toISOString().split('T')[0],
            due_date: d.printing_due_date || d.printing_deadline || '',
            delivery_date: d.printing_due_date || d.printing_deadline || '',
            notes: d.notes || '',
            updated_at: d.updated_at || new Date().toISOString(),
          };

          if (existingIdx >= 0) {
            resultOrders[existingIdx] = {
              ...resultOrders[existingIdx],
              ...printOrder,
              total_amount: printOrder.total_amount || resultOrders[existingIdx].total_amount,
              paid_amount: Math.max(printOrder.paid_amount, resultOrders[existingIdx].paid_amount),
              balance_amount: Math.max(0, (printOrder.total_amount || resultOrders[existingIdx].total_amount) - Math.max(printOrder.paid_amount, resultOrders[existingIdx].paid_amount)),
            };
          } else if (!seenIds.has(printOrderId)) {
            seenIds.add(printOrderId);
            resultOrders.push(printOrder);
          }
        }
      }
    }
  } catch (syncErr) {
    console.warn('[team-finance-sync] post_production_deliverables sync error:', syncErr);
  }

  // Strict ownership filter: strictly verify every order belongs to this partner
  const strictlyAssigned = resultOrders.filter(o => {
    if (o.partner_id && o.partner_id === partnerId) return true;
    if (partnerName && o.partner_name && o.partner_name.toLowerCase().trim() === partnerName.toLowerCase().trim()) return true;
    if (partnerEmail && (o as any).partner_email && (o as any).partner_email.toLowerCase().trim() === partnerEmail.toLowerCase().trim()) return true;
    return false;
  });

  if (typeof window !== 'undefined') {
    localStorage.setItem(`${LS_ALBUMS_KEY}${workspaceId}_${partnerId}`, JSON.stringify(strictlyAssigned));
  }

  return strictlyAssigned;
}

export async function savePartnerAlbumOrder(
  workspaceId: string,
  orderData: Partial<PartnerAlbumOrder> & { partner_id: string; partner_name: string; client_name: string; total_amount: number }
): Promise<PartnerAlbumOrder> {
  const total = Number(orderData.total_amount) || 0;
  const paid = Number(orderData.paid_amount) || 0;
  const balance = Math.max(0, total - paid);
  const payStatus: 'PENDING' | 'PARTIAL' | 'PAID' = balance === 0 && total > 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'PENDING';

  const payload: PartnerAlbumOrder = {
    id: orderData.id || `album_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
    workspace_id: workspaceId,
    partner_id: orderData.partner_id,
    partner_name: orderData.partner_name,
    client_name: orderData.client_name,
    project_id: orderData.project_id || '',
    album_type: orderData.album_type || 'Luxury Photobook',
    sheet_count: Number(orderData.sheet_count) || 30,
    rate_per_sheet: Number(orderData.rate_per_sheet) || 300,
    total_amount: total,
    paid_amount: paid,
    balance_amount: balance,
    order_status: orderData.order_status || 'DESIGNING',
    payment_status: payStatus,
    order_date: orderData.order_date || new Date().toISOString().split('T')[0],
    delivery_date: orderData.delivery_date || '',
    notes: orderData.notes || '',
    updated_at: new Date().toISOString()
  };

  try {
    await supabase.from('partner_album_orders').upsert(payload);

    // Sync back to post_production_deliverables if linked
    const delivId = orderData.deliverable_id || (typeof payload.id === 'string' && (payload.id.startsWith('order_print_') || payload.id.startsWith('order_design_')) ? payload.id.replace(/^order_(?:print|design)_/, '') : '');
    if (delivId) {
      const isPrint = payload.category === 'album_printing' || (typeof payload.id === 'string' && payload.id.startsWith('order_print_'));
      if (isPrint) {
        await supabase.from('post_production_deliverables').update({
          printing_status: payload.order_status,
          printing_agreed_amount: total,
          printing_paid_amount: paid,
          printing_balance_amount: balance,
          updated_at: new Date().toISOString()
        }).eq('id', delivId);
      } else {
        await supabase.from('post_production_deliverables').update({
          status: payload.order_status,
          agreed_amount: total,
          paid_amount: paid,
          balance_amount: balance,
          updated_at: new Date().toISOString()
        }).eq('id', delivId);
      }
    }
  } catch (err) {
    console.warn('[team-finance-sync] DB savePartnerAlbumOrder error:', err);
  }

  if (typeof window !== 'undefined') {
    const key = `${LS_ALBUMS_KEY}${workspaceId}_${payload.partner_id}`;
    const raw = localStorage.getItem(key);
    let list: PartnerAlbumOrder[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex(o => o.id === payload.id);
    if (idx >= 0) list[idx] = payload;
    else list.unshift(payload);
    localStorage.setItem(key, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('team_finance_updated', { detail: { partnerId: payload.partner_id } }));
  }

  return payload;
}

export async function recordAlbumOrderPayment(
  workspaceId: string,
  orderId: string,
  partnerId: string,
  payment: {
    amount: number;
    payment_date: string;
    payment_mode: 'Cash' | 'UPI' | 'Bank Transfer' | 'Cheque';
    reference_no?: string;
    notes?: string;
    autoCreateExpense?: boolean;
    clientName?: string;
    partnerName?: string;
  }
): Promise<{ success: boolean; updatedOrder?: PartnerAlbumOrder }> {
  try {
    let existingOrder: PartnerAlbumOrder | null = null;
    try {
      const { data } = await supabase.from('partner_album_orders').select('*').eq('id', orderId).single();
      if (data) existingOrder = data as PartnerAlbumOrder;
    } catch (_) {}

    if (!existingOrder && typeof window !== 'undefined') {
      const key = `${LS_ALBUMS_KEY}${workspaceId}_${partnerId}`;
      const raw = localStorage.getItem(key);
      if (raw) {
        const list: PartnerAlbumOrder[] = JSON.parse(raw);
        existingOrder = list.find(o => o.id === orderId) || null;
      }
    }

    if (existingOrder) {
      const newPaid = Number(existingOrder.paid_amount || 0) + Number(payment.amount || 0);
      const newBalance = Math.max(0, Number(existingOrder.total_amount || 0) - newPaid);
      const newStatus = newBalance === 0 ? 'PAID' : 'PARTIAL';

      const updatedOrder: PartnerAlbumOrder = {
        ...existingOrder,
        paid_amount: newPaid,
        balance_amount: newBalance,
        payment_status: newStatus,
        updated_at: new Date().toISOString()
      };

      try {
        await supabase.from('partner_album_orders').update({
          paid_amount: newPaid,
          balance_amount: newBalance,
          payment_status: newStatus,
          updated_at: updatedOrder.updated_at
        }).eq('id', orderId);

        // Bi-directional sync back to post_production_deliverables
        const delivId = existingOrder.deliverable_id || (typeof orderId === 'string' && (orderId.startsWith('order_print_') || orderId.startsWith('order_design_')) ? orderId.replace(/^order_(?:print|design)_/, '') : '');
        if (delivId) {
          const isPrint = (existingOrder as any).category === 'album_printing' || (typeof orderId === 'string' && orderId.startsWith('order_print_'));
          if (isPrint) {
            await supabase.from('post_production_deliverables').update({
              printing_paid_amount: newPaid,
              printing_balance_amount: newBalance,
              updated_at: updatedOrder.updated_at
            }).eq('id', delivId);
          } else {
            await supabase.from('post_production_deliverables').update({
              paid_amount: newPaid,
              balance_amount: newBalance,
              updated_at: updatedOrder.updated_at
            }).eq('id', delivId);
          }
        }
      } catch (_) {}

      if (payment.autoCreateExpense !== false) {
        await syncTeamPaymentToFinanceExpense(workspaceId, {
          title: `Album Printing Pay: ${payment.partnerName || existingOrder.partner_name}`,
          category: 'Album Printing & Binding',
          amount: Number(payment.amount),
          date: payment.payment_date,
          payment_mode: payment.payment_mode,
          notes: `Client: ${existingOrder.client_name} | Type: ${existingOrder.album_type} | Ref: ${payment.reference_no || 'N/A'}`,
          team_member_name: payment.partnerName || existingOrder.partner_name,
          team_member_id: partnerId,
          client_name: existingOrder.client_name
        });
      }

      if (typeof window !== 'undefined') {
        const key = `${LS_ALBUMS_KEY}${workspaceId}_${partnerId}`;
        const raw = localStorage.getItem(key);
        if (raw) {
          const list: PartnerAlbumOrder[] = JSON.parse(raw);
          const idx = list.findIndex(o => o.id === orderId);
          if (idx >= 0) {
            list[idx] = updatedOrder;
            localStorage.setItem(key, JSON.stringify(list));
          }
        }
        window.dispatchEvent(new CustomEvent('team_finance_updated', { detail: { partnerId } }));
      }

      return { success: true, updatedOrder };
    }

    return { success: true };
  } catch (err) {
    console.error('[team-finance-sync] recordAlbumOrderPayment error:', err);
    return { success: false };
  }
}

// ── 3. IN-HOUSE TEAM SALARIES ────────────────────────────────────────────────

export async function fetchMemberSalaryRecords(workspaceId: string, memberId: string): Promise<TeamSalaryRecord[]> {
  try {
    let query = supabase
      .from('team_salary_records')
      .select('*')
      .eq('member_id', memberId);

    if (workspaceId && workspaceId !== 'all') {
      query = query.eq('workspace_id', workspaceId);
    }

    const { data, error } = await query.order('month_year', { ascending: false });

    if (!error && data && data.length > 0) {
      if (typeof window !== 'undefined') {
        localStorage.setItem(`${LS_SALARIES_KEY}${workspaceId}_${memberId}`, JSON.stringify(data));
      }
      return data as TeamSalaryRecord[];
    }
  } catch (err) {
    console.warn('[team-finance-sync] DB fetchMemberSalaryRecords error:', err);
  }

  if (typeof window !== 'undefined') {
    const local = localStorage.getItem(`${LS_SALARIES_KEY}${workspaceId}_${memberId}`);
    if (local) {
      try { return JSON.parse(local); } catch (_) {}
    }
  }
  return [];
}

export async function saveSalaryRecord(
  workspaceId: string,
  salaryData: Partial<TeamSalaryRecord> & { member_id: string; member_name: string; month_year: string; base_salary: number }
): Promise<TeamSalaryRecord> {
  const base = Number(salaryData.base_salary) || 0;
  const inc = Number(salaryData.incentive_amount) || 0;
  const ded = Number(salaryData.deductions) || 0;
  const net = Math.max(0, base + inc - ded);
  const paid = Number(salaryData.paid_amount) || 0;
  const status: 'PENDING' | 'PAID' = paid >= net && net > 0 ? 'PAID' : 'PENDING';

  const isUuid = (val: any) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
  const salaryId = isUuid(salaryData.id) ? salaryData.id! : (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : '00000000-0000-4000-8000-' + Date.now().toString(16).padStart(12, '0'));

  const payload: TeamSalaryRecord = {
    id: salaryId,
    workspace_id: workspaceId,
    member_id: salaryData.member_id,
    member_name: salaryData.member_name,
    month_year: salaryData.month_year,
    base_salary: base,
    incentive_amount: inc,
    deductions: ded,
    net_payable: net,
    paid_amount: paid,
    payment_status: status,
    paid_date: salaryData.paid_date || '',
    payment_mode: salaryData.payment_mode || 'Bank Transfer',
    reference_no: salaryData.reference_no || '',
    notes: salaryData.notes || '',
    updated_at: new Date().toISOString()
  };

  try {
    await supabase.from('team_salary_records').upsert(payload);
  } catch (err) {
    console.warn('[team-finance-sync] DB saveSalaryRecord error:', err);
  }

  if (typeof window !== 'undefined') {
    const key = `${LS_SALARIES_KEY}${workspaceId}_${payload.member_id}`;
    const raw = localStorage.getItem(key);
    let list: TeamSalaryRecord[] = raw ? JSON.parse(raw) : [];
    const idx = list.findIndex(s => s.id === payload.id || s.month_year === payload.month_year);
    if (idx >= 0) list[idx] = payload;
    else list.unshift(payload);
    localStorage.setItem(key, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('team_finance_updated', { detail: { memberId: payload.member_id } }));
  }

  return payload;
}

export async function recordSalaryPayment(
  workspaceId: string,
  salaryId: string,
  memberId: string,
  payment: {
    amount: number;
    paid_date: string;
    payment_mode: string;
    reference_no?: string;
    notes?: string;
    autoCreateExpense?: boolean;
    memberName?: string;
    monthYear?: string;
  }
): Promise<{ success: boolean; updatedRecord?: TeamSalaryRecord }> {
  try {
    let existing: TeamSalaryRecord | null = null;
    try {
      const { data } = await supabase.from('team_salary_records').select('*').eq('id', salaryId).single();
      if (data) existing = data as TeamSalaryRecord;
    } catch (_) {}

    if (!existing && typeof window !== 'undefined') {
      const key = `${LS_SALARIES_KEY}${workspaceId}_${memberId}`;
      const raw = localStorage.getItem(key);
      if (raw) {
        const list: TeamSalaryRecord[] = JSON.parse(raw);
        existing = list.find(s => s.id === salaryId) || null;
      }
    }

    if (existing) {
      const updated: TeamSalaryRecord = {
        ...existing,
        paid_amount: Number(payment.amount),
        payment_status: 'PAID',
        paid_date: payment.paid_date,
        payment_mode: payment.payment_mode,
        reference_no: payment.reference_no || '',
        notes: payment.notes || existing.notes || '',
        updated_at: new Date().toISOString()
      };

      try {
        await supabase.from('team_salary_records').update(updated).eq('id', salaryId);
      } catch (_) {}

      if (payment.autoCreateExpense !== false) {
        const baseSal = Number(existing.base_salary) || 0;
        const incAmt = Number(existing.incentive_amount) || 0;
        const dedAmt = Number(existing.deductions ?? existing.deduction_amount) || 0;
        const salRemarks = payment.notes || existing.notes || '';
        const salNoteParts = [
          `Member: ${payment.memberName || existing.member_name}`,
          `Month: ${existing.month_year}`,
          baseSal > 0 ? `Base: ₹${baseSal.toLocaleString('en-IN')}` : '',
          incAmt > 0 ? `Incentive: +₹${incAmt.toLocaleString('en-IN')}` : '',
          dedAmt > 0 ? `Deduction: -₹${dedAmt.toLocaleString('en-IN')}` : '',
          `Net Paid: ₹${Number(payment.amount).toLocaleString('en-IN')}`,
          payment.reference_no ? `Ref: ${payment.reference_no}` : '',
          salRemarks ? `Remarks: ${salRemarks}` : '',
        ].filter(Boolean);
        await syncTeamPaymentToFinanceExpense(workspaceId, {
          title: `Staff Salary: ${payment.memberName || existing.member_name} (${existing.month_year})${incAmt > 0 ? ` + ₹${incAmt.toLocaleString('en-IN')} Incentive` : ''}`,
          category: 'Studio Staff Salary',
          amount: Number(payment.amount),
          date: payment.paid_date,
          payment_mode: payment.payment_mode,
          reference_no: payment.reference_no,
          notes: salNoteParts.join(' | '),
          team_member_name: payment.memberName || existing.member_name,
          team_member_id: memberId
        });
      }

      if (typeof window !== 'undefined') {
        const key = `${LS_SALARIES_KEY}${workspaceId}_${memberId}`;
        const raw = localStorage.getItem(key);
        if (raw) {
          const list: TeamSalaryRecord[] = JSON.parse(raw);
          const idx = list.findIndex(s => s.id === salaryId);
          if (idx >= 0) {
            list[idx] = updated;
            localStorage.setItem(key, JSON.stringify(list));
          }
        }
        window.dispatchEvent(new CustomEvent('team_finance_updated', { detail: { memberId } }));
      }

      return { success: true, updatedRecord: updated };
    }

    return { success: true };
  } catch (err) {
    console.error('[team-finance-sync] recordSalaryPayment error:', err);
    return { success: false };
  }
}

export async function deleteSalaryRecord(workspaceId: string, salaryId: string, memberId: string): Promise<boolean> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      try {
        await supabase
          .from('team_salary_slips')
          .delete()
          .eq('id', salaryId)
          .eq('user_id', user.id);
      } catch (_) {}
    }

    try {
      await supabase
        .from('team_salary_records')
        .delete()
        .eq('id', salaryId);
    } catch (_) {}
  } catch (err) {
    console.warn('[team-finance-sync] deleteSalaryRecord error:', err);
  }

  if (typeof window !== 'undefined') {
    const key = `${LS_SALARIES_KEY}${workspaceId}_${memberId}`;
    const raw = localStorage.getItem(key);
    if (raw) {
      try {
        const list: TeamSalaryRecord[] = JSON.parse(raw);
        const filtered = list.filter(s => s.id !== salaryId);
        localStorage.setItem(key, JSON.stringify(filtered));
      } catch (_) {}
    }
    window.dispatchEvent(new CustomEvent('team_finance_updated', { detail: { memberId } }));
  }

  return true;
}

// ── 4. DIRECT EXPENSES & FINANCE TRANSACTIONS SYNC ───────────────────────────

export async function syncTeamPaymentToFinanceExpense(
  workspaceId: string,
  expenseData: {
    title: string;
    category: string;
    amount: number;
    date: string;
    payment_mode: string;
    notes?: string;
    team_member_name?: string;
    team_member_id?: string;
    client_name?: string;
    event_name?: string;
    linked_event_id?: string;
    project_id?: string;
    assignment_id?: string;
    reference_no?: string;
  }
): Promise<void> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const currentUid = session?.user?.id;
    const effectiveWsId = workspaceId || currentUid || '';

    const isUUID = (str: any) => typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
    // Use ONE shared deterministic/random UUID across BOTH studio_expenses and finance_expenses
    // so /workspace/finance deduplication by `id` NEVER shows duplicate 2x rows for the same payment!
    const validExpenseUuid = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : undefined;
    const expId = validExpenseUuid || `exp_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const payDate = expenseData.date || new Date().toISOString().split('T')[0];
    const amt = Number(expenseData.amount) || 0;

    const expenseItem = {
      id: expId,
      workspace_id: effectiveWsId,
      user_id: currentUid || effectiveWsId,
      title: expenseData.title,
      category: expenseData.category || 'Crew & Freelancer Payout',
      expense_type: 'project_expense',
      amount: amt,
      paid_to: expenseData.team_member_name || 'Team Member',
      payment_date: payDate,
      date: payDate,
      payment_mode: expenseData.payment_mode || 'UPI',
      notes: expenseData.notes || '',
      team_member_name: expenseData.team_member_name || '',
      team_member_id: expenseData.team_member_id || null,
      client_name: expenseData.client_name || '',
      status: 'paid',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    // 1. Insert into studio_expenses so Studio Owner's /workspace/finance displays it immediately
    try {
      const studioExpRecord: any = {
        user_id: effectiveWsId,
        project_id: isUUID(expenseData.project_id) ? expenseData.project_id : null,
        member_id: isUUID(expenseData.team_member_id) ? expenseData.team_member_id : null,
        assignment_id: isUUID(expenseData.assignment_id || expenseData.linked_event_id) ? (expenseData.assignment_id || expenseData.linked_event_id) : null,
        category: expenseData.category || 'Crew Payout',
        title: expenseData.title,
        amount: amt,
        expense_date: payDate,
        payment_mode: expenseData.payment_mode || 'UPI',
        reference_no: expenseData.reference_no || null,
        notes: expenseData.notes || '',
        is_synced_payout: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      if (validExpenseUuid) {
        studioExpRecord.id = validExpenseUuid;
      }

      await supabase.from('studio_expenses').insert([studioExpRecord]);
    } catch (sExpErr) {
      console.warn('[team-finance-sync] studio_expenses insert notice:', sExpErr);
    }

    // 2. Insert into finance_expenses DB table (only valid schema columns — no `date` or `client_name`)
    try {
      const financeExpRow: any = {
        id: expId,
        workspace_id: effectiveWsId,
        user_id: currentUid || effectiveWsId,
        client_id: isUUID(expenseData.project_id) ? expenseData.project_id : null,
        title: expenseData.title,
        category: expenseData.category || 'Crew & Freelancer Payout',
        expense_type: 'project_expense',
        amount: amt,
        paid_to: expenseData.team_member_name || 'Team Member',
        payment_date: payDate,
        payment_mode: expenseData.payment_mode || 'UPI',
        notes: expenseData.notes || '',
        team_member_name: expenseData.team_member_name || '',
        team_member_id: isUUID(expenseData.team_member_id) ? expenseData.team_member_id : null,
        status: 'paid',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      const { error: fExpErr } = await supabase.from('finance_expenses').insert([financeExpRow]);
      if (fExpErr) {
        console.warn('[team-finance-sync] finance_expenses insert error:', fExpErr.message);
      }
    } catch (_) {}

    // 3. Insert into finance_transactions DB table
    try {
      await supabase.from('finance_transactions').insert({
        workspace_id: effectiveWsId,
        user_id: currentUid || effectiveWsId,
        type: 'expense',
        category: expenseData.category || 'Crew & Freelancer Payout',
        amount: amt,
        payment_date: payDate,
        title: expenseData.title,
        description: expenseData.notes || `Crew Payout for ${expenseData.team_member_name || 'Member'}`,
        client_name: expenseData.client_name || null,
        team_member_id: expenseData.team_member_id || null,
        linked_event_id: expenseData.linked_event_id || null,
        payment_status: 'paid',
        payment_mode: expenseData.payment_mode || 'UPI'
      });
    } catch (_) {}

    // 4. Also update local storage and notify listeners
    if (typeof window !== 'undefined') {
      const lsKey = `fw_finance_expenses_${effectiveWsId}`;
      const raw = localStorage.getItem(lsKey);
      const list = raw ? JSON.parse(raw) : [];
      list.unshift(expenseItem);
      localStorage.setItem(lsKey, JSON.stringify(list));
      window.dispatchEvent(new CustomEvent('finance_expenses_updated', { detail: expenseItem }));
      window.dispatchEvent(new CustomEvent('team_finance_updated', { detail: expenseItem }));
    }
  } catch (err) {
    console.error('[team-finance-sync] syncTeamPaymentToFinanceExpense error:', err);
  }
}

// ── 4B. POST-PRODUCTION DELIVERABLES FETCH & PAYMENT SYNC ────────────────────

export async function fetchMemberDeliverables(
  workspaceId: string,
  memberIds: string[]
): Promise<TeamDeliverableAssignment[]> {
  const targetIds = new Set((memberIds || []).filter(Boolean));
  if (targetIds.size === 0) return [];

  try {
    const [ppProjectsRes, fwProjectsRes, ordersRes, delivsRes] = await Promise.allSettled([
      (() => {
        let q = supabase
          .from('post_production_projects')
          .select('id, workspace_id, client_id, deliverables, is_deleted');
        if (workspaceId && workspaceId !== 'all') {
          q = q.eq('workspace_id', workspaceId);
        }
        return q.neq('is_deleted', true);
      })(),
      supabase
        .from('fw_projects')
        .select('id, client_id, client_name'),
      (() => {
        let q = supabase
          .from('partner_album_orders')
          .select('*')
          .in('partner_id', Array.from(targetIds));
        if (workspaceId && workspaceId !== 'all') {
          q = q.eq('workspace_id', workspaceId);
        }
        return q;
      })(),
      supabase
        .from('post_production_deliverables')
        .select('*')
        .in('assigned_member_id', Array.from(targetIds))
    ]);

    const clientMap = new Map<string, string>();
    if (fwProjectsRes.status === 'fulfilled' && fwProjectsRes.value.data) {
      fwProjectsRes.value.data.forEach((p: any) => {
        if (p.id && p.client_name) clientMap.set(p.id, p.client_name);
        if (p.client_id && p.client_name) clientMap.set(p.client_id, p.client_name);
      });
    }

    const deliverableMap = new Map<string, TeamDeliverableAssignment>();
    const isAlbumOrPrintItem = (d: any) => /album|book|print|sheet/i.test(`${d?.category || ''} ${d?.title || ''}`);

    // 1. Process post_production_projects.deliverables
    if (ppProjectsRes.status === 'fulfilled' && ppProjectsRes.value.data) {
      ppProjectsRes.value.data.forEach((p: any) => {
        const clientName = clientMap.get(p.client_id) || clientMap.get(p.id) || (p as any).client_name || 'Client Project';
        (p.deliverables || []).forEach((d: any) => {
          if (d.assigned_member_id && targetIds.has(d.assigned_member_id)) {
            if (isAlbumOrPrintItem(d)) return; // Loaded via fetchPartnerAlbumOrders to prevent double-counting
            const rawAgreed = Number(d.agreed_amount) || 0;
            const rawPaid = Number(d.paid_amount) || 0;
            const bal = Math.max(0, rawAgreed - rawPaid);
            const status = d.status || 'Upcoming';
            const pStatus = d.payment_status || (bal === 0 && rawAgreed > 0 ? 'FULL_PAID' : rawPaid > 0 ? 'PARTIAL' : 'PENDING');

            deliverableMap.set(d.id, {
              id: d.id,
              deliverable_id: d.id,
              project_id: p.id,
              workspace_id: p.workspace_id || workspaceId,
              client_name: clientName,
              member_id: d.assigned_member_id,
              member_name: d.assigned_to || '',
              title: d.title || 'Deliverable',
              segment: d.segment || 'Wedding',
              category: d.category || 'Post-Production',
              specs: d.specs || d.count || '',
              status: status,
              agreed_amount: rawAgreed,
              paid_amount: rawPaid,
              balance_amount: bal,
              payment_status: pStatus,
              due_date: d.due_date || d.deadline || '',
              notes: d.notes || '',
              drive_links: d.drive_links || [],
              source: 'project'
            });
          }
        });
      });
    }

    // 2. Process post_production_deliverables
    if (delivsRes.status === 'fulfilled' && delivsRes.value.data) {
      delivsRes.value.data.forEach((d: any) => {
        if (!targetIds.has(d.assigned_member_id)) return;
        if (isAlbumOrPrintItem(d)) return; // Loaded via fetchPartnerAlbumOrders to prevent double-counting
        const existing = deliverableMap.get(d.id);
        const rawAgreed = Number(d.agreed_amount) || 0;
        const rawPaid = Number(d.paid_amount) || 0;
        const bal = Math.max(0, rawAgreed - rawPaid);

        if (existing) {
          if (rawPaid > existing.paid_amount) {
            existing.paid_amount = rawPaid;
            existing.balance_amount = Math.max(0, existing.agreed_amount - rawPaid);
            existing.payment_status = existing.balance_amount === 0 ? 'FULL_PAID' : 'PARTIAL';
          }
        } else {
          deliverableMap.set(d.id, {
            id: d.id,
            deliverable_id: d.id,
            project_id: d.project_id || '',
            workspace_id: workspaceId,
            client_name: clientMap.get(d.project_id) || 'Client Project',
            member_id: d.assigned_member_id,
            member_name: '',
            title: d.title || 'Deliverable',
            segment: d.segment || 'Wedding',
            category: d.category || 'Post-Production',
            specs: d.specs || '',
            status: d.status || 'Upcoming',
            agreed_amount: rawAgreed,
            paid_amount: rawPaid,
            balance_amount: bal,
            payment_status: d.payment_status || (bal === 0 && rawAgreed > 0 ? 'FULL_PAID' : rawPaid > 0 ? 'PARTIAL' : 'PENDING'),
            due_date: d.due_date || '',
            notes: d.notes || '',
            drive_links: d.drive_links || [],
            source: 'deliverable'
          });
        }
      });
    }

    // 3. Process partner_album_orders (only non-shoot, non-album post-production editing deliverables)
    if (ordersRes.status === 'fulfilled' && ordersRes.value.data) {
      ordersRes.value.data.forEach((o: any) => {
        const rawCat = String(o.category || '').toLowerCase().trim();
        const rawId = String(o.id || '');
        if (rawCat === 'shoot' || rawId.startsWith('shoot_')) return;
        // Album design & printing orders are tracked in fetchPartnerAlbumOrders (Album Lab tab) to prevent double-counting
        if (rawCat === 'album_design' || rawCat === 'album_printing') return;
        const isDeliverable = Boolean(o.deliverable_id || rawCat === 'photo_editing' || rawCat === 'video_editing' || rawCat === 'post_production');
        if (!isDeliverable) return;

        const key = o.deliverable_id || o.id;
        const existing = deliverableMap.get(key);
        const rawAgreed = Number(o.total_amount) || 0;
        const rawPaid = Number(o.paid_amount) || 0;
        const bal = Math.max(0, rawAgreed - rawPaid);

        if (existing) {
          if (rawPaid > existing.paid_amount) {
            existing.paid_amount = rawPaid;
            existing.balance_amount = Math.max(0, existing.agreed_amount - rawPaid);
            existing.payment_status = existing.balance_amount === 0 ? 'FULL_PAID' : 'PARTIAL';
          }
          if (o.client_name && (existing.client_name === 'Client Project' || !existing.client_name)) {
            existing.client_name = o.client_name;
          }
        } else {
          deliverableMap.set(key, {
            id: key,
            deliverable_id: o.deliverable_id || key,
            project_id: o.project_id || '',
            workspace_id: o.workspace_id || workspaceId,
            client_name: o.client_name || clientMap.get(o.project_id) || 'Client Project',
            member_id: o.partner_id,
            member_name: o.partner_name || '',
            title: o.item_title || o.album_type || 'Post-Production Deliverable',
            segment: o.segment || 'Wedding',
            category: o.category || 'Post-Production',
            specs: o.specs || '',
            status: o.order_status || 'In Progress',
            agreed_amount: rawAgreed,
            paid_amount: rawPaid,
            balance_amount: bal,
            payment_status: o.payment_status || (bal === 0 && rawAgreed > 0 ? 'FULL_PAID' : rawPaid > 0 ? 'PARTIAL' : 'PENDING'),
            due_date: o.due_date || o.delivery_date || '',
            notes: o.notes || '',
            drive_links: o.drive_links || [],
            source: 'partner_order'
          });
        }
      });
    }

    return Array.from(deliverableMap.values());
  } catch (err) {
    console.warn('[team-finance-sync] fetchMemberDeliverables error:', err);
    return [];
  }
}

export async function recordDeliverablePayment(
  workspaceId: string,
  paymentData: {
    deliverableId: string;
    projectId?: string;
    memberId: string;
    memberName?: string;
    clientName?: string;
    deliverableTitle?: string;
    amountPaid: number;
    paymentMode: string;
    referenceNo?: string;
    paymentDate?: string;
    notes?: string;
    autoSyncExpense?: boolean;
    explicitAgreed?: number;
    explicitPaid?: number;
  }
): Promise<void> {
  const {
    deliverableId,
    projectId,
    memberId,
    memberName,
    clientName,
    deliverableTitle,
    amountPaid,
    paymentMode,
    referenceNo,
    paymentDate,
    notes,
    autoSyncExpense,
    explicitAgreed,
    explicitPaid
  } = paymentData;
  const payDate = paymentDate || new Date().toISOString().split('T')[0];

  // 1. Update post_production_projects if projectId is known or search for it
  try {
    let pId = projectId;
    let targetProject: any = null;
    if (pId) {
      const { data } = await supabase.from('post_production_projects').select('*').eq('id', pId).maybeSingle();
      targetProject = data;
    } else {
      const { data } = await supabase.from('post_production_projects').select('*').eq('workspace_id', workspaceId);
      targetProject = (data || []).find((p: any) => (p.deliverables || []).some((d: any) => d.id === deliverableId));
      if (targetProject) pId = targetProject.id;
    }

    if (targetProject && Array.isArray(targetProject.deliverables)) {
      const updatedDeliverables = targetProject.deliverables.map((d: any) => {
        if (d.id === deliverableId) {
          const currentPaid = Number(d.paid_amount) || 0;
          const newPaid = explicitPaid !== undefined ? explicitPaid : (currentPaid + amountPaid);
          const agreed = explicitAgreed !== undefined ? explicitAgreed : (Number(d.agreed_amount) || 0);
          const bal = Math.max(0, agreed - newPaid);
          const pStatus = bal === 0 && agreed > 0 ? 'FULL_PAID' : newPaid > 0 ? 'PARTIAL' : 'PENDING';
          return {
            ...d,
            agreed_amount: agreed,
            paid_amount: newPaid,
            balance_amount: bal,
            payment_status: pStatus,
            updated_at: new Date().toISOString(),
          };
        }
        return d;
      });

      await supabase.from('post_production_projects').update({
        deliverables: updatedDeliverables,
        updated_at: new Date().toISOString(),
      }).eq('id', pId);
    }
  } catch (err) {
    console.warn('[recordDeliverablePayment] Project update notice:', err);
  }

  // 2. Update post_production_deliverables row
  try {
    const { data: dRow } = await supabase.from('post_production_deliverables').select('*').eq('id', deliverableId).maybeSingle();
    if (dRow) {
      const currentPaid = Number(dRow.paid_amount) || 0;
      const newPaid = explicitPaid !== undefined ? explicitPaid : (currentPaid + amountPaid);
      const agreed = explicitAgreed !== undefined ? explicitAgreed : (Number(dRow.agreed_amount) || 0);
      const bal = Math.max(0, agreed - newPaid);
      const pStatus = bal === 0 && agreed > 0 ? 'FULL_PAID' : newPaid > 0 ? 'PARTIAL' : 'PENDING';
      await supabase.from('post_production_deliverables').update({
        agreed_amount: agreed,
        paid_amount: newPaid,
        balance_amount: bal,
        payment_status: pStatus,
        updated_at: new Date().toISOString(),
      }).eq('id', deliverableId);
    }
  } catch (_) {}

  // 3. Update partner_album_orders row if exists
  try {
    const { data: oRow } = await supabase
      .from('partner_album_orders')
      .select('*')
      .or(`deliverable_id.eq.${deliverableId},id.eq.${deliverableId}`)
      .maybeSingle();

    if (oRow) {
      const currentPaid = Number(oRow.paid_amount) || 0;
      const newPaid = explicitPaid !== undefined ? explicitPaid : (currentPaid + amountPaid);
      const agreed = explicitAgreed !== undefined ? explicitAgreed : (Number(oRow.total_amount) || 0);
      const bal = Math.max(0, agreed - newPaid);
      const pStatus = bal === 0 && agreed > 0 ? 'PAID' : newPaid > 0 ? 'PARTIAL' : 'PENDING';
      await supabase.from('partner_album_orders').update({
        total_amount: agreed,
        paid_amount: newPaid,
        balance_amount: bal,
        payment_status: pStatus,
        updated_at: new Date().toISOString(),
      }).eq('id', oRow.id);
    }
  } catch (_) {}

  // 4. Sync to Studio Owner Expenses (studio_expenses & finance_expenses) with full detail
  if (autoSyncExpense !== false && amountPaid > 0) {
    const delivNoteParts = [
      memberName ? `Member: ${memberName}` : '',
      clientName ? `Client: ${clientName}` : '',
      deliverableTitle ? `Deliverable: ${deliverableTitle}` : '',
      `Paid: ₹${amountPaid.toLocaleString('en-IN')}`,
      referenceNo ? `Ref: ${referenceNo}` : '',
      notes ? `Remarks: ${notes}` : '',
    ].filter(Boolean);
    await syncTeamPaymentToFinanceExpense(workspaceId, {
      title: `${memberName || 'Specialist'} — ${deliverableTitle || 'Post-Production Deliverable'}${clientName ? ` (${clientName})` : ''}`,
      category: 'Post-Production & Editing Fee',
      amount: amountPaid,
      date: payDate,
      payment_mode: paymentMode,
      reference_no: referenceNo,
      notes: delivNoteParts.join(' | '),
      team_member_name: memberName || '',
      team_member_id: memberId,
      client_name: clientName || '',
      project_id: projectId || undefined,
    });
  }
}

// ── 5. AGGREGATED MEMBER FINANCIAL SUMMARY & MONTHLY BREAKDOWN ──────────────

export async function fetchMemberFinancialSummary(
  workspaceId: string,
  memberId: string,
  memberType: 'FREELANCER' | 'ALBUM_LAB' | 'IN_HOUSE' | string = 'FREELANCER'
): Promise<TeamFinancialSummary> {
  const normType = (memberType || '').toUpperCase();

  // 1. Fetch Shoot Event Payouts (Universal for all assigned shoots)
  const payouts = await fetchMemberEventPayouts(workspaceId, memberId);
  const eventAgreed = payouts.reduce((acc, p) => acc + Number(p.agreed_amount || 0), 0);
  const eventPaid = payouts.reduce((acc, p) => acc + Number(p.paid_amount || 0), 0);
  const eventBalance = payouts.reduce((acc, p) => acc + Number(p.balance_amount || 0), 0);

  let additionalAgreed = 0;
  let additionalPaid = 0;
  let additionalBalance = 0;
  let additionalActiveCount = 0;
  let additionalPaidCount = 0;

  // 2. Partner Album Orders (if lab partner)
  if (normType.includes('LAB') || normType.includes('ALBUM') || normType.includes('PARTNER')) {
    const orders = await fetchPartnerAlbumOrders(workspaceId, memberId);
    if (orders.length > 0) {
      additionalAgreed += orders.reduce((acc, o) => acc + Number(o.total_amount || 0), 0);
      additionalPaid += orders.reduce((acc, o) => acc + Number(o.paid_amount || 0), 0);
      additionalBalance += Math.max(0, additionalAgreed - additionalPaid);
      additionalActiveCount += orders.length;
      additionalPaidCount += orders.filter(o => o.payment_status === 'PAID').length;
    }
  }

  // 3. In-House Salary Records (if in-house staff)
  if (normType.includes('HOUSE') || normType.includes('STAFF')) {
    const salaries = await fetchMemberSalaryRecords(workspaceId, memberId);
    if (salaries.length > 0) {
      const salAgreed = salaries.reduce((acc, s) => acc + Number(s.net_payable || 0), 0);
      const salPaid = salaries.reduce((acc, s) => acc + Number(s.paid_amount || 0), 0);
      additionalAgreed += salAgreed;
      additionalPaid += salPaid;
      additionalBalance += Math.max(0, salAgreed - salPaid);
      additionalActiveCount += salaries.length;
      additionalPaidCount += salaries.filter(s => s.payment_status === 'PAID').length;
    }
  }

  const totalAgreed = eventAgreed + additionalAgreed;
  const totalPaid = eventPaid + additionalPaid;
  const totalBalance = Math.max(0, totalAgreed - totalPaid);
  const activeCount = payouts.length + additionalActiveCount;
  const paidCount = payouts.filter(p => p.status === 'PAID').length + additionalPaidCount;
  const pendingCount = activeCount - paidCount;

  // Monthly breakdown
  const monthlyMap: Record<string, { agreed: number; paid: number; balance: number }> = {};
  payouts.forEach(p => {
    const m = (p.event_date || '').slice(0, 7) || 'Other';
    if (!monthlyMap[m]) monthlyMap[m] = { agreed: 0, paid: 0, balance: 0 };
    monthlyMap[m].agreed += Number(p.agreed_amount || 0);
    monthlyMap[m].paid += Number(p.paid_amount || 0);
    monthlyMap[m].balance += Number(p.balance_amount || 0);
  });

  const monthlyBreakdown = Object.keys(monthlyMap).sort().map(m => ({
    month: m,
    ...monthlyMap[m]
  }));

  return {
    member_id: memberId,
    total_agreed: totalAgreed,
    total_paid: totalPaid,
    total_balance: totalBalance,
    active_events_count: activeCount,
    paid_events_count: paidCount,
    pending_events_count: pendingCount,
    monthly_breakdown: monthlyBreakdown
  };
}


/**
 * HIGH PERFORMANCE BATCH FINANCIAL QUERY ENGINE
 * Fetches and aggregates financial totals for all members in a single roundtrip.
 * Zero queries in loops. Instant O(1) in-memory Map resolution.
 */
// ── 7. WORKSPACE-WIDE ALL TEAM MEMBERS AGGREGATE FINANCIALS (DATE-FILTERABLE) ──

export interface WorkspaceAggregateFinancialRecord {
  id: string;
  member_id: string;
  record_type: 'shoot' | 'salary' | 'payout' | 'deliverable';
  date: string; // YYYY-MM-DD or YYYY-MM
  agreed_amount: number;
  paid_amount: number;
  balance_amount: number;
  status: string;
}

export async function fetchWorkspaceAllTeamAggregateFinancials(
  workspaceId: string,
  memberIds: string[],
  membersList?: Array<{ id: string; name?: string; primary_role?: string; member_types?: string[] }>
): Promise<{
  summaryMap: Record<string, TeamFinancialSummary>;
  records: WorkspaceAggregateFinancialRecord[];
}> {
  const uniqueIds = Array.from(new Set(memberIds.filter(Boolean)));
  const summaryMap: Record<string, TeamFinancialSummary> = {};
  const records: WorkspaceAggregateFinancialRecord[] = [];

  // Initialize empty defaults for all requested members
  uniqueIds.forEach(id => {
    summaryMap[id] = {
      member_id: id,
      total_agreed: 0,
      total_paid: 0,
      total_balance: 0,
      active_events_count: 0,
      paid_events_count: 0,
      pending_events_count: 0,
      monthly_breakdown: []
    };
  });

  if (!workspaceId || uniqueIds.length === 0) {
    return { summaryMap, records };
  }

  // Build name to ID map & member type lookup for accurate commercial calculation
  const nameToIdMap = new Map<string, string>();
  const memberTypeMap = new Map<string, { isInHouse: boolean; defaultRate: number }>();
  if (Array.isArray(membersList)) {
    membersList.forEach(m => {
      if (m.name && m.id) {
        nameToIdMap.set(m.name.trim().toLowerCase(), m.id);
      }
      if (m.id) {
        const isIH = (m as any).primary_type === 'IN_HOUSE' || 
          m.member_types?.includes('IN_HOUSE') || 
          (m as any).payout_frequency === 'monthly' || 
          (m as any).type === 'in-house';
        memberTypeMap.set(m.id, {
          isInHouse: Boolean(isIH),
          defaultRate: Number((m as any).default_daily_rate || (m as any).monthly_salary || 0)
        });
      }
    });
  }

  try {
    // 0ms Single-Pass Parallel Fetch for all workspace assignments, payouts, salaries, and post-production deliverables
    const [assignmentsRes, payoutsRes, salariesRes, slipsRes, ppProjectsRes, partnerOrdersRes] = await Promise.allSettled([
      supabase
        .from('fw_assignments')
        .select(`
          id,
          project_id,
          sub_event_id,
          assigned_member_id,
          assigned_member_name,
          agreed_amount,
          advance_amount,
          paid_amount,
          balance_amount,
          payment_status,
          created_at,
          workspace_id,
          user_id,
          project:fw_projects(id, user_id, main_date),
          sub_event:fw_sub_events(id, event_title, event_date)
        `)
        .in('assigned_member_id', uniqueIds),
      supabase
        .from('team_event_payouts')
        .select('id, member_id, member_name, agreed_amount, paid_amount, balance_amount, status, event_date, payment_date, sub_event_id, created_at, workspace_id, user_id')
        .in('member_id', uniqueIds),
      supabase
        .from('team_salary_records')
        .select('id, workspace_id, member_id, member_name, base_salary, incentive_amount, deductions, net_payable, paid_amount, payment_status, month_year, paid_date, created_at')
        .in('member_id', uniqueIds),
      supabase
        .from('team_salary_slips')
        .select('id, user_id, member_id, month_year, payout_date, base_salary, incentive_amount, deduction_amount, net_paid, status, created_at')
        .in('member_id', uniqueIds),
      supabase
        .from('post_production_projects')
        .select('id, workspace_id, client_id, deliverables, is_deleted, created_at')
        .eq('workspace_id', workspaceId)
        .neq('is_deleted', true),
      supabase
        .from('partner_album_orders')
        .select('*')
        .in('partner_id', uniqueIds)
    ]);

    const assignmentsData = assignmentsRes.status === 'fulfilled' && assignmentsRes.value.data ? assignmentsRes.value.data : [];
    const payoutsData = payoutsRes.status === 'fulfilled' && payoutsRes.value.data ? payoutsRes.value.data : [];
    const rawSalaries = salariesRes.status === 'fulfilled' && salariesRes.value.data ? salariesRes.value.data : [];
    const rawSlips = slipsRes.status === 'fulfilled' && slipsRes.value.data ? slipsRes.value.data : [];

    const seenSubEventsByMember: Record<string, Set<string>> = {};

    // 1. Process fw_assignments (live shoot bookings)
    assignmentsData.forEach((row: any) => {
      let mid = row.assigned_member_id;
      if (!mid || !summaryMap[mid]) {
        if (row.assigned_member_name) {
          const matched = nameToIdMap.get(row.assigned_member_name.trim().toLowerCase());
          if (matched && summaryMap[matched]) mid = matched;
        }
      }
      if (!mid || !summaryMap[mid]) return;

      if (row.sub_event_id) {
        if (!seenSubEventsByMember[mid]) seenSubEventsByMember[mid] = new Set();
        seenSubEventsByMember[mid].add(String(row.sub_event_id));
      }

      const se = row.sub_event || row.fw_sub_events;
      const proj = row.project || row.fw_projects;
      const rawDate = se?.event_date || (row as any).event_date || (row as any).due_date || proj?.main_date || (row.created_at ? row.created_at.split('T')[0] : '') || '';

      const mInfo = memberTypeMap.get(mid);
      const rawAgreed = Number(row.agreed_amount) || 0;
      const hasCustom = Boolean((row as any).custom_payout || (row as any).custom_rate || (row as any).is_custom_payout);
      const isDefaultInHouseSalary = mInfo?.isInHouse && (rawAgreed === mInfo.defaultRate && mInfo.defaultRate > 0) && (Number(row.advance_amount ?? row.paid_amount) || 0) === 0 && !hasCustom;
      const agreed = isDefaultInHouseSalary ? 0 : (hasCustom ? (Number((row as any).custom_payout || (row as any).custom_rate) || rawAgreed) : rawAgreed);
      const paid = Number(row.advance_amount ?? row.paid_amount) || 0;
      const bal = isDefaultInHouseSalary ? 0 : Math.max(0, agreed - paid);

      summaryMap[mid].total_agreed += agreed;
      summaryMap[mid].total_paid += paid;
      summaryMap[mid].total_balance += bal;
      summaryMap[mid].active_events_count += 1;

      if (bal <= 0 && agreed > 0) {
        summaryMap[mid].paid_events_count += 1;
      } else {
        summaryMap[mid].pending_events_count += 1;
      }

      if (!isDefaultInHouseSalary || paid > 0) {
        records.push({
          id: row.id,
          member_id: mid,
          record_type: 'shoot',
          date: rawDate,
          agreed_amount: agreed,
          paid_amount: paid,
          balance_amount: bal,
          status: row.payment_status || (bal <= 0 ? 'PAID' : 'PENDING'),
        });
      }
    });

    // 2. Process team_event_payouts (with deduplication against existing sub_event_ids)
    payoutsData.forEach((p: any) => {
      let mid = p.member_id;
      if (!mid || !summaryMap[mid]) {
        if (p.member_name) {
          const matched = nameToIdMap.get(p.member_name.trim().toLowerCase());
          if (matched && summaryMap[matched]) mid = matched;
        }
      }
      if (!mid || !summaryMap[mid]) return;

      const pSubEventId = String(p.sub_event_id || '');
      if (pSubEventId && seenSubEventsByMember[mid]?.has(pSubEventId)) {
        return;
      }

      const mInfo = memberTypeMap.get(mid);
      const rawDate = p.event_date || p.payment_date || (p.created_at ? p.created_at.split('T')[0] : '') || '';
      const rawAgreed = Number(p.agreed_amount) || 0;
      const paid = Number(p.paid_amount) || 0;
      const isDefaultInHouseSalary = mInfo?.isInHouse && (rawAgreed === mInfo.defaultRate && mInfo.defaultRate > 0) && paid === 0;
      const agreed = isDefaultInHouseSalary ? 0 : rawAgreed;
      const bal = isDefaultInHouseSalary ? 0 : Math.max(0, agreed - paid);

      summaryMap[mid].total_agreed += agreed;
      summaryMap[mid].total_paid += paid;
      summaryMap[mid].total_balance += bal;
      summaryMap[mid].active_events_count += 1;

      if (p.status === 'PAID' || bal <= 0) {
        summaryMap[mid].paid_events_count += 1;
      } else {
        summaryMap[mid].pending_events_count += 1;
      }

      if (!isDefaultInHouseSalary || paid > 0) {
        records.push({
          id: p.id,
          member_id: mid,
          record_type: 'payout',
          date: rawDate,
          agreed_amount: agreed,
          paid_amount: paid,
          balance_amount: bal,
          status: p.status || (bal <= 0 ? 'PAID' : 'PENDING'),
        });
      }
    });

    // 3. Process team_salary_slips & team_salary_records
    const processedSalaryKeys = new Set<string>();

    rawSlips.forEach((s: any) => {
      const mid = s.member_id;
      if (!mid || !summaryMap[mid]) return;
      const key = `${mid}_${s.month_year || ''}_${s.id || ''}`;
      if (processedSalaryKeys.has(key)) return;
      processedSalaryKeys.add(key);

      const netPayable = Number(s.net_paid ?? (Number(s.base_salary || 0) + Number(s.incentive_amount || 0) - Number(s.deduction_amount || 0))) || 0;
      const paid = Number(s.net_paid ?? (s.status?.toLowerCase() === 'paid' ? netPayable : 0)) || 0;
      const bal = Math.max(0, netPayable - paid);
      const dateStr = s.payout_date || (s.created_at ? s.created_at.split('T')[0] : '');

      summaryMap[mid].total_agreed += netPayable;
      summaryMap[mid].total_paid += paid;
      summaryMap[mid].total_balance += bal;

      records.push({
        id: s.id || key,
        member_id: mid,
        record_type: 'salary',
        date: dateStr,
        agreed_amount: netPayable,
        paid_amount: paid,
        balance_amount: bal,
        status: s.status || (bal <= 0 ? 'PAID' : 'PENDING'),
      });
    });

    rawSalaries.forEach((s: any) => {
      const mid = s.member_id;
      if (!mid || !summaryMap[mid]) return;
      const key = `${mid}_${s.month_year || ''}_${s.id || ''}`;
      if (processedSalaryKeys.has(key)) return;
      processedSalaryKeys.add(key);

      const netPayable = Number(s.net_payable ?? s.base_salary) || 0;
      const paid = Number(s.paid_amount ?? (s.payment_status === 'PAID' ? netPayable : 0)) || 0;
      const bal = Math.max(0, netPayable - paid);
      let dateStr = s.paid_date || (s.created_at ? s.created_at.split('T')[0] : '');

      summaryMap[mid].total_agreed += netPayable;
      summaryMap[mid].total_paid += paid;
      summaryMap[mid].total_balance += bal;

      records.push({
        id: s.id || key,
        member_id: mid,
        record_type: 'salary',
        date: dateStr,
        agreed_amount: netPayable,
        paid_amount: paid,
        balance_amount: bal,
        status: s.payment_status || (bal <= 0 ? 'PAID' : 'PENDING'),
      });
    });

    // 4. Process post_production_projects deliverables
    const seenDeliverableIds = new Set<string>();
    const ppProjectsData = ppProjectsRes.status === 'fulfilled' && ppProjectsRes.value.data ? ppProjectsRes.value.data : [];
    ppProjectsData.forEach((p: any) => {
      (p.deliverables || []).forEach((d: any) => {
        let mid = d.assigned_member_id;
        if (!mid || !summaryMap[mid]) {
          if (d.assigned_to) {
            const matched = nameToIdMap.get(d.assigned_to.trim().toLowerCase());
            if (matched && summaryMap[matched]) mid = matched;
          }
        }
        if (!mid || !summaryMap[mid]) return;

        seenDeliverableIds.add(String(d.id));
        const agreed = Number(d.agreed_amount) || 0;
        const paid = Number(d.paid_amount) || 0;
        const bal = Math.max(0, agreed - paid);
        const rawDate = d.due_date || d.deadline || (p.created_at ? p.created_at.split('T')[0] : '');

        summaryMap[mid].total_agreed += agreed;
        summaryMap[mid].total_paid += paid;
        summaryMap[mid].total_balance += bal;
        summaryMap[mid].active_events_count += 1;

        if (bal <= 0 && agreed > 0) {
          summaryMap[mid].paid_events_count += 1;
        } else {
          summaryMap[mid].pending_events_count += 1;
        }

        records.push({
          id: d.id,
          member_id: mid,
          record_type: 'deliverable',
          date: rawDate,
          agreed_amount: agreed,
          paid_amount: paid,
          balance_amount: bal,
          status: d.payment_status || (bal <= 0 ? 'PAID' : 'PENDING'),
        });
      });
    });

    // 5. Process partner_album_orders (strictly excluding shoot sync rows)
    const partnerOrdersData = partnerOrdersRes.status === 'fulfilled' && partnerOrdersRes.value.data ? partnerOrdersRes.value.data : [];
    partnerOrdersData.forEach((o: any) => {
      const rawCat = String(o.category || '').toLowerCase().trim();
      const rawId = String(o.id || '');
      if (rawCat === 'shoot' || rawId.startsWith('shoot_')) return;

      const mid = o.partner_id;
      if (!mid || !summaryMap[mid]) return;

      const key = o.deliverable_id || o.id;
      if (seenDeliverableIds.has(key)) return;
      seenDeliverableIds.add(key);

      const agreed = Number(o.total_amount) || 0;
      const paid = Number(o.paid_amount) || 0;
      const bal = Math.max(0, agreed - paid);
      const rawDate = o.due_date || o.order_date || (o.created_at ? o.created_at.split('T')[0] : '');

      summaryMap[mid].total_agreed += agreed;
      summaryMap[mid].total_paid += paid;
      summaryMap[mid].total_balance += bal;
      summaryMap[mid].active_events_count += 1;

      if (bal <= 0 && agreed > 0) {
        summaryMap[mid].paid_events_count += 1;
      } else {
        summaryMap[mid].pending_events_count += 1;
      }

      records.push({
        id: o.id,
        member_id: mid,
        record_type: 'deliverable',
        date: rawDate,
        agreed_amount: agreed,
        paid_amount: paid,
        balance_amount: bal,
        status: o.payment_status || (bal <= 0 ? 'PAID' : 'PENDING'),
      });
    });

    // 6. Strict Single Source of Truth invariant:
    // Balance is mathematically agreed - paid. Zero ghost balances!
    Object.values(summaryMap).forEach(s => {
      s.total_balance = Math.max(0, s.total_agreed - s.total_paid);
    });

  } catch (err) {
    console.error('[fetchWorkspaceAllTeamAggregateFinancials] Error:', err);
  }

  return { summaryMap, records };
}

export async function batchFetchWorkspaceTeamFinancials(
  workspaceId: string,
  memberIds: string[],
  membersList?: Array<{ id: string; name?: string; primary_role?: string; member_types?: string[] }>
): Promise<Record<string, TeamFinancialSummary>> {
  const { summaryMap } = await fetchWorkspaceAllTeamAggregateFinancials(workspaceId, memberIds, membersList);
  return summaryMap;
}
