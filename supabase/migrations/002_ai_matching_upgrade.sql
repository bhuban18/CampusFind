-- ============================================================================
-- CampusFind — AI Visual Analysis & Safeguarded Match Ranking Upgrade
-- Apply this migration in Supabase SQL Editor after 001_campusfind_schema.sql
-- ============================================================================

ALTER TABLE public.lost_items
  ADD COLUMN IF NOT EXISTS visual_analysis jsonb;

ALTER TABLE public.found_items
  ADD COLUMN IF NOT EXISTS visual_analysis jsonb;

ALTER TABLE public.ai_potential_matches
  ADD COLUMN IF NOT EXISTS confidence_band text NOT NULL DEFAULT 'possible';

ALTER TABLE public.ai_potential_matches
  ADD COLUMN IF NOT EXISTS visual_comparison jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ai_potential_matches_confidence_band_chk'
  ) THEN
    ALTER TABLE public.ai_potential_matches
      ADD CONSTRAINT ai_potential_matches_confidence_band_chk
      CHECK (confidence_band IN ('strong', 'possible', 'low_priority'));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_ai_matches_confidence_band
  ON public.ai_potential_matches (confidence_band, overall_score DESC);
