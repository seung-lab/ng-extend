-- Lost Fragments: the B/K Dendrites group (Ames 2026-12-09).
--
-- A collaborator's list of 767 wide-field amacrine (WAC) review segments was
-- matched against the Lost Fragments pool by current cell ID (cells edited
-- since either list was made were followed to their current IDs). 152 pool
-- fragments matched. They are tagged here, not moved: each keeps its
-- difficulty and is also played in the B/K Dendrites group.
--
-- B/K WACs coexpress Bhlhe22 and the kappa opioid receptor: long, straight,
-- unbranched dendrites over 0.5 mm (Park et al. 2023, doi 10.1101/2023.12.28.573580;
-- Lei, Clark and Demb 2024, doi 10.1073/pnas.2411130121).
--
-- Additive only: live code that does not know the column keeps working.
-- Safe to run twice. Applied as migration lost_fragment_bk.

ALTER TABLE public.ew_lost_fragment_pool ADD COLUMN IF NOT EXISTS bk BOOLEAN NOT NULL DEFAULT false;

-- The player's answer to "Does it look like a long, straight dendrite?"
ALTER TABLE public.ew_lost_fragments ADD COLUMN IF NOT EXISTS bk_straight TEXT;
DO $$ BEGIN
  ALTER TABLE public.ew_lost_fragments ADD CONSTRAINT ew_lost_fragments_bk_straight_chk
    CHECK (bk_straight IS NULL OR bk_straight IN ('yes', 'no', 'unsure'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

UPDATE public.ew_lost_fragment_pool SET bk = true WHERE fragment_id IN (
  '720575940548077753', '720575940548639673', '720575940548700252', '720575940549214342',
  '720575940549555656', '720575940550555305', '720575940551169376', '720575940551563323',
  '720575940551839659', '720575940551977954', '720575940552212544', '720575940552607040',
  '720575940553474546', '720575940553892113', '720575940554173276', '720575940554220124',
  '720575940554227804', '720575940555174118', '720575940555270819', '720575940555454627',
  '720575940555465254', '720575940556019562', '720575940556596198', '720575940556658915',
  '720575940557021746', '720575940557035330', '720575940557205802', '720575940557339485',
  '720575940557339741', '720575940557352797', '720575940557427549', '720575940557589300',
  '720575940557621480', '720575940557680589', '720575940557857408', '720575940557878365',
  '720575940557881577', '720575940558082940', '720575940558158151', '720575940558330236',
  '720575940558389988', '720575940558440298', '720575940558803072', '720575940558999413',
  '720575940559444260', '720575940559552996', '720575940559562869', '720575940559649397',
  '720575940559684469', '720575940559974693', '720575940560069749', '720575940560507302',
  '720575940560596508', '720575940560993928', '720575940561975690', '720575940562059856',
  '720575940562434713', '720575940562524377', '720575940562730190', '720575940562756510',
  '720575940563293025', '720575940563305120', '720575940563315179', '720575940563681709',
  '720575940564070142', '720575940564196993', '720575940564403795', '720575940564660031',
  '720575940564766305', '720575940565071856', '720575940565342880', '720575940565553103',
  '720575940565761959', '720575940565793268', '720575940565855076', '720575940565912285',
  '720575940566359093', '720575940566360979', '720575940566500253', '720575940566740585',
  '720575940566884405', '720575940566917685', '720575940567219873', '720575940567280281',
  '720575940567307113', '720575940567383093', '720575940567507603', '720575940567559733',
  '720575940567561380', '720575940567572789', '720575940568120839', '720575940568212084',
  '720575940568720537', '720575940569572786', '720575940569592948', '720575940569600775',
  '720575940569610162', '720575940569701270', '720575940569957197', '720575940570052505',
  '720575940570089561', '720575940570393540', '720575940570476377', '720575940570540697',
  '720575940570649433', '720575940570746393', '720575940570820720', '720575940570929305',
  '720575940571300982', '720575940571481625', '720575940571578905', '720575940571698201',
  '720575940571810732', '720575940572000577', '720575940572663500', '720575940572668977',
  '720575940572797217', '720575940573776452', '720575940574008729', '720575940574013245',
  '720575940574174020', '720575940574413885', '720575940574986393', '720575940575694525',
  '720575940576330841', '720575940576844477', '720575940577247247', '720575940577887930',
  '720575940577941946', '720575940578797001', '720575940579037336', '720575940579577085',
  '720575940579578520', '720575940580195017', '720575940580321936', '720575940581297304',
  '720575940581355117', '720575940581485165', '720575940581606782', '720575940581630329',
  '720575940582187838', '720575940582502141', '720575940583294205', '720575940583366653',
  '720575940583735805', '720575940583838590', '720575940584464125', '720575940585094779',
  '720575940585823030', '720575940586263318', '720575940586944022', '720575940589985684'
);

-- B/K fragments MOVED out of their difficulty (Ames 2026-12-09: "those lost
-- fragments can move to the BK category"): each counts and plays in B/K only.
-- Applied as migration lost_fragment_bk_move.
CREATE OR REPLACE FUNCTION public.lost_fragment_counts()
 RETURNS TABLE(difficulty text, total integer, done integer)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  select case when p.bk then 'bk' else p.difficulty end, count(*)::int,
         count(*) filter (where exists (select 1 from public.ew_lost_fragments f where f.fragment_id = p.fragment_id))::int
  from public.ew_lost_fragment_pool p group by 1;
$function$;

CREATE OR REPLACE FUNCTION public.lost_fragment_next(p_user uuid, p_difficulty text, p_after integer DEFAULT 0, p_n integer DEFAULT 5)
 RETURNS SETOF public.ew_lost_fragment_pool
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  select p.* from public.ew_lost_fragment_pool p
  where (case when p_difficulty = 'bk' then p.bk else p.difficulty = p_difficulty and not p.bk end)
    and p.rank > coalesce(p_after, 0) and not p.stale
    and not exists (select 1 from public.ew_lost_fragments f where f.fragment_id = p.fragment_id)
    and not exists (select 1 from public.ew_lost_fragment_claims c where c.fragment_id = p.fragment_id
                    and c.claimed_at > now() - interval '14 days' and (c.user_id <> p_user or c.kept))
  order by p.rank
  limit least(greatest(coalesce(p_n, 5), 1), 20);
$function$;

-- B/K answers were refused (Nseraf 2026-12-09: "it wont let me complete B/K
-- stuff in the lib"): the group_key check did not list 'bk'. Applied as
-- migration lost_fragment_bk_group_key.
ALTER TABLE public.ew_lost_fragments DROP CONSTRAINT IF EXISTS ew_lost_fragments_group_key_check;
ALTER TABLE public.ew_lost_fragments ADD CONSTRAINT ew_lost_fragments_group_key_check
  CHECK (group_key = ANY (ARRAY['large','smaller','glia','soma','stashed','easy','medium','hard','bk']));
