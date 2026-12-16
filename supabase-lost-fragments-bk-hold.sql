-- B/K pieces: a hold lapses 48 hours after the player last saved work on it,
-- not 14 days (Ames 2026-12-15: "For these smaller cells, they should be
-- released after 48 hours"). Easy, Medium and Hard keep 14 days. The server
-- (functions/lost-fragments.js BK_CLAIM_HOURS) uses the same rule.
create or replace function public.lost_fragment_next(p_user uuid, p_difficulty text, p_after integer default 0, p_n integer default 5)
 returns setof public.ew_lost_fragment_pool
 language sql
 stable security definer
 set search_path to ''
as $function$
  select p.* from public.ew_lost_fragment_pool p
  where (case when p_difficulty = 'bk' then p.bk else p.difficulty = p_difficulty and not p.bk end)
    and p.rank > coalesce(p_after, 0) and not p.stale
    and not exists (select 1 from public.ew_lost_fragments f where f.fragment_id = p.fragment_id)
    and not exists (select 1 from public.ew_lost_fragment_claims c where c.fragment_id = p.fragment_id
                    and c.claimed_at > now() - case when p.bk or p.difficulty in ('bk2', 'bk3') then interval '48 hours' else interval '14 days' end
                    and (c.user_id <> p_user or c.kept))
  order by p.rank
  limit least(greatest(coalesce(p_n, 5), 1), 20);
$function$;
