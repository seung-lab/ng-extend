-- Rogue Nuclei (Ames 2026-12-18): a Lost Fragments group of the lab's 100
-- INL nuclei with no cell attached (functions/rogue-nuclei.json). The list
-- lives in the game; only the answers need room here.
-- NOT APPLIED. Apply with the ewSecureWrite + ewLostFragmentsSheet deploy, on
-- Ames's "deploy". Additive: no row changes, old code ignores the columns.

ALTER TABLE public.ew_lost_fragments
  ADD COLUMN IF NOT EXISTS rogue_nucleus text CHECK (rogue_nucleus IN ('real','none')),
  ADD COLUMN IF NOT EXISTS rogue_type text,
  ADD COLUMN IF NOT EXISTS rogue_type_other text,
  ADD COLUMN IF NOT EXISTS rogue_look text CHECK (rogue_look IN ('normal','abnormal'));

-- The group_key check must list every group a Complete can carry (a missing
-- 'bk' made every B/K Complete a 400, 2026-12-09).
ALTER TABLE public.ew_lost_fragments DROP CONSTRAINT IF EXISTS ew_lost_fragments_group_key_check;
ALTER TABLE public.ew_lost_fragments ADD CONSTRAINT ew_lost_fragments_group_key_check
  CHECK (group_key = ANY (ARRAY['large','smaller','glia','soma','stashed','easy','medium','hard','bk','bk2','bk3','rogue']));
