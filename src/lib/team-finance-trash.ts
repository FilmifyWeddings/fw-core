import { supabase } from '@/lib/supabase';

export type TeamFinanceTrashItemType =
  | 'booking'
  | 'post_production'
  | 'payroll'
  | 'album_design'
  | 'album_printing';

export interface TeamFinanceTrashItem {
  id: string;
  workspace_id: string;
  member_id: string;
  item_type: TeamFinanceTrashItemType;
  item_id: string;
  title: string;
  subtitle?: string | null;
  event_date?: string | null;
  amount: number;
  paid_amount: number;
  due_amount: number;
  snapshot?: Record<string, any> | null;
  trashed_at: string;
  trashed_by?: string | null;
}

export function makeTrashKey(itemType: TeamFinanceTrashItemType, itemId: string): string {
  return `${itemType}:${String(itemId || '')}`;
}

export function getAlbumOrderTrashType(order: { category?: string | null }): TeamFinanceTrashItemType {
  const cat = String(order?.category || '').toLowerCase();
  if (cat.includes('print') || cat.includes('lab') || cat.includes('bind')) {
    return 'album_printing';
  }
  return 'album_design';
}

export function isTableMissingError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('team_finance_trash');
}

export async function fetchMemberTrashItems(
  workspaceId: string,
  memberId: string
): Promise<TeamFinanceTrashItem[]> {
  if (!workspaceId || !memberId) return [];
  try {
    const { data, error } = await supabase
      .from('team_finance_trash')
      .select('*')
      .eq('workspace_id', workspaceId)
      .eq('member_id', memberId)
      .order('trashed_at', { ascending: false });

    if (error) {
      if (!isTableMissingError(error)) {
        console.warn('[team-finance-trash] fetch error:', error.message);
      }
      return [];
    }
    return (data || []) as TeamFinanceTrashItem[];
  } catch (err) {
    console.warn('[team-finance-trash] fetch exception:', err);
    return [];
  }
}

export async function moveItemToTrash(payload: {
  workspace_id: string;
  member_id: string;
  item_type: TeamFinanceTrashItemType;
  item_id: string;
  title: string;
  subtitle?: string;
  event_date?: string;
  amount: number;
  paid_amount: number;
  due_amount: number;
  snapshot?: Record<string, any>;
  trashed_by?: string;
}): Promise<{ ok: boolean; item?: TeamFinanceTrashItem; missingTable?: boolean; error?: string }> {
  try {
    const row = {
      workspace_id: payload.workspace_id,
      member_id: payload.member_id,
      item_type: payload.item_type,
      item_id: String(payload.item_id),
      title: payload.title || 'Untitled',
      subtitle: payload.subtitle || '',
      event_date: payload.event_date || '',
      amount: Number(payload.amount) || 0,
      paid_amount: Number(payload.paid_amount) || 0,
      due_amount: Number(payload.due_amount) || 0,
      snapshot: payload.snapshot || {},
      trashed_at: new Date().toISOString(),
      trashed_by: payload.trashed_by || null,
    };

    const { data, error } = await supabase
      .from('team_finance_trash')
      .upsert(row, { onConflict: 'workspace_id,item_type,item_id' })
      .select()
      .single();

    if (error) {
      if (isTableMissingError(error)) {
        return {
          ok: false,
          missingTable: true,
          error: 'Supabase mein team_finance_trash table nahi mila. Pehle diya hua SQL run karein.',
        };
      }
      return { ok: false, error: error.message };
    }

    return { ok: true, item: data as TeamFinanceTrashItem };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to move item to trash' };
  }
}

export async function restoreItemFromTrash(
  trashRowId: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from('team_finance_trash')
      .delete()
      .eq('id', trashRowId);

    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to restore item' };
  }
}

export async function permanentlyDeleteTrashItem(
  item: TeamFinanceTrashItem
): Promise<{ ok: boolean; error?: string }> {
  try {
    // Best-effort remove backing SQL rows so permanently deleted items never reappear
    if (item.item_type === 'payroll' && item.item_id) {
      await Promise.allSettled([
        supabase.from('team_salary_records').delete().eq('id', item.item_id),
        supabase.from('team_salaries').delete().eq('id', item.item_id),
      ]);
    } else if ((item.item_type === 'album_design' || item.item_type === 'album_printing') && item.item_id) {
      await supabase.from('partner_album_orders').delete().eq('id', item.item_id);
    } else if (item.item_type === 'post_production' && item.item_id) {
      await supabase.from('post_production_deliverables').delete().eq('id', item.item_id);
    } else if (item.item_type === 'booking' && item.item_id) {
      await supabase.from('event_payouts').delete().eq('id', item.item_id);
    }

    const { error } = await supabase
      .from('team_finance_trash')
      .delete()
      .eq('id', item.id);

    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to permanently delete item' };
  }
}
