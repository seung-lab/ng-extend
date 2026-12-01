-- Moderation: mutes, bans, hellbans, moderators, chat reports (Ames 2026-12-01).
-- NOT RUN YET. Run before supabase-classes.sql. Safe to run more than once.
--
-- Every rule about who may do what is HERE, inside the database functions, so
-- no browser and no bug in a server function can skip it. The tables have row
-- security on, no policies, and no grants: only the server's key reaches them.
-- A sanction follows the sign-in (email and CAVE id) as well as the profile,
-- so a new profile on the same account changes nothing.
BEGIN;

CREATE TABLE IF NOT EXISTS public.ew_moderators (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  appointed_by uuid, appointed_by_name text,
  appointed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ew_sanctions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  email text NOT NULL,
  cave_id text,
  kind text NOT NULL CHECK (kind IN ('mute', 'ban', 'hellban')),
  reason text NOT NULL,
  by_user uuid NOT NULL,
  by_name text NOT NULL,
  by_role text NOT NULL CHECK (by_role IN ('admin', 'moderator')),
  created_at timestamptz NOT NULL DEFAULT now(),
  until timestamptz,
  lifted_at timestamptz, lifted_by uuid, lifted_by_name text, lift_note text
);
CREATE INDEX IF NOT EXISTS ew_sanctions_active_idx ON public.ew_sanctions (email) WHERE lifted_at IS NULL;

-- What was done, by whom. Append only: not even the server's key can change it.
CREATE TABLE IF NOT EXISTS public.ew_mod_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor uuid NOT NULL, actor_name text NOT NULL, action text NOT NULL,
  target uuid, target_name text, detail jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE OR REPLACE FUNCTION public.ew_append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$ BEGIN RAISE EXCEPTION 'This record is append only'; END $$;
DROP TRIGGER IF EXISTS ew_mod_log_append_only ON public.ew_mod_log;
CREATE TRIGGER ew_mod_log_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON public.ew_mod_log
  FOR EACH STATEMENT EXECUTE FUNCTION public.ew_append_only();

CREATE TABLE IF NOT EXISTS public.ew_chat_reports (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  message_id uuid NOT NULL,
  reporter uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  reason text NOT NULL,
  said_by uuid, said_by_name text, said text NOT NULL,   -- kept as it was when reported
  created_at timestamptz NOT NULL DEFAULT now(),
  handled_at timestamptz, handled_by uuid, outcome text,
  UNIQUE (message_id, reporter)
);

-- A hellbanned player's chat. A table of its own, never chat_messages: the
-- public read, the live feed, the Slack jobs and the statistics all read
-- chat_messages, so nothing here can reach another player by mistake.
CREATE TABLE IF NOT EXISTS public.ew_chat_shadow (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name text NOT NULL, rank text NOT NULL DEFAULT 'player', text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  dataset text, notification_id bigint, reply_to uuid
);
CREATE INDEX IF NOT EXISTS ew_chat_shadow_user_idx ON public.ew_chat_shadow (user_id, created_at DESC);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['ew_moderators','ew_sanctions','ew_mod_log','ew_chat_reports','ew_chat_shadow'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO service_role', t);
  END LOOP;
  -- The server changes the rest only through the functions below.
  GRANT SELECT, INSERT, DELETE ON public.ew_chat_shadow TO service_role;
  REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.ew_moderators, public.ew_sanctions, public.ew_mod_log, public.ew_chat_reports FROM service_role;
END $$;

-- Is this player, by profile or by sign-in, under any sanction now?
CREATE OR REPLACE FUNCTION public.ew_is_sanctioned(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u JOIN public.ew_sanctions s
      ON s.user_id = u.id OR s.email = lower(u.middleauth_email) OR s.cave_id = u.cave_user_id::text
    WHERE u.id = p_user AND s.lifted_at IS NULL AND (s.until IS NULL OR s.until > now()));
$$;

-- Admin, moderator or nobody. A moderator under any sanction is nobody.
CREATE OR REPLACE FUNCTION public.ew_mod_role(p_user uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.users u JOIN public.admins a ON lower(a.email) = lower(u.middleauth_email) WHERE u.id = p_user) THEN 'admin'
    WHEN EXISTS (SELECT 1 FROM public.ew_moderators m WHERE m.user_id = p_user) AND NOT public.ew_is_sanctioned(p_user) THEN 'moderator'
    ELSE 'none' END;
$$;

-- What is in force now, for the server's fifteen second copy.
CREATE OR REPLACE FUNCTION public.ew_active_sanctions()
RETURNS TABLE (id bigint, user_id uuid, email text, cave_id text, kind text, reason text, until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.id, s.user_id, s.email, s.cave_id, s.kind, s.reason, s.until
  FROM public.ew_sanctions s WHERE s.lifted_at IS NULL AND (s.until IS NULL OR s.until > now());
$$;

-- Mute, ban or hellban. Admins: any kind, any length (NULL minutes = until
-- lifted). Moderators: mute only, at most 7 days, 20 a day, never staff.
CREATE OR REPLACE FUNCTION public.ew_sanction(p_actor uuid, p_target uuid, p_kind text, p_minutes integer, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r text; a public.users%ROWTYPE; t public.users%ROWTYPE; why text; v_id bigint; v_until timestamptz; mail text; nm text;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(98127, 61770);
  r := public.ew_mod_role(p_actor);
  IF r = 'none' THEN RAISE EXCEPTION 'Moderators only' USING ERRCODE = '42501'; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('mute','ban','hellban') THEN RAISE EXCEPTION 'Unknown action'; END IF;
  IF p_kind <> 'mute' AND r <> 'admin' THEN RAISE EXCEPTION 'Only an admin can ban' USING ERRCODE = '42501'; END IF;
  why := btrim(regexp_replace(coalesce(p_reason, ''), '[[:cntrl:]]+', ' ', 'g'));
  IF length(why) < 3 OR length(why) > 500 THEN RAISE EXCEPTION 'Please give a reason (3 to 500 characters).'; END IF;
  IF p_minutes IS NOT NULL AND (p_minutes < 1 OR p_minutes > 525600) THEN RAISE EXCEPTION 'Choose a length'; END IF;
  IF r = 'moderator' AND (p_minutes IS NULL OR p_minutes > 10080) THEN RAISE EXCEPTION 'Moderators can mute for up to 7 days' USING ERRCODE = '42501'; END IF;
  SELECT * INTO a FROM public.users WHERE id = p_actor;
  SELECT * INTO t FROM public.users WHERE id = p_target;
  IF t.id IS NULL THEN RAISE EXCEPTION 'No such player'; END IF;
  IF p_actor = p_target THEN RAISE EXCEPTION 'You cannot do this to yourself'; END IF;
  IF public.ew_mod_role(p_target) = 'admin' THEN RAISE EXCEPTION 'Admins cannot be muted or banned' USING ERRCODE = '42501'; END IF;
  IF r = 'moderator' AND EXISTS (SELECT 1 FROM public.ew_moderators WHERE user_id = p_target) THEN
    RAISE EXCEPTION 'Ask an admin about another moderator' USING ERRCODE = '42501'; END IF;
  IF r = 'moderator' AND (SELECT count(*) FROM public.ew_mod_log WHERE actor = p_actor AND action = 'mute' AND at > now() - interval '24 hours') >= 20 THEN
    RAISE EXCEPTION 'That is 20 mutes today. Ask an admin.' USING ERRCODE = '42501'; END IF;
  mail := lower(coalesce(t.middleauth_email, ''));
  IF mail = '' THEN RAISE EXCEPTION 'This player has no sign-in to act on'; END IF;
  -- A moderator's mute never shortens or replaces what an admin set.
  IF r = 'moderator' AND EXISTS (SELECT 1 FROM public.ew_sanctions s WHERE s.email = mail AND s.kind = 'mute' AND s.by_role = 'admin'
      AND s.lifted_at IS NULL AND (s.until IS NULL OR s.until > now())) THEN
    RAISE EXCEPTION 'An admin has already muted this player' USING ERRCODE = '42501'; END IF;
  nm := coalesce(a.username, a.display_name, 'Moderator');
  v_until := CASE WHEN p_minutes IS NULL THEN NULL ELSE now() + make_interval(mins => p_minutes) END;
  UPDATE public.ew_sanctions SET lifted_at = now(), lifted_by = p_actor, lifted_by_name = nm, lift_note = 'Replaced'
    WHERE email = mail AND kind = p_kind AND lifted_at IS NULL;
  INSERT INTO public.ew_sanctions (user_id, email, cave_id, kind, reason, by_user, by_name, by_role, until)
  VALUES (t.id, mail, t.cave_user_id::text, p_kind, why, p_actor, nm, r, v_until) RETURNING id INTO v_id;
  INSERT INTO public.ew_mod_log (actor, actor_name, action, target, target_name, detail)
  VALUES (p_actor, nm, p_kind, t.id, coalesce(t.username, t.display_name, 'Player'),
          jsonb_build_object('role', r, 'reason', why, 'until', v_until, 'sanction', v_id));
  IF p_kind IN ('ban', 'hellban') THEN DELETE FROM public.ew_moderators WHERE user_id = t.id; END IF;
  UPDATE public.ew_chat_reports SET handled_at = now(), handled_by = p_actor, outcome = p_kind WHERE said_by = t.id AND handled_at IS NULL;
  RETURN jsonb_build_object('id', v_id, 'kind', p_kind, 'until', v_until, 'target', t.id,
    'target_name', coalesce(t.username, t.display_name, 'Player'), 'role', r, 'by', nm);
END $$;

-- Lift one. A moderator may lift a mute a moderator set, never an admin's.
CREATE OR REPLACE FUNCTION public.ew_lift(p_actor uuid, p_id bigint, p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r text; s public.ew_sanctions%ROWTYPE; nm text;
BEGIN
  r := public.ew_mod_role(p_actor);
  IF r = 'none' THEN RAISE EXCEPTION 'Moderators only' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.ew_sanctions WHERE id = p_id FOR UPDATE;
  IF s.id IS NULL OR s.lifted_at IS NOT NULL THEN RAISE EXCEPTION 'That is already over'; END IF;
  IF r = 'moderator' AND (s.kind <> 'mute' OR s.by_role <> 'moderator' OR s.user_id = p_actor) THEN
    RAISE EXCEPTION 'Only an admin can lift this' USING ERRCODE = '42501'; END IF;
  SELECT coalesce(username, display_name, 'Moderator') INTO nm FROM public.users WHERE id = p_actor;
  UPDATE public.ew_sanctions SET lifted_at = now(), lifted_by = p_actor, lifted_by_name = nm, lift_note = left(p_note, 500) WHERE id = p_id;
  INSERT INTO public.ew_mod_log (actor, actor_name, action, target, detail)
  VALUES (p_actor, nm, 'lift_' || s.kind, s.user_id, jsonb_build_object('sanction', p_id, 'note', left(p_note, 500)));
  RETURN jsonb_build_object('lifted', p_id, 'kind', s.kind, 'target', s.user_id);
END $$;

-- Appoint or remove a moderator. Admins only.
CREATE OR REPLACE FUNCTION public.ew_set_moderator(p_actor uuid, p_target uuid, p_on boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE nm text; t public.users%ROWTYPE;
BEGIN
  IF public.ew_mod_role(p_actor) <> 'admin' THEN RAISE EXCEPTION 'Admins only' USING ERRCODE = '42501'; END IF;
  SELECT * INTO t FROM public.users WHERE id = p_target;
  IF t.id IS NULL THEN RAISE EXCEPTION 'No such player'; END IF;
  SELECT coalesce(username, display_name, 'Admin') INTO nm FROM public.users WHERE id = p_actor;
  IF p_on THEN
    IF public.ew_is_sanctioned(p_target) THEN RAISE EXCEPTION 'This player is muted or banned'; END IF;
    INSERT INTO public.ew_moderators (user_id, appointed_by, appointed_by_name) VALUES (p_target, p_actor, nm) ON CONFLICT (user_id) DO NOTHING;
  ELSE DELETE FROM public.ew_moderators WHERE user_id = p_target; END IF;
  INSERT INTO public.ew_mod_log (actor, actor_name, action, target, target_name)
  VALUES (p_actor, nm, CASE WHEN p_on THEN 'appoint' ELSE 'unappoint' END, p_target, coalesce(t.username, t.display_name, 'Player'));
  RETURN jsonb_build_object('moderator', p_on, 'target', p_target, 'target_name', coalesce(t.username, t.display_name, 'Player'));
END $$;

-- Take a chat message down. Its text is kept in the log, so a moderator who
-- abuses this can be seen and the message put back.
CREATE OR REPLACE FUNCTION public.ew_remove_message(p_actor uuid, p_message uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r text; m public.chat_messages%ROWTYPE; nm text;
BEGIN
  r := public.ew_mod_role(p_actor);
  IF r = 'none' THEN RAISE EXCEPTION 'Moderators only' USING ERRCODE = '42501'; END IF;
  SELECT * INTO m FROM public.chat_messages WHERE id = p_message FOR UPDATE;
  IF m.id IS NULL THEN RAISE EXCEPTION 'That message is already gone'; END IF;
  IF r = 'moderator' AND (m.notification_id IS NOT NULL OR m.user_id IS NULL OR m.rank IN ('admin','bot','pin','achievement')
      OR public.ew_mod_role(m.user_id) <> 'none') THEN
    RAISE EXCEPTION 'Only an admin can remove this message' USING ERRCODE = '42501'; END IF;
  IF r = 'moderator' AND (SELECT count(*) FROM public.ew_mod_log WHERE actor = p_actor AND action = 'remove' AND at > now() - interval '24 hours') >= 100 THEN
    RAISE EXCEPTION 'That is 100 messages today. Ask an admin.' USING ERRCODE = '42501'; END IF;
  SELECT coalesce(username, display_name, 'Moderator') INTO nm FROM public.users WHERE id = p_actor;
  INSERT INTO public.ew_mod_log (actor, actor_name, action, target, target_name, detail)
  VALUES (p_actor, nm, 'remove', m.user_id, m.name, jsonb_build_object('role', r, 'message', to_jsonb(m), 'reason', left(p_reason, 500)));
  DELETE FROM public.chat_messages WHERE id = p_message;
  UPDATE public.ew_chat_reports SET handled_at = now(), handled_by = p_actor, outcome = 'removed' WHERE message_id = p_message AND handled_at IS NULL;
  RETURN jsonb_build_object('removed', p_message);
END $$;

-- A player reports a chat message: once a message, 10 a day.
CREATE OR REPLACE FUNCTION public.ew_report_message(p_user uuid, p_message uuid, p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE m public.chat_messages%ROWTYPE; why text; n integer;
BEGIN
  why := btrim(regexp_replace(coalesce(p_reason, ''), '[[:cntrl:]]+', ' ', 'g'));
  IF length(why) < 3 OR length(why) > 300 THEN RAISE EXCEPTION 'Please say what is wrong (3 to 300 characters).'; END IF;
  IF (SELECT count(*) FROM public.ew_chat_reports WHERE reporter = p_user AND created_at > now() - interval '24 hours') >= 10 THEN
    RAISE EXCEPTION 'That is 10 reports today. Email support@eyewire.ai for more.'; END IF;
  SELECT * INTO m FROM public.chat_messages WHERE id = p_message;
  IF m.id IS NULL THEN RAISE EXCEPTION 'That message is already gone'; END IF;
  IF m.user_id = p_user THEN RAISE EXCEPTION 'That is your own message'; END IF;
  INSERT INTO public.ew_chat_reports (message_id, reporter, reason, said_by, said_by_name, said)
  VALUES (p_message, p_user, why, m.user_id, m.name, m.text) ON CONFLICT (message_id, reporter) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('reported', true, 'fresh', n > 0, 'name', m.name);
END $$;

-- Nothing wrong: close the open reports on a message.
CREATE OR REPLACE FUNCTION public.ew_close_report(p_actor uuid, p_message uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.ew_mod_role(p_actor) = 'none' THEN RAISE EXCEPTION 'Moderators only' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.ew_chat_reports WHERE message_id = p_message AND said_by = p_actor) THEN
    RAISE EXCEPTION 'Another moderator must look at a report about you' USING ERRCODE = '42501'; END IF;
  UPDATE public.ew_chat_reports SET handled_at = now(), handled_by = p_actor, outcome = 'fine' WHERE message_id = p_message AND handled_at IS NULL;
  RETURN jsonb_build_object('closed', p_message);
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['ew_is_sanctioned(uuid)','ew_mod_role(uuid)','ew_active_sanctions()','ew_sanction(uuid,uuid,text,integer,text)','ew_lift(uuid,bigint,text)',
    'ew_set_moderator(uuid,uuid,boolean)','ew_remove_message(uuid,uuid,text)','ew_report_message(uuid,uuid,text)','ew_close_report(uuid,uuid)','ew_append_only()'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO service_role';
  END LOOP;
END $$;
COMMIT;
