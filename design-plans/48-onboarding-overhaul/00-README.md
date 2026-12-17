# 48 · Onboarding overhaul: into the app in 10 taps, account optional

Written against: `dfb7712` (branch `claude/optimistic-einstein-u44rr2`). Replaces the first run from
plan 43. Plan 47 (`../47-onboarding-funnel.md`) is the measured, step-by-step alternative. Canvas:
https://claude.ai/artifact/NzyW5z274JpbbVPYXgKckR (board "New first run" can be tapped through).

## The ask

> I don't think I've got a new user since I updated the onboarding flow … I don't mind a full
> overhaul.

## Evidence

- No sign-ups since plan 43 shipped on 5 Dec. Before that there were 1–3 a week (Supabase `auth.users`).
- Testing on four phone sizes found these, fixed in `a2ce659`:
  - The goals were under the fold on iPhones.
  - The back button left the site.
- Plan 43 asks for an account after 18 taps, with two price screens, a password and an inbox trip
  before the first look at the app. Nothing is saved before that point.

## Research: behaviour, not look

| App | Model | What we take |
|---|---|---|
| Cal AI | Around 29 quiz screens. Sign-in was moved to the end, which the co-founder called their biggest onboarding win. It is one tap (Apple or Google). | Defer the account. If you ask, make it one tap. |
| MacroFactor | About 14 screens. A full account at screen 5, then email verification, then the paywall. | Native-app installers tolerate an early account. A web visitor is colder than that. |
| Noom (web funnel) | A long quiz. The email gate is about a third of the way in, just before the personalised goal date. | Ask for the email at the moment of highest reason, next to the plan, never as a wall. |
| Adapty 2026 benchmark | 10% of sessions end on the first screen, five times more than any later screen. Longer flows start fewer trials, but those trials are better. | The first screen must show its answers and promise it is short. |
| Supabase | Anonymous (guest) users convert to permanent ones with `updateUser` (email) or `linkIdentity` (Google) and keep their rows. | A guest account from the first answer, so leaving loses nothing. |

Sources:
- [Fitnit, MacroFactor teardown](https://fitnitapp.com/lab/onboarding)
- [ASOitis, Cal AI](https://asoitis.com/case-studies/cal-ai)
- [Founderpath, Cal AI onboarding tests](https://founderpath.com/resources/zach-yadegari-cal-ai-onboarding-tests-and-influencer-marketing)
- [RevenueCat, Noom web funnel](https://www-docs.revenuecat.com/blog/growth/web-to-app-onboarding-funnel/)
- [Slicer, Noom](https://slicer.dev/blog/noom-quiz-funnel)
- [Adapty, State of Onboarding 2026](https://adapty.io/state-of-onboarding/)
- [Supabase, convert an anonymous user](https://supabase.com/docs/guides/auth/auth-anonymous/convert)

The figures are vendor teardowns and benchmarks, not trials. Treat them as direction, and measure our
own funnel (`onboarding_step` in PostHog).

## Model (decide the behaviour before the look)

1. **Ask only what changes the first plan**: goal, why, sex, age, height, weight, activity. That is 7
   answers, one per screen, with the same primitives as plan 43 (`Dialogue` + `Menu`, stepper, `Seg`).
2. **A guest account starts on the first answer** (`signInAnonymously`). Each answer is written to
   the real state, not a local draft, so a closed tab resumes on any return.
3. **The plan is the hero, edited in place.** Goal weight is a stepper and pace is a priced `Seg`,
   both on the plan screen. These were 2 screens; now they are 0, and each change shows its kcal and
   date as it is made. The date uses the pace the calories really give (`a2ce659`).
4. **Egg, then Today.** "Start my plan" goes to the egg, and "This one" lands on Today, day 1. The first
   thing they see is their own number and "Log your first meal".
5. **Save is one row on Today, never a wall.** It offers "Continue with Google" or "Email me a sign-in
   link". There is no password and no separate confirmation trip, because the link is the
   confirmation. The row stays until saved. On day 2, and at the first check-in, the buddy asks once,
   in a line.
6. **Nothing is sold during onboarding.** The free, no-card Premium week starts by itself (already
   built), and the price comes in the day 8 recap (already built). The 48-hour offer moves to Today on
   day 2 for people on Free.
7. **Everything cut is moved, not lost:**
   - "Know macros?" becomes the first lesson's "Seen this before? Skip".
   - Reminders are asked after the first meal is logged.
   - Commit becomes the buddy's first line on Today.
   - The founder story becomes a row in Premium and in About.
8. **Back-compat:**
   - Existing accounts are untouched.
   - The local draft from plan 43 (`ms_onboarding_draft_v1`) is read once, written to the guest
     account, then cleared.
   - "I already have an account" stays on the first screen.

## Decisions needed from Olly before building

- **Guest accounts:** turn on Anonymous sign-ins in Supabase Auth, and add a monthly purge of guests
  with no activity for 30 days.
- **Google sign-in:** create a Google OAuth web client and add it to Supabase Auth (Google provider).
  Without it, ship the emailed link alone.
- **Selling in onboarding:** no price screens in onboarding (as above). The other choice is to keep
  one Premium screen after the plan reveal.

## Build outline (after the decisions)

- `app/src/app.jsx`:
  - `onboardingSteps` comes down to 7 questions plus working, plan, egg.
  - The plan screen gains the goal weight stepper and the pace `Seg`.
  - `Auth` gains a `SaveSheet` (Google and email link, via `linkIdentity` and `updateUser`).
  - A Today row and the day 2 nudge.
  - The App gate: no session → `signInAnonymously` and then Onboarding.
- `supabase/migrations`: the guest purge cron.
- Tests:
  - `tests/onboarding-flow.test.js` rewritten for the new steps.
  - New `tests/guest-save.test.js` for guest → saved, keeping the data.
- Screens: walk it at 320×568, 375×629, 390×664 and 393×727, in both themes.
