/**
 * In-process per-lead async mutex to serialize concurrent Booking / Finance Sync
 * operations for the same leadId (e.g. PATCH /api/leads/[id] + POST /api/leads/[id]/book
 * firing within milliseconds of each other). Prevents duplicate `workspace_clients` rows
 * such as "Alim & Nafisa (2)" and duplicate `client_finance_records`.
 */
const activeLeadLocks = new Map<string, Promise<void>>();

export async function withLeadBookingLock<T>(
  leadId: string | null | undefined,
  fn: () => Promise<T>
): Promise<T> {
  const key = String(leadId || '').trim();
  if (!key) return fn();

  const previous = activeLeadLocks.get(key) || Promise.resolve();
  let releaseCurrent!: () => void;
  const currentGate = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });

  const chained = previous.then(() => currentGate);
  activeLeadLocks.set(key, chained);

  await previous.catch(() => {});
  try {
    return await fn();
  } finally {
    releaseCurrent();
    if (activeLeadLocks.get(key) === chained) {
      activeLeadLocks.delete(key);
    }
  }
}

/**
 * Pure helper: deduplicates active `workspace_clients` rows that share the exact same
 * `lead_id` (e.g. race-condition duplicates like "Alim & Nafisa" + "Alim & Nafisa (2)").
 * Preserves all distinct clients (including clients with `lead_id === null` or trashed rows).
 */
export function deduplicateWorkspaceClientsByLead<T extends Record<string, any>>(clients: T[]): T[] {
  if (!Array.isArray(clients) || clients.length <= 1) return clients || [];

  const isTrashed = (c: any) =>
    c?.is_deleted === true ||
    Boolean(c?.deleted_at) ||
    String(c?.status || '').toLowerCase() === 'trash';

  const hasDupSuffix = (name?: string | null) => /\(\d+\)\s*$/.test(String(name || '').trim());

  const bestByLead = new Map<string, T>();
  const nonLeadOrTrashed: T[] = [];

  for (const c of clients) {
    const lid = String(c?.lead_id || '').trim();
    if (!lid || isTrashed(c)) {
      nonLeadOrTrashed.push(c);
      continue;
    }

    const prev = bestByLead.get(lid);
    if (!prev) {
      bestByLead.set(lid, c);
      continue;
    }

    // Scoring priority:
    // 1. Prefer canonical name WITHOUT " (2)" disambiguation suffix
    // 2. Prefer higher paid_amount / total_package_amount
    // 3. Prefer earliest created_at (original booking)
    const prevSuffix = hasDupSuffix(prev.name);
    const currSuffix = hasDupSuffix(c.name);
    if (prevSuffix !== currSuffix) {
      if (!currSuffix) bestByLead.set(lid, c);
      continue;
    }

    const prevScore = (Number(prev.paid_amount) || 0) * 10 + (Number(prev.total_package_amount) || 0);
    const currScore = (Number(c.paid_amount) || 0) * 10 + (Number(c.total_package_amount) || 0);
    if (currScore !== prevScore) {
      if (currScore > prevScore) bestByLead.set(lid, c);
      continue;
    }

    const prevTs = prev.created_at ? new Date(prev.created_at).getTime() : Number.MAX_SAFE_INTEGER;
    const currTs = c.created_at ? new Date(c.created_at).getTime() : Number.MAX_SAFE_INTEGER;
    if (currTs < prevTs) {
      bestByLead.set(lid, c);
    }
  }

  const keptIds = new Set<string>([
    ...Array.from(bestByLead.values()).map((c) => String(c.id)),
    ...nonLeadOrTrashed.map((c) => String(c.id)),
  ]);

  return clients.filter((c) => keptIds.has(String(c.id)));
}
