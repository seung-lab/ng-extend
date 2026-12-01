-- Cilia Quest 2 on the Quests leaderboard (Ames 2026-12-01: "Yes, it should
-- count in the quest leaderboard, just like current Cilia quest").
-- The same function as supabase-holidays-2026.sql with one more sheet,
-- 'retina_cilia_v2', counted by the same rule. 'retina_cilia' and
-- 'retina_muller_glia' count exactly as before; 'all' now takes in the new one.
-- Safe to run again. Undo: run section 2 of supabase-holidays-2026.sql.
BEGIN;
CREATE OR REPLACE FUNCTION public.ew_quest_board(p_quest text)
 RETURNS TABLE(name text, today integer, week integer, alltime integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH t AS (SELECT (now() AT TIME ZONE 'America/New_York')::date AS today),
  r AS (
    SELECT lower(regexp_replace(s.annotator, '[^[:alnum:]]', '', 'g')) AS k, btrim(s.annotator) AS n,
           CASE WHEN s.quest_date ~ '^\d{1,2}/\d{1,2}/\d{4}$' THEN to_date(s.quest_date, 'MM/DD/YYYY') END AS d
    FROM public.ew_quest_sheet_rows s
    WHERE s.quest IN ('retina_cilia', 'retina_cilia_v2') AND p_quest IN (s.quest, 'all')
      AND s.annotator <> '' AND s.status ~* '^\s*(cilium annotated|no cilium|skipped)'
    UNION ALL
    SELECT lower(regexp_replace(coalesce(nullif(btrim(u.display_name), ''), u.username, ''), '[^[:alnum:]]', '', 'g')),
           coalesce(nullif(btrim(u.display_name), ''), u.username),
           (a.answered_at AT TIME ZONE 'America/New_York')::date
    FROM public.muller_glia_answers a JOIN public.users u ON u.id = a.user_id
    WHERE p_quest IN ('retina_muller_glia', 'all')
  ),
  -- Black Friday 2026 (Ames 2026-11-24), extended through Cyber Monday
  -- (Ames 2026-11-30): a quest done Nov 27 to Nov 30 counts twice.
  w AS (SELECT r.*, CASE WHEN r.d BETWEEN DATE '2026-11-27' AND DATE '2026-11-30' THEN 2 ELSE 1 END AS w FROM r)
  SELECT min(w.n),
         (coalesce(sum(w.w) FILTER (WHERE w.d = t.today), 0))::int,
         (coalesce(sum(w.w) FILTER (WHERE w.d > t.today - 7 AND w.d <= t.today), 0))::int,
         sum(w.w)::int
  FROM w, t WHERE w.k <> '' GROUP BY w.k;
$function$;
NOTIFY pgrst, 'reload schema';
COMMIT;
-- Check (read only):
-- SELECT * FROM public.ew_quest_board('retina_cilia_v2');
-- SELECT * FROM public.ew_quest_board('all') ORDER BY alltime DESC LIMIT 5;
