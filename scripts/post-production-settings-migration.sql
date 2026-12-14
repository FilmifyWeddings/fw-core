-- StudioCore Post-Production Settings Table (Optional Dedicated Table Migration)
-- Note: StudioCore also automatically dual-persists postProductionSettings inside
-- workspace_quotation_settings.settings JSONB so zero data is ever lost even before running this SQL.

CREATE TABLE IF NOT EXISTS public.post_production_settings (
  workspace_id TEXT PRIMARY KEY,
  categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  statuses JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS post_production_settings_workspace_id_idx
  ON public.post_production_settings (workspace_id);
