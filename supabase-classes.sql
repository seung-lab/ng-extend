-- Classes (Ames 2026-12-01): a teacher's class, its join link and its private
-- page. NOT RUN YET. Run after supabase-moderation.sql. Safe to run again.
--
-- Kept here: which Pyr accounts are in a class, and when they agreed. No legal
-- names, no student ids, no grades, no student emails. Only the server's key
-- reaches these tables. The join link's code is kept only as a SHA-256, so a
-- copy of the database does not let anyone in.
BEGIN;

CREATE TABLE IF NOT EXISTS public.ew_class_requests (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  teacher_name text NOT NULL, teacher_email text NOT NULL, school text NOT NULL,
  starts_on date NOT NULL, ends_on date NOT NULL, size integer NOT NULL,
  counts text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','approved','declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz, decided_by uuid
);

CREATE TABLE IF NOT EXISTS public.ew_classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL, school text NOT NULL DEFAULT '',
  teacher_email text NOT NULL, teacher_user uuid REFERENCES public.users(id) ON DELETE SET NULL,
  starts_on date NOT NULL, ends_on date NOT NULL,
  seats integer NOT NULL CHECK (seats BETWEEN 1 AND 300),
  -- When set, only a sign-in at this domain (school.edu) may join.
  email_domain text CHECK (email_domain ~ '^[a-z0-9-]+([.][a-z0-9-]+)+$'),
  goal_tutorials integer NOT NULL DEFAULT 3 CHECK (goal_tutorials BETWEEN 0 AND 20),
  goal_cells integer NOT NULL DEFAULT 2 CHECK (goal_cells BETWEEN 0 AND 100),
  goal_match integer NOT NULL DEFAULT 40 CHECK (goal_match BETWEEN 0 AND 100),
  note text NOT NULL DEFAULT '',
  show_ranking boolean NOT NULL DEFAULT false,
  chat_on boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  join_hash text UNIQUE, join_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  CHECK (ends_on >= starts_on AND ends_on <= starts_on + 200)
);

CREATE TABLE IF NOT EXISTS public.ew_class_members (
  class_id uuid NOT NULL REFERENCES public.ew_classes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  agreed_version text NOT NULL,
  left_at timestamptz, removed_at timestamptz,
  PRIMARY KEY (class_id, user_id)
);
CREATE INDEX IF NOT EXISTS ew_class_members_user_idx ON public.ew_class_members (user_id);

-- Who looked at or changed a class. Goes when the class does.
CREATE TABLE IF NOT EXISTS public.ew_class_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  class_id uuid NOT NULL REFERENCES public.ew_classes(id) ON DELETE CASCADE,
  actor uuid, action text NOT NULL, at timestamptz NOT NULL DEFAULT now(), detail jsonb NOT NULL DEFAULT '{}'::jsonb
);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['ew_class_requests','ew_classes','ew_class_members','ew_class_log'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- Join, in one transaction. The class row is locked first, so two students
-- pressing Join for the last seat cannot both get it. A student who left or
-- was removed still holds their seat: the link cannot be passed around by
-- leaving, and someone removed cannot come back by the same link.
CREATE OR REPLACE FUNCTION public.ew_class_join(p_user uuid, p_email text, p_cave text, p_hash text, p_version text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE c public.ew_classes%ROWTYPE; m public.ew_class_members%ROWTYPE; e text := lower(btrim(p_email));
        today date := (now() AT TIME ZONE 'America/New_York')::date; was_left boolean;
BEGIN
  IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'This class link does not work. Ask your teacher for a new one.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.ew_classes WHERE join_hash = p_hash FOR UPDATE;
  IF c.id IS NULL OR c.status <> 'open' OR c.join_until IS NULL OR c.join_until < now() OR today > c.ends_on THEN
    RAISE EXCEPTION 'This class link does not work. Ask your teacher for a new one.' USING ERRCODE = '42501'; END IF;
  -- The same person cannot use two tabs to join two classes at once.
  PERFORM 1 FROM public.users u WHERE u.id = p_user AND lower(u.middleauth_email) = e FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sign in again' USING ERRCODE = '42501'; END IF;
  IF c.email_domain IS NOT NULL AND split_part(e, '@', 2) <> c.email_domain THEN
    RAISE EXCEPTION 'This class is for % accounts. Sign in with your school account.', c.email_domain USING ERRCODE = '42501'; END IF;
  IF public.ew_is_sanctioned(p_user) OR EXISTS (SELECT 1 FROM public.ew_sanctions s WHERE s.lifted_at IS NULL AND (s.until IS NULL OR s.until > now())
      AND (s.email = e OR (p_cave IS NOT NULL AND s.cave_id = p_cave)))
    -- Paused by an admin stays paused: a link never turns an account back on.
    OR EXISTS (SELECT 1 FROM public.pilot_members p WHERE lower(p.email) = e AND p.enabled = false) THEN
    RAISE EXCEPTION 'This account cannot join a class. Email support@eyewire.ai.' USING ERRCODE = '42501'; END IF;
  SELECT * INTO m FROM public.ew_class_members WHERE class_id = c.id AND user_id = p_user;
  IF m.removed_at IS NOT NULL THEN RAISE EXCEPTION 'Your teacher has taken you out of this class. Ask them about it.' USING ERRCODE = '42501'; END IF;
  IF (m.user_id IS NULL OR m.left_at IS NOT NULL) AND EXISTS (SELECT 1 FROM public.ew_class_members x JOIN public.ew_classes y ON y.id = x.class_id
      WHERE x.user_id = p_user AND x.class_id <> c.id AND x.left_at IS NULL AND x.removed_at IS NULL AND y.status = 'open' AND y.ends_on >= today) THEN
    RAISE EXCEPTION 'You are already in a class. Leave it first.'; END IF;
  IF m.user_id IS NOT NULL THEN
    was_left := m.left_at IS NOT NULL;
    UPDATE public.ew_class_members SET left_at = NULL WHERE class_id = c.id AND user_id = p_user;
    IF was_left THEN INSERT INTO public.ew_class_log (class_id, actor, action) VALUES (c.id, p_user, 'rejoin'); END IF;
  ELSE
    IF (SELECT count(*) FROM public.ew_class_members WHERE class_id = c.id) >= c.seats THEN
      RAISE EXCEPTION 'This class is full. Ask your teacher.'; END IF;
    INSERT INTO public.ew_class_members (class_id, user_id, agreed_version) VALUES (c.id, p_user, left(p_version, 20));
    INSERT INTO public.ew_class_log (class_id, actor, action) VALUES (c.id, p_user, 'join');
  END IF;
  INSERT INTO public.pilot_members (email, enabled) VALUES (e, true) ON CONFLICT (email) DO NOTHING;
  RETURN jsonb_build_object('class_id', c.id, 'name', c.name);
END $$;

-- One small row a student. Counts only work in the game, between the class's
-- dates (New York days). verified_edits: the graph server confirmed the edit
-- is theirs. cells_ok: Sandbox cells whose Match, worked out by the server,
-- reached the class's bar. Tutorials are what the browser reported, so they
-- carry the time spent beside them.
CREATE OR REPLACE FUNCTION public.ew_class_page(p_class uuid)
RETURNS TABLE (user_id uuid, name text, joined_at timestamptz, tutorials integer, tutorial_minutes integer,
               cells_ok integer, cells_tried integer, best_match integer, verified_edits integer, other_edits integer,
               days integer, last_at timestamptz, flags text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH c AS (SELECT k.id, k.goal_match, (k.starts_on::timestamp AT TIME ZONE 'America/New_York') AS t0,
                    ((k.ends_on + 1)::timestamp AT TIME ZONE 'America/New_York') AS t1
             FROM public.ew_classes k WHERE k.id = p_class),
  m AS (SELECT x.user_id, x.joined_at FROM public.ew_class_members x WHERE x.class_id = p_class AND x.left_at IS NULL AND x.removed_at IS NULL),
  l AS (SELECT e.user_id, e.operation, e.timestamp AS at, coalesce(e.metadata->>'verified' = 'true', false) AS ok
        FROM public.edit_log e JOIN m ON m.user_id = e.user_id CROSS JOIN c
        WHERE e.timestamp >= c.t0 AND e.timestamp < c.t1 AND e.success IS NOT FALSE),
  ed AS (SELECT l.user_id, count(*) FILTER (WHERE l.operation IN ('merge','split') AND l.ok) AS v,
                count(*) FILTER (WHERE l.operation IN ('merge','split') AND NOT l.ok) AS o,
                count(*) FILTER (WHERE l.operation = 'merge' AND l.ok) AS mg,
                count(*) FILTER (WHERE l.operation = 'split' AND l.ok) AS sp,
                count(DISTINCT (l.at AT TIME ZONE 'America/New_York')::date) AS d, max(l.at) AS last_at
         FROM l GROUP BY l.user_id),
  burst AS (SELECT DISTINCT w.user_id FROM (
              SELECT l.user_id, l.at, lag(l.at, 19) OVER (PARTITION BY l.user_id ORDER BY l.at) AS earlier
              FROM l WHERE l.operation IN ('merge','split')) w
            WHERE w.at - w.earlier < interval '60 seconds'),
  tu AS (SELECT t.user_id, count(DISTINCT t.tutorial) AS n FROM public.tutorial_completions t JOIN m ON m.user_id = t.user_id CROSS JOIN c
         WHERE t.completed_at >= c.t0 AND t.completed_at < c.t1 GROUP BY t.user_id),
  ts AS (SELECT s.user_id, sum(s.seconds) AS sec FROM public.tutorial_step_events s JOIN m ON m.user_id = s.user_id CROSS JOIN c
         WHERE s.created_at >= c.t0 AND s.created_at < c.t1 GROUP BY s.user_id),
  sm AS (SELECT s.user_id, count(*) FILTER (WHERE s.best_match >= c.goal_match) AS good, count(*) AS n, max(s.best_match) AS best,
                count(*) FILTER (WHERE coalesce(s.best_match, 0) < 20) AS low
         FROM public.sandbox_match_scores s JOIN m ON m.user_id = s.user_id CROSS JOIN c
         WHERE s.first_at >= c.t0 AND s.first_at < c.t1 GROUP BY s.user_id)
  SELECT m.user_id, coalesce(u.username, u.display_name, 'Player'), m.joined_at,
         coalesce(tu.n, 0)::int, (coalesce(ts.sec, 0) / 60)::int,
         coalesce(sm.good, 0)::int, coalesce(sm.n, 0)::int, coalesce(sm.best, 0)::int,
         coalesce(ed.v, 0)::int, coalesce(ed.o, 0)::int, coalesce(ed.d, 0)::int, ed.last_at,
         array_remove(ARRAY[
           CASE WHEN burst.user_id IS NOT NULL THEN 'fast' END,
           CASE WHEN coalesce(sm.low, 0) >= 3 AND coalesce(sm.good, 0) = 0 THEN 'low_match' END,
           CASE WHEN least(coalesce(ed.mg, 0), coalesce(ed.sp, 0)) >= 10 AND coalesce(sm.good, 0) = 0 THEN 'back_and_forth' END,
           CASE WHEN coalesce(tu.n, 0) > 0 AND coalesce(ts.sec, 0) < 60 * tu.n THEN 'quick_tutorials' END,
           CASE WHEN coalesce(ed.o, 0) >= 10 AND coalesce(ed.o, 0) > coalesce(ed.v, 0) THEN 'unverified' END], NULL)
  FROM m JOIN public.users u ON u.id = m.user_id
  LEFT JOIN ed ON ed.user_id = m.user_id LEFT JOIN burst ON burst.user_id = m.user_id LEFT JOIN tu ON tu.user_id = m.user_id
  LEFT JOIN ts ON ts.user_id = m.user_id LEFT JOIN sm ON sm.user_id = m.user_id
  ORDER BY 2;
$$;

-- Students off the public boards while their class is open. Someone who was
-- playing a month before they joined keeps their place.
CREATE OR REPLACE VIEW public.ew_class_hidden WITH (security_invoker = true) AS
  SELECT DISTINCT m.user_id FROM public.ew_class_members m JOIN public.ew_classes c ON c.id = m.class_id
  WHERE m.left_at IS NULL AND m.removed_at IS NULL AND c.status = 'open'
    AND (now() AT TIME ZONE 'America/New_York')::date <= c.ends_on
    AND NOT EXISTS (SELECT 1 FROM public.edit_log e WHERE e.user_id = m.user_id AND e.timestamp < m.joined_at - interval '30 days');
REVOKE ALL ON public.ew_class_hidden FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ew_class_hidden TO service_role;

-- 30 days after the end, the class, its list and its log are deleted, and so
-- is the teacher's request. Accounts stay.
CREATE OR REPLACE FUNCTION public.ew_class_purge() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer; today date := (now() AT TIME ZONE 'America/New_York')::date;
BEGIN
  DELETE FROM public.ew_classes WHERE ends_on < today - 30;
  GET DIAGNOSTICS n = ROW_COUNT;
  DELETE FROM public.ew_class_requests WHERE ends_on < today - 30 OR (status = 'declined' AND decided_at < now() - interval '30 days');
  RETURN n;
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['ew_class_join(uuid,text,text,text,text)','ew_class_page(uuid)','ew_class_purge()'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO service_role';
  END LOOP;
END $$;
-- Daily, once the class feature is live (pg_cron, 4:20 am New York in winter):
-- SELECT cron.schedule('pyr-class-purge', '20 9 * * *', 'SELECT public.ew_class_purge()');
COMMIT;
