-- Glia Quest Stage 2: split fused glia (Ames 2026-12-20: "Split fused glia").
-- APPLIED 2026-12-20 (migration muller_glia_stage2; the No answers after the functions deploy). Additive: nothing a live page reads changes.
--   outcome  'split'   a player cut it apart and Check agreed (a completed cell)
--            'single'  a player said it is one glia after all
--            'before'  it was already apart when somebody opened it (nobody's split)
--   points   the places Check read, one in each glia
ALTER TABLE public.muller_glia_splits ADD COLUMN IF NOT EXISTS outcome text NOT NULL DEFAULT 'split'
  CHECK (outcome = ANY (ARRAY['split','single','before']));
ALTER TABLE public.muller_glia_splits ADD COLUMN IF NOT EXISTS points text[];
-- Who is working on a fused segment, so two players never cut the same one.
CREATE TABLE IF NOT EXISTS public.muller_glia_holds (
  pair_segment text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  held_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.muller_glia_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.muller_glia_holds FROM anon, authenticated;

-- A No in Stage 1 is a Quest too (Ames 2026-12-01), but the first version saved
-- only the Yes answers as votes. The No answers sent before the fix:
INSERT INTO public.muller_glia_cells (sheet_index, segment_id, soma_coords, stage, guess)
SELECT 'LF-' || f.fragment_id, f.root_id, array_to_string(f.pt, ','), 1, 'Glia Quest: not a glia'
FROM public.ew_lost_fragments f
WHERE f.group_key = 'gliadec' AND f.kind = 'not_glia'
  AND NOT EXISTS (SELECT 1 FROM public.muller_glia_cells c WHERE c.segment_id = f.root_id AND c.stage = 1)
ON CONFLICT (sheet_index) DO NOTHING;
INSERT INTO public.muller_glia_answers (cell_id, user_id, answer, answered_at)
SELECT DISTINCT ON (f.user_id, f.fragment_id) c.id, f.user_id, 'no', f.submitted_at
FROM public.ew_lost_fragments f JOIN public.muller_glia_cells c ON c.segment_id = f.root_id AND c.stage = 1
WHERE f.group_key = 'gliadec' AND f.kind = 'not_glia'
ORDER BY f.user_id, f.fragment_id, c.id
ON CONFLICT (cell_id, user_id) DO NOTHING;
