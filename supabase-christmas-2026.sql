-- Christmas 2026 Achievement (Ames 2026-12-20: "the achievement for players who
-- do a cell on Christmas eve or day ... award it on Christmas").
-- Everyone who completes a cell on December 24 or 25 (Eastern time) gets it.
-- It is given from midnight Eastern as Christmas Day begins, then every 15
-- minutes, so a cell completed on Christmas Day earns it within 15 minutes.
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
  msg  CONSTANT TEXT := 'You completed a cell on Christmas Eve or Christmas Day. Merry Christmas from the Pyr Team at Princeton!';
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
    WHERE EXISTS (SELECT 1 FROM public.ew_cell_completions c
                  WHERE c.user_id = u.id
                    AND c.done_at >= ((day - 1)::timestamp AT TIME ZONE 'America/New_York')
                    AND c.done_at <  ((day + 1)::timestamp AT TIME ZONE 'America/New_York'))
      AND NOT EXISTS (SELECT 1 FROM public.special_badge_awards a
                      WHERE a.badge_id = bid AND a.user_id = u.id)
    ORDER BY u.created_at
  LOOP
    user_id := r.uid; display_name := r.dname;
    RETURN NEXT;
    CONTINUE WHEN p_dry;
    INSERT INTO public.special_badge_awards (badge_id, user_id, awarded_by, reason)
    VALUES (bid, r.uid, NULL, 'Completed a cell on Christmas Eve or Christmas Day 2026')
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
