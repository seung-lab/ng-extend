-- Glia Quest (Ames 2026-12-18: "Glia are ready!"): the lab's 1,833 December
-- glia candidates as a Lost Fragments group, 'gliadec' (functions/lost-fragments.js
-- fragments.sortGlia). APPLIED 2026-12-20 (migration lost_fragments_glia_census).
--   kind 'not_glia': the player said it is not a glia and picked its type.
--   glia_trunks: a point in each glia's trunk, [[x, y, z], ...] (Ames: "A point in each trunk").
--   glia_type, glia_type_other: not a glia, the lab's word for its type, and Other's words.
ALTER TABLE public.ew_lost_fragments ADD COLUMN IF NOT EXISTS glia_trunks jsonb;
ALTER TABLE public.ew_lost_fragments ADD COLUMN IF NOT EXISTS glia_type text;
ALTER TABLE public.ew_lost_fragments ADD COLUMN IF NOT EXISTS glia_type_other text;
ALTER TABLE public.ew_lost_fragments DROP CONSTRAINT IF EXISTS ew_lost_fragments_kind_check;
ALTER TABLE public.ew_lost_fragments ADD CONSTRAINT ew_lost_fragments_kind_check
  CHECK (kind = ANY (ARRAY['proofread','glia','not_glia']));
ALTER TABLE public.ew_lost_fragments DROP CONSTRAINT IF EXISTS ew_lost_fragments_group_key_check;
ALTER TABLE public.ew_lost_fragments ADD CONSTRAINT ew_lost_fragments_group_key_check
  CHECK (group_key = ANY (ARRAY['large','smaller','glia','soma','stashed','easy','medium','hard','bk','bk2','bk3','rogue','gliadec']));

-- The lab's December handover (orphans_handout.csv, "moved to new task"): 138
-- orphans are the cell body next to a Rogue Nuclei nucleus ("is in AC"), so
-- proofreading that nucleus's cell covers them: out of Lost Fragments. The one
-- already answered stays, so no total ever goes down. Nobody held any on
-- 2026-12-18. The 138 IDs are in the side session notes, orphans-is-in-AC-ids.json.
-- DELETE FROM public.ew_lost_fragment_pool p
--  WHERE p.fragment_id = ANY (:ac_ids)
--    AND NOT EXISTS (SELECT 1 FROM public.ew_lost_fragments f WHERE f.fragment_id = p.fragment_id);
