-- Guest accounts (design-plans/48): a first run ends in an anonymous account, saved to an email
-- later. One that is never saved and not opened for 30 days is gone for good: its only key was the
-- browser that made it. Delete it, and everything it owns goes with it (user_state and the rest
-- cascade from auth.users). A guest that saved has is_anonymous = false and is never touched.
create extension if not exists pg_cron;

-- cron.schedule with a job name upserts, so re-running this migration is safe.
select cron.schedule(
  'purge_stale_guests',
  '41 3 * * *',   -- daily at 03:41 UTC
  $$delete from auth.users u
    where u.is_anonymous
      and coalesce(u.last_sign_in_at, u.created_at) < now() - interval '30 days'
      and not exists (
        select 1 from public.user_state s
        where s.user_id = u.id and s.updated_at >= now() - interval '30 days'
      )$$
);
