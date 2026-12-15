-- Quests leaderboard: Week is this week, Monday to Sunday on US Eastern time,
-- like Weekly Champions, not the last 7 days (Krzysztof Kruk, report 774;
-- Ames 2026-12-15: "week should be a consistent week not rolling 7 days").
-- Only the week column changes; today and all time count as before.
-- Safe to run more than once.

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
         -- Monday of this week (date_trunc weeks start on Monday) to today.
         (coalesce(sum(w.w) FILTER (WHERE w.d >= date_trunc('week', t.today)::date AND w.d <= t.today), 0))::int,
         sum(w.w)::int
  FROM w, t WHERE w.k <> '' GROUP BY w.k;
$function$;

REVOKE ALL ON FUNCTION public.ew_quest_board(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ew_quest_board(text) TO anon, authenticated, service_role;

-- Check: this week's Quests, highest first.
SELECT name, today, week, alltime FROM public.ew_quest_board('all') ORDER BY week DESC LIMIT 10;
