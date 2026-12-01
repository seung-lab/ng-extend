-- Class students off the public boards (Ames 2026-12-01). NOT RUN YET. Run
-- last, at launch, after supabase-classes.sql. Safe to run again.
-- Reads whatever counting rule is live now and puts one condition around it,
-- so a change made since is kept. The board follows on its next refresh.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE OR REPLACE FUNCTION public.ew_is_class_hidden(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT EXISTS (SELECT 1 FROM public.ew_class_hidden h WHERE h.user_id = p_user) $$;
REVOKE ALL ON FUNCTION public.ew_is_class_hidden(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ew_is_class_hidden(uuid) TO service_role;
DO $$ DECLARE def text; BEGIN
  def := rtrim(pg_get_viewdef('public.user_edit_counts_live'::regclass, true), E'; \n');
  IF def NOT LIKE '%ew_is_class_hidden%' THEN
    EXECUTE 'CREATE OR REPLACE VIEW public.user_edit_counts_live WITH (security_invoker = true) AS SELECT v.* FROM (' || def
         || ') v WHERE NOT public.ew_is_class_hidden(v.id)';
  END IF;
END $$;
COMMIT;
