-- ============================================================================
-- Cilia Quest 1 is retired (Ames 2026-12-18: "Retire Cilia Quest 1 and give
-- this achievement to all who participated").
--
-- Gives the Cilia Pioneer Achievement (art: static/images/champions/
-- cilia-quest-1.png, from Ames) to every player who sent in a Cilia Quest 1
-- cell: a row of the Quest 1 sheet copy with their name and any status (Need
-- help and Skipped too; a cell only claimed does not count), matched to the
-- account by name the way the Quests leaderboard does it. Each gets the Achievement popup and the
-- "earned" line in chat.
--
-- The art loads from raw.githubusercontent on eyewire-ii-community, so run
-- this only after the game deploy that adds it.
--
-- Run in the Supabase SQL editor. Safe to re-run: nobody gets it twice.
-- Look first (gives nothing):  SELECT * FROM public.ew_give_cilia_quest_1(true);
-- Give it:                     SELECT * FROM public.ew_give_cilia_quest_1();
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ew_give_cilia_quest_1(p_dry BOOLEAN DEFAULT false)
RETURNS TABLE (user_id UUID, display_name TEXT, quests INTEGER)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE
  art  CONSTANT TEXT := 'https://raw.githubusercontent.com/seung-lab/ng-extend/eyewire-ii-community/static/images/champions/cilia-quest-1.png';
  nm   CONSTANT TEXT := 'Cilia Pioneer';
  dsc  CONSTANT TEXT := 'You hunted primary cilia in Cilia Quest 1. Thank you for helping the lab find them!';
  bid  INTEGER;
  r    RECORD;
BEGIN
  IF NOT p_dry THEN
    INSERT INTO public.special_badges (slug, name, description, image_url, thumbnail_url)
    VALUES ('cilia-quest-1', nm, dsc, art, art)
    ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description,
      image_url = EXCLUDED.image_url, thumbnail_url = EXCLUDED.thumbnail_url
    RETURNING id INTO bid;
  ELSE
    SELECT id INTO bid FROM public.special_badges WHERE slug = 'cilia-quest-1';
  END IF;
  FOR r IN
    WITH done AS (
      SELECT lower(regexp_replace(s.annotator, '[^[:alnum:]]', '', 'g')) AS k, count(*) AS n
      FROM public.ew_quest_sheet_rows s
      WHERE s.quest = 'retina_cilia' AND s.annotator <> ''
        AND btrim(s.status) <> ''
      GROUP BY 1
    )
    SELECT u.id AS uid, coalesce(nullif(btrim(u.display_name), ''), u.username) AS dname,
           (SELECT sum(d.n) FROM done d
            WHERE d.k <> '' AND d.k IN (lower(regexp_replace(coalesce(u.display_name, ''), '[^[:alnum:]]', '', 'g')),
                                        lower(regexp_replace(coalesce(u.username, ''), '[^[:alnum:]]', '', 'g'))))::int AS n
    FROM public.users u
    WHERE (u.username = 'amy'   -- Ames, who ran it (2026-12-18: "make sure to give it to celiad and me too")
      OR EXISTS (SELECT 1 FROM done d
                  WHERE d.k <> '' AND d.k IN (lower(regexp_replace(coalesce(u.display_name, ''), '[^[:alnum:]]', '', 'g')),
                                              lower(regexp_replace(coalesce(u.username, ''), '[^[:alnum:]]', '', 'g')))))
      AND NOT EXISTS (SELECT 1 FROM public.special_badge_awards a
                      WHERE a.badge_id = bid AND a.user_id = u.id)
    ORDER BY 3 DESC NULLS LAST, u.created_at
  LOOP
    user_id := r.uid; display_name := r.dname; quests := coalesce(r.n, 0);
    RETURN NEXT;
    CONTINUE WHEN p_dry;
    INSERT INTO public.special_badge_awards (badge_id, user_id, awarded_by, reason)
    VALUES (bid, r.uid, NULL, 'Took part in Cilia Quest 1')
    ON CONFLICT (badge_id, user_id) DO NOTHING;
    INSERT INTO public.notifications (title, body, image_url, thumbnail_url, target_type, target_id, send_at, post_to_chat)
    -- The Achievement card shows the quoted name and the words after "award!".
    VALUES ('New Achievement: ' || nm,
            'You earned the "' || nm || '" award! ' || dsc,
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
$$;
REVOKE ALL ON FUNCTION public.ew_give_cilia_quest_1(BOOLEAN) FROM PUBLIC, anon, authenticated;
