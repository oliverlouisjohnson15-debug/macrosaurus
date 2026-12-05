-- THE ONBOARDING OFFER (design-plans/43-goal-first-onboarding.md, change 3b).
--
-- First-run onboarding ends on Premium. Someone who picks "Continue with Free" is shown, once ever,
-- the same first-year price the end of the Premium week offers (FIRSTYEAR2999, £29.99 instead of
-- £39.99) for 48 hours. That screen runs before the account exists, so the window is opened here,
-- by the new account, straight after sign-up. The server clock starts it, so the real window always
-- runs at least as long as the countdown the person was shown, never shorter.
--
-- onboarding_offers: one row per person, ever. Kept out of premium_trials because that row is the
--   free Premium week (ends_at is required) and does not exist yet at sign-up.
--   opened_at  the 48-hour window starts here. billing honours it beside ends_at and winback_at.

create table if not exists public.onboarding_offers (
  user_id   uuid primary key references auth.users(id) on delete cascade,
  opened_at timestamptz not null default now()
);
alter table public.onboarding_offers enable row level security;
drop policy if exists "read own onboarding offer" on public.onboarding_offers;
create policy "read own onboarding offer" on public.onboarding_offers
  for select using ((select auth.uid()) = user_id);

-- Open the caller's onboarding offer, once ever. Idempotent: a second call returns the same row, so
-- the window never restarts. Only for a new account (made in the last day) that has never had a
-- Stripe subscription. Returns null when not eligible.
create or replace function public.start_onboarding_offer()
returns public.onboarding_offers
language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); r public.onboarding_offers;
begin
  if uid is null then return null; end if;
  select * into r from onboarding_offers where user_id = uid;
  if found then return r; end if;
  if not exists (select 1 from auth.users where id = uid and created_at > now() - interval '1 day') then
    return null;
  end if;
  if exists (select 1 from subscriptions where user_id = uid
             and (status in ('active', 'trialing') or stripe_subscription_id is not null)) then
    return null;
  end if;
  insert into onboarding_offers (user_id) values (uid)
  on conflict (user_id) do nothing
  returning * into r;
  if not found then select * into r from onboarding_offers where user_id = uid; end if;
  return r;
end $$;

revoke all on function public.start_onboarding_offer() from public, anon;
grant execute on function public.start_onboarding_offer() to authenticated;
