import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { verifyMetaAuth } from '@/lib/meta-auth';
import { getSwrCached } from '@/lib/server-swr-cache';

export const dynamic = 'force-dynamic';

const MONTH_NAMES = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

function normalizeSalaryMonthKey(monthYear?: string | null, fallbackDate?: string | null): string {
  const raw = String(monthYear || '').trim().toLowerCase();
  if (raw) {
    if (/^\d{4}-\d{1,2}$/.test(raw)) {
      const [y, m] = raw.split('-');
      return `${y}-${m.padStart(2, '0')}`;
    }
    const yearMatch = raw.match(/\b(20\d{2})\b/);
    const mIdx = MONTH_NAMES.findIndex((mn) => raw.includes(mn));
    if (yearMatch && mIdx >= 0) {
      return `${yearMatch[1]}-${String(mIdx + 1).padStart(2, '0')}`;
    }
    return raw;
  }
  if (fallbackDate && /^\d{4}-\d{2}/.test(fallbackDate)) {
    return fallbackDate.slice(0, 7);
  }
  return '';
}

/**
 * GET /api/workspace/team/overview?workspace_id=...
 * Single-Source-of-Truth server-aggregated Team & Partners directory + Crew Payment Overview.
 * Guaranteed 100% parity with inside TeamMemberFinanceDrawer across all 4 streams:
 * 1) Shoot Assignments & Payouts (with In-House monthly salary ₹0-rate shoot rule)
 * 2) Post-Production Deliverables
 * 3) Partner / Lab Album Orders (strictly excluding shoot_* sync rows)
 * 4) Monthly Payroll & Salary Slips (deduplicated by ID & normalized month)
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const requestedWsId = searchParams.get('workspace_id');
    const bypass = searchParams.get('fresh') === '1';

    const auth = await verifyMetaAuth(req, requestedWsId);
    if (!auth.authorized) {
      return auth.errorResponse || NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const effectiveWsId = auth.workspaceId || requestedWsId;
    if (!effectiveWsId) {
      return NextResponse.json({ error: 'Missing workspace identifier' }, { status: 400 });
    }

    const { data: payload, cacheStatus } = await getSwrCached(
      `team_overview_v3_${effectiveWsId}`,
      effectiveWsId,
      async () => {
        // 1. Fetch members, rates, permissions, and security settings in parallel
        const [wsMembersRes, fwMembersRes, ratesRes, permsRes, finSettingsRes] = await Promise.all([
          supabaseAdmin
            .from('workspace_members')
            .select('id, workspace_id, user_id, role, email, phone, name, avatar_url, primary_role, roles, status, member_types, primary_type, default_daily_rate, default_currency, payout_frequency, auth_user_id, created_at')
            .eq('workspace_id', effectiveWsId)
            .order('created_at', { ascending: false }),
          supabaseAdmin
            .from('fw_team_members')
            .select('id, user_id, name, primary_role, roles, phone_number, country_code, email, avatar_url, is_active, daily_rate, monthly_salary, default_daily_rate, default_currency, payout_frequency, member_types, primary_type, auth_user_id, created_at')
            .eq('user_id', effectiveWsId),
          supabaseAdmin
            .from('workspace_team_member_rates')
            .select('team_member_id, default_daily_rate, payout_frequency')
            .eq('workspace_id', effectiveWsId),
          supabaseAdmin
            .from('studio_member_permissions')
            .select('*')
            .eq('owner_id', effectiveWsId),
          supabaseAdmin
            .from('workspace_finance_settings')
            .select('id, custom_data')
            .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`)
            .limit(1)
            .maybeSingle(),
        ]);

        const rateMap: Record<string, { rate: number; frequency: string }> = {};
        for (const r of ratesRes.data || []) {
          if (r.team_member_id) {
            rateMap[r.team_member_id] = {
              rate: Number(r.default_daily_rate || 0),
              frequency: r.payout_frequency || 'daily',
            };
          }
        }

        const permMap = new Map<string, any>();
        for (const p of permsRes.data || []) {
          if (p.member_id) permMap.set(p.member_id, p);
        }

        const combinedMembers: any[] = [];
        const aliasIdToCanonical = new Map<string, string>();
        const allRawMemberIds = new Set<string>();

        for (const m of wsMembersRes.data || []) {
          const r = rateMap[m.id];
          allRawMemberIds.add(m.id);
          aliasIdToCanonical.set(m.id, m.id);
          combinedMembers.push({
            id: m.id,
            name: m.name || 'Team Member',
            email: m.email || '',
            phone: m.phone || '',
            primary_role: m.primary_role || 'FREELANCER',
            roles: Array.isArray(m.roles) && m.roles.length > 0 ? m.roles : [m.primary_role || 'FREELANCER'],
            member_types: Array.isArray(m.member_types) && m.member_types.length > 0 ? m.member_types : [m.primary_type || 'IN_HOUSE'],
            primary_type: m.primary_type || 'IN_HOUSE',
            avatar_url: m.avatar_url || '',
            status: m.status || 'ACTIVE',
            default_daily_rate: r ? r.rate : Number(m.default_daily_rate || 0),
            monthly_salary: 0,
            payout_frequency: r?.frequency || m.payout_frequency || 'daily',
            default_currency: m.default_currency || 'INR',
            permissions: permMap.get(m.id) || undefined,
          });
        }

        for (const f of fwMembersRes.data || []) {
          allRawMemberIds.add(f.id);
          const matched = combinedMembers.find(
            (c) =>
              c.id === f.id ||
              (f.email && c.email && c.email.trim().toLowerCase() === f.email.trim().toLowerCase()) ||
              (f.name && c.name && c.name.trim().toLowerCase() === f.name.trim().toLowerCase())
          );
          const r = rateMap[f.id];
          const fRate = r ? r.rate : Number(f.default_daily_rate || f.daily_rate || f.monthly_salary || 0);
          const fFreq = r?.frequency || f.payout_frequency || 'daily';
          if (matched) {
            aliasIdToCanonical.set(f.id, matched.id);
            if ((!matched.default_daily_rate || matched.default_daily_rate === 0) && fRate > 0) {
              matched.default_daily_rate = fRate;
            }
            if (Number(f.monthly_salary || 0) > 0 && !matched.monthly_salary) {
              matched.monthly_salary = Number(f.monthly_salary);
            }
            if (fFreq === 'monthly') matched.payout_frequency = 'monthly';
            if (!matched.phone && f.phone_number) {
              matched.phone = `${f.country_code || '+91'} ${f.phone_number}`;
            }
          } else {
            aliasIdToCanonical.set(f.id, f.id);
            combinedMembers.push({
              id: f.id,
              name: f.name || 'Team Member',
              email: f.email || '',
              phone: f.phone_number ? `${f.country_code || '+91'} ${f.phone_number}` : '',
              primary_role: f.primary_role || 'Crew',
              roles: Array.isArray(f.roles) && f.roles.length > 0 ? f.roles : [f.primary_role || 'Crew'],
              member_types: Array.isArray(f.member_types) && f.member_types.length > 0 ? f.member_types : [f.primary_type || 'IN_HOUSE'],
              primary_type: f.primary_type || 'IN_HOUSE',
              avatar_url: f.avatar_url || '',
              status: 'ACTIVE',
              default_daily_rate: fRate,
              monthly_salary: Number(f.monthly_salary || 0),
              payout_frequency: fFreq,
              default_currency: f.default_currency || 'INR',
              permissions: permMap.get(f.id) || undefined,
            });
          }
        }

        const uniqueQueryIds = Array.from(allRawMemberIds).filter(Boolean);
        const summaryMap: Record<string, any> = {};
        const records: any[] = [];
        const nameToIdMap = new Map<string, string>();
        const memberById = new Map<string, any>();

        const todayIso = new Date().toISOString().split('T')[0];

        for (const m of combinedMembers) {
          summaryMap[m.id] = {
            member_id: m.id,
            total_agreed: 0,
            total_paid: 0,
            total_balance: 0,
            active_events_count: 0,
            paid_events_count: 0,
            pending_events_count: 0,
            overdue_past_count: 0,
            overdue_past_due: 0,
          };
          memberById.set(m.id, m);
          if (m.name) {
            nameToIdMap.set(m.name.trim().toLowerCase(), m.id);
          }
        }

        const isMemberInHouse = (m: any): boolean => {
          if (!m) return false;
          const pType = String(m.primary_type || '').toUpperCase();
          const mTypes = Array.isArray(m.member_types) ? m.member_types.map((t: any) => String(t).toUpperCase()) : [];
          return pType === 'IN_HOUSE' || pType === 'IN-HOUSE' || mTypes.includes('IN_HOUSE') || m.payout_frequency === 'monthly';
        };

        const isDefaultInHouseShootRate = (m: any, rawAgreed: number, paidAmt: number): boolean => {
          if (!isMemberInHouse(m) || paidAmt > 0 || rawAgreed <= 0) return false;
          const defRate = Number(m.default_daily_rate) || 0;
          const monSal = Number(m.monthly_salary) || 0;
          return (defRate > 0 && rawAgreed === defRate) || (monSal > 0 && rawAgreed === monSal);
        };

        if (uniqueQueryIds.length > 0) {
          // 2. Fetch all financial records in parallel using supabaseAdmin
          const [assignRes, payoutRes, salRes, slipRes, ppRes, ppDelivRes, partnerRes] = await Promise.allSettled([
            supabaseAdmin
              .from('fw_assignments')
              .select('id, project_id, sub_event_id, assigned_member_id, assigned_member_name, agreed_amount, advance_amount, paid_amount, balance_amount, payment_status, created_at, updated_at, sub_event:fw_sub_events(id, event_title, event_date), project:fw_projects(id, client_name, status)')
              .eq('user_id', effectiveWsId),
            supabaseAdmin
              .from('team_event_payouts')
              .select('id, member_id, member_name, client_name, event_name, agreed_amount, paid_amount, balance_amount, status, event_date, payment_date, sub_event_id, notes, created_at, updated_at')
              .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`),
            supabaseAdmin
              .from('team_salary_records')
              .select('id, member_id, member_name, base_salary, net_payable, paid_amount, payment_status, month_year, paid_date, created_at')
              .eq('workspace_id', effectiveWsId),
            supabaseAdmin
              .from('team_salary_slips')
              .select('id, member_id, month_year, payout_date, base_salary, net_paid, status, created_at')
              .or(`user_id.eq.${effectiveWsId},workspace_id.eq.${effectiveWsId}`),
            supabaseAdmin
              .from('post_production_projects')
              .select('id, workspace_id, client_id, deliverables, is_deleted, created_at')
              .or(`workspace_id.eq.${effectiveWsId},user_id.eq.${effectiveWsId}`)
              .neq('is_deleted', true),
            supabaseAdmin
              .from('post_production_deliverables')
              .select('id, project_id, assigned_member_id, assigned_to, printer_id, printer_name, title, category, agreed_amount, paid_amount, printing_agreed_amount, printing_paid_amount, due_date, created_at')
              .or(`workspace_id.eq.${effectiveWsId},user_id.eq.${effectiveWsId}`),
            supabaseAdmin
              .from('partner_album_orders')
              .select('id, partner_id, partner_name, client_name, category, deliverable_id, album_type, total_amount, paid_amount, order_date, due_date, created_at')
              .eq('workspace_id', effectiveWsId),
          ]);

          const assignments = assignRes.status === 'fulfilled' && assignRes.value.data ? assignRes.value.data : [];
          const payouts = payoutRes.status === 'fulfilled' && payoutRes.value.data ? payoutRes.value.data : [];
          const salaries = salRes.status === 'fulfilled' && salRes.value.data ? salRes.value.data : [];
          const slips = slipRes.status === 'fulfilled' && slipRes.value.data ? slipRes.value.data : [];
          const ppList = ppRes.status === 'fulfilled' && ppRes.value.data ? ppRes.value.data : [];
          const ppDelivRows = ppDelivRes.status === 'fulfilled' && ppDelivRes.value.data ? ppDelivRes.value.data : [];
          const partnerOrders = partnerRes.status === 'fulfilled' && partnerRes.value.data ? partnerRes.value.data : [];

          const resolveMid = (id?: string | null, name?: string | null): string | null => {
            if (id) {
              const canon = aliasIdToCanonical.get(id) || id;
              if (summaryMap[canon]) return canon;
            }
            if (name) {
              const m = nameToIdMap.get(name.trim().toLowerCase());
              if (m && summaryMap[m]) return m;
            }
            return null;
          };

          // ── STREAM 1: SHOOT BOOKINGS & EVENT PAYOUTS ──
          const seenSubByMember = new Map<string, Set<string>>();
          const seenEventKeyByMember = new Map<string, Set<string>>();
          const payoutBySub = new Map<string, any>();

          for (const p of payouts) {
            const mid = resolveMid(p.member_id, p.member_name);
            if (!mid) continue;
            if (p.sub_event_id) {
              payoutBySub.set(`${mid}_${p.sub_event_id}`, p);
            }
          }

          for (const row of assignments) {
            const proj = (row as any).project;
            if (proj?.status === 'trash') continue;
            const mid = resolveMid(row.assigned_member_id, row.assigned_member_name);
            if (!mid) continue;
            const mem = memberById.get(mid);
            const se = (row as any).sub_event;

            if (row.sub_event_id) {
              if (!seenSubByMember.has(mid)) seenSubByMember.set(mid, new Set());
              if (seenSubByMember.get(mid)!.has(row.sub_event_id)) continue;
              seenSubByMember.get(mid)!.add(row.sub_event_id);
            }

            const linkedPayout = row.sub_event_id ? payoutBySub.get(`${mid}_${row.sub_event_id}`) : null;
            const evTitle = se?.event_title || linkedPayout?.event_name || 'Shoot Assignment';
            const evClient = proj?.client_name || linkedPayout?.client_name || '';
            const evDate = String(se?.event_date || linkedPayout?.event_date || row.created_at || '').split('T')[0];
            const evKey = `${evClient.toLowerCase().trim()}:::${evTitle.toLowerCase().trim()}:::${evDate}`;
            if (!seenEventKeyByMember.has(mid)) seenEventKeyByMember.set(mid, new Set());
            seenEventKeyByMember.get(mid)!.add(evKey);

            const rawAgreed = Math.max(Number(row.agreed_amount) || 0, Number(linkedPayout?.agreed_amount) || 0);
            const paid = Math.max(
              Number(row.paid_amount ?? row.advance_amount) || 0,
              Number(linkedPayout?.paid_amount) || 0
            );
            const agreed = isDefaultInHouseShootRate(mem, rawAgreed, paid) ? 0 : rawAgreed;
            const bal = Math.max(0, agreed - paid);
            const payDate = String(linkedPayout?.payment_date || (paid > 0 ? (linkedPayout?.updated_at || row.updated_at || evDate) : '')).split('T')[0];

            const isPastOverdue = Boolean(evDate && /^\d{4}-\d{2}-\d{2}$/.test(evDate) && evDate < todayIso && bal > 0);
            summaryMap[mid].total_agreed += agreed;
            summaryMap[mid].total_paid += paid;
            summaryMap[mid].total_balance += bal;
            summaryMap[mid].active_events_count += 1;
            if (bal <= 0 && agreed > 0) summaryMap[mid].paid_events_count += 1;
            else if (bal > 0) summaryMap[mid].pending_events_count += 1;
            if (isPastOverdue) {
              summaryMap[mid].overdue_past_count += 1;
              summaryMap[mid].overdue_past_due += bal;
            }

            if (agreed > 0 || paid > 0) {
              records.push({
                id: row.id,
                member_id: mid,
                member_name: mem?.name || row.assigned_member_name || 'Crew',
                title: evClient ? `${evTitle} • ${evClient}` : evTitle,
                date: evDate,
                payment_date: payDate,
                agreed_amount: agreed,
                paid_amount: paid,
                balance_amount: bal,
                is_past_overdue: isPastOverdue,
                source: 'assignment',
              });
            }
          }

          for (const p of payouts) {
            const mid = resolveMid(p.member_id, p.member_name);
            if (!mid) continue;
            if (p.sub_event_id && seenSubByMember.get(mid)?.has(p.sub_event_id)) continue;
            const evDate = String(p.event_date || p.created_at || '').split('T')[0];
            const pKey = `${String(p.client_name || '').toLowerCase().trim()}:::${String(p.event_name || '').toLowerCase().trim()}:::${evDate}`;
            if (p.client_name && p.event_name && seenEventKeyByMember.get(mid)?.has(pKey)) continue;

            const mem = memberById.get(mid);
            const rawAgreed = Number(p.agreed_amount) || 0;
            const paid = Number(p.paid_amount) || 0;
            const agreed = isDefaultInHouseShootRate(mem, rawAgreed, paid) ? 0 : rawAgreed;
            const bal = Math.max(0, agreed - paid);
            const payDate = String(p.payment_date || (paid > 0 ? (p.updated_at || evDate) : '')).split('T')[0];

            const isPastOverdue = Boolean(evDate && /^\d{4}-\d{2}-\d{2}$/.test(evDate) && evDate < todayIso && bal > 0);
            summaryMap[mid].total_agreed += agreed;
            summaryMap[mid].total_paid += paid;
            summaryMap[mid].total_balance += bal;
            summaryMap[mid].active_events_count += 1;
            if (bal <= 0 && agreed > 0) summaryMap[mid].paid_events_count += 1;
            else if (bal > 0) summaryMap[mid].pending_events_count += 1;
            if (isPastOverdue) {
              summaryMap[mid].overdue_past_count += 1;
              summaryMap[mid].overdue_past_due += bal;
            }

            if (agreed > 0 || paid > 0) {
              records.push({
                id: p.id,
                member_id: mid,
                member_name: mem?.name || p.member_name || 'Crew',
                title: p.event_name || p.notes || 'Event Payout',
                date: evDate,
                payment_date: payDate,
                agreed_amount: agreed,
                paid_amount: paid,
                balance_amount: bal,
                is_past_overdue: isPastOverdue,
                source: 'payout',
              });
            }
          }

          // ── STREAM 2: MONTHLY PAYROLL & SALARY SLIPS (DEDUPED BY ID + NORMALIZED MONTH) ──
          const seenSalIds = new Set<string>();
          const seenSalMonths = new Set<string>();

          for (const sl of slips) {
            const mid = resolveMid(sl.member_id, null);
            if (!mid) continue;
            const normMonth = normalizeSalaryMonthKey(sl.month_year, sl.payout_date);
            if (seenSalIds.has(sl.id) || (normMonth && seenSalMonths.has(`${mid}_${normMonth}`))) continue;
            seenSalIds.add(sl.id);
            if (normMonth) seenSalMonths.add(`${mid}_${normMonth}`);

            const paid = Number(sl.net_paid) || 0;
            const agreed = paid;
            const dStr = String(sl.payout_date || (normMonth ? `${normMonth}-01` : sl.created_at) || '').split('T')[0];

            summaryMap[mid].total_agreed += agreed;
            summaryMap[mid].total_paid += paid;

            records.push({
              id: sl.id,
              member_id: mid,
              member_name: memberById.get(mid)?.name || 'Staff',
              title: `Salary (${sl.month_year || 'Monthly'})`,
              date: dStr,
              payment_date: paid > 0 ? dStr : '',
              agreed_amount: agreed,
              paid_amount: paid,
              balance_amount: 0,
              source: 'salary_slip',
            });
          }

          for (const s of salaries) {
            const mid = resolveMid(s.member_id, s.member_name);
            if (!mid) continue;
            const normMonth = normalizeSalaryMonthKey(s.month_year, s.paid_date);
            if (seenSalIds.has(s.id) || (normMonth && seenSalMonths.has(`${mid}_${normMonth}`))) continue;
            seenSalIds.add(s.id);
            if (normMonth) seenSalMonths.add(`${mid}_${normMonth}`);

            const agreed = Number(s.net_payable ?? s.base_salary ?? s.paid_amount) || 0;
            const paid = Number(s.paid_amount ?? (s.payment_status === 'PAID' ? agreed : 0)) || 0;
            const bal = Math.max(0, agreed - paid);
            const dStr = String(s.paid_date || (normMonth ? `${normMonth}-01` : s.created_at) || '').split('T')[0];

            summaryMap[mid].total_agreed += agreed;
            summaryMap[mid].total_paid += paid;
            summaryMap[mid].total_balance += bal;

            records.push({
              id: s.id,
              member_id: mid,
              member_name: memberById.get(mid)?.name || s.member_name || 'Staff',
              title: `Salary (${s.month_year || 'Monthly'})`,
              date: dStr,
              payment_date: paid > 0 ? dStr : '',
              agreed_amount: agreed,
              paid_amount: paid,
              balance_amount: bal,
              source: 'salary',
            });
          }

          // ── STREAM 3 & 4: POST-PRODUCTION DELIVERABLES & NON-SHOOT ALBUM ORDERS (ZERO DOUBLE-COUNTING) ──
          // Collect deduplicated deliverables & album orders per (memberId + deliverableId + roleStream)
          const delivBucket = new Map<string, {
            id: string;
            mid: string;
            title: string;
            date: string;
            agreed: number;
            paid: number;
            source: string;
          }>();

          const upsertDelivEntry = (
            key: string,
            entry: { id: string; mid: string; title: string; date: string; agreed: number; paid: number; source: string }
          ) => {
            const prev = delivBucket.get(key);
            if (!prev) {
              delivBucket.set(key, entry);
            } else {
              prev.agreed = Math.max(prev.agreed, entry.agreed);
              prev.paid = Math.max(prev.paid, entry.paid);
              if (!prev.date && entry.date) prev.date = entry.date;
            }
          };

          for (const pp of ppList) {
            const delivs = Array.isArray(pp.deliverables) ? pp.deliverables : [];
            for (const d of delivs) {
              const mid = resolveMid(d.assigned_member_id || d.editor_id || d.partner_id, d.assigned_to || d.editor_name || d.partner_name);
              if (!mid) continue;
              const agreed = Number(d.agreed_amount || d.cost || 0);
              const paid = Number(d.paid_amount || 0);
              const dId = String(d.id || `${pp.id}_${d.title || 'deliv'}`);
              const isAlbum = /album|book|print|sheet/i.test(`${d.category || ''} ${d.title || ''}`);
              const stream = isAlbum ? 'album_design' : 'post_prod';
              const dStr = String(d.paid_date || d.due_date || pp.created_at || '').split('T')[0];

              upsertDelivEntry(`${mid}::${dId}::${stream}`, {
                id: dId,
                mid,
                title: `${d.client_name || 'Post-Prod'} — ${d.title || 'Deliverable'}`,
                date: dStr,
                agreed,
                paid,
                source: 'post_production',
              });
            }
          }

          for (const d of ppDelivRows) {
            const isAlbum = /album|book|print|sheet/i.test(`${d.category || ''} ${d.title || ''}`);
            const desMid = resolveMid(d.assigned_member_id, d.assigned_to);
            if (desMid) {
              const stream = isAlbum ? 'album_design' : 'post_prod';
              upsertDelivEntry(`${desMid}::${d.id}::${stream}`, {
                id: d.id,
                mid: desMid,
                title: d.title || 'Deliverable',
                date: String(d.due_date || d.created_at || '').split('T')[0],
                agreed: Number(d.agreed_amount) || 0,
                paid: Number(d.paid_amount) || 0,
                source: isAlbum ? 'partner_order' : 'post_production',
              });
            }
            if (isAlbum && (d.printer_id || d.printer_name)) {
              const prtMid = resolveMid(d.printer_id, d.printer_name);
              if (prtMid) {
                upsertDelivEntry(`${prtMid}::${d.id}::album_printing`, {
                  id: `print_${d.id}`,
                  mid: prtMid,
                  title: `${d.title || 'Wedding Album'} (Printing)`,
                  date: String(d.due_date || d.created_at || '').split('T')[0],
                  agreed: Number(d.printing_agreed_amount) || 0,
                  paid: Number(d.printing_paid_amount) || 0,
                  source: 'partner_order',
                });
              }
            }
          }

          for (const po of partnerOrders) {
            const rawCat = String(po.category || '').toLowerCase().trim();
            const rawId = String(po.id || '');
            // Strictly ignore shoot_* sync rows!
            if (rawCat === 'shoot' || rawId.startsWith('shoot_')) continue;

            const mid = resolveMid(po.partner_id, po.partner_name);
            if (!mid) continue;

            const agreed = Number(po.total_amount) || 0;
            const paid = Number(po.paid_amount) || 0;
            const stream = rawCat === 'album_printing'
              ? 'album_printing'
              : (rawCat === 'album_design' || (!rawCat && /album|book|print|sheet/i.test(String(po.album_type || ''))))
              ? 'album_design'
              : 'post_prod';
            const dKey = po.deliverable_id ? `${mid}::${po.deliverable_id}::${stream}` : `${mid}::${rawId}::${stream}`;
            const dStr = String(po.order_date || po.due_date || po.created_at || '').split('T')[0];

            upsertDelivEntry(dKey, {
              id: rawId,
              mid,
              title: `${po.client_name || 'Project'} — ${po.album_type || 'Order'}`,
              date: dStr,
              agreed,
              paid,
              source: stream === 'post_prod' ? 'post_production' : 'partner_order',
            });
          }

          for (const entry of delivBucket.values()) {
            const bal = Math.max(0, entry.agreed - entry.paid);
            summaryMap[entry.mid].total_agreed += entry.agreed;
            summaryMap[entry.mid].total_paid += entry.paid;
            summaryMap[entry.mid].total_balance += bal;
            summaryMap[entry.mid].active_events_count += 1;
            if (bal <= 0 && entry.agreed > 0) summaryMap[entry.mid].paid_events_count += 1;
            else if (bal > 0) summaryMap[entry.mid].pending_events_count += 1;

            if (entry.agreed > 0 || entry.paid > 0) {
              records.push({
                id: entry.id,
                member_id: entry.mid,
                member_name: memberById.get(entry.mid)?.name || 'Partner',
                title: entry.title,
                date: entry.date,
                payment_date: entry.paid > 0 ? entry.date : '',
                agreed_amount: entry.agreed,
                paid_amount: entry.paid,
                balance_amount: bal,
                source: entry.source,
              });
            }
          }
        }

        // Strict invariant: Balance = max(0, Agreed - Paid)
        for (const s of Object.values(summaryMap)) {
          s.total_balance = Math.max(0, Number(s.total_agreed || 0) - Number(s.total_paid || 0));
        }

        const teamSec = (finSettingsRes.data?.custom_data as any)?.team_security || {};
        const hiddenMemberIds: string[] = Array.isArray(teamSec.hidden_member_ids) ? teamSec.hidden_member_ids : [];
        const hasPin = Boolean(teamSec.pin_hash);

        return {
          success: true,
          workspace_id: effectiveWsId,
          members: combinedMembers,
          summaryMap,
          records,
          hiddenMemberIds,
          hasPin,
        };
      },
      { freshMs: 15_000, staleMs: 180_000, bypass }
    );

    return NextResponse.json(payload, {
      headers: {
        'X-Cache': cacheStatus,
        'Cache-Control': 'private, max-age=15, stale-while-revalidate=120',
      },
    });
  } catch (err: any) {
    console.error('[API /api/workspace/team/overview GET] Error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load team overview' }, { status: 500 });
  }
}
