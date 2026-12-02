-- ============================================================================
-- Race the Lab Awards: Nurro's two chat lines (Ames 2026-12-02: "and then have
-- him make a special chat lines: 1 jumps to the Race the Lab page / the second
-- jumps to science fair").
--
-- At 10:01 am Eastern on Wednesday Dec 2 (15:01 UTC), just after the awards
-- ceremony opens in every game, Nurro runs the awards in chat (Ames: "he
-- should have a few chat lines"): the opening, the score, a line per podium
-- tier, then two lines that end with their button's words, which the game
-- shows as buttons (ChatPanel.vue, nurroGo): "Race the Lab" opens the race
-- card, "Visit the Science Fair" opens the Science Fair. Counted when it
-- posts. Posted once: the job takes itself off the schedule. Each player's
-- "earned the Race the Lab award" line comes from the Achievement job at 10.
--
-- Run in the Supabase SQL editor. Safe to re-run (it never posts twice).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ew_race_awards_chat()
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  done INTEGER;
  racers INTEGER;
  lines TEXT[] := ARRAY[]::TEXT[];
  tier RECORD;
  k INTEGER := 0;
  medal TEXT;
  title TEXT;
BEGIN
  -- once only, even if the job or this file runs again
  IF EXISTS (SELECT 1 FROM public.chat_messages WHERE name = 'Nurro' AND rank = 'bot' AND text LIKE '🏁 The Race the Lab Awards%') THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'pyr-race-awards-chat';
    RETURN 0;
  END IF;
  SELECT count(*), count(DISTINCT assigned_to) INTO done, racers
  FROM public.proofreading_tasks
  WHERE quest_category = 'Race the Lab' AND dataset = 'stroeh_mouse_retina' AND status = 'completed';
  lines := array_append(lines, '🏁 The Race the Lab Awards are on! The proofreading manager is back from vacation, and the results are in.'::TEXT);
  lines := array_append(lines, (CASE WHEN done >= 18 THEN 'Pyr players completed all 18 Mystery Cells before the lab got back. Pyr beat the lab!'
                          ELSE 'Pyr players completed ' || done || ' of the 18 Mystery Cells before the lab got back. Citizen science wins!' END)::TEXT);
  -- the podium: most cells first, ties together
  FOR tier IN
    SELECT c.cells, string_agg(c.who, ', ' ORDER BY lower(c.who)) AS names, count(*) AS n
    FROM (SELECT COALESCE(NULLIF(u.username, ''), NULLIF(u.display_name, ''), 'A player') AS who, count(*) AS cells
          FROM public.proofreading_tasks t JOIN public.users u ON u.id = t.assigned_to
          WHERE t.quest_category = 'Race the Lab' AND t.dataset = 'stroeh_mouse_retina' AND t.status = 'completed'
          GROUP BY 1) c
    GROUP BY c.cells ORDER BY c.cells DESC
  LOOP
    k := k + 1;
    medal := CASE k WHEN 1 THEN '🥇' WHEN 2 THEN '🥈' ELSE '🥉' END;
    title := CASE WHEN k = 1 THEN (CASE WHEN tier.n > 1 THEN 'Top Racers' ELSE 'Top Racer' END) WHEN k = 2 THEN 'Speed Racers' ELSE 'Racers' END;
    -- "a, b and c"
    lines := array_append(lines, (medal || ' ' || title || ': ' || regexp_replace(tier.names, ', ([^,]*)$', ' and \1') || ', '
      || tier.cells || CASE WHEN tier.cells = 1 THEN ' cell' ELSE ' cells' END || CASE WHEN tier.n > 1 THEN ' each!' ELSE '!' END)::TEXT);
  END LOOP;
  lines := array_append(lines, ('Every racer earns the Race the Lab Achievement. Congrats to all ' || racers || ' of you, and thank you for racing! ➜ Race the Lab')::TEXT);
  lines := array_append(lines, 'Every Mystery Cell is on show in the Science Fair, labeled with who did it. Come take a look! ➜ Visit the Science Fair'::TEXT);
  -- in this order, a second apart
  FOR k IN 1 .. array_length(lines, 1) LOOP
    INSERT INTO public.chat_messages (name, rank, text, created_at) VALUES ('Nurro', 'bot', lines[k], now() + make_interval(secs => k));
  END LOOP;
  PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'pyr-race-awards-chat';
  RETURN array_length(lines, 1);
END;
$$;
REVOKE ALL ON FUNCTION public.ew_race_awards_chat() FROM PUBLIC, anon, authenticated;

-- Once, at 10:01 am Eastern on Wednesday Dec 2 (15:01 UTC; pg_cron runs in UTC).
SELECT cron.unschedule('pyr-race-awards-chat') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'pyr-race-awards-chat');
SELECT cron.schedule('pyr-race-awards-chat', '1 15 2 12 *', $$ SELECT public.ew_race_awards_chat(); $$);
