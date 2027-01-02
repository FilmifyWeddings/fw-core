import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { verifyMetaAuth } from '@/lib/meta-auth';
import { DEFAULT_GALLERY_SHARE_TEMPLATES } from '@/lib/gallery/shareMessageTemplates';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const reqWsId = searchParams.get('workspace_id') || undefined;
    const auth = await verifyMetaAuth(req, reqWsId);
    if (!auth.authorized) return auth.errorResponse!;

    const workspaceId = (auth.workspaceId && auth.workspaceId !== 'all') ? auth.workspaceId : auth.userId;
    if (!workspaceId || workspaceId === 'all') {
      return NextResponse.json({ success: true, templates: { ...DEFAULT_GALLERY_SHARE_TEMPLATES } });
    }

    const { data, error } = await supabaseAdmin
      .from('gallery_share_templates')
      .select('guest_template, full_template, selection_template, updated_at')
      .eq('workspace_id', workspaceId)
      .maybeSingle();

    if (error) {
      return NextResponse.json({
        success: true,
        templates: { ...DEFAULT_GALLERY_SHARE_TEMPLATES },
        missingTable: error.code === '42P01' || error.code === 'PGRST205',
      });
    }

    return NextResponse.json({
      success: true,
      templates: {
        guest: data?.guest_template?.trim() ? data.guest_template : DEFAULT_GALLERY_SHARE_TEMPLATES.guest,
        full: data?.full_template?.trim() ? data.full_template : DEFAULT_GALLERY_SHARE_TEMPLATES.full,
        selection: data?.selection_template?.trim() ? data.selection_template : DEFAULT_GALLERY_SHARE_TEMPLATES.selection,
      },
      updated_at: data?.updated_at || null,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load templates' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const reqWsId = body.workspace_id || undefined;
    const auth = await verifyMetaAuth(req, reqWsId);
    if (!auth.authorized) return auth.errorResponse!;

    const workspaceId = (auth.workspaceId && auth.workspaceId !== 'all') ? auth.workspaceId : auth.userId;
    if (!workspaceId || workspaceId === 'all') {
      return NextResponse.json({ success: false, error: 'workspace_id required' }, { status: 400 });
    }

    const templates = body.templates || body;
    const row = {
      workspace_id: workspaceId,
      guest_template: typeof templates.guest === 'string' ? templates.guest.slice(0, 4000) : DEFAULT_GALLERY_SHARE_TEMPLATES.guest,
      full_template: typeof templates.full === 'string' ? templates.full.slice(0, 4000) : DEFAULT_GALLERY_SHARE_TEMPLATES.full,
      selection_template: typeof templates.selection === 'string' ? templates.selection.slice(0, 4000) : DEFAULT_GALLERY_SHARE_TEMPLATES.selection,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabaseAdmin
      .from('gallery_share_templates')
      .upsert(row, { onConflict: 'workspace_id' });

    if (error) {
      const missingTable = error.code === '42P01' || error.code === 'PGRST205';
      return NextResponse.json(
        {
          success: false,
          missingTable,
          error: missingTable
            ? 'Supabase mein gallery_share_templates table nahi mila. Pehle diya hua SQL run karein.'
            : error.message,
        },
        { status: missingTable ? 200 : 500 }
      );
    }

    return NextResponse.json({
      success: true,
      templates: {
        guest: row.guest_template,
        full: row.full_template,
        selection: row.selection_template,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to save templates' }, { status: 500 });
  }
}
