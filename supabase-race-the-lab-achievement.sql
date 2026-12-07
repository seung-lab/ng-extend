-- ============================================================================
-- Race the Lab: the secret "Race the Lab" Achievement (art from Ames
-- 2026-11-30, static/images/champions/race-the-lab.png).
--
-- Given when the race ends (Ames 2026-11-30: "the achievements go out when
-- it ends"): at 10 am Eastern on Wednesday Dec 2 2026 a one-time job gives it
-- to every player who completed a Race the Lab cell, with the Achievement
-- popup and the "earned" line in chat, then takes itself off the schedule.
-- The Princeton Tracers start at 10, so their cells do not count. The art
-- must be on eyewire-ii-community first (it loads from raw.githubusercontent).
--
-- Run in the Supabase SQL editor. Safe to re-run.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ew_give_race_the_lab(p_dry BOOLEAN DEFAULT false)
RETURNS TABLE (user_id UUID, display_name TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE
  ends CONSTANT TIMESTAMPTZ := TIMESTAMPTZ '2026-12-02 15:00:00+00';   -- 10 am Eastern
  art  CONSTANT TEXT := 'https://raw.githubusercontent.com/seung-lab/ng-extend/eyewire-ii-community/static/images/champions/race-the-lab.png';
  nm   CONSTANT TEXT := 'Race the Lab';
  dsc  CONSTANT TEXT := 'You completed a Mystery Cell before the Princeton Tracers got to it. You beat the lab!';
  bid  INTEGER;
  r    RECORD;
BEGIN
  -- Not before the race ends (the dry run still shows who would get it).
  IF now() < ends AND NOT p_dry THEN
    RETURN;
  END IF;
  IF NOT p_dry THEN
    INSERT INTO public.special_badges (slug, name, description, image_url, thumbnail_url)
    VALUES ('race-the-lab-2026', nm, dsc, art, art)
    ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description,
      image_url = EXCLUDED.image_url, thumbnail_url = EXCLUDED.thumbnail_url
    RETURNING id INTO bid;
  ELSE
    SELECT id INTO bid FROM public.special_badges WHERE slug = 'race-the-lab-2026';
  END IF;
  FOR r IN
    SELECT u.id AS uid, u.display_name AS dname
    FROM public.users u
    WHERE u.id IN (SELECT t.assigned_to FROM public.proofreading_tasks t
                   WHERE t.quest_category = 'Race the Lab' AND t.dataset = 'stroeh_mouse_retina'
                     AND t.status = 'completed' AND t.assigned_to IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM public.special_badge_awards a
                      WHERE a.badge_id = bid AND a.user_id = u.id)
    ORDER BY u.created_at
  LOOP
    user_id := r.uid; display_name := r.dname;
    RETURN NEXT;
    CONTINUE WHEN p_dry;
    INSERT INTO public.special_badge_awards (badge_id, user_id, awarded_by, reason)
    VALUES (bid, r.uid, NULL, 'Completed a Race the Lab cell')
    ON CONFLICT (badge_id, user_id) DO NOTHING;
    INSERT INTO public.notifications (title, body, image_url, thumbnail_url, target_type, target_id, send_at, post_to_chat)
    -- The Achievement card shows the quoted name and the words after "award!".
    VALUES ('New Achievement: ' || nm,
            'You earned the "' || nm || '" award! ' || dsc,
            art, art, 'user', r.uid::TEXT, now(), false);
    -- The "earned" line in chat, once per player.
    INSERT INTO public.chat_messages (user_id, name, rank, text, dataset)
    SELECT u.id, COALESCE(NULLIF(u.username, ''), NULLIF(u.display_name, ''), 'Player'),
           'achievement', 'earned the ' || nm || ' award', 'achievement:special:' || bid
    FROM public.users u
    WHERE u.id = r.uid
      AND NOT EXISTS (SELECT 1 FROM public.chat_messages c
                      WHERE c.user_id = r.uid AND c.dataset = 'achievement:special:' || bid);
  END LOOP;
  -- Given once: the job takes itself off the schedule.
  IF NOT p_dry THEN
    PERFORM cron.unschedule(j.jobid) FROM cron.job j WHERE j.jobname = 'pyr-race-the-lab';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.ew_give_race_the_lab(BOOLEAN) FROM PUBLIC, anon, authenticated;

-- Once, at 10:00 am Eastern on Wednesday Dec 2 (15:00 UTC; pg_cron runs in
-- UTC). Needs pg_cron, which Pyr already uses.
SELECT cron.unschedule('pyr-race-the-lab') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'pyr-race-the-lab');
SELECT cron.schedule('pyr-race-the-lab', '0 15 2 12 *', $$ SELECT public.ew_give_race_the_lab(); $$);

-- Who would get it right now (gives nothing):
-- SELECT * FROM public.ew_give_race_the_lab(true);
