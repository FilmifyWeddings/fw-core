-- Per-Studio Gallery Share Message Templates (Guest Access, Full Access, Photo Selection)
-- Run this SQL once in Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.gallery_share_templates (
  workspace_id TEXT PRIMARY KEY,
  guest_template TEXT NOT NULL DEFAULT '',
  full_template TEXT NOT NULL DEFAULT '',
  selection_template TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.gallery_share_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow workspace access on gallery_share_templates" ON public.gallery_share_templates;
CREATE POLICY "Allow workspace access on gallery_share_templates"
  ON public.gallery_share_templates
  FOR ALL
  USING (true)
  WITH CHECK (true);
