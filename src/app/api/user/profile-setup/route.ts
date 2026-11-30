import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { resolveRequestUser } from '@/lib/auth/admin-guard';
import { resolveSubscriptionSnapshot } from '@/lib/billing/entitlements';

export const runtime = 'nodejs';

/**
 * GET /api/user/profile-setup
 * Returns full profile details for the authenticated user.
 */
export async function GET(req: NextRequest) {
  try {
    const { userId, userEmail } = await resolveRequestUser(req);
    const targetUserId = userId;

    if (!targetUserId || targetUserId === 'demo_user') {
      return NextResponse.json({ error: 'Unauthorized: Session required' }, { status: 401 });
    }

    // 1-3. Fetch Profile, Workspace & Auth User metadata in parallel (Zero Waterfall)
    const [profileRes, wsRes, userRecRes] = await Promise.all([
      supabaseAdmin
        .from('profiles')
        .select('id, full_name, workspace_name, studio_subtitle, phone, phone_verified, address, avatar_url, logo_url, instagram_handle, youtube_handle, facebook_handle, platform_role, auth_provider, subscription_plan, subscription_status, subscription_expires_at, billing_cycle, custom_overrides, is_platform_blocked, created_at, leads_table_preferences')
        .eq('id', targetUserId)
        .maybeSingle(),
      supabaseAdmin
        .from('workspaces')
        .select('name, logo_url')
        .or(`id.eq.${targetUserId},owner_id.eq.${targetUserId}`)
        .maybeSingle(),
      supabaseAdmin.auth.admin.getUserById(targetUserId).catch(() => ({ data: null }))
    ]);

    const profile = profileRes.data as any;
    const wsData = wsRes.data as any;
    const userRec = (userRecRes as any)?.data;
    let userMeta: Record<string, any> = {};
    let email = userEmail;
    let authCreatedAt: string | null = null;
    if (userRec?.user) {
      userMeta = userRec.user.user_metadata || {};
      email = userRec.user.email || email;
      authCreatedAt = userRec.user.created_at || null;
    }
    const subSnap = resolveSubscriptionSnapshot(profile, authCreatedAt);

    const effectiveStudioName = wsData?.name || profile?.workspace_name || userMeta.workspace_name || 'My Studio';
    const effectiveStudioSubtitle = profile?.studio_subtitle || profile?.leads_table_preferences?.studio_subtitle || userMeta.studio_subtitle || '';

    return NextResponse.json({
      success: true,
      profile: {
        id: targetUserId,
        fullName: profile?.full_name || userMeta.full_name || userMeta.name || '',
        studioName: effectiveStudioName,
        studioSubtitle: effectiveStudioSubtitle,
        email: email || '',
        phone: profile?.phone || userMeta.phone || '',
        address: profile?.address || userMeta.address || '',
        avatarUrl: profile?.avatar_url || userMeta.avatar_url || '',
        logoUrl: profile?.logo_url || wsData?.logo_url || userMeta.logo_url || '',
        instagram: profile?.instagram_handle || userMeta.instagram_handle || '',
        youtube: profile?.youtube_handle || userMeta.youtube_handle || '',
        facebook: profile?.facebook_handle || userMeta.facebook_handle || '',
        isOnboarded: !!userMeta.is_onboarded,
        phoneVerified: !!(profile?.phone_verified || userMeta.phone_verified),
        platformRole: profile?.platform_role || userMeta.role || userMeta.platform_role || 'owner',
        authProvider: profile?.auth_provider || userMeta.auth_provider || '',
        subscriptionPlan: subSnap.planId,
        subscriptionPlanName: subSnap.planName,
        subscriptionStatus: subSnap.status,
        subscriptionExpiresAt: subSnap.expiresAt,
        billingCycle: subSnap.billingCycle,
        durationMonths: subSnap.durationMonths,
        daysRemaining: subSnap.daysRemaining,
        isExpired: subSnap.isExpired,
        isExpiringSoon: subSnap.isExpiringSoon,
        isBlocked: subSnap.isBlocked,
        customOverrides: subSnap.customOverrides,
        createdAt: profile?.created_at || authCreatedAt,
      },
    });
  } catch (err: any) {
    console.error('[Get Profile Error]:', err);
    return NextResponse.json({ error: err.message || 'Failed to fetch profile' }, { status: 500 });
  }
}

/**
 * POST /api/user/profile-setup
 * Saves or updates complete Studio Profile details in Supabase (profiles, workspaces, and auth.users).
 */
export async function POST(req: NextRequest) {
  try {
    const { userId } = await resolveRequestUser(req);
    const body = await req.json().catch(() => ({}));

    const {
      avatarUrl,
      logoUrl,
      studioName,
      studioSubtitle,
      instagram,
      youtube,
      facebook,
      address,
      fullName,
      phone,
    } = body;

    const targetUserId = userId && userId !== 'demo_user' ? userId : null;

    if (!targetUserId) {
      return NextResponse.json({ error: 'Unauthorized: User authentication required' }, { status: 401 });
    }

    const cleanStudioName = (studioName || '').trim();
    const cleanStudioSubtitle = studioSubtitle !== undefined ? (studioSubtitle || '').trim() : undefined;
    const cleanInstagram = (instagram || '').trim();
    const cleanYoutube = (youtube || '').trim();
    const cleanFacebook = (facebook || '').trim();
    const cleanAddress = (address || '').trim();
    const cleanFullName = (fullName || '').trim();
    const cleanPhone = (phone || '').trim();

    // 1. Update public.profiles table
    const profilePayload: Record<string, any> = {
      id: targetUserId,
      updated_at: new Date().toISOString(),
    };

    if (cleanStudioName) profilePayload.workspace_name = cleanStudioName;
    if (cleanStudioSubtitle !== undefined) {
      profilePayload.studio_subtitle = cleanStudioSubtitle;
      try {
        const { data: currProf } = await supabaseAdmin.from('profiles').select('leads_table_preferences').eq('id', targetUserId).maybeSingle();
        profilePayload.leads_table_preferences = {
          ...(currProf?.leads_table_preferences || {}),
          studio_subtitle: cleanStudioSubtitle,
        };
      } catch (_) {}
    }
    if (cleanFullName) profilePayload.full_name = cleanFullName;
    if (cleanPhone) profilePayload.phone = cleanPhone;
    if (avatarUrl !== undefined) profilePayload.avatar_url = avatarUrl;
    if (logoUrl !== undefined) profilePayload.logo_url = logoUrl;
    if (cleanInstagram !== undefined) profilePayload.instagram_handle = cleanInstagram;
    if (cleanYoutube !== undefined) profilePayload.youtube_handle = cleanYoutube;
    if (cleanFacebook !== undefined) profilePayload.facebook_handle = cleanFacebook;
    if (cleanAddress !== undefined) profilePayload.address = cleanAddress;

    try {
      await supabaseAdmin.from('profiles').upsert(profilePayload, { onConflict: 'id' });
    } catch (profileErr) {
      console.warn('[Profile Upsert Warning]:', profileErr);
    }

    // 2. Update or Upsert in public.workspaces table
    if (cleanStudioName) {
      try {
        const { data: existingWs } = await supabaseAdmin
          .from('workspaces')
          .select('id')
          .or(`id.eq.${targetUserId},owner_id.eq.${targetUserId}`)
          .maybeSingle();

        if (existingWs?.id) {
          await supabaseAdmin
            .from('workspaces')
            .update({
              name: cleanStudioName,
              ...(cleanStudioSubtitle !== undefined ? { studio_subtitle: cleanStudioSubtitle } : {}),
              logo_url: logoUrl || null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', existingWs.id);
        } else {
          await supabaseAdmin
            .from('workspaces')
            .insert([{
              id: targetUserId,
              owner_id: targetUserId,
              name: cleanStudioName,
              ...(cleanStudioSubtitle !== undefined ? { studio_subtitle: cleanStudioSubtitle } : {}),
              logo_url: logoUrl || null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            }]);
        }
      } catch (wsErr) {
        console.warn('[Workspaces Table Update Warning]:', wsErr);
      }
    }

    // 3. Update Supabase Auth User Metadata
    try {
      const userMeta: Record<string, any> = {};
      if (cleanStudioName) userMeta.workspace_name = cleanStudioName;
      if (cleanStudioSubtitle !== undefined) userMeta.studio_subtitle = cleanStudioSubtitle;
      if (cleanFullName) userMeta.full_name = cleanFullName;
      if (cleanPhone) userMeta.phone = cleanPhone;
      if (avatarUrl !== undefined) userMeta.avatar_url = avatarUrl;
      if (logoUrl !== undefined) userMeta.logo_url = logoUrl;
      if (cleanInstagram !== undefined) userMeta.instagram_handle = cleanInstagram;
      if (cleanYoutube !== undefined) userMeta.youtube_handle = cleanYoutube;
      if (cleanFacebook !== undefined) userMeta.facebook_handle = cleanFacebook;
      if (cleanAddress !== undefined) userMeta.address = cleanAddress;
      userMeta.is_onboarded = true;

      await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
        user_metadata: userMeta,
      });
    } catch (authMetaErr) {
      console.warn('[Auth Metadata Update Warning]:', authMetaErr);
    }

    return NextResponse.json({
      success: true,
      message: 'Studio profile saved successfully!',
      profile: {
        userId: targetUserId,
        studioName: cleanStudioName,
        studioSubtitle: cleanStudioSubtitle || '',
        fullName: cleanFullName,
        phone: cleanPhone,
        avatarUrl,
        logoUrl,
        instagram: cleanInstagram,
        youtube: cleanYoutube,
        facebook: cleanFacebook,
        address: cleanAddress,
      },
    });
  } catch (err: any) {
    console.error('[Profile Setup Error]:', err);
    return NextResponse.json(
      { error: err.message || 'Failed to save profile' },
      { status: 500 }
    );
  }
}
