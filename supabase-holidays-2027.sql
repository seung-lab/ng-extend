-- ============================================================================
-- Thanksgiving 2027: the "Harvest Heart of Thanks" Achievement (art from
-- Ames 2026-11-30, static/images/champions/thanksgiving-2027.png).
--
-- The same as Thanksgiving 2026 (supabase-holidays-2026.sql): every player
-- who opens Pyr on Thanksgiving, Thursday November 25 2027, by their own
-- calendar day, or who edits or chats that day in Eastern time, gets it once,
-- with the Achievement popup and the "earned" line in chat. A job checks every
-- 15 minutes from Nov 25 to Nov 27 2027 and does nothing on any other day, so
-- it is safe to run this file early. The art must be on eyewire-ii-community
-- first (it loads from raw.githubusercontent).
--
-- Run in the Supabase SQL editor. Safe to re-run.
-- ============================================================================

-- ── Thanksgiving 2027: Harvest Heart of Thanks ──────────────────────────────
CREATE OR REPLACE FUNCTION public.ew_give_thanksgiving_2027(p_dry BOOLEAN DEFAULT false)
RETURNS TABLE (user_id UUID, display_name TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE
  day  CONSTANT DATE := DATE '2027-11-25';
  art  CONSTANT TEXT := 'https://raw.githubusercontent.com/seung-lab/ng-extend/eyewire-ii-community/static/images/champions/thanksgiving-2027.png';
  nm   CONSTANT TEXT := 'Harvest Heart of Thanks';
  bid  INTEGER;
  r    RECORD;
BEGIN
  -- Only from Thanksgiving to the end of Nov 27, Eastern time.
  IF (now() AT TIME ZONE 'America/New_York')::date NOT BETWEEN day AND day + 2 AND NOT p_dry THEN
    RETURN;
  END IF;

  IF NOT p_dry THEN
    INSERT INTO public.special_badges (slug, name, description, image_url, thumbnail_url)
    VALUES ('thanksgiving-2027', nm,
            'Pyr is Thankful for YOU! Citizen science wouldn''t be possible without you :)', art, art)
    ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description,
      image_url = EXCLUDED.image_url, thumbnail_url = EXCLUDED.thumbnail_url
    RETURNING id INTO bid;
  ELSE
    SELECT id INTO bid FROM public.special_badges WHERE slug = 'thanksgiving-2027';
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
    VALUES (bid, r.uid, NULL, 'Played Pyr on Thanksgiving 2027')
    ON CONFLICT (badge_id, user_id) DO NOTHING;
    INSERT INTO public.notifications (title, body, image_url, thumbnail_url, target_type, target_id, send_at, post_to_chat)
    -- The Achievement card shows the quoted name and the words after "award!" (Ames 2026-11-24).
    VALUES ('New Achievement: ' || nm,
            'You earned the "' || nm || '" award! Pyr is Thankful for YOU! Citizen science wouldn''t be possible without you :)',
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
REVOKE ALL ON FUNCTION public.ew_give_thanksgiving_2027(BOOLEAN) FROM PUBLIC, anon, authenticated;

-- Every 15 minutes on Nov 25, 26 and 27 (UTC days; the function itself keeps
-- to Thanksgiving through Nov 27 Eastern). Needs pg_cron, which Pyr already uses.
SELECT cron.unschedule('pyr-thanksgiving-2027') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'pyr-thanksgiving-2027');
SELECT cron.schedule('pyr-thanksgiving-2027', '*/15 * 25-28 11 *', $$ SELECT public.ew_give_thanksgiving_2027(); $$);

-- Check what the job would do right now (gives nothing):
-- SELECT * FROM public.ew_give_thanksgiving_2027(true);
