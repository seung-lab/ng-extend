-- Short screen recordings on bug reports (report 644, synapse123; Ames
-- 2026-11-30: "make it load and process quickly and delete or compress them
-- after 7 days").
--
-- The game records up to 20 seconds of the tab (720p, about 1 Mbps WebM, so
-- 1 to 3 MB), uploads it through the ewSecureUpload Cloud Function (kind
-- help-video) to admin-uploads/help-videos/<owner>/<id>.webm, and saves its
-- public URL on the report as site_issues.video_url. The Admin Hub triage
-- card plays it, or says "Video expired" once video_expired_at is set.
--
-- WHO DELETES THE FILES: scripts/cleanup-screenshots.mjs (cleanReportVideos),
-- run every day at 06:20 UTC by .github/workflows/cleanup-screenshots.yml.
-- It deletes each video older than 7 days through the Storage API, which
-- removes the file itself, then sets video_expired_at on its report.
-- This is NOT done with a pg_cron DELETE FROM storage.objects: deleting the
-- row does not delete the file, whose bytes stay in the storage backend
-- taking space, and recent Supabase versions refuse such deletes outright
-- ("Direct deletion from storage tables is not allowed"). The pg_cron job below only marks reports, as a
-- backstop for a day the GitHub job did not run.
--
-- Order: run this file, deploy the functions (ewSecureUpload, ewCommunityData),
-- then the game. Safe to run twice.

-- 1. The video on a report, and when it was deleted.
alter table public.site_issues add column if not exists video_url text;
alter table public.site_issues add column if not exists video_expired_at timestamptz;

-- 2. The bucket takes videos as well as pictures. Its size limit (8 MB) is
--    left as it is: the function stops a video at 6 MB.
--    A bucket with no type list takes anything and is left alone.
update storage.buckets
   set allowed_mime_types = (
         select array_agg(distinct t order by t)
           from unnest(allowed_mime_types || array['video/webm', 'video/mp4']) as t)
 where id = 'admin-uploads'
   and allowed_mime_types is not null
   and not (allowed_mime_types @> array['video/webm', 'video/mp4']);

-- 3. Backstop: every day at 06:50 UTC (after the cleanup job at 06:20), a
--    report whose video is over 7 days old is marked expired even if the
--    file could not be deleted that day. It never deletes anything.
--    Needs pg_cron (Database > Extensions), which Pyr already uses.
select cron.unschedule('report-videos-expire') where exists (select 1 from cron.job where jobname = 'report-videos-expire');
select cron.schedule('report-videos-expire', '50 6 * * *', $$
  -- Only once the report is closed: a video stays while its report is open (Ames 2026-11-30).
  update public.site_issues s
     set video_expired_at = now()
   where s.video_url is not null
     and s.video_expired_at is null
     and s.created_at < now() - interval '7 days'
     and exists (select 1 from public.feedback_triage t
                 where t.source_id::text = s.id::text and t.status in ('done', 'dismissed'));
$$);

-- Make PostgREST see the new columns at once.
notify pgrst, 'reload schema';

-- Check:
-- select column_name from information_schema.columns where table_name = 'site_issues' and column_name like 'video%';
-- select allowed_mime_types from storage.buckets where id = 'admin-uploads';
-- select jobname, schedule from cron.job where jobname = 'report-videos-expire';
