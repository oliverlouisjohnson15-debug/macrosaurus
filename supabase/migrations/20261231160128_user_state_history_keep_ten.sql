-- Keep the newest 10 snapshots per account, down from 50. At ~2 MB a copy for a heavy account, fifty
-- of them were over 100 MB of a 500 MB plan. Everything else about the trigger is unchanged.
create or replace function public.archive_user_state()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if exists (
    select 1 from user_state_history
    where user_id = OLD.user_id and archived_at > now() - interval '1 hour'
  ) then
    return NEW;
  end if;

  insert into user_state_history(user_id, data, updated_at)
  values (OLD.user_id, OLD.data, OLD.updated_at);
  delete from user_state_history h
  where h.user_id = OLD.user_id
    and h.id <= coalesce((select id from user_state_history
                          where user_id = OLD.user_id order by id desc offset 10 limit 1), 0);
  return NEW;
end $function$;

delete from public.user_state_history h
using (select id, row_number() over (partition by user_id order by id desc) as rn
       from public.user_state_history) r
where r.id = h.id and r.rn > 10;
