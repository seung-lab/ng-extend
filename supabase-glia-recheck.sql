-- Glia Quest recheck (Ames 2026-12-20: "Add the recheck"): who said One or
-- Fused for a glia tagged Yes before that was asked. Null: said in Stage 1.
-- APPLIED 2026-12-20 (migration glia_recheck). Additive.
ALTER TABLE public.ew_lost_fragments ADD COLUMN IF NOT EXISTS glia_fused_by uuid;
