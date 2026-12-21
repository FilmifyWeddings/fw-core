-- Instagram-style Login Activity & Device Session Tracking
CREATE TABLE IF NOT EXISTS public.user_login_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  workspace_id uuid,
  device_id text NOT NULL,
  device_name text NOT NULL DEFAULT 'Unknown Device',
  device_type text NOT NULL DEFAULT 'desktop',
  browser text,
  os text,
  ip_address text,
  location text,
  user_agent text,
  is_revoked boolean NOT NULL DEFAULT false,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_active_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_login_sessions_user_device
  ON public.user_login_sessions (user_id, device_id);

CREATE INDEX IF NOT EXISTS idx_user_login_sessions_user_active
  ON public.user_login_sessions (user_id, last_active_at DESC);

ALTER TABLE public.user_login_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own login sessions" ON public.user_login_sessions;
CREATE POLICY "Users can view own login sessions"
  ON public.user_login_sessions
  FOR SELECT
  USING (auth.uid() = user_id);
