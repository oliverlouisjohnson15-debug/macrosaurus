# Onboarding funnel: get sign-ups moving again

Written against: `a2ce659` (branch `claude/optimistic-einstein-u44rr2`)

## Where we are

- Sign-ups (Supabase `auth.users`): 1 to 3 a week through October and November. The last one was on
  27 Nov. There have been **none since goal-first onboarding (plan 43) shipped on 5 Dec**. There were
  also none from 28 Nov to 4 Dec, so the new flow is not proven to be the only cause.
- No sign-up request reached Supabase in the last 24 hours, so nobody got as far as pressing
  "Save my plan".
- `onboarding_step` events go to PostHog, which nobody has looked at yet. Vercel Web Analytics is off,
  so there is no count of visits.
- Bugs found by walking the flow on four phone sizes, fixed in `a2ce659` but **not yet on `main`**:
  - The goals sat under the fold. An iPhone SE showed none of them, and a 13 mini showed only
    "Lose fat".
  - The back button left the site.
  - Faster pace promised an earlier date than its calories could give.
  - A goal of 13 st 0 lb read as 13 st 0.1 lb.
- What still costs people:
  - **18 taps before an account exists** on the lose-fat path, and nothing is kept if they leave
    before the last one.
  - **Two price screens** come before sign-up: Premium, then the 48-hour "Before you go" offer.
  - **Email confirmation** comes after the account screen. They leave for their inbox, then have to
    come back and log in.
  - **A first log-in can open Stripe.** Anyone who tapped "Start Premium" goes straight to checkout
    (`applyOnboarding`, `app/src/app.jsx` ~24887) before they have seen the app once.

## How to use this plan

Work through the steps in order. Each item is one small PR that can ship on its own. Step 0 is
measurement and needs almost no code, so start there today. Steps 2 and 3 each start with a decision
for Olly, and the Step 0 data should make those decisions.

---

## Step 0: ship the fixes and measure (today, about 30 minutes)

| # | Do | Where | Done when |
|---|---|---|---|
| 0.1 | Merge `claude/optimistic-einstein-u44rr2` to `main` | GitHub | The first screen on an iPhone SE shows all three goals at app.macrosaurus.com |
| 0.2 | Build a PostHog funnel from `onboarding_step` (broken down by `step`), then `signup`, then `onboarding_complete`, for 5–17 Dec | PostHog, no code | There is a count for each screen, and the screen where most people leave is known |
| 0.3 | Look at PostHog unique visitors for 1 Nov – 17 Dec | PostHog | It is known whether traffic fell, or people came and left |
| 0.4 | Add two events: `signup_submit` (Save my plan pressed) and `signup_error` (with `e.code`), both in `Auth.submit` | `app/src/app.jsx` `Auth` | A failed sign-up shows up in PostHog. Today it is invisible |

**What 0.2 and 0.3 decide:**
- Traffic fell → onboarding is not the main problem. Fix distribution first, and still do Step 1.
- People leave in the first three screens → Step 1.1 and 1.2.
- People leave at Premium, the offer or the account screen → Step 1.3, then Step 2.
- People reach the "check your email" screen but never confirm → Step 3.

## Step 1: shorten the walk (quick wins, each under an hour, one PR each)

| # | Change | Why | Where | Done when |
|---|---|---|---|---|
| 1.1 | Remove the `fit` screen ("Good, that's what I'm for… Let's go"). Fold its line into the `why` question. | It is one tap that asks nothing | `onboardingSteps`, `OB_PHASES`, the `fit` branch in `Onboarding` | Lose fat is 17 taps. The tests in `tests/onboarding-flow.test.js` are updated |
| 1.2 | Remove `familiarity` ("How well do you know macros?"). Default to `newbie: true`, and let the first lesson ask "Seen this before? Skip". | It is about the tool, not the goal, and it changes nothing in the plan | Same, plus `applyOnboarding` | 16 taps. The lessons still run for new people |
| 1.3 | Take the 48-hour offer out of onboarding. Show it on Today on day 2 for Free users who never saw it. The server window (`start_onboarding_offer`) already exists. | Two sales screens in a row, just before sign-up, is where the walk is most likely to stop | `onboardingSteps` (drop `offer`), Today card | "Continue with Free" goes straight to the account screen |
| 1.4 | After the first log-in, open on Today, not Stripe. The Premium choice starts the no-card Premium week instead, with one "Finish setting up Premium" row on Today. | The first look at the app should be the plan they just built, not a card form | `applyOnboarding` ~24887 | A new account that tapped Start Premium lands on Today with Premium week on |
| 1.5 | Make the activity screen fit a small phone: put each description in the same row as its label, or trim them to one line | "Extremely active" is under the fold on an SE | `activity` branch | No scrolling on a 375×667 screen |

Each item updates the tests for `onboardingSteps`. Check every screen afterwards with the walker
(`node tools/shot.cjs`, or the Playwright walk used for `a2ce659`) at 320×568, 375×629 and 390×664.

## Step 2: keep what people answered (decide first, then about a day)

**Decision for Olly:** where should the account come?

- **A. Keep it last, but save the answers before it.** Use Supabase anonymous sign-in
  (`supa.auth.signInAnonymously()`) on the first answer. The draft then lives on a real account
  straight away, and "Save my plan" becomes `updateUser({ email, password })`, which links the email
  to that account. Nothing is lost if they close the tab, and they can use the app before giving an
  email. *Cost:* anonymous sign-ins have to be turned on in Supabase. Abandoned anonymous users need a
  purge cron, like `ai_logs`. RLS already keys on `auth.uid()`, so it works for them as it is.
- **B. Ask for the email straight after the plan reveal** (screen 12, "Your plan is ready"), before
  commit, egg, founder story and price. They have just seen their numbers, which is the strongest
  reason they will ever have to save them.
- **Recommendation: A.** It removes the cliff without asking anyone anything sooner. Fall back to B
  if anonymous sign-ins are not wanted.

Done when: someone who leaves at any screen and comes back on the same device continues from that
screen. Signed in with an email, they continue on any device.

## Step 3: email confirmation (a decision and a settings change, under an hour)

**Decision for Olly:** must people confirm their email before they can use the app?

- Today: sign up, leave for the inbox, tap the link (often in a different browser), come back, log in.
  One of the three sign-ups on 27 Nov never confirmed.
- Option: turn off "Confirm email" in Supabase Auth and send a "confirm your email" nudge from
  Settings instead. Password reset already needs a real address, and the typo check in `Auth` catches
  most mistakes.
- Option: keep confirmation, but sign people in straight away and confirm later. This comes for free
  with Step 2A.

Done when: pressing "Save my plan" lands on Today on the same device, with no inbox trip.

## Step 4: after the fixes (only once Steps 0–3 are in)

- Look at the funnel again after a week. Target: at least half of the people who see the goal screen
  reach the plan reveal, and at least half of those make an account.
- Turn on Vercel Web Analytics, or rely on PostHog alone, so visits are counted somewhere.
- Re-test every first-run screen in a phone in-app browser (Instagram, TikTok). Those have the
  shortest screens and the most aggressive back gestures.

## Stop conditions

- Do not change pricing, the free tier or the Stripe trial here.
- Do not invent testimonials. `ONBOARDING_QUOTES` stays consent-only.
- Removing a screen means updating `onboardingSteps`, `OB_PHASES` and the tests in the same PR.
