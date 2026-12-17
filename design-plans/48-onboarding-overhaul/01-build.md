# 48 · 01 — What was built

Built from the model in `00-README.md`, with **guest accounts** (Supabase anonymous sign-in) and
**saving through an emailed link**. There is no Google sign-in.

## The flow

`goal → why → sex → age → height → weight → activity → working → plan → egg → Today`

- The progress bar has three phases: Your goal, About you, Your plan.
- **The plan screen** sets everything that used to need its own screen:
  - Goal weight:
    - "Add a goal weight" starts 10% below today's weight to lose fat, or 5% above to build muscle.
    - A stepper then moves it in 1 lb steps in st/lb and 0.5 kg steps in kg.
    - A step that would cross today's weight, or go under 30 kg, is dimmed and disabled.
    - "No goal weight" drops it.
  - Pace: a priced Gentle / Steady / Faster Seg.
  - Both are left off for maintain.
  - The date in the hero follows the goal and the pace as they change, and stays floor-honest.
  - A gold **Start my plan** button.
- **The egg** is the last screen. "This one" finishes the draft.
- **Signed out**, App starts a guest account with `signInAnonymously`, with the draft as user metadata.
  - "Hatching your plan…" shows while it starts. The existing `pendingDraft` effect then applies the draft.
  - If it fails (anonymous sign-ins off, or no network), **GuestFallback** sends the draft by email
    link instead (`signInWithOtp`, `shouldCreateUser: true`, draft in `data`).
- **Signed in with no plan**, the same Onboarding runs and ends in `applyOnboarding`.
- Removed screens: fit, familiarity, target, pace, commit, not yet, reminders, founder proof,
  Premium, the 48-hour offer and the account form.
  - A draft saved on any of them resumes on the plan if its answers are in, or else at the goal (`onboardingResumeStep`).
  - `newbie` now defaults to true. `applyOnboarding` reads `dr.newbie !== false`, so an old
    "I've tracked before" draft still counts.

## Guests

- `guest = session.user.is_anonymous`. `pendingEmail = session.user.new_email`.
- **Save your plan** (`SaveSheet` + `EmailLinkForm mode="link"`) calls `updateUser({ email })`, so the
  account and everything logged on it stay put.
  - It opens from a row at the top of Today, from You (overview and Account), and from Premium.
  - Premium sends a guest here first, because billing needs an email (`startCheckout`).
  - The row's detail line names the email once a link is on its way.
  - If that email already has an account, the sheet offers "Log in to that account instead" and says the plan won't come with them.
- Tapping the link turns the guest into a saved user.
  - A toast says "Saved. Your plan is on …".
  - Coming back to the tab refreshes the session, so the row goes without waiting for the token to expire.
- You, for a guest:
  - No Change password and no Sign out.
  - **Log in to another account** first opens a sheet saying the plan isn't saved, with "Save my plan first" as the main button.
- **Log in** gains "Email me a sign-in link instead": `signInWithOtp` with `shouldCreateUser: false`.
- The founder story moved to You: "Why Olly built Macrosaurus", in `FounderStory`.
- The checklist's banked first item now reads "Made your plan", which is true for guests too.
- `supabase/migrations/20261217120000_purge_stale_guests.sql` is a daily pg_cron job.
  - It deletes anonymous users not signed in for 30 days whose `user_state` hasn't changed in 30 days.
  - Their data cascades with them.
  - **Not applied to production yet.**

## Needs doing in Supabase (dashboard)

1. **Authentication → Sign In / Providers → Allow anonymous sign-ins: on.** Until it is, every new
   person lands on the email fallback. That still works, but it is a step more.
2. Check the **Change email address** template. That email is what a guest gets when they save.
3. Optional: enable CAPTCHA (Turnstile) for anonymous sign-ins if bot sign-ups appear. Supabase
   rate-limits anonymous sign-ins per IP (30 an hour by default).

## Checked

- `npm test`: 1983 pass.
  - `tests/onboarding-flow.test.js` was rewritten for the new flow.
  - `tests/guest-save.test.js` is new and covers the link calls, the refusals, the sheets, You for a guest, and the stepper by real taps.
- Playwright walked the real build at 320×568, 375×629, 390×664 and 393×727, with Supabase mocked:
  - Each walk went from the goal to a guest account, Today and a sent save link.
  - The saved profile was 97.1 kg now, an 86.6 kg goal, 0.25 kg a week, and new to tracking.
  - There were no console errors.
  - The fallback with anonymous sign-in refused, and the login link, were walked too.

Screens: `after-plan.png`, `after-today-guest.png`, `after-save-sheet.png`, `after-fallback.png`.
