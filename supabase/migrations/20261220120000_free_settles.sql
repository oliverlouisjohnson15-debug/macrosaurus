-- free_settles: the first photo that settles a menu forecast is free (design-plans/47).
--
-- A dish picked off a menu is logged before it arrives; the photo of the plate that settles it is
-- the second half of the same meal. ai-proxy claims one row per diary entry here before the call
-- (so the same entry is never free twice), counts the month's rows against the free monthly
-- allowance (so invented ids buy at most that many extra calls), and deletes the row again if the
-- call produced no answer.
--
-- Server-only: RLS on with no policies, like ai_logs. Only the service role (ai-proxy) touches it.

create table if not exists public.free_settles (
  user_id    uuid not null references auth.users(id) on delete cascade,
  settle_id  text not null check (char_length(settle_id) between 1 and 64),
  period     text not null,           -- YYYY-MM (UTC), matching ai_usage.period
  created_at timestamptz not null default now(),
  primary key (user_id, settle_id)
);
create index if not exists free_settles_user_period on public.free_settles (user_id, period);
alter table public.free_settles enable row level security;
