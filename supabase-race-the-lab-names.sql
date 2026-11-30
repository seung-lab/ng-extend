-- Race the Lab (Ames 2026-11-30): the nickname a player gave a Race the Lab
-- cell they completed, for the card to show under it on everyone's screen
-- ("Every cell you complete can be named by you"). Only completed Race the
-- Lab cells, and only the completer's own nickname for that cell; every other
-- nickname stays private. Safe to run twice.
CREATE OR REPLACE FUNCTION public.race_the_lab_names()
RETURNS TABLE (task_id integer, nickname text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.id, n.nickname
  FROM public.proofreading_tasks t
  JOIN LATERAL (
    SELECT c.nickname FROM public.ew_cell_nicknames c
    WHERE c.user_id = t.assigned_to
      AND c.nickname IS NOT NULL AND c.nickname <> ''
      AND (c.seg_id IN (t.segment_id, t.final_segment_id)
           OR t.segment_id = ANY (c.ids) OR t.final_segment_id = ANY (c.ids))
    ORDER BY c.updated_at DESC
    LIMIT 1
  ) n ON true
  WHERE t.quest_category = 'Race the Lab' AND t.status = 'completed';
$$;
REVOKE ALL ON FUNCTION public.race_the_lab_names() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.race_the_lab_names() TO anon, authenticated;
