-- Team & Partners Unified Soft-Delete Trash Table
-- Supports: Bookings, Post-Production, Payroll, Album Design, Album Printing
-- Run this SQL once in Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.team_finance_trash (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id TEXT NOT NULL,
  member_id TEXT NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('booking', 'post_production', 'payroll', 'album_design', 'album_printing')),
  item_id TEXT NOT NULL,
  title TEXT,
  subtitle TEXT,
  event_date TEXT,
  amount NUMERIC DEFAULT 0,
  paid_amount NUMERIC DEFAULT 0,
  due_amount NUMERIC DEFAULT 0,
  snapshot JSONB DEFAULT '{}'::jsonb,
  trashed_at TIMESTAMPTZ DEFAULT now(),
  trashed_by TEXT,
  UNIQUE (workspace_id, item_type, item_id)
);

CREATE INDEX IF NOT EXISTS idx_team_finance_trash_ws_member
  ON public.team_finance_trash (workspace_id, member_id);

ALTER TABLE public.team_finance_trash ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow workspace access on team_finance_trash" ON public.team_finance_trash;
CREATE POLICY "Allow workspace access on team_finance_trash"
  ON public.team_finance_trash
  FOR ALL
  USING (true)
  WITH CHECK (true);
