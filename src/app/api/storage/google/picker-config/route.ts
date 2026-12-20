import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { getGoogleDriveCredentials } from '@/lib/google-credentials';
import { getGoogleApiKey, resolveDriveAccessToken } from '@/lib/gallery/googleDriveGallery';

export const dynamic = 'force-dynamic';

/**
 * GET /api/storage/google/picker-config?account_id=...
 * Returns the minimal configuration needed to open Google Picker API with the non-sensitive `drive.file` scope.
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const accountId = searchParams.get('account_id');

    if (!accountId) {
      return NextResponse.json(
        { success: false, error: 'account_id is required' },
        { status: 400 }
      );
    }

    const apiKey = getGoogleApiKey();
    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,
          error: 'GOOGLE_DRIVE_API_KEY is not configured on the server.',
        },
        { status: 500 }
      );
    }

    const { clientId } = getGoogleDriveCredentials();
    const appIdMatch = clientId?.match(/^(\d+)-/);
    const appId = appIdMatch?.[1] || '';

    const accessToken = await resolveDriveAccessToken(accountId, false);
    if (!accessToken) {
      return NextResponse.json(
        {
          success: false,
          error: 'Google Drive session expired. Please reconnect your Google Drive account.',
        },
        { status: 401 }
      );
    }

    const { data: acctRow } = await supabaseAdmin
      .from('storage_drive_accounts')
      .select('account_email')
      .eq('id', accountId)
      .maybeSingle();

    return NextResponse.json({
      success: true,
      apiKey,
      appId,
      accessToken,
      accountEmail: acctRow?.account_email || '',
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to initialize Google Picker' },
      { status: 500 }
    );
  }
}
