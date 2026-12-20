-- Christmas 2026 Achievement (Ames 2026-12-20: "we should have a special
-- christmas achievement"). Everyone who opens Pyr on Friday, December 25
-- (Eastern time) gets it, within about 15 minutes. Works like Thanksgiving's.
--
-- Run AFTER static/images/champions/christmas-2026.png is on the live site.
-- Safe to run twice. Nobody gets it twice.
CREATE OR REPLACE FUNCTION public.ew_give_christmas_2026(p_dry boolean DEFAULT false)
 RETURNS TABLE(user_id uuid, display_name text)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
  day  CONSTANT DATE := DATE '2026-12-25';
  art  CONSTANT TEXT := 'https://raw.githubusercontent.com/seung-lab/ng-extend/eyewire-ii-community/static/images/champions/christmas-2026.png';
  nm   CONSTANT TEXT := 'Christmas 2026';
  msg  CONSTANT TEXT := 'Merry Christmas from the Pyr Team! You are the best gift citizen science could ask for.';
  bid  INTEGER;
  r    RECORD;
BEGIN
  IF (now() AT TIME ZONE 'America/New_York')::date NOT BETWEEN day AND day + 2 AND NOT p_dry THEN
    RETURN;
  END IF;

  IF NOT p_dry THEN
    INSERT INTO public.special_badges (slug, name, description, image_url, thumbnail_url)
    VALUES ('christmas-2026', nm, msg, art, art)
    ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description,
      image_url = EXCLUDED.image_url, thumbnail_url = EXCLUDED.thumbnail_url
    RETURNING id INTO bid;
  ELSE
    SELECT id INTO bid FROM public.special_badges WHERE slug = 'christmas-2026';
  END IF;

  FOR r IN
    SELECT u.id AS uid, u.display_name AS dname
    FROM public.users u
    WHERE (u.last_edit_date = day
           OR EXISTS (SELECT 1 FROM public.edit_log e
                      WHERE e.user_id = u.id AND e.success IS NOT FALSE
                        AND e."timestamp" >= (day::timestamp AT TIME ZONE 'America/New_York')
                        AND e."timestamp" <  ((day + 1)::timestamp AT TIME ZONE 'America/New_York'))
           OR EXISTS (SELECT 1 FROM public.chat_presence c
                      WHERE c.user_id = u.id
                        AND (c.last_seen_at AT TIME ZONE 'America/New_York')::date = day))
      AND NOT EXISTS (SELECT 1 FROM public.special_badge_awards a
                      WHERE a.badge_id = bid AND a.user_id = u.id)
    ORDER BY u.created_at
  LOOP
    user_id := r.uid; display_name := r.dname;
    RETURN NEXT;
    CONTINUE WHEN p_dry;
    INSERT INTO public.special_badge_awards (badge_id, user_id, awarded_by, reason)
    VALUES (bid, r.uid, NULL, 'Played Pyr on Christmas 2026')
    ON CONFLICT (badge_id, user_id) DO NOTHING;
    INSERT INTO public.notifications (title, body, image_url, thumbnail_url, target_type, target_id, send_at, post_to_chat)
    VALUES ('New Achievement: ' || nm, 'You earned the "' || nm || '" award! ' || msg,
            art, art, 'user', r.uid::TEXT, now(), false);
    INSERT INTO public.chat_messages (user_id, name, rank, text, dataset)
    SELECT u.id, COALESCE(NULLIF(u.username, ''), NULLIF(u.display_name, ''), 'Player'),
           'achievement', 'earned the ' || nm || ' award', 'achievement:special:' || bid
    FROM public.users u
    WHERE u.id = r.uid
      AND NOT EXISTS (SELECT 1 FROM public.chat_messages c
                      WHERE c.user_id = r.uid AND c.dataset = 'achievement:special:' || bid);
  END LOOP;
END;
$function$;
REVOKE ALL ON FUNCTION public.ew_give_christmas_2026(boolean) FROM PUBLIC, anon, authenticated;

-- Every 15 minutes on Dec 25 to 28 (UTC days; the function keeps to Eastern time).
SELECT cron.unschedule('pyr-christmas-2026') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'pyr-christmas-2026');
SELECT cron.schedule('pyr-christmas-2026', '*/15 * 25-28 12 *', $$ SELECT public.ew_give_christmas_2026(); $$);
