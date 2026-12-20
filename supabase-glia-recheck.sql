-- Glia Quest recheck (Ames 2026-12-20: "Add the recheck"): who said One or
-- Fused for a glia tagged Yes before that was asked. Null: said in Stage 1.
-- NOT APPLIED until Ames says deploy. Additive.
ALTER TABLE public.ew_lost_fragments ADD COLUMN IF NOT EXISTS glia_fused_by uuid;
