-- Quests and Lost Fragments in the celebrations, and Quests counted per player
-- (Ames 2026-12-01: "lost fragments, and make sure that the celebrations
-- include a bell notification so they can be replayed"; a yes/no glia answer
-- counts as one Quest, her call the same day).
--
-- 1. Community milestones gain two tracks, each with its bell notification:
--      fragments  Lost Fragments completed by anyone: 500, then every 1,000
--                 (the banner already celebrated these; they had no bell)
--      quests     Quests done by everyone, one each: every 2,500
--    The cells, edits and players tracks are unchanged.
-- 2. ew_quest_people: which player a name on the quest sheet is, kept from the
--    first time it matches, so a later rename keeps their Quests.
-- 3. ew_player_quests(user): the player's Quests by account, the number the
--    Quest Achievements will use. Same rule as the Quests leaderboard
--    (ew_quest_board), Black Friday doubles included.
-- 4. ew_player_extras(user, from, to): Quests and Lost Fragments in a period,
--    for the recap.
--
-- Nothing is near enough a milestone to fire when this runs (2,369 Quests and
-- 90 Lost Fragments on 2026-12-01). Safe to run again.
BEGIN;

-- ── 1. Community milestones ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ew_community_milestone_at(p_track TEXT, n INTEGER)
RETURNS INTEGER LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_track
    WHEN 'cells' THEN (n / 5000) * 5000
    WHEN 'edits' THEN (n / 100000) * 100000
    WHEN 'players' THEN CASE WHEN n < 100 THEN 0 WHEN n < 250 THEN 100 WHEN n < 500 THEN 250 ELSE (n / 500) * 500 END
    WHEN 'fragments' THEN CASE WHEN n < 500 THEN 0 WHEN n < 1000 THEN 500 ELSE (n / 1000) * 1000 END
    WHEN 'quests' THEN (n / 2500) * 2500
    ELSE 0 END;
$$;

CREATE OR REPLACE FUNCTION public.ew_check_community_milestones(p_dry BOOLEAN DEFAULT false)
RETURNS TABLE (track TEXT, count INTEGER, milestone INTEGER, is_new BOOLEAN, banner BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  art TEXT := 'https://raw.githubusercontent.com/seung-lab/ng-extend/eyewire-ii-community/static/images/champions/pyr-community-milestone.png';
  r RECORD; m INTEGER; best INTEGER; recent BOOLEAN; nid INTEGER; title TEXT; line TEXT; nxt INTEGER;
  fmt TEXT := 'FM999,999,999';
BEGIN
  FOR r IN
    SELECT 'cells'::TEXT AS t, (SELECT count(*) FROM public.ew_cell_completions)::INTEGER AS n
    UNION ALL
    SELECT 'edits', (SELECT count(*) FROM public.edit_log WHERE operation IN ('merge', 'split') AND success)::INTEGER
    UNION ALL
    SELECT 'players', (SELECT count(DISTINCT user_id) FROM public.edit_log WHERE operation IN ('merge', 'split') AND success)::INTEGER
    UNION ALL
    -- A fragment two players answered is one fragment, as fragments.list counts it.
    SELECT 'fragments', (SELECT count(DISTINCT fragment_id) FROM public.ew_lost_fragments)::INTEGER
    UNION ALL
    -- One each, no Black Friday doubles: what was really done together.
    SELECT 'quests', ((SELECT count(*) FROM public.ew_quest_sheet_rows s WHERE s.quest = 'retina_cilia' AND s.annotator <> ''
                         AND s.status ~* '^\s*(cilium annotated|no cilium|skipped)')
                    + (SELECT count(*) FROM public.muller_glia_answers))::INTEGER
  LOOP
    m := public.ew_community_milestone_at(r.t, r.n);
    SELECT max(cm.value) INTO best FROM public.community_milestones cm WHERE cm.track = r.t;
    track := r.t; count := r.n; milestone := m;
    is_new := m > 0 AND m > COALESCE(best, 0);
    -- At most one banner a week across every track.
    SELECT EXISTS (SELECT 1 FROM public.community_milestones cm WHERE cm.banner AND cm.reached_at > now() - interval '7 days') INTO recent;
    banner := is_new AND NOT recent;
    RETURN NEXT;
    CONTINUE WHEN p_dry;

    INSERT INTO public.community_progress (track, count, updated_at) VALUES (r.t, r.n, now())
    ON CONFLICT ON CONSTRAINT community_progress_pkey DO UPDATE SET count = EXCLUDED.count, updated_at = EXCLUDED.updated_at;
    CONTINUE WHEN NOT is_new;

    -- The words match the banner in the game (util/community_milestones.ts).
    nxt := CASE r.t WHEN 'cells' THEN m + 5000 WHEN 'edits' THEN m + 100000 WHEN 'quests' THEN m + 2500
                    WHEN 'fragments' THEN CASE WHEN m < 1000 THEN 1000 ELSE m + 1000 END
                    ELSE CASE WHEN m < 250 THEN 250 WHEN m < 500 THEN 500 ELSE m + 500 END END;
    line := CASE r.t
      WHEN 'cells' THEN 'Together we just completed ' || to_char(m, fmt) || ' cells.'
      WHEN 'edits' THEN 'Together we just made ' || to_char(m, fmt) || ' edits.'
      WHEN 'fragments' THEN 'Together we just completed ' || to_char(m, fmt) || ' Lost Fragments.'
      WHEN 'quests' THEN 'Together we just completed ' || to_char(m, fmt) || ' Quests.'
      ELSE 'Together we are now ' || to_char(m, fmt) || ' players strong.' END;
    title := '🎊 ' || CASE r.t
      WHEN 'cells' THEN 'Together we completed ' || to_char(m, fmt) || ' cells'
      WHEN 'edits' THEN 'Together we made ' || to_char(m, fmt) || ' edits'
      WHEN 'fragments' THEN 'Together we completed ' || to_char(m, fmt) || ' Lost Fragments'
      WHEN 'quests' THEN 'Together we completed ' || to_char(m, fmt) || ' Quests'
      ELSE 'Together we are ' || to_char(m, fmt) || ' players strong' END;
    INSERT INTO public.notifications (title, body, image_url, thumbnail_url, target_type, target_id, send_at, post_to_chat)
    VALUES (title,
            'Congrats! ' || line || ' A Pyr community milestone. ' || to_char(nxt - r.n, fmt) || ' to go until ' || to_char(nxt, fmt) || '.'
              || E'\n\n[See the celebration again](#nge-milestone=' || r.t || ':' || m || ')',
            art, art, 'all', NULL, now(), false)
    RETURNING id INTO nid;
    INSERT INTO public.community_milestones (track, value, reached_at, banner, notification_id)
    VALUES (r.t, m, now(), banner, nid)
    ON CONFLICT ON CONSTRAINT community_milestones_pkey DO NOTHING;
  END LOOP;
END;
$$;
REVOKE ALL ON FUNCTION public.ew_check_community_milestones(BOOLEAN) FROM PUBLIC, anon, authenticated;

-- ── 2. Who a name on the quest sheet is ─────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ew_quest_key(p_name TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT lower(regexp_replace(coalesce(p_name, ''), '[^[:alnum:]]', '', 'g'));
$$;
CREATE TABLE IF NOT EXISTS public.ew_quest_people (
  name_key   TEXT PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  matched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ew_quest_people_user_idx ON public.ew_quest_people (user_id);
ALTER TABLE public.ew_quest_people ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ew_quest_people FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.ew_quest_people TO service_role;

-- Keeps a name's player the first time exactly one player matches it.
CREATE OR REPLACE FUNCTION public.ew_quest_keep_person(p_name TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE k TEXT := public.ew_quest_key(p_name); ids UUID[];
BEGIN
  IF k = '' OR EXISTS (SELECT 1 FROM public.ew_quest_people p WHERE p.name_key = k) THEN RETURN; END IF;
  SELECT array_agg(u.id) INTO ids FROM public.users u
   WHERE public.ew_quest_key(u.display_name) = k OR public.ew_quest_key(u.username) = k;
  IF coalesce(array_length(ids, 1), 0) = 1 THEN
    INSERT INTO public.ew_quest_people (name_key, user_id) VALUES (k, ids[1]) ON CONFLICT DO NOTHING;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.ew_quest_keep_person(TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ew_quest_rows_person() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Never in the way of the sheet's copy.
  BEGIN PERFORM public.ew_quest_keep_person(NEW.annotator); EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.ew_quest_rows_person() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS ew_quest_rows_person ON public.ew_quest_sheet_rows;
CREATE TRIGGER ew_quest_rows_person AFTER INSERT OR UPDATE OF annotator ON public.ew_quest_sheet_rows
  FOR EACH ROW WHEN (NEW.annotator <> '') EXECUTE FUNCTION public.ew_quest_rows_person();

-- Everyone on the sheet today.
SELECT public.ew_quest_keep_person(n) FROM (SELECT DISTINCT annotator AS n FROM public.ew_quest_sheet_rows WHERE annotator <> '') x;

-- ── 3 and 4. Quests by account ──────────────────────────────────────────────
-- Every Quest of one player: its Eastern day and what it counts for. The same
-- rule as ew_quest_board: keep the two in step.
CREATE OR REPLACE FUNCTION public.ew_player_quest_days(p_user UUID)
RETURNS TABLE (d DATE, w INTEGER) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT q.d, CASE WHEN q.d BETWEEN DATE '2026-11-27' AND DATE '2026-11-30' THEN 2 ELSE 1 END
  FROM (
    SELECT CASE WHEN s.quest_date ~ '^\d{1,2}/\d{1,2}/\d{4}$' THEN to_date(s.quest_date, 'MM/DD/YYYY') END AS d
    FROM public.ew_quest_people p
    JOIN public.ew_quest_sheet_rows s ON public.ew_quest_key(s.annotator) = p.name_key
    WHERE p.user_id = p_user AND s.quest = 'retina_cilia' AND s.status ~* '^\s*(cilium annotated|no cilium|skipped)'
    UNION ALL
    SELECT (a.answered_at AT TIME ZONE 'America/New_York')::date FROM public.muller_glia_answers a WHERE a.user_id = p_user
  ) q;
$$;
REVOKE ALL ON FUNCTION public.ew_player_quest_days(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.ew_player_quests(p_user UUID) RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(sum(q.w), 0)::int FROM public.ew_player_quest_days(p_user) q;
$$;
CREATE OR REPLACE FUNCTION public.ew_player_extras(p_user UUID, p_from TIMESTAMPTZ, p_to TIMESTAMPTZ)
RETURNS TABLE (quests INTEGER, fragments INTEGER) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (SELECT coalesce(sum(q.w), 0)::int FROM public.ew_player_quest_days(p_user) q
           WHERE q.d >= (p_from AT TIME ZONE 'America/New_York')::date
             AND q.d < (p_to AT TIME ZONE 'America/New_York')::date),
         (SELECT count(*)::int FROM public.ew_lost_fragments f
           WHERE f.user_id = p_user AND f.submitted_at >= p_from AND f.submitted_at < p_to);
$$;
REVOKE ALL ON FUNCTION public.ew_player_quests(UUID), public.ew_player_extras(UUID, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ew_player_quests(UUID), public.ew_player_extras(UUID, TIMESTAMPTZ, TIMESTAMPTZ) TO anon, authenticated, service_role;

COMMIT;

-- Check: the counts now (gives nothing, sends nothing).
SELECT * FROM public.ew_check_community_milestones(true);
