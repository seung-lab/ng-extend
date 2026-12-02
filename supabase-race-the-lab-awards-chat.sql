-- ============================================================================
-- Race the Lab Awards: Nurro's two chat lines (Ames 2026-12-02: "and then have
-- him make a special chat lines: 1 jumps to the Race the Lab page / the second
-- jumps to science fair").
--
-- At 10:01 am Eastern on Wednesday Dec 2 (15:01 UTC), just after the awards
-- ceremony opens in every game, Nurro says two lines in chat. Each ends with
-- its button's words, which the game shows as a button (ChatPanel.vue,
-- nurroGo): "Race the Lab" opens the race card, "Visit the Science Fair"
-- opens the Science Fair. The count is taken when it posts. Posted once: the
-- job takes itself off the schedule.
--
-- Run in the Supabase SQL editor. Safe to re-run (it never posts twice).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ew_race_awards_chat()
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  done INTEGER;
  racers INTEGER;
  first_line TEXT;
BEGIN
  SELECT count(*), count(DISTINCT assigned_to) INTO done, racers
  FROM public.proofreading_tasks
  WHERE quest_category = 'Race the Lab' AND dataset = 'stroeh_mouse_retina' AND status = 'completed';
  first_line := 'The Race the Lab results are in! '
    || CASE WHEN done >= 18 THEN 'Pyr players completed all 18 Mystery Cells'
            ELSE 'Pyr players completed ' || done || ' of the 18 Mystery Cells' END
    || ' before the lab got back. Congrats to all ' || racers || ' racers! ➜ Race the Lab';
  -- once only, even if the job or this file runs again
  IF NOT EXISTS (SELECT 1 FROM public.chat_messages
                 WHERE name = 'Nurro' AND rank = 'bot' AND text LIKE 'The Race the Lab results are in!%') THEN
    INSERT INTO public.chat_messages (name, rank, text) VALUES ('Nurro', 'bot', first_line);
    -- a second later, so the two come in this order
    INSERT INTO public.chat_messages (name, rank, text, created_at)
    VALUES ('Nurro', 'bot', 'Every Mystery Cell is on show in the Science Fair, labeled with who did it. Come take a look! ➜ Visit the Science Fair', now() + interval '1 second');
  END IF;
  PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'pyr-race-awards-chat';
  RETURN done;
END;
$$;
REVOKE ALL ON FUNCTION public.ew_race_awards_chat() FROM PUBLIC, anon, authenticated;

-- Once, at 10:01 am Eastern on Wednesday Dec 2 (15:01 UTC; pg_cron runs in UTC).
SELECT cron.unschedule('pyr-race-awards-chat') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'pyr-race-awards-chat');
SELECT cron.schedule('pyr-race-awards-chat', '1 15 2 12 *', $$ SELECT public.ew_race_awards_chat(); $$);
