-- FREE AI READS A DAY (design-plans/48, note 08). The free plan moves from 10 AI logs a month to 3 a
-- day: the box tries your own foods first, which costs nothing, so an AI read is only spent on a
-- photo or a sentence it cannot match. ai_usage stays the monthly ledger for spend and the fair-use
-- ceiling; this table only counts the day's free reads, keyed by the UTC day the proxy sees.
create table if not exists public.ai_daily (
  user_id uuid not null references auth.users(id) on delete cascade,
  day text not null,
  calls integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.ai_daily enable row level security;

drop policy if exists "read own ai daily" on public.ai_daily;
create policy "read own ai daily" on public.ai_daily
  for select using (auth.uid() = user_id);

create or replace function public.add_ai_daily(p_user uuid, p_day text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  insert into public.ai_daily (user_id, day, calls, updated_at)
  values (p_user, p_day, 1, now())
  on conflict (user_id, day)
  do update set calls = public.ai_daily.calls + 1, updated_at = now()
  returning calls into n;
  return n;
end;
$$;

revoke all on function public.add_ai_daily(uuid, text) from public, anon, authenticated;

alter table public.app_config
  add column if not exists free_ai_daily integer not null default 3;
