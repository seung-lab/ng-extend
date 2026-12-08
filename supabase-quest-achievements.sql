-- ============================================================================
-- Quest Achievements (Ames 2026-12-05): one number for a player's Quests.
--
-- The Quest Achievements are earned on ew_player_quests(user), and the server
-- reads it before it announces one in chat. Until now it counted a little
-- differently from the profile and the Quests leaderboard (it left out Cilia
-- Quest v2 rows, and found sheet names only through ew_quest_people), so a
-- player could see 38 Quests on the profile and be at 2 for Achievements.
--
-- Now it is the profile's own number: the Quests leaderboard's all time count
-- (ew_quest_board('all'): Cilia Quests by sheet name, every glia answer, Black
-- Friday doubled), for the rows under the player's display name or username,
-- the way the profile adds them up (src/components/UserProfilePanel.vue).
--
-- Reads only. Changes no table and gives nothing. Safe to run twice.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.ew_player_quests(p_user UUID) RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH me AS (
    SELECT DISTINCT k FROM public.users u,
      LATERAL (VALUES (lower(regexp_replace(coalesce(u.display_name, ''), '[^[:alnum:]]', '', 'g'))),
                      (lower(regexp_replace(coalesce(u.username, ''), '[^[:alnum:]]', '', 'g')))) AS v(k)
    WHERE u.id = p_user AND v.k <> ''
  )
  SELECT coalesce(sum(b.alltime), 0)::int
  FROM public.ew_quest_board('all') b
  JOIN me ON me.k = lower(regexp_replace(b.name, '[^[:alnum:]]', '', 'g'));
$$;
REVOKE ALL ON FUNCTION public.ew_player_quests(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ew_player_quests(UUID) TO anon, authenticated, service_role;

-- Check: the players with Quests, highest first (names and counts only).
WITH b AS (SELECT lower(regexp_replace(name, '[^[:alnum:]]', '', 'g')) AS k FROM public.ew_quest_board('all'))
SELECT coalesce(nullif(btrim(u.display_name), ''), u.username) AS player, public.ew_player_quests(u.id) AS quests
FROM public.users u
WHERE lower(regexp_replace(coalesce(u.display_name, ''), '[^[:alnum:]]', '', 'g')) IN (SELECT k FROM b)
   OR lower(regexp_replace(coalesce(u.username, ''), '[^[:alnum:]]', '', 'g')) IN (SELECT k FROM b)
ORDER BY 2 DESC;
