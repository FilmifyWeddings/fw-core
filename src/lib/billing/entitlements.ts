export type FeatureKey =
  | 'leads'
  | 'quotations_builder'
  | 'bookings'
  | 'team'
  | 'post_production'
  | 'storage'
  | 'tasks'
  | 'finance'
  | 'settings'
  | 'clients_directory'
  | 'ai_quotations'
  | 'video_review'
  | 'smart_attendance'
  | 'integrations_hub'
  | 'gallery';

export type RequiredPlanLabel = 'Pro' | 'Studio' | 'Gallery';

export interface SubscriptionSnapshot {
  planId: string;
  planName: string;
  billingCycle: string;
  durationMonths: number;
  status: 'trialing' | 'active' | 'expired' | 'suspended';
  expiresAt: string | null;
  daysRemaining: number;
  isExpired: boolean;
  isExpiringSoon: boolean;
  isBlocked: boolean;
  customOverrides: Record<string, any>;
}

export const PLAN_DISPLAY_NAMES: Record<string, string> = {
  trial: '14-Day Free Trial',
  solo: 'Solo Photographer',
  starter: 'Solo Photographer',
  pro: 'Studio Pro',
  studio: 'Advanced Studio',
  business: 'Advanced Studio',
  enterprise: 'Advanced Studio',
  vip: 'Lifetime VIP',
  gallery_starter: 'Gallery Starter',
  gallery_50: 'Gallery 50',
  gallery_100: 'Gallery 100',
  gallery_250: 'Gallery 250',
};

export const PLAN_PRICES_INR: Record<string, { monthly: number; yearly: number; sixMonths?: number; storageGB: number; teamSeats: number; eventsPerMonth: number; aiScans: number }> = {
  trial: { monthly: 0, yearly: 0, storageGB: 10, teamSeats: 2, eventsPerMonth: 2, aiScans: 500 },
  solo: { monthly: 299, yearly: 2990, storageGB: 30, teamSeats: 5, eventsPerMonth: 10, aiScans: 1500 },
  starter: { monthly: 299, yearly: 2990, storageGB: 30, teamSeats: 5, eventsPerMonth: 10, aiScans: 1500 },
  pro: { monthly: 699, yearly: 6990, storageGB: 150, teamSeats: 15, eventsPerMonth: 50, aiScans: 10000 },
  studio: { monthly: 1499, yearly: 14990, storageGB: 500, teamSeats: 9999, eventsPerMonth: 999, aiScans: 50000 },
  business: { monthly: 1499, yearly: 14990, storageGB: 500, teamSeats: 9999, eventsPerMonth: 999, aiScans: 50000 },
  enterprise: { monthly: 1499, yearly: 14990, storageGB: 500, teamSeats: 9999, eventsPerMonth: 999, aiScans: 50000 },
  vip: { monthly: 0, yearly: 0, storageGB: 1000, teamSeats: 999, eventsPerMonth: 999, aiScans: 99999 },
  gallery_starter: { monthly: 0, yearly: 0, sixMonths: 0, storageGB: 5, teamSeats: 1, eventsPerMonth: 5, aiScans: 500 },
  gallery_50: { monthly: 500, yearly: 4200, sixMonths: 2520, storageGB: 50, teamSeats: 2, eventsPerMonth: 50, aiScans: 5000 },
  gallery_100: { monthly: 1000, yearly: 9000, sixMonths: 5400, storageGB: 120, teamSeats: 5, eventsPerMonth: 100, aiScans: 15000 },
  gallery_250: { monthly: 1800, yearly: 18000, sixMonths: 10800, storageGB: 300, teamSeats: 10, eventsPerMonth: 250, aiScans: 50000 },
};

const SOLO_LOCKED = new Set<FeatureKey>([
  'clients_directory',
  'ai_quotations',
  'video_review',
  'smart_attendance',
  'integrations_hub',
  'gallery',
]);

const PRO_LOCKED = new Set<FeatureKey>([
  'smart_attendance',
  'integrations_hub',
]);

const GALLERY_ONLY_CRM_LOCKED = new Set<FeatureKey>([
  'leads',
  'quotations_builder',
  'bookings',
  'team',
  'post_production',
  'tasks',
  'finance',
  'clients_directory',
  'ai_quotations',
  'video_review',
  'smart_attendance',
  'integrations_hub',
]);

export function normalizePlanId(raw?: string | null): string {
  const clean = String(raw || 'trial').trim().toLowerCase();
  if (!clean) return 'trial';
  if (clean === 'starter') return 'solo';
  if (clean === 'business' || clean === 'enterprise') return 'studio';
  if (clean === 'solo photographer') return 'solo';
  if (clean === 'studio pro') return 'pro';
  if (clean === 'advanced studio') return 'studio';
  if (clean === 'lifetime vip') return 'vip';
  return clean;
}

export function getDefaultFeatureFlagsForPlan(planId: string): Record<string, boolean> {
  const norm = normalizePlanId(planId);
  if (norm === 'studio' || norm === 'vip' || norm === 'trial') {
    return {
      ai_face_search: true,
      video_review: true,
      team_payroll: true,
      whatsapp_automation: true,
      white_label: true,
      client_portal: true,
    };
  }
  if (norm === 'pro') {
    return {
      ai_face_search: true,
      video_review: true,
      team_payroll: true,
      whatsapp_automation: false,
      white_label: false,
      client_portal: true,
    };
  }
  if (norm.startsWith('gallery_')) {
    return {
      ai_face_search: true,
      video_review: false,
      team_payroll: false,
      whatsapp_automation: false,
      white_label: norm === 'gallery_100' || norm === 'gallery_250',
      client_portal: true,
    };
  }
  // solo / fallback
  return {
    ai_face_search: false,
    video_review: false,
    team_payroll: true,
    whatsapp_automation: false,
    white_label: false,
    client_portal: false,
  };
}

export function billingCycleToMonths(cycle?: string | null): number {
  const c = String(cycle || '').toLowerCase().trim();
  if (c === 'yearly' || c === 'annual' || c === '12months') return 12;
  if (c === '6months' || c === 'half_yearly') return 6;
  if (c === 'quarterly' || c === '3months') return 3;
  if (c === 'monthly' || c === '1month') return 1;
  return 1;
}

export function resolveSubscriptionSnapshot(profile: any, fallbackCreatedAt?: string | null): SubscriptionSnapshot {
  const rawPlan = profile?.subscription_plan || profile?.subscription_tier || 'trial';
  const planId = normalizePlanId(rawPlan);
  const planName = PLAN_DISPLAY_NAMES[planId] || String(rawPlan).toUpperCase();
  const billingCycle = String(profile?.billing_cycle || (planId === 'trial' ? 'trial_14d' : 'monthly')).toLowerCase();
  const isBlocked = Boolean(profile?.is_platform_blocked);

  let expiresAt: string | null = profile?.subscription_expires_at || null;
  if (!expiresAt && planId === 'trial') {
    const createdStr = profile?.created_at || fallbackCreatedAt;
    if (createdStr && !isNaN(new Date(createdStr).getTime())) {
      expiresAt = new Date(new Date(createdStr).getTime() + 14 * 86400000).toISOString();
    } else {
      expiresAt = new Date(Date.now() + 14 * 86400000).toISOString();
    }
  }

  const now = Date.now();
  const expiryMs = expiresAt ? new Date(expiresAt).getTime() : NaN;
  // If a valid future expiry date is set (e.g. Admin manual override / renewal) and account is not blocked, honor it over stale status text
  const isExpired = isBlocked
    ? true
    : !isNaN(expiryMs)
    ? expiryMs < now
    : String(profile?.subscription_status || '').toLowerCase() === 'expired' && planId !== 'vip';

  const daysRemaining = !isNaN(expiryMs)
    ? Math.max(0, Math.ceil((expiryMs - now) / 86400000))
    : 9999;

  const isExpiringSoon = !isExpired && daysRemaining <= 3;

  const status: SubscriptionSnapshot['status'] = isBlocked
    ? 'suspended'
    : isExpired
    ? 'expired'
    : planId === 'trial'
    ? 'trialing'
    : 'active';

  return {
    planId,
    planName,
    billingCycle,
    durationMonths: billingCycleToMonths(billingCycle),
    status,
    expiresAt,
    daysRemaining,
    isExpired,
    isExpiringSoon,
    isBlocked,
    customOverrides: profile?.custom_overrides || {},
  };
}

export function getRequiredPlanForFeature(feature: FeatureKey): RequiredPlanLabel {
  if (feature === 'smart_attendance' || feature === 'integrations_hub') return 'Studio';
  if (feature === 'gallery') return 'Gallery';
  if (feature === 'clients_directory' || feature === 'ai_quotations' || feature === 'video_review') return 'Pro';
  return 'Pro';
}

export function isFeatureUnlocked(
  snapshot: Pick<SubscriptionSnapshot, 'planId' | 'isExpired' | 'isBlocked' | 'customOverrides'>,
  feature: FeatureKey
): boolean {
  if (snapshot.isBlocked || snapshot.isExpired) return false;
  const planId = normalizePlanId(snapshot.planId);
  const ov = snapshot.customOverrides?.features || {};

  // Always allow core settings & support unless expired
  if (feature === 'settings' || feature === 'storage') return true;

  // Check explicit Admin feature overrides first where mapped
  if (feature === 'video_review' && typeof ov.video_review === 'boolean') return ov.video_review;
  if (feature === 'clients_directory' && typeof ov.client_portal === 'boolean') return ov.client_portal;
  if (feature === 'integrations_hub' && typeof ov.whatsapp_automation === 'boolean') {
    if (ov.whatsapp_automation) return true;
  }

  if (planId === 'trial' || planId === 'vip' || planId === 'studio') return true;
  if (planId === 'pro') return !PRO_LOCKED.has(feature);
  if (planId === 'solo') return !SOLO_LOCKED.has(feature);
  if (planId.startsWith('gallery_')) {
    if (feature === 'gallery') return true;
    return !GALLERY_ONLY_CRM_LOCKED.has(feature);
  }
  // Custom plan tiers (e.g. custom_8035) default to Pro-level CRM access unless restricted
  return !PRO_LOCKED.has(feature);
}

export function getFeatureForPathname(pathname: string): { feature: FeatureKey; name: string; requiredPlan: RequiredPlanLabel } | null {
  const p = (pathname || '').toLowerCase();
  if (p.startsWith('/workspace/clients')) return { feature: 'clients_directory', name: 'Clients Directory & Insights', requiredPlan: 'Pro' };
  if (p.startsWith('/ai-quotations') || p.startsWith('/ai-quotation-studio')) return { feature: 'ai_quotations', name: 'Create Quotation with AI', requiredPlan: 'Pro' };
  if (p.startsWith('/workspace/video-review') || p.startsWith('/workspace/review')) return { feature: 'video_review', name: 'Video & Photo Review', requiredPlan: 'Pro' };
  if (p.startsWith('/workspace/attendance')) return { feature: 'smart_attendance', name: 'Smart Attendance (GPS)', requiredPlan: 'Studio' };
  if (p.startsWith('/workspace/integrations') || p.startsWith('/dashboard/integrations')) return { feature: 'integrations_hub', name: 'Integrations Hub (Meta, WhatsApp & Google)', requiredPlan: 'Studio' };
  if (p.startsWith('/workspace/gallery')) return { feature: 'gallery', name: 'Client Galleries', requiredPlan: 'Gallery' };
  if (p.startsWith('/workspace/finance')) return { feature: 'finance', name: 'Finance & Payments', requiredPlan: 'Pro' };
  if (p.startsWith('/workspace/team')) return { feature: 'team', name: 'Team & Partners', requiredPlan: 'Pro' };
  if (p.startsWith('/workspace/post-production')) return { feature: 'post_production', name: 'Post-Production', requiredPlan: 'Pro' };
  if (p.startsWith('/workspace/bookings') || p.startsWith('/team-manager')) return { feature: 'bookings', name: 'Bookings & Events', requiredPlan: 'Pro' };
  if (p.startsWith('/leads') || p.startsWith('/workspace/leads')) return { feature: 'leads', name: 'Leads & CRM', requiredPlan: 'Pro' };
  if (p.startsWith('/quotations') || p.startsWith('/workspace/quotations')) return { feature: 'quotations_builder', name: 'Quotations Builder', requiredPlan: 'Pro' };
  if (p.startsWith('/workspace/tasks')) return { feature: 'tasks', name: 'Tasks & Notes', requiredPlan: 'Pro' };
  return null;
}
