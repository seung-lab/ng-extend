-- ============================================================================
-- Spring Festival 2027: the "Year of the Goat" Achievement (toknow's idea;
-- Ames 2026-12-08: "red envelope with a greeting and a Year of the Goat
-- Achievement"). DRAFT: not run anywhere yet.
--
-- The same as Thanksgiving (supabase-holidays-2027.sql): every player who
-- opens Pyr on Lunar New Year's Day, Saturday February 6 2027, by their own
-- calendar day, or who edits or chats that day in Eastern time, gets it once,
-- with the Achievement popup and the "earned" line in chat. A job checks every
-- 15 minutes from Feb 6 to Feb 8 2027 and does nothing on any other day.
--
-- Before it is run: the art must exist and be on eyewire-ii-community
-- (static/images/champions/year-of-the-goat-2027.png, still to come from
-- Ames), and this file must be tested in the local Postgres.
-- ============================================================================

-- ── Lunar New Year 2027: Year of the Goat ──────────────────────────────
CREATE OR REPLACE FUNCTION public.ew_give_goat_2027(p_dry BOOLEAN DEFAULT false)
RETURNS TABLE (user_id UUID, display_name TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE
  day  CONSTANT DATE := DATE '2027-02-06';
  art  CONSTANT TEXT := 'https://raw.githubusercontent.com/seung-lab/ng-extend/eyewire-ii-community/static/images/champions/year-of-the-goat-2027.png';
  nm   CONSTANT TEXT := 'Year of the Goat';
  bid  INTEGER;
  r    RECORD;
BEGIN
  -- Only from New Year's Day to the end of Feb 8, Eastern time.
  IF (now() AT TIME ZONE 'America/New_York')::date NOT BETWEEN day AND day + 2 AND NOT p_dry THEN
    RETURN;
  END IF;

  IF NOT p_dry THEN
    INSERT INTO public.special_badges (slug, name, description, image_url, thumbnail_url)
    VALUES ('year-of-the-goat-2027', nm,
            'Happy New Year from Pyr! Wishing you good fortune in the Year of the Goat.', art, art)
    ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description,
      image_url = EXCLUDED.image_url, thumbnail_url = EXCLUDED.thumbnail_url
    RETURNING id INTO bid;
  ELSE
    SELECT id INTO bid FROM public.special_badges WHERE slug = 'year-of-the-goat-2027';
  END IF;

  FOR r IN
    SELECT u.id AS uid, u.display_name AS dname
    FROM public.users u
    WHERE (u.last_edit_date = day                                  -- opened Pyr that day (their own calendar)
           OR u.id IN (                                             -- or any sign of being in the game that day, Eastern time
             SELECT s.uid FROM (
               SELECT e.user_id AS uid, e."timestamp" AS t FROM public.edit_log e WHERE e.success IS NOT FALSE
               UNION ALL SELECT c.user_id, c.last_seen_at FROM public.chat_presence c
               UNION ALL SELECT c.user_id, c.joined_at FROM public.chat_presence c
               UNION ALL SELECT v.user_id, v.updated_at FROM public.user_views v          -- saves the view while playing
               UNION ALL SELECT st.user_id, st.updated_at FROM public.user_settings st
               UNION ALL SELECT ev.user_id, ev.at FROM public.pyr_live_events ev
               UNION ALL SELECT m.user_id, m.created_at FROM public.chat_messages m
               UNION ALL SELECT nr.user_id, coalesce(nr.read_at, nr.dismissed_at) FROM public.notification_reads nr
               UNION ALL SELECT tt.user_id, tt.last_at FROM public.team_time_days tt
             ) s
             WHERE s.t >= (day::timestamp AT TIME ZONE 'America/New_York')
               AND s.t <  ((day + 1)::timestamp AT TIME ZONE 'America/New_York')))
      AND NOT EXISTS (SELECT 1 FROM public.special_badge_awards a
                      WHERE a.badge_id = bid AND a.user_id = u.id)
    ORDER BY u.created_at
  LOOP
    user_id := r.uid; display_name := r.dname;
    RETURN NEXT;
    CONTINUE WHEN p_dry;
    INSERT INTO public.special_badge_awards (badge_id, user_id, awarded_by, reason)
    VALUES (bid, r.uid, NULL, 'Played Pyr on Lunar New Year''s Day 2027')
    ON CONFLICT (badge_id, user_id) DO NOTHING;
    INSERT INTO public.notifications (title, body, image_url, thumbnail_url, target_type, target_id, send_at, post_to_chat)
    -- The Achievement card shows the quoted name and the words after "award!" (Ames 2026-11-24).
    VALUES ('New Achievement: ' || nm,
            'You earned the "' || nm || '" award! Happy New Year from Pyr! Wishing you good fortune in the Year of the Goat.',
            art, art, 'user', r.uid::TEXT, now(), false);
    -- The "earned" line in chat, like an award an admin gives (report 641,
    -- 2026-11-26). Once per player, the same row chat.achievement writes.
    INSERT INTO public.chat_messages (user_id, name, rank, text, dataset)
    SELECT u.id, COALESCE(NULLIF(u.username, ''), NULLIF(u.display_name, ''), 'Player'),
           'achievement', 'earned the ' || nm || ' award', 'achievement:special:' || bid
    FROM public.users u
    WHERE u.id = r.uid
      AND NOT EXISTS (SELECT 1 FROM public.chat_messages c
                      WHERE c.user_id = r.uid AND c.dataset = 'achievement:special:' || bid);
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.ew_give_goat_2027(BOOLEAN) FROM PUBLIC, anon, authenticated;

-- Every 15 minutes on Feb 6 to 9 (UTC days; the function itself keeps
-- to New Years Day through Feb 8 Eastern). Needs pg_cron, which Pyr already uses.
SELECT cron.unschedule('pyr-goat-2027') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'pyr-goat-2027');
SELECT cron.schedule('pyr-goat-2027', '*/15 * 6-9 2 *', $$ SELECT public.ew_give_goat_2027(); $$);

-- Check what the job would do right now (gives nothing):
-- SELECT * FROM public.ew_give_goat_2027(true);
